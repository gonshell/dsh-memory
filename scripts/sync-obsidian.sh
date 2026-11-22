#!/usr/bin/env bash
# 同步 docs/obsidian/*.md 到 Obsidian vault dsh/
set -euo pipefail
: "${OBSIDIAN_KEY:?需要设置 OBSIDIAN_KEY}"
VAULT="${OBSIDIAN_URL:-http://obsidian:27123}"
cd "$(dirname "$0")/.."
for f in docs/obsidian/*.md; do
  name=$(basename "$f")
  enc=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$name")
  code=$(curl -sS --noproxy '*' -m 30 -o /tmp/obs.out -w '%{http_code}' -X PUT \
    -H "Authorization: Bearer $OBSIDIAN_KEY" -H 'Content-Type: text/markdown' \
    --data-binary @"$f" "$VAULT/vault/dsh/$enc")
  echo "$code $name"
done
