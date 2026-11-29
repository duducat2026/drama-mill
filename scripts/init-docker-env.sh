#!/usr/bin/env bash
# 生成 Docker Compose 使用的 .env；默认拒绝覆盖已有配置。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="$ROOT/.env"
TEMPLATE="$ROOT/.env.docker.example"

if [[ -e "$TARGET" ]]; then
  echo "已存在 ${TARGET}，拒绝覆盖。请先备份并手动移走后再运行。" >&2
  exit 1
fi
if ! command -v openssl >/dev/null 2>&1; then
  echo "缺少 openssl，请先安装 OpenSSL 后再运行。" >&2
  exit 1
fi
if [[ ! -f "$TEMPLATE" ]]; then
  echo "缺少环境模板：$TEMPLATE" >&2
  exit 1
fi

umask 077
MYSQL_ROOT_PASSWORD="$(openssl rand -hex 32)"
MYSQL_PASSWORD="$(openssl rand -hex 32)"
JWT_SECRET="$(openssl rand -hex 32)"
MEDIA_SIGNING_SECRET="$(openssl rand -hex 32)"
HOST_UID="$(id -u)"
HOST_GID="$(id -g)"

if [[ "$HOST_UID" == "0" || "$HOST_GID" == "0" ]]; then
  echo "检测到 root（UID/GID=0）。请使用普通用户运行本脚本，避免应用容器以 root 启动。" >&2
  exit 1
fi

TMP_FILE="$(mktemp "$ROOT/.env.tmp.XXXXXX")"
trap 'rm -f "$TMP_FILE"' EXIT

awk \
  -v root_password="$MYSQL_ROOT_PASSWORD" \
  -v mysql_password="$MYSQL_PASSWORD" \
  -v jwt_secret="$JWT_SECRET" \
  -v media_secret="$MEDIA_SIGNING_SECRET" \
  -v host_uid="$HOST_UID" \
  -v host_gid="$HOST_GID" '
  $0 == "MYSQL_ROOT_PASSWORD=CHANGE_ME" { print "MYSQL_ROOT_PASSWORD=" root_password; next }
  $0 == "MYSQL_PASSWORD=CHANGE_ME" { print "MYSQL_PASSWORD=" mysql_password; next }
  $0 == "DATABASE_URL=mysql://dramamill:CHANGE_ME@mysql:3306/drama_mill" {
    print "DATABASE_URL=mysql://dramamill:" mysql_password "@mysql:3306/drama_mill"; next
  }
  $0 == "JWT_SECRET=CHANGE_ME" { print "JWT_SECRET=" jwt_secret; next }
  $0 == "MEDIA_SIGNING_SECRET=CHANGE_ME" { print "MEDIA_SIGNING_SECRET=" media_secret; next }
  $0 == "HOST_UID=1000" { print "HOST_UID=" host_uid; next }
  $0 == "HOST_GID=1000" { print "HOST_GID=" host_gid; next }
  { print }
' "$TEMPLATE" > "$TMP_FILE"

chmod 600 "$TMP_FILE"
mkdir -p "$ROOT/data" "$ROOT/backend/workspace/skills"
mv "$TMP_FILE" "$TARGET"
trap - EXIT

echo "已生成 ${TARGET}（权限 600），并创建 data/backend/workspace 持久化目录。"
echo "下一步：docker compose up -d --build"
