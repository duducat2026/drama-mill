#!/usr/bin/env bash
# Drama Mill 数据库与文件备份入口
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/backend"
[ -d node_modules ] || { echo "[backup][ERROR] 请先在 backend 目录执行 npm ci" >&2; exit 1; }
exec node --import tsx scripts/backup.ts "$@"
