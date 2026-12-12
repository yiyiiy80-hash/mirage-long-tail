#!/usr/bin/env bash
# Capture submission screenshots from a running MIRAGE instance.
# Usage: BASE=http://localhost:8788 TOKEN=<addr> POOL=<addr> bash tools/shoot.sh
set -euo pipefail
BASE="${BASE:-http://localhost:8788}"
OUT="${OUT:-screenshots}"
mkdir -p "$OUT"
shot () { # name url width height
  "${CHROME:-chrome}" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
    --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$3,$4" --virtual-time-budget=9000 \
    --screenshot="$OUT/$1" "$2" >/dev/null 2>&1
  echo "shot $OUT/$1"
}
shot 01-radar.png        "$BASE/#/" 1440 1100
shot 02-token-report.png "$BASE/#/token/${TOKEN:?set TOKEN}?pool=${POOL:?set POOL}" 1440 1100
shot 03-methodology.png  "$BASE/#/methodology" 1440 1100
shot 04-radar-mobile.png "$BASE/#/" 390 844
