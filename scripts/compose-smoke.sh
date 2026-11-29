#!/usr/bin/env bash
# 干净 Compose 冒烟：启动、迁移、种子、登录、私有媒体、非 root 与重启持久化。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
for command in docker curl jq openssl base64 cmp; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "缺少 ${command}，无法执行 Compose 冒烟测试。" >&2
    exit 1
  fi
done
if [[ ! -f .env ]]; then
  bash scripts/init-docker-env.sh
fi
COMPOSE=(docker compose --project-name drama-mill-smoke)
PORT_VALUE="$(awk -F= '$1 == "PORT" {print $2}' .env | tail -n1)"
BASE_URL="${BASE_URL:-http://127.0.0.1:${PORT_VALUE:-5679}}"
SMOKE_DIR="$(mktemp -d)"
trap 'rm -rf "$SMOKE_DIR"' EXIT

"${COMPOSE[@]}" config --quiet
"${COMPOSE[@]}" up -d --build --wait --wait-timeout 360
"${COMPOSE[@]}" exec -T drama-mill sh -c 'test "$(id -u)" != 0; test -z "${MYSQL_ROOT_PASSWORD:-}"'

db_query() {
  "${COMPOSE[@]}" exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -Nse "$1" "$MYSQL_DATABASE"' sh "$1"
}
[[ "$(db_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('workspaces', 'media_objects', 'open_jobs')")" == '3' ]]
[[ "$(db_query "SELECT COUNT(*) FROM workspaces WHERE personal_user_id IS NOT NULL")" -ge 1 ]]
[[ "$(db_query "SELECT (SELECT COUNT(*) FROM characters WHERE origin = 'official' AND deleted_at IS NULL) + (SELECT COUNT(*) FROM scenes WHERE origin = 'official' AND deleted_at IS NULL) + (SELECT COUNT(*) FROM props WHERE origin = 'official' AND deleted_at IS NULL)")" -ge 22 ]]
[[ "$(db_query 'SELECT COUNT(*) FROM model_catalog_models')" -gt 0 ]]
[[ "$(db_query 'SELECT COUNT(*) FROM model_catalog_prices')" -gt 0 ]]

curl -fsS "$BASE_URL/api/v1/health/ready" | jq -e '.status == "ready"' >/dev/null
curl -fsS "$BASE_URL/" -o "$SMOKE_DIR/home.html"
grep -qi '<html' "$SMOKE_DIR/home.html"
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$BASE_URL/disk_status")" == '404' ]]

"${COMPOSE[@]}" logs --no-color drama-mill > "$SMOKE_DIR/app.log"
ADMIN_PASSWORD="$(sed -n 's/.*admin 用户名: drama-mill[[:space:]]*初始口令: \([^[:space:]]*\).*/\1/p' "$SMOKE_DIR/app.log" | head -n1)"
[[ "$ADMIN_PASSWORD" =~ ^[0-9a-f]{32}$ ]] || { echo '无法从首次建号日志提取管理员口令。' >&2; exit 1; }
LOGIN_JSON="$(curl -fsS -H 'Content-Type: application/json' \
  -d "{\"username\":\"drama-mill\",\"password\":\"$ADMIN_PASSWORD\"}" \
  "$BASE_URL/api/v1/auth/login")"
TOKEN="$(jq -r '.data.token // empty' <<<"$LOGIN_JSON")"
[[ -n "$TOKEN" ]] || { echo '管理员登录未返回 token。' >&2; exit 1; }
AUTH_HEADER="Authorization: Bearer $TOKEN"

curl -fsS -H "$AUTH_HEADER" "$BASE_URL/api/v1/auth/me" \
  | jq -e '.data.username == "drama-mill" and .data.role == "admin"' >/dev/null
curl -fsS -H "$AUTH_HEADER" "$BASE_URL/api/v1/admin/official-assets?page_size=100" \
  | jq -e '.data.total >= 22 and (.data.items | length) > 0' >/dev/null
curl -fsS -H "$AUTH_HEADER" "$BASE_URL/api/v1/admin/model-catalog/prices?page_size=1" \
  | jq -e '.data.total > 0 and (.data.items | length) > 0' >/dev/null

printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' \
  | base64 -d > "$SMOKE_DIR/source.png"
UPLOAD_JSON="$(curl -fsS -H "$AUTH_HEADER" -F "file=@$SMOKE_DIR/source.png;type=image/png" \
  "$BASE_URL/api/v1/upload/image")"
MEDIA_PATH="$(jq -r '.data.path // empty' <<<"$UPLOAD_JSON")"
SIGNED_URL="$(jq -r --arg path "$MEDIA_PATH" '.media_urls[$path] // empty' <<<"$UPLOAD_JSON")"
[[ "$MEDIA_PATH" == static/uploads/* && "$SIGNED_URL" == /api/v1/media/* ]] \
  || { echo '上传响应缺少私有媒体路径或签名 URL。' >&2; exit 1; }
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$BASE_URL/$MEDIA_PATH")" == '404' ]]
curl -fsS "$BASE_URL$SIGNED_URL" -o "$SMOKE_DIR/signed.png"
cmp "$SMOKE_DIR/source.png" "$SMOKE_DIR/signed.png"

"${COMPOSE[@]}" exec -T drama-mill sh -c \
  'printf data > /app/data/static/.compose-smoke; printf skills > /app/backend/workspace/.compose-smoke'
"${COMPOSE[@]}" restart drama-mill
"${COMPOSE[@]}" up -d --wait --wait-timeout 180 drama-mill
"${COMPOSE[@]}" exec -T drama-mill sh -c \
  'test "$(cat /app/data/static/.compose-smoke)" = data; test "$(cat /app/backend/workspace/.compose-smoke)" = skills; rm -f /app/data/static/.compose-smoke /app/backend/workspace/.compose-smoke'
curl -fsS "$BASE_URL/api/v1/health/ready" | jq -e '.status == "ready"' >/dev/null
curl -fsS "$BASE_URL$SIGNED_URL" -o "$SMOKE_DIR/signed-after-restart.png"
cmp "$SMOKE_DIR/source.png" "$SMOKE_DIR/signed-after-restart.png"

SMOKE_MEDIA_PATH="$MEDIA_PATH" SMOKE_SIGNED_URL="$SIGNED_URL" SMOKE_MEDIA_FILE="$SMOKE_DIR/source.png" \
  bash scripts/check-nginx-config.sh live
unset ADMIN_PASSWORD TOKEN LOGIN_JSON UPLOAD_JSON
echo 'Compose 干净部署冒烟全部通过。'
