#!/usr/bin/env bash
# 在真实 Nginx 容器中校验私有/公开配置；--live 额外验证 Docker 宿主回源链路。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:-check}"
if [[ "$MODE" != "check" && "$MODE" != "live" ]]; then
  echo "用法：$0 [check|live]；live 仅适用于 Linux Docker 宿主网络。" >&2
  exit 1
fi
for command in docker openssl curl cmp; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "缺少 ${command}，无法执行 Nginx 容器验收。" >&2
    exit 1
  fi
done

WORK_DIR="$(mktemp -d)"
# openssl req 早于 render() 执行，证书目录必须先建，否则 set -e 下静默退出。
mkdir -p "$WORK_DIR/certs"
NGINX_NAME="drama-mill-nginx-smoke"
cleanup() {
  if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$NGINX_NAME"; then
    docker rm -f "$NGINX_NAME" >/dev/null 2>&1 || true
  fi
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

render() {
  local variant="$1"
  local output="$WORK_DIR/$variant"
  local public_static=false
  local workspaces_enabled=true
  # snippets 必须宿主端先建：否则由容器内 root 创建，trap 清理时宿主用户无法删除其中文件。
  mkdir -p "$output/conf" "$output/conf/snippets" "$output/acme" "$WORK_DIR/certs"
  if [[ "$variant" == "public" ]]; then
    public_static=true
    workspaces_enabled=false
  fi
  docker run --rm \
    -v "$ROOT:/src:ro" \
    -v "$output/conf:/etc/nginx/conf.d" \
    -v "$WORK_DIR/certs:/certs:ro" \
    -e DOMAIN=drama.example.com \
    -e OUTPUT_DIR=/etc/nginx/conf.d \
    -e SSL_CERTIFICATE=/certs/fullchain.pem \
    -e SSL_CERTIFICATE_KEY=/certs/privkey.pem \
    -e PUBLIC_STATIC="$public_static" \
    -e WORKSPACES_ENABLED="$workspaces_enabled" \
    -w /src node:22.13.0-slim bash scripts/render-nginx-config.sh >/dev/null
  docker run --rm \
    -v "$output/conf:/etc/nginx/conf.d:ro" \
    -v "$WORK_DIR/certs:/certs:ro" \
    -v "$output/acme:/var/www/drama-mill:ro" \
    nginx:stable-alpine nginx -t
}

openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -keyout "$WORK_DIR/certs/privkey.pem" \
  -out "$WORK_DIR/certs/fullchain.pem" \
  -subj '/CN=drama.example.com' >/dev/null

if [[ "$MODE" == "check" ]]; then
  render private
  render public
  echo 'Nginx 私有与公开配置均通过容器内 nginx -t。'
  exit 0
fi

render private
docker run -d --name "$NGINX_NAME" --network host \
  -v "$WORK_DIR/private/conf:/etc/nginx/conf.d:ro" \
  -v "$WORK_DIR/certs:/certs:ro" \
  -v "$WORK_DIR/private/acme:/var/www/drama-mill:ro" \
  nginx:stable-alpine >/dev/null
ready=false
for _ in $(seq 1 30); do
  if curl -kfsS --resolve drama.example.com:443:127.0.0.1 \
    https://drama.example.com/api/v1/health/ready >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
if [[ "$ready" != true ]]; then
  docker logs "$NGINX_NAME" >&2 || true
  echo 'Nginx 就绪检查超时。' >&2
  exit 1
fi

curl -kfsS --resolve drama.example.com:443:127.0.0.1 \
  https://drama.example.com/ -o "$WORK_DIR/home.html"
grep -qi '<html' "$WORK_DIR/home.html"
asset_path="$(grep -oE '/_nuxt/[^" ]+\.(js|css)' "$WORK_DIR/home.html" | head -n1 || true)"
[[ -n "$asset_path" ]] || { echo '首页未包含可验证的 Nuxt 产物。' >&2; exit 1; }
curl -kfsS --resolve drama.example.com:443:127.0.0.1 \
  "https://drama.example.com$asset_path" -o /dev/null

if [[ -z "${SMOKE_MEDIA_PATH:-}" || -z "${SMOKE_SIGNED_URL:-}" || -z "${SMOKE_MEDIA_FILE:-}" ]]; then
  echo 'live 模式需要 SMOKE_MEDIA_PATH、SMOKE_SIGNED_URL 和 SMOKE_MEDIA_FILE。' >&2
  exit 1
fi
status="$(curl -ksS --resolve drama.example.com:443:127.0.0.1 \
  -o /dev/null -w '%{http_code}' "https://drama.example.com/$SMOKE_MEDIA_PATH")"
[[ "$status" == '404' ]] || { echo "Nginx 私有直链应返回 404，实际 $status" >&2; exit 1; }
curl -kfsS --resolve drama.example.com:443:127.0.0.1 \
  "https://drama.example.com$SMOKE_SIGNED_URL" -o "$WORK_DIR/signed.png"
cmp "$SMOKE_MEDIA_FILE" "$WORK_DIR/signed.png"
echo 'Nginx 实际回源通过：首页、前端产物、私有直链 404、签名媒体内容一致。'
