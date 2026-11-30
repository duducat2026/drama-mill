#!/usr/bin/env bash
# 渲染 Nginx 配置；不会自动 sudo，也不会修改仓库内源文件。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DOMAIN="${DOMAIN:-}"
APP_ROOT="${APP_ROOT:-/opt/drama-mill}"
BACKEND_PORT="${BACKEND_PORT:-5679}"
OUTPUT_DIR="${OUTPUT_DIR:-/etc/nginx/conf.d}"
ACME_ROOT="${ACME_ROOT:-/var/www/drama-mill}"
WORKSPACES_ENABLED="${WORKSPACES_ENABLED:-true}"
PUBLIC_STATIC="${PUBLIC_STATIC:-false}"

if [[ ! "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]]; then
  echo "请通过 DOMAIN 设置有效域名，例如 DOMAIN=drama.example.com" >&2
  exit 1
fi
if [[ ! "$BACKEND_PORT" =~ ^[0-9]+$ ]] || (( BACKEND_PORT < 1 || BACKEND_PORT > 65535 )); then
  echo "BACKEND_PORT 必须是 1–65535 的整数" >&2
  exit 1
fi
for name in APP_ROOT OUTPUT_DIR ACME_ROOT; do
  if [[ "${!name}" != /* || "${!name}" =~ [[:space:]] ]]; then
    echo "$name 必须是不含空白的绝对路径" >&2
    exit 1
  fi
done

SSL_CERTIFICATE="${SSL_CERTIFICATE:-/etc/letsencrypt/live/$DOMAIN/fullchain.pem}"
SSL_CERTIFICATE_KEY="${SSL_CERTIFICATE_KEY:-/etc/letsencrypt/live/$DOMAIN/privkey.pem}"
for name in SSL_CERTIFICATE SSL_CERTIFICATE_KEY; do
  if [[ "${!name}" != /* || "${!name}" =~ [[:space:]] ]]; then
    echo "$name 必须是不含空白的绝对路径" >&2
    exit 1
  fi
done
if [[ "$PUBLIC_STATIC" == "true" && "$WORKSPACES_ENABLED" != "false" ]]; then
  echo "公开静态直连仅允许 WORKSPACES_ENABLED=false；私有部署请保持 PUBLIC_STATIC=false" >&2
  exit 1
fi

escape_sed() {
  printf '%s' "$1" | sed 's/[\\&|]/\\&/g'
}

E_DOMAIN="$(escape_sed "$DOMAIN")"
E_ROOT="$(escape_sed "$APP_ROOT")"
E_OUTPUT="$(escape_sed "$OUTPUT_DIR")"
E_ACME="$(escape_sed "$ACME_ROOT")"
E_CERT="$(escape_sed "$SSL_CERTIFICATE")"
E_KEY="$(escape_sed "$SSL_CERTIFICATE_KEY")"

mkdir -p "$OUTPUT_DIR"
# 片段文件放 snippets 子目录：nginx.conf 的 http 上下文通配 include /etc/nginx/conf.d/*.conf，
# 若与主配置同目录会把 server 上下文片段（location 等）二次载入到 http 上下文导致 nginx -t 失败。
SNIPPETS_DIR="$OUTPUT_DIR/snippets"
E_SNIPPETS="$(escape_sed "$SNIPPETS_DIR")"
mkdir -p "$SNIPPETS_DIR"
TMP_FILE=""
trap 'if [[ -n "$TMP_FILE" ]]; then rm -f "$TMP_FILE"; fi' EXIT

render_main() {
  TMP_FILE="$(mktemp "$OUTPUT_DIR/.drama-mill.conf.XXXXXX")"
  sed \
    -e "s|/etc/letsencrypt/live/your-domain.com/fullchain.pem|$E_CERT|g" \
    -e "s|/etc/letsencrypt/live/your-domain.com/privkey.pem|$E_KEY|g" \
    -e "s|your-domain.com|$E_DOMAIN|g" \
    -e "s|/opt/drama-mill|$E_ROOT|g" \
    -e "s|/var/www/drama-mill|$E_ACME|g" \
    -e "s|127\.0\.0\.1:5679|127.0.0.1:$BACKEND_PORT|g" \
    -e "s|/etc/nginx/conf\.d/drama-mill\.common\.conf|$E_SNIPPETS/drama-mill.common.conf|g" \
    -e "s|/etc/nginx/conf.d|$E_OUTPUT|g" \
    "$ROOT/nginx/drama-mill.conf" > "$TMP_FILE"
  chmod 644 "$TMP_FILE"
  mv "$TMP_FILE" "$OUTPUT_DIR/drama-mill.conf"
  TMP_FILE=""
}

render_common() {
  TMP_FILE="$(mktemp "$SNIPPETS_DIR/.drama-mill.common.conf.XXXXXX")"
  if [[ "$PUBLIC_STATIC" == "true" ]]; then
    sed -e '/# PRIVATE_STATIC_INCLUDE/d' \
      -e "s|# PUBLIC_STATIC_INCLUDE|include $E_SNIPPETS/drama-mill.public-static.conf;|" \
      -e "s|/opt/drama-mill|$E_ROOT|g" \
      -e "s|127\.0\.0\.1:5679|127.0.0.1:$BACKEND_PORT|g" \
      "$ROOT/nginx/drama-mill.common.conf" > "$TMP_FILE"
  else
    sed -e "s|# PRIVATE_STATIC_INCLUDE|include $E_SNIPPETS/drama-mill.private-static.conf;|" \
      -e '/# PUBLIC_STATIC_INCLUDE/d' \
      -e "s|/opt/drama-mill|$E_ROOT|g" \
      -e "s|127\.0\.0\.1:5679|127.0.0.1:$BACKEND_PORT|g" \
      "$ROOT/nginx/drama-mill.common.conf" > "$TMP_FILE"
  fi
  chmod 644 "$TMP_FILE"
  mv "$TMP_FILE" "$SNIPPETS_DIR/drama-mill.common.conf"
  TMP_FILE=""
}

render_private_static() {
  TMP_FILE="$(mktemp "$SNIPPETS_DIR/.drama-mill.private-static.conf.XXXXXX")"
  sed -e "s|127\.0\.0\.1:5679|127.0.0.1:$BACKEND_PORT|g" \
    "$ROOT/nginx/drama-mill.private-static.conf" > "$TMP_FILE"
  chmod 644 "$TMP_FILE"
  mv "$TMP_FILE" "$SNIPPETS_DIR/drama-mill.private-static.conf"
  TMP_FILE=""
}

render_main
render_common
if [[ "$PUBLIC_STATIC" == "true" ]]; then
  TMP_FILE="$(mktemp "$SNIPPETS_DIR/.drama-mill.public-static.conf.XXXXXX")"
  sed -e "s|/opt/drama-mill|$E_ROOT|g" \
    "$ROOT/nginx/drama-mill.public-static.conf" > "$TMP_FILE"
  chmod 644 "$TMP_FILE"
  mv "$TMP_FILE" "$SNIPPETS_DIR/drama-mill.public-static.conf"
  TMP_FILE=""
else
  render_private_static
fi

echo "Nginx 配置已渲染到 ${OUTPUT_DIR}；请执行 nginx -t 后 reload。"
if [[ "$PUBLIC_STATIC" == "true" ]]; then
  echo "警告：公开静态直连已启用，私有媒体链接泄露后将无法由服务端撤销。"
fi
