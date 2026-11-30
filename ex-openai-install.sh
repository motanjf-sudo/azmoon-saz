#!/bin/bash
# Pazmoonak: open four OpenAI models for quizzes, called directly (no relay):
#   luna  = gpt-6-luna      1 pulak per question (unchanged)
#   terra = gpt-6.1-terra   2 pulaks per question (new model)
#   sol   = gpt-6.2-sol     3 pulaks per question (was 2)
#   astra = gpt-6.2-astra   6 pulaks per question (unchanged)
# File mode costs double for the new/changed models (terra 4, sol 6); luna and astra keep their file-mode price.
# Changes: table ex_models, fn/node-api.js and files-worker.js (model lists), deno-shim.js (sends these models straight to OpenAI).
# Run as root. Safe to run more than once. Never prints any key. Then upload the new app.js and run pz-front.
set -u
APP="${PZ_APP:-/opt/pazmoonak}"
ENVF="${PZ_ENV:-/etc/pazmoonak/env}"
DB="${PZ_DB:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
RESTART_W="${PZ_RESTART_W:-systemctl restart pazmoonak-files}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
for f in "$APP/fn/node-api.js" "$APP/files-worker.js" "$APP/deno-shim.js"; do [ -f "$f" ] || { echo "ERR: $f not found"; exit 1; }; done
NODE=$(command -v node || true); [ -n "$NODE" ] || { echo "ERR: node not found"; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "ERR: python3 not found"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
getv() { grep -m1 "^$1=" "$ENVF" 2>/dev/null | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }
BK="/root/openai-models-backup-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$BK"

echo "[1/7] checking"
[ -n "$(getv OPENAI_API_KEY)" ] && echo "OK OPENAI_API_KEY is set (value not shown)" || { echo "ERR: OPENAI_API_KEY is not set in $ENVF"; exit 1; }
[ -n "$(getv PERPLEXITY_API_KEY)" ] && echo "OK PERPLEXITY_API_KEY is set (the quiz code still checks for it; value not shown)" || echo "WARN: PERPLEXITY_API_KEY is empty; the quiz code needs any non-empty value there for these models"
echo "select 1 from ex_models where id='sol'" | eval "$PZ_PSQLCMD" | grep -q 1 || { echo "ERR: table ex_models (row sol) not found"; exit 1; }
echo "OK database"
if systemctl cat pazmoonak-files >/dev/null 2>&1; then
  systemctl show pazmoonak-files -p EnvironmentFiles 2>/dev/null | grep -q "$ENVF" && echo "OK file worker reads the same settings file" || echo "WARN: the file worker may not read $ENVF (check: systemctl show pazmoonak-files -p EnvironmentFiles)"
fi

echo "[2/7] checking that OpenAI knows the four models for your key (direct)"
cat > "$T/ids.js" <<'PZIDS_END'
const https = require("node:https");
const ids = ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"];
const key = process.env.OPENAI_API_KEY || "";
const get = (id) => new Promise((resolve, reject) => {
  const req = https.request({ method: "GET", hostname: "api.openai.com", path: "/v1/models/" + id, headers: { authorization: "Bearer " + key } }, (res) => {
    const p = []; res.on("data", (c) => p.push(c)); res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(p).toString("utf8") })); res.on("error", reject);
  });
  const t = setTimeout(() => req.destroy(new Error("timeout")), 25000);
  req.on("error", (e) => { clearTimeout(t); reject(e); }); req.on("close", () => clearTimeout(t)); req.end();
});
(async () => {
  let ok = 0;
  for (const id of ids) {
    let line;
    try {
      const r = await get(id);
      if (r.status === 200) { line = "OK"; ok++; }
      else { let m = ""; try { m = String(JSON.parse(r.text).error.message || "").split(key).join("***").replace(/\s+/g, " ").slice(0, 100); } catch (e) { m = /^\s*</.test(r.text) ? "html page" : ""; } line = "HTTP " + r.status + " " + m; }
    } catch (e) { line = "NO CONNECTION (" + String((e && e.code) || (e && e.message) || e).slice(0, 40) + ")"; }
    console.log("  " + id + ": " + line);
  }
  console.log("  FOUND " + ok + "/4");
})();
PZIDS_END
OPENAI_API_KEY="$(getv OPENAI_API_KEY)" "$NODE" "$T/ids.js" 2>&1 | tee "$T/ids.out"
grep -q "FOUND 4/4" "$T/ids.out" || echo "WARN: not all four models were found. The install continues; models that are missing will show an error when used."

echo "[3/7] preparing the code changes"
cp "$APP/fn/node-api.js" "$T/node-api.js"; cp "$APP/files-worker.js" "$T/files-worker.js"; cp "$APP/deno-shim.js" "$T/deno-shim.js"
python3 -I - "$T/node-api.js" "$T/files-worker.js" "$T/deno-shim.js" <<'PY'
import sys
A = 'fable: "anthropic/claude-fable-5-2"'
for p in sys.argv[1:3]:
    s = open(p, encoding="utf-8").read()
    if "gpt-6.1-terra" in s:
        print("already has terra:", p.split("/")[-1]); continue
    if s.count(A) != 1:
        print("ERR: model list not found in", p.split("/")[-1], "(%d)" % s.count(A)); sys.exit(2)
    open(p, "w", encoding="utf-8").write(s.replace(A, A + ', terra: "openai/gpt-6.1-terra"'))
    print("patched:", p.split("/")[-1])
p = sys.argv[3]
s = open(p, encoding="utf-8").read()
if "EXOAI" in s:
    print("already patched: deno-shim.js")
else:
    a = "    const u = new URL(url);\n"
    if s.count(a) != 1:
        print("ERR: anchor not found in deno-shim.js (%d)" % s.count(a)); sys.exit(3)
    b = """    /* EXOAI: four OpenAI models for quizzes go straight to OpenAI (Responses API); never through a relay */
    if (u.hostname === 'api.perplexity.ai' && /\\/v1\\/agent\\/?$/.test(u.pathname) && init && typeof init.body === 'string' && (process.env.OPENAI_API_KEY || '').trim()) {
      let ob = null;
      try { ob = JSON.parse(init.body); } catch (e) { ob = null; }
      if (ob && !ob.stream && typeof ob.model === 'string' && /^openai\\/(gpt-6-luna|gpt-6\\.1-terra|gpt-6\\.2-sol|gpt-6\\.2-astra)$/.test(ob.model)) {
        ob.model = ob.model.slice(7);
        const hh = { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY.trim() };
        return realFetch('https://api.openai.com/v1/responses', Object.assign({}, init, { headers: hh, body: JSON.stringify(ob) }));
      }
    }
"""
    open(p, "w", encoding="utf-8").write(s.replace(a, a + b))
    print("patched: deno-shim.js")
PY
[ $? -eq 0 ] || { echo "ERR: the code is not what I expected; nothing was changed"; exit 1; }
"$NODE" --check "$T/node-api.js" && "$NODE" --check "$T/files-worker.js" && "$NODE" --check "$T/deno-shim.js" || { echo "ERR: syntax check failed; nothing was changed"; exit 1; }
echo "OK"

echo "[4/7] installing (backup: $BK)"
cp -p "$APP/fn/node-api.js" "$BK/node-api.js"; cp -p "$APP/files-worker.js" "$BK/files-worker.js"; cp -p "$APP/deno-shim.js" "$BK/deno-shim.js"
echo "select id, price, price_files, on_topic, on_files, sort from ex_models where id in ('luna','terra','sol','astra') order by sort" | eval "$PZ_PSQLCMD" > "$BK/rows-before.txt"
cat > "$T/m.sql" <<'SQL'
begin;
insert into ex_models(id, price, price_files, on_topic, on_files, sort) values ('terra', 2, 4, true, true, 25)
  on conflict (id) do update set price = 2, price_files = 4, on_topic = true, on_files = true;
update ex_models set price = 3, price_files = 6 where id = 'sol';
update ex_models set on_topic = true, on_files = true where id in ('luna', 'terra', 'sol', 'astra');
commit;
SQL
eval "$PZ_PSQLCMD" < "$T/m.sql" >/dev/null || { echo "ERR: database update failed; nothing changed"; exit 1; }
for f in node-api.js files-worker.js deno-shim.js; do
  dst="$APP/$f"; [ "$f" = node-api.js ] && dst="$APP/fn/node-api.js"
  cp "$T/$f" "$dst.new"; chmod --reference="$dst" "$dst.new" 2>/dev/null; chown --reference="$dst" "$dst.new" 2>/dev/null; mv -f "$dst.new" "$dst"
done
echo "OK"

echo "[5/7] restarting"
$RESTART
if systemctl cat pazmoonak-files >/dev/null 2>&1; then $RESTART_W; fi
sleep 3
curl -fsS "$API/healthz" >/dev/null 2>&1 && echo "OK site service is up" || { echo "ERR: service did not come up. Old files are in $BK (undo line at the end)"; }
if systemctl cat pazmoonak-files >/dev/null 2>&1; then systemctl is-active --quiet pazmoonak-files && echo "OK worker is running" || echo "ERR: worker is not running: journalctl -u pazmoonak-files -n 30"; fi

echo "[6/7] real test through the patched code (tiny request per model, a few cents at most)"
cat > "$T/e2e.js" <<'PZE2E_END'
require(process.argv[2]);
const ids = ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"];
const key = process.env.OPENAI_API_KEY || "";
(async () => {
  let ok = 0;
  for (const id of ids) {
    let line;
    try {
      const r = await fetch("https://api.perplexity.ai/v1/agent", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer unused" },
        body: JSON.stringify({ model: "openai/" + id, instructions: "You write quizzes and answer only with valid json.", input: [{ role: "user", content: "Reply with the single word OK" }], max_output_tokens: 600 }),
        signal: AbortSignal.timeout(90000) });
      const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* not json */ }
      let txt = ""; if (j) { if (typeof j.output_text === "string") txt = j.output_text; else for (const it of Array.isArray(j.output) ? j.output : []) for (const c of Array.isArray(it && it.content) ? it.content : []) if (c && typeof c.text === "string") txt += c.text; }
      if (r.status === 200 && txt) { line = "OK (answered: " + txt.replace(/\s+/g, " ").slice(0, 20) + ")"; ok++; }
      else if (r.status === 200) line = "HTTP 200 but no text (status=" + String(j && j.status) + ")";
      else { const m = j && j.error && j.error.message ? String(j.error.message).split(key).join("***").replace(/\s+/g, " ").slice(0, 110) : (/^\s*</.test(t) ? "html page" : ""); line = "HTTP " + r.status + " " + m; }
    } catch (e) { line = "NO CONNECTION (" + String((e && e.cause && e.cause.code) || (e && e.name) || e).slice(0, 40) + ")"; }
    console.log("  " + id + ": " + line);
  }
  console.log("  RESULT " + ok + "/4");
  process.exit(0);
})();
PZE2E_END
R=$(OPENAI_API_KEY="$(getv OPENAI_API_KEY)" "$NODE" "$T/e2e.js" "$APP/deno-shim.js" 2>&1)
echo "$R"

echo "[7/7] prices now in the database"
echo "select format('  %s: topic=%s pulak, files=%s pulak, on_topic=%s, on_files=%s', id, price, price_files, on_topic, on_files) from ex_models where id in ('luna','terra','sol','astra') order by price" | eval "$PZ_PSQLCMD"
case "$R" in *"RESULT 4/4"*) echo "DONE: all four models answer. Now upload the new app.js to GitHub and run pz-front.";;
  *) echo "DONE with a problem: installed, but not every model answered (see the lines above). Send me those lines (they contain no key). The site will only open once you upload app.js, so nothing is exposed yet.";; esac
echo "Undo if ever needed:  cp $BK/node-api.js $APP/fn/node-api.js && cp $BK/files-worker.js $APP/files-worker.js && cp $BK/deno-shim.js $APP/deno-shim.js && $RESTART && $RESTART_W"
echo "(database rows before: $BK/rows-before.txt)"
