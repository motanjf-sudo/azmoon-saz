#!/bin/bash
# Pazmoonak: fix for the AI essay mode - the time estimate in node-api.js did not know "essay" questions
# (error: "Cannot read properties of undefined (reading '1')" at estimateMinutes).
# Run as root:   bash essay-ai-fix.sh        Safe to run more than once. Changes only fn/node-api.js (2 small places).
set -u
APP="${PZ_APP:-/opt/pazmoonak}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
F="$APP/fn/node-api.js"
[ -f "$F" ] || { echo "ERR: $F not found"; exit 1; }
NODE=$(command -v node || true); [ -n "$NODE" ] || { echo "ERR: node not found"; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "ERR: python3 is not installed"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
BK="/root/essay-ai-fix-backup-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$BK"; cp -p "$F" "$BK/node-api.js"
python3 -I - "$F" "$T/new.js" <<'PZPY_END'
import sys
src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding="utf-8").read()
if "essay: [240, 360, 480]" in s:
    print("already fixed"); open(dst, "w").close(); sys.exit(0)
pairs = [
    ("const per = { tf: [20, 30, 40], mcq: [40, 60, 90] };", "const per = { tf: [20, 30, 40], mcq: [40, 60, 90], essay: [240, 360, 480] };   /* ESSAYAI */"),
    ("sec += per[q.type][li] +", "sec += (per[q.type] || per.mcq)[li] +"),
]
for a, b in pairs:
    if s.count(a) != 1:
        print("ANCHOR NOT FOUND (%d): %s" % (s.count(a), a)); 
        for i, ln in enumerate(s.splitlines(), 1):
            if "per[" in ln or "const per" in ln: print("    %d: %s" % (i, ln.strip()[:200]))
        sys.exit(3)
    s = s.replace(a, b)
open(dst, "w", encoding="utf-8").write(s); print("prepared")
PZPY_END
[ $? -eq 0 ] || { echo "ERR: the code on the server is different from what this fix expects; nothing was changed. Send me the lines above."; exit 1; }
if [ -s "$T/new.js" ]; then
  cp "$T/new.js" "$T/na.mjs"; "$NODE" --check "$T/na.mjs" || { echo "ERR: syntax check failed; nothing was changed"; exit 1; }
  chmod --reference="$F" "$T/new.js" 2>/dev/null; chown --reference="$F" "$T/new.js" 2>/dev/null; cp -p "$T/new.js" "$F"; echo "replaced node-api.js"
  $RESTART; sleep 3
  if curl -fsS "$API/healthz" >/dev/null 2>&1; then echo "OK service is up"; else
    echo "ERR: service did not come up; putting the old file back"; cp -p "$BK/node-api.js" "$F"; $RESTART; exit 1
  fi
fi
echo "backup: $BK"
echo "DONE - try making an essay quiz with AI again."
