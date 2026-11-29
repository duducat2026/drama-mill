#!/usr/bin/env bash
# Drama Mill 管理员口令重置入口；口令默认随机生成或从文件读取。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/backend"
[ -d node_modules ] || { echo "[reset-admin-password][ERROR] 请先在 backend 目录执行 npm ci" >&2; exit 1; }
exec node --import tsx scripts/reset-admin-password.ts "$@"
