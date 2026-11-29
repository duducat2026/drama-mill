#!/usr/bin/env bash
# Drama Mill 数据库与文件恢复入口；必须显式确认覆盖。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/backend"
[ -d node_modules ] || { echo "[restore][ERROR] 请先在 backend 目录执行 npm ci" >&2; exit 1; }
exec node --import tsx scripts/restore.ts "$@"
