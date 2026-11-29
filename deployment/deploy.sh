#!/usr/bin/env bash
# ============================================================================
# Drama Mill 裸机部署（macOS / Linux，PM2）
#
# 用法:
#   bash deployment/deploy.sh
#   bash deployment/deploy.sh --backend-only
#   bash deployment/deploy.sh --frontend-only
#   bash deployment/deploy.sh --build-only
#   bash deployment/deploy.sh --restart
#   bash deployment/deploy.sh --set-timezone
#   bash deployment/deploy.sh --wait-seconds 300
#
# 前置条件: Node.js >=22.13 / npm >=10 / PM2 / MySQL 8.4 / backend/.env
# DEPLOY_WAIT_SECONDS 可配置就绪等待时间，默认 180 秒。
# ============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SCOPE=all
BUILD_ONLY=false
RESTART_ONLY=false
SET_TIMEZONE=false
WAIT_SECONDS="${DEPLOY_WAIT_SECONDS:-180}"

usage() { sed -n '2,16p' "$0"; }
fail() { printf '\033[1;31m[deploy][ERROR]\033[0m %s\n' "$*" >&2; exit 1; }
log() { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }

while [ "$#" -gt 0 ]; do
  case "$1" in
    --backend-only) [ "$SCOPE" = all ] || fail "--backend-only 与 --frontend-only 不能同时使用"; SCOPE=backend ;;
    --frontend-only) [ "$SCOPE" = all ] || fail "--backend-only 与 --frontend-only 不能同时使用"; SCOPE=frontend ;;
    --build-only) BUILD_ONLY=true ;;
    --restart) RESTART_ONLY=true ;;
    --set-timezone) SET_TIMEZONE=true ;;
    --wait-seconds)
      [ "$#" -ge 2 ] || fail "--wait-seconds 缺少秒数"
      WAIT_SECONDS="$2"
      shift
      ;;
    -h|--help) usage; exit 0 ;;
    *) fail "未知参数: $1（可用: --backend-only --frontend-only --build-only --restart --set-timezone --wait-seconds）" ;;
  esac
  shift
done

[[ "$WAIT_SECONDS" =~ ^[1-9][0-9]*$ ]] || fail "等待时间必须是正整数秒"
if $BUILD_ONLY; then
  [ "$SCOPE" = all ] || fail "--build-only 不能与 --backend-only 或 --frontend-only 同时使用"
  SCOPE=frontend
fi
if $BUILD_ONLY && $RESTART_ONLY; then fail "--build-only 与 --restart 不能同时使用"; fi

command -v node >/dev/null 2>&1 || fail "未找到 node，请安装 Node.js 22.13+"
command -v npm >/dev/null 2>&1 || fail "未找到 npm，请安装 npm 10+"
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)' \
  || fail "Node.js 版本过低: $(node -v)，需要 >=22.13.0"
node -e 'const [a]=process.versions.npm.split(".").map(Number); process.exit(a>=10?0:1)' \
  || fail "npm 版本过低: $(npm -v)，需要 >=10"
log "Node $(node -v) / npm $(npm -v) | scope=$SCOPE"

if ! $BUILD_ONLY; then
  command -v pm2 >/dev/null 2>&1 || fail "未找到 pm2，请执行: npm i -g pm2"
  command -v curl >/dev/null 2>&1 || fail "未找到 curl，无法执行 readiness 健康检查"
  [ -f backend/.env ] || fail "缺少 backend/.env，请参照 backend/.env.example 创建"
fi

# npm ci 失败必须停止，不能回退 npm install 静默改写 lockfile。
npm_install() {
  local lock_hash_file="node_modules/.deploy-lock-hash" current previous
  current=$(node -e 'const fs=require("fs"),c=require("crypto"); process.stdout.write(c.createHash("sha256").update(fs.readFileSync("package-lock.json")).digest("hex"))')
  previous=$(cat "$lock_hash_file" 2>/dev/null || printf none)
  if [ "$current" = "$previous" ] && [ -d node_modules ]; then
    log "依赖未变化（lock 哈希一致），跳过 npm ci"
    return 0
  fi
  if ! npm ci; then
    fail "npm ci 失败。请修复依赖锁文件或平台二进制下载问题后重试；不会自动执行 npm install"
  fi
  mkdir -p node_modules
  printf '%s\n' "$current" > "$lock_hash_file"
}

if ! $RESTART_ONLY; then
  if [ "$SCOPE" = all ] || [ "$SCOPE" = backend ]; then
    log "安装后端依赖 (backend/) ..."
    (cd backend && npm_install)
  fi

  if [ "$SCOPE" = all ] || [ "$SCOPE" = frontend ]; then
    log "安装前端依赖并构建 (frontend/) ..."
    export NUXT_TELEMETRY_DISABLED=1 CI=1
    (cd frontend && npm_install && npm run generate)
    log "同步前端产物: frontend/.output/public -> frontend/dist"
    rm -rf frontend/dist
    mkdir -p frontend/dist
    cp -R frontend/.output/public/. frontend/dist/
    [ -f frontend/dist/index.html ] || fail "前端构建产物异常: 缺少 frontend/dist/index.html"
  fi
fi

$BUILD_ONLY && { log "构建完成（--build-only），跳过启动"; exit 0; }

mkdir -p logs data/static backend/workspace

log "检查 MySQL 连通性 ..."
(cd backend && node --import tsx scripts/check-database.ts) \
  || fail "MySQL 连接失败，请确认数据库已启动且 backend/.env 配置正确"

if $SET_TIMEZONE; then
  command -v timedatectl >/dev/null 2>&1 || fail "--set-timezone 仅支持带 timedatectl 的 Linux；PM2 已通过 TZ=Asia/Shanghai 兜底"
  timedatectl set-timezone Asia/Shanghai || fail "系统时区修改失败，请使用有权限的账号执行"
  log "系统时区已切换为 Asia/Shanghai"
else
  CURRENT_TZ=$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || printf unknown)
  log "未修改系统时区（当前: ${CURRENT_TZ}）；PM2 进程使用 TZ=Asia/Shanghai"
fi

PORT=$(cd backend && node -e 'require("dotenv/config"); console.log(process.env.PORT || 5679)')
[[ "$PORT" =~ ^[0-9]+$ ]] || fail "PORT 必须是数字: $PORT"
(( PORT >= 1 && PORT <= 65535 )) || fail "PORT 必须在 1–65535 之间: $PORT"

if pm2 describe drama-mill >/dev/null 2>&1; then
  log "重启已有进程 ..."
  pm2 restart ecosystem.config.cjs --update-env
else
  log "启动进程 ..."
  pm2 start ecosystem.config.cjs
fi

log "等待服务就绪 (http://127.0.0.1:$PORT/api/v1/health/ready) ..."
for ((elapsed=0; elapsed<WAIT_SECONDS; elapsed++)); do
  if curl -fsS -m 3 "http://127.0.0.1:$PORT/api/v1/health/ready" 2>/dev/null | grep -q '"status":"ready"'; then
    pm2 save >/dev/null 2>&1 || true
    log "部署成功，访问地址: http://127.0.0.1:$PORT"
    exit 0
  fi
  sleep 1
done

fail "服务 ${WAIT_SECONDS}s 内未就绪，请查看: pm2 logs drama-mill 或 logs/app-error.log"
