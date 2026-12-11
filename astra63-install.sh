#!/bin/bash
# Pazmoonak: replace GPT-6.2 Astra with GPT-6.3 Astra (model id: gpt-6.3-astra), called directly at OpenAI.
# The internal id "astra" and its price in pulaks stay the same (OpenAI lists the same price for both). Only the model behind it changes.
# Before changing anything it asks OpenAI for one tiny answer from gpt-6.3-astra; if that fails, NOTHING is changed.
# Run as root. Safe to run more than once. Never prints any key. Then upload the new app.js and run pz-front.
set -u
APP="${PZ_APP:-/opt/pazmoonak}"
ENVF="${PZ_ENV:-/etc/pazmoonak/env}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
RESTART_W="${PZ_RESTART_W:-systemctl restart pazmoonak-files}"
NEW="gpt-6.3-astra"; OLD="gpt-6.2-astra"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
NODE=$(command -v node || true); [ -n "$NODE" ] || { echo "ERR: node not found"; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "ERR: python3 not found"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
getv() { grep -m1 "^$1=" "$ENVF" 2>/dev/null | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }
BK="/root/astra63-backup-$(date +%Y%m%d-%H%M%S)"

echo "[1/5] checking"
[ -n "$(getv OPENAI_API_KEY)" ] && echo "OK OPENAI_API_KEY is set (value not shown)" || { echo "ERR: OPENAI_API_KEY is not set in $ENVF"; exit 1; }
[ -f "$APP/deno-shim.js" ] || { echo "ERR: $APP/deno-shim.js not found"; exit 1; }
grep -rlI --include='*.js' --include='*.mjs' --include='*.ts' -e "$OLD" -e 'gpt-6\\.2-astra' "$APP" 2>/dev/null | grep -v -e node_modules -e '\.bak' -e '/backup' > "$T/files.txt"
if [ ! -s "$T/files.txt" ]; then
  if grep -rlqI --include='*.js' --include='*.mjs' --include='*.ts' -e "$NEW" "$APP" 2>/dev/null; then echo "Already done: the server already uses $NEW."; echo "Now upload app.js to GitHub and run pz-front (if you have not)."; exit 0; fi
  echo "ERR: no file under $APP mentions $OLD. Nothing was changed."; exit 1
fi
echo "files that name the old model:"; sed 's/^/  /' "$T/files.txt"

echo "[2/5] asking OpenAI for one tiny answer from $NEW (direct; a fraction of a cent)"
cat > "$T/probe.js" <<'PZPROBE_END'
const key = process.env.OPENAI_API_KEY || "";
(async () => {
  try {
    const r = await fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify({ model: "gpt-6.3-astra", instructions: "You write quizzes and answer only with valid json.", input: [{ role: "user", content: "Reply with the single word OK" }], max_output_tokens: 600, store: false }), signal: AbortSignal.timeout(90000) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ }
    let txt = ""; if (j) { if (typeof j.output_text === "string") txt = j.output_text; else for (const it of Array.isArray(j.output) ? j.output : []) for (const c of Array.isArray(it && it.content) ? it.content : []) if (c && typeof c.text === "string") txt += c.text; }
    if (r.status === 200 && txt) { console.log("PROBE OK (answered: " + txt.replace(/\s+/g, " ").slice(0, 20) + ")"); return; }
    const m = j && j.error && j.error.message ? String(j.error.message).split(key).join("***").replace(/\s+/g, " ").slice(0, 140) : "";
    console.log("PROBE FAIL HTTP " + r.status + " " + m + (r.status === 200 ? " (no text; status=" + String(j && j.status) + ")" : ""));
  } catch (e) { console.log("PROBE FAIL NO CONNECTION (" + String((e && e.cause && e.cause.code) || (e && e.name) || e).slice(0, 40) + ")"); }
})();
PZPROBE_END
P=$(OPENAI_API_KEY="$(getv OPENAI_API_KEY)" "$NODE" "$T/probe.js" 2>&1); echo "  $P"
case "$P" in *"PROBE OK"*) ;; *) echo "ERR: $NEW did not answer. Nothing was changed; the site still uses $OLD. Send me the line above (it contains no key)."; exit 1;; esac

echo "[3/5] preparing the changes"
mkdir -p "$T/new"; i=0
while IFS= read -r f; do
  i=$((i+1)); python3 -I - "$f" "$T/new/$i" <<'PY' || exit 1
import sys
s = open(sys.argv[1], encoding="utf-8").read()
n = s.count("gpt-6.2-astra") + s.count("gpt-6\\.2-astra")
s = s.replace("gpt-6.2-astra", "gpt-6.3-astra").replace("gpt-6\\.2-astra", "gpt-6\\.3-astra")
open(sys.argv[2], "w", encoding="utf-8").write(s)
print("  %d change(s): %s" % (n, sys.argv[1]))
PY
  case "$f" in *.js|*.mjs) "$NODE" --check "$T/new/$i" 2>/dev/null || { echo "ERR: syntax check failed for $f; nothing was changed"; exit 1; };; esac
done < "$T/files.txt"
[ $? -eq 0 ] || { echo "ERR: nothing was changed"; exit 1; }

echo "[4/5] installing (backup: $BK)"
mkdir -p "$BK"; i=0
while IFS= read -r f; do
  i=$((i+1)); mkdir -p "$BK$(dirname "$f")"; cp -p "$f" "$BK$f"
  cp "$T/new/$i" "$f.new"; chmod --reference="$f" "$f.new" 2>/dev/null; chown --reference="$f" "$f.new" 2>/dev/null; mv -f "$f.new" "$f"
done < "$T/files.txt"
$RESTART
if systemctl cat pazmoonak-files >/dev/null 2>&1; then $RESTART_W; fi
sleep 3
curl -fsS "$API/healthz" >/dev/null 2>&1 && echo "OK site service is up" || echo "ERR: service did not come up. Old files are in $BK (undo line below)"
if systemctl cat pazmoonak-files >/dev/null 2>&1; then systemctl is-active --quiet pazmoonak-files && echo "OK worker is running" || echo "ERR: worker is not running: journalctl -u pazmoonak-files -n 30"; fi

echo "[5/5] real test through the patched site code"
cat > "$T/e2e.js" <<'PZE2E_END'
require(process.argv[2]);
(async () => {
  try {
    const r = await fetch("https://api.perplexity.ai/v1/agent", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer unused" },
      body: JSON.stringify({ model: "openai/gpt-6.3-astra", instructions: "You write quizzes and answer only with valid json.", input: [{ role: "user", content: "Reply with the single word OK" }], max_output_tokens: 600 }), signal: AbortSignal.timeout(90000) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ }
    let txt = ""; if (j) { if (typeof j.output_text === "string") txt = j.output_text; else for (const it of Array.isArray(j.output) ? j.output : []) for (const c of Array.isArray(it && it.content) ? it.content : []) if (c && typeof c.text === "string") txt += c.text; }
    console.log(r.status === 200 && txt ? "  E2E OK (answered: " + txt.replace(/\s+/g, " ").slice(0, 20) + ")" : "  E2E FAIL HTTP " + r.status);
  } catch (e) { console.log("  E2E FAIL (" + String((e && e.cause && e.cause.code) || (e && e.name) || e).slice(0, 40) + ")"); }
  process.exit(0);
})();
PZE2E_END
R=$(OPENAI_API_KEY="$(getv OPENAI_API_KEY)" "$NODE" "$T/e2e.js" "$APP/deno-shim.js" 2>&1); echo "$R"
case "$R" in *"E2E OK"*) echo "DONE: Astra 6.3 answers through the site. Now upload the new app.js (and index.html) to GitHub, wait for the green check, then run pz-front.";;
  *) echo "DONE with a problem: installed, but the test through the site failed. Send me the lines above (no key in them). Undo line below.";; esac
echo "Undo if ever needed:  (cd $BK && find . -type f | while read -r x; do cp -p \"\$x\" \"/\${x#./}\"; done) && $RESTART && $RESTART_W"
