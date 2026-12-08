#!/bin/bash
# Pazmoonak: add the direct OpenAI provider to the tutor function (for the model picker).
#   Adds provider "openai" (https://api.openai.com/v1/responses, direct connection, store:false)
#   with models: gpt-6.2-astra, gpt-6.2-sol, gpt-6-luna, gpt-6.1-terra.
#   The key is read from the environment variable OPENAI_API_KEY of the tutor function (set it yourself; never paste it anywhere).
# Run as root:  bash tutor-openai.sh [path/to/tutor/index.ts-or-js]      Safe to run more than once. Makes a .bak copy first.
set -u
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
F="${1:-}"
if [ -z "$F" ]; then
  C=$(grep -rl --include='*.js' --include='*.ts' --include='*.mjs' 'PPLX_MODELS' /opt/pazmoonak 2>/dev/null | grep -v '\.bak' | grep -v node_modules | head -5)
  N=$(echo "$C" | grep -c .)
  [ "$N" = "1" ] || { echo "ERR: could not pick the tutor file automatically. Candidates:"; echo "$C"; echo "Run again with the path as argument."; exit 1; }
  F="$C"
fi
[ -f "$F" ] || { echo "ERR: file not found: $F"; exit 1; }
if grep -q 'OAI_MODELS' "$F"; then echo "Already patched: $F"; exit 0; fi
cp -p "$F" "$F.bak-openai" || exit 1
python3 - "$F" <<'PY'
import sys
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
def rep(a,b,n=1):
    global s
    c=s.count(a)
    if c!=n: print("ERR: anchor mismatch (%d != %d): %s"%(c,n,a[:70])); sys.exit(2)
    s=s.replace(a,b)
rep('const PPLX_MODELS = [','const OAI_MODELS = ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6-luna", "gpt-6.1-terra"];\nconst PPLX_MODELS = [')
rep('const provider = ["deepseek", "perplexity"].includes(b?.provider) ? b.provider : "gemini";','const isOA = b?.provider === "openai";\n  const provider = isOA ? "perplexity" : ["deepseek", "perplexity"].includes(b?.provider) ? b.provider : "gemini";')
rep('Deno.env.get(provider === "gemini" ? "GEMINI_API_KEY"','Deno.env.get(isOA ? "OPENAI_API_KEY" : provider === "gemini" ? "GEMINI_API_KEY"')
rep('PPLX_MODELS.includes(b?.model) ? b.model : PPLX_MODELS[0]','(isOA ? OAI_MODELS : PPLX_MODELS).includes(b?.model) ? b.model : (isOA ? OAI_MODELS : PPLX_MODELS)[0]',2)
rep('"https://api.perplexity.ai/v1/agent"','(isOA ? "https://api.openai.com/v1/responses" : "https://api.perplexity.ai/v1/agent")',2)
rep('max_output_tokens: 1e4,','max_output_tokens: 1e4, ...isOA ? { store: false } : {},',2)
open(p,'w',encoding='utf-8').write(s); print("patched")
PY
RC=$?
[ "$RC" = "0" ] || { echo "ERR: patch failed, original kept"; cp -p "$F.bak-openai" "$F"; exit 1; }
echo "OK: $F  (backup: $F.bak-openai)"
echo "Next: set OPENAI_API_KEY for the tutor function yourself, then restart the functions service."
systemctl list-units --type=service --no-legend 2>/dev/null | grep -i -E 'pz|pazmoonak|functions|edge|deno' | awk '{print "  service candidate: "$1}' | head -8
