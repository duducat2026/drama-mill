#!/usr/bin/env bash
# ============================================================================
# Drama Mill 裸机远端发布（本地执行）
#
# 用法:
#   REMOTE_HOST=user@host bash deployment/deploy-remote.sh
#   REMOTE_HOST=user@host bash deployment/deploy-remote.sh --backend-only
#   REMOTE_HOST=user@host bash deployment/deploy-remote.sh --frontend-only
#   REMOTE_HOST=user@host bash deployment/deploy-remote.sh --restart
#
# 环境变量:
#   REMOTE_HOST  必填 SSH 目标，不提供作者默认别名
#   REMOTE_DIR   远端应用目录，默认 /opt/drama-mill（仅限安全绝对路径）
#   PUBLIC_URL   可选，部署后 readiness 验证地址
# ============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
REMOTE_HOST="${REMOTE_HOST:-}"
REMOTE_DIR="${REMOTE_DIR:-/opt/drama-mill}"

log() { printf '\033[1;34m[remote-deploy]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[remote-deploy][ERROR]\033[0m %s\n' "$*" >&2; exit 1; }

[ -n "$REMOTE_HOST" ] || fail "必须显式设置 REMOTE_HOST，例如 user@your-server"
[[ "$REMOTE_HOST" =~ ^([A-Za-z0-9_][A-Za-z0-9._-]*@)?[A-Za-z0-9_][A-Za-z0-9_.-]*$ \
  || "$REMOTE_HOST" =~ ^([A-Za-z0-9_][A-Za-z0-9._-]*@)?\[[0-9A-Fa-f:.%]+\]$ ]] \
  || fail "REMOTE_HOST 必须是 user@host、主机名、IP 或括号包裹的 IPv6 地址"
[[ "$REMOTE_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "REMOTE_DIR 必须是不含空格或特殊字符的绝对路径"
[[ "$REMOTE_DIR" != "/" && "$REMOTE_DIR" != *"/../"* && "$REMOTE_DIR" != */.. && "$REMOTE_DIR" != *"/./"* ]] \
  || fail "REMOTE_DIR 不能是根目录或包含路径穿越"
if [ -n "${PUBLIC_URL:-}" ]; then
  [[ "$PUBLIC_URL" == http://* || "$PUBLIC_URL" == https://* ]] || fail "PUBLIC_URL 必须是 HTTP(S) 地址"
  [[ ! "$PUBLIC_URL" =~ [[:space:]] ]] || fail "PUBLIC_URL 不能包含空白字符"
fi

SCOPE=all
DEPLOY_ARGS=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --backend-only) [ "$SCOPE" = all ] || fail "--backend-only 与 --frontend-only 不能同时使用"; SCOPE=backend; DEPLOY_ARGS+=("$1") ;;
    --frontend-only) [ "$SCOPE" = all ] || fail "--backend-only 与 --frontend-only 不能同时使用"; SCOPE=frontend; DEPLOY_ARGS+=("$1") ;;
    --restart|--set-timezone) DEPLOY_ARGS+=("$1") ;;
    --wait-seconds)
      [ "$#" -ge 2 ] || fail "--wait-seconds 缺少秒数"
      [[ "$2" =~ ^[1-9][0-9]*$ ]] || fail "--wait-seconds 必须是正整数"
      DEPLOY_ARGS+=("$1" "$2")
      shift
      ;;
    *) fail "不支持的部署参数: $1" ;;
  esac
  shift
done

ssh -o BatchMode=yes -o ConnectTimeout=10 "$REMOTE_HOST" 'echo ok' >/dev/null 2>&1 \
  || fail "无法免密连接 ${REMOTE_HOST}，请先配置 SSH 公钥"
log "目标: $REMOTE_HOST:$REMOTE_DIR"

# 不同步真实环境、凭据、备份、日志、数据库或运行素材；skills 源码除外。
log "同步代码 ..."
rsync -az -e "ssh -o ConnectTimeout=15" \
  --exclude 'node_modules/' --exclude '.nuxt/' --exclude '.output/' \
  --exclude 'frontend/dist/' --exclude 'backend/dist/' \
  --exclude '.env' --exclude '.env.*' --exclude '*.log' \
  --exclude 'data/static/' --exclude 'data/storage/' --exclude 'data/*.db*' \
  --exclude '/drama/' --exclude 'logs/' --exclude '.git/' --exclude '.qoder/' \
  --exclude 'backups/' --exclude '.cleanroom-tmp/' --exclude '.dbpass.tmp' \
  --exclude '.rescue-historical.sh' --exclude '.DS_Store' --exclude 'docker/' \
  --exclude 'Dockerfile' --exclude 'docker-compose.yml' --exclude '.dockerignore' \
  --exclude '*.pem' --exclude '*.key' --exclude '*.p12' --exclude '*.pfx' \
  --exclude '*.sql' --exclude '*.sql.gz' --exclude '*.dump' --exclude '*.bak*' \
  --include 'backend/workspace/skills/' --include 'backend/workspace/skills/***' \
  --exclude 'backend/workspace/*' \
  --exclude '/donate.png' --exclude '/drama.png' \
  "$ROOT/" "$REMOTE_HOST:$REMOTE_DIR/"

printf -v remote_command 'cd -- %q && bash deployment/deploy.sh' "$REMOTE_DIR"
for arg in "${DEPLOY_ARGS[@]}"; do printf -v remote_command '%s %q' "$remote_command" "$arg"; done
log "云端执行部署 ..."
ssh -o BatchMode=yes -o ServerAliveInterval=30 "$REMOTE_HOST" "$remote_command"

if [ -n "${PUBLIC_URL:-}" ]; then
  PUBLIC_URL="${PUBLIC_URL%/}"
  log "公网验证: $PUBLIC_URL/api/v1/health/ready"
  curl -fsS -m 10 "$PUBLIC_URL/api/v1/health/ready" | grep -q '"status":"ready"' \
    || fail "公网验证失败，请检查安全组、域名解析、证书与后端日志"
  log "公网验证通过"
else
  log "未设置 PUBLIC_URL，跳过公网验证（部署脚本已在本机执行 readiness 检查）"
fi

log "发布完成"
