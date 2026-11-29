#!/usr/bin/env bash
# 一键重置并生成测试数据集
set -euo pipefail
export PATH="$HOME/.local/share/dsh-ssh-workspaces/node-v24.12.0-linux-x64/bin:$PATH"
LEVEL="${1:-feature}"
case "$LEVEL" in
  feature) DB=/tmp/dsh-test-feature/memory.db; SCRIPT=seed-feature.mjs ;;
  scenario) DB=/tmp/dsh-test-scenario/memory.db; SCRIPT=seed-scenario.mjs ;;
  *) echo "用法: $0 feature|scenario"; exit 1 ;;
esac
DSH_MEMORY_DB="$DB" node "$(dirname "$0")/$SCRIPT"
echo "DB=$DB"
