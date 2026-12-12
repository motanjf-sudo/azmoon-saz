#!/bin/bash
# Pazmoonak SEO step 2 (nginx only):
#   1) www.pazmoonak.com  -> 301 -> https://pazmoonak.com  (one copy of the site for Google)
#   2) app pages (/q/, /create, /public, ...) get the header  X-Robots-Tag: noindex
#   3) browser caching: versioned app.js/config.js (?v=...) 1 year; fonts and images 30 days; HTML stays no-cache
# Run as root:  bash seo2-install.sh        Safe to run more than once.
# Backs up every file it changes, tests with "nginx -t", and restores the backup if the test or the live check fails.
set -u
NG="${PZ_NGINX:-/etc/nginx/sites-available/pazmoonak-front}"
ENABLED_DIR="${PZ_NGINX_ENABLED:-/etc/nginx/sites-enabled}"
MAPF="${PZ_NGINX_MAP:-/etc/nginx/conf.d/pz-seo2-maps.conf}"
NGINX_T="${PZ_NGINX_T:-nginx -t}"
RELOAD="${PZ_RELOAD:-systemctl reload nginx}"
HOST="${PZ_HOST:-pazmoonak.com}"
BKDIR="${PZ_BKDIR:-/root}"
MARK="# pz-seo2"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
[ -n "${PZ_TEST:-}" ] || [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }

echo "[1/5] checking"
[ -f "$NG" ] || { echo "ERR: nginx site file not found: $NG"; exit 1; }
$NGINX_T >/dev/null 2>&1 || { echo "ERR: nginx config already has an error; nothing was changed"; $NGINX_T; exit 1; }
grep -qE 'location ~ \^/\([a-z|]*create\|' "$NG" || { echo "ERR: the app-pages block (from seo-install.sh) was not found in $NG. Nothing was changed."; exit 1; }
# files to change: the front config + any other enabled site that mentions www.$HOST
FILES="$NG"
if [ -d "$ENABLED_DIR" ]; then
  for f in "$ENABLED_DIR"/*; do
    [ -f "$f" ] || continue
    r=$(readlink -f "$f")
    [ "$r" = "$(readlink -f "$NG")" ] && continue
    grep -q "www\.$HOST" "$r" && FILES="$FILES $r"
  done
fi
echo "OK (files: $FILES)"

STAMP=$(date +%Y%m%d-%H%M%S)
BKLIST=""
for f in $FILES; do b="$BKDIR/$(basename "$f").seo2-bak-$STAMP"; cp -p "$f" "$b"; BKLIST="$BKLIST $f=$b"; done
MAPNEW=0; [ -f "$MAPF" ] || MAPNEW=1
restore() {
  for p in $BKLIST; do cp -p "${p#*=}" "${p%%=*}"; done
  [ "$MAPNEW" = "1" ] && rm -f "$MAPF"
  $NGINX_T >/dev/null 2>&1 && $RELOAD >/dev/null 2>&1
}

echo "[2/5] www -> $HOST (301)"
for f in $FILES; do
  if grep -qF "$MARK www" "$f"; then echo "  already done: $f"; continue; fi
  # put the redirect as the first line of every server { } block in this file
  awk -v H="$HOST" -v M="$MARK www" '
    BEGIN { d = 0 }
    {
      line = $0; code = line; sub(/#.*/, "", code)
      if (d == 0 && code ~ /^[ \t]*server[ \t]*\{/) {
        print line
        print "    if ($host = www." H ") { return 301 https://" H "$request_uri; }  " M
        o = gsub(/\{/, "{", code); c = gsub(/\}/, "}", code); d += o - c
        next
      }
      o = gsub(/\{/, "{", code); c = gsub(/\}/, "}", code); d += o - c
      print line
    }' "$f" > "$T/x" && cat "$T/x" > "$f"
  echo "  ok: $f"
done

# app routes that must open the app when loaded directly (they gave 404 before): add them to the app-pages list
for r in support terms gen; do
  if grep -qE "location ~ \\^/\\(([a-z]+\\|)*${r}[|)]" "$NG"; then :; else
    sed -i -E "s#(location ~ \\^/\\()([a-z]+\\|)#\\1${r}|\\2#" "$NG" && echo "  app route added: /$r"
  fi
done

# the values below are chosen by the ORIGINAL address ($request_uri), because app pages are served from
# /index.html through an internal redirect (try_files), so the final nginx block is "location /"
if [ ! -f "$MAPF" ] || ! grep -qF "pz-seo2 maps" "$MAPF"; then
  cat > "$MAPF" <<'EOF'
# pz-seo2 maps (used by the pazmoonak front site)
map $request_uri $pz_robots {
    default "";
    ~^/(create|q|m|edit|g|groups|signup|tutor|tokens|wallet|admin|account|public|support|terms)(/|\?|$) "noindex, nofollow";
}
map $request_uri $pz_cache {
    default                                            "no-cache";
    ~^/(app|config|katex-bundle)\.js\?v=[0-9a-f]+$     "public, max-age=31536000, immutable";
    ~^/[^?]*\.woff2(\?.*)?$                            "public, max-age=2592000";
    ~^/(logo/)?[^/?]*\.(png|ico|svg|webp|jpg)(\?.*)?$  "public, max-age=2592000";
}
EOF
fi

echo "[3/5] X-Robots-Tag: noindex for app pages"
if grep -qF "$MARK robots" "$NG"; then echo "  already done"
else
  # nginx: a block that has its own add_header does not inherit the others, so the header is added once
  # in every block of the site that has add_header lines (right after its first one). An empty value sends nothing.
  awk -v M="$MARK robots" '
    BEGIN { d = 0; n = 0 }
    {
      line = $0; code = line; sub(/#.*/, "", code)
      print line
      if (code ~ /^[ \t]*add_header[ \t]/ && code !~ /location/ && !done[d]) {
        ind = line; sub(/[^ \t].*/, "", ind)
        print ind "add_header X-Robots-Tag $pz_robots always;  " M
        done[d] = 1; n++
      }
      o = gsub(/\{/, "{", code); c = gsub(/\}/, "}", code)
      for (i = 0; i < o; i++) { d++; done[d] = 0 }
      d -= c
    }
    END { print n > "/dev/stderr" }' "$NG" > "$T/x" 2> "$T/n"
  if [ "$(cat "$T/n")" -ge 1 ] 2>/dev/null; then cat "$T/x" > "$NG"; echo "  ok ($(cat "$T/n") place(s))"
  else echo "  skipped: no add_header lines found in $NG (send me this output)"; fi
fi

echo "[4/5] browser caching"
if grep -qF "$MARK cache" "$NG"; then echo "  already done"
else
  # replace the fixed  add_header Cache-Control "no-cache"  lines with the value from the map
  n=$(grep -cE '^[ \t]*add_header[ \t]+Cache-Control[ \t]+"?no-cache"?[ \t]*(always)?[ \t]*;' "$NG")
  if [ "$n" -ge 1 ]; then
    awk -v M="$MARK cache" '
      /^[ \t]*add_header[ \t]+Cache-Control[ \t]+"?no-cache"?[ \t]*(always)?[ \t]*;/ { sub(/add_header.*/, "add_header Cache-Control $pz_cache always;  " M) }
      { print }' "$NG" > "$T/x" && cat "$T/x" > "$NG"
    echo "  ok ($n place(s))"
  else
    echo "  skipped: no 'add_header Cache-Control \"no-cache\"' line found in $NG (nothing changed for caching)"
  fi
fi

echo "[5/5] testing and reloading nginx"
if ! $NGINX_T >/dev/null 2>&1; then
  echo "ERR: the new config did not pass the test; everything was restored. Details:"; $NGINX_T 2>&1 | tail -5
  restore; exit 1
fi
$RELOAD || { echo "ERR: reload failed; restoring"; restore; exit 1; }
sleep 1
if [ -n "${PZ_TEST:-}" ]; then BASE="${PZ_TEST_BASE}"; CURL="curl -s"; RES="${PZ_TEST_RES:-}"
else BASE="https://$HOST"; CURL="curl --noproxy * -sk"; RES="--resolve $HOST:443:127.0.0.1 --resolve www.$HOST:443:127.0.0.1"; fi
hdr() { $CURL $RES -m 15 -o /dev/null -D - "$1" 2>/dev/null | tr -d '\r'; }
FAIL=0; CRIT=0
want() { # url expected-status header-regex|- critical(1/0) label
  local h; h=$(hdr "$1")
  local st; st=$(printf '%s\n' "$h" | awk 'NR==1{print $2}')
  if [ "$st" = "$2" ] && { [ "$3" = "-" ] || printf '%s\n' "$h" | grep -qiE "$3"; }; then echo "  ok   $5 ($st)"
  else echo "  FAIL $5 -> status $st"; printf '%s\n' "$h" | grep -iE '^(location|x-robots-tag|cache-control):' | sed 's/^/         /'; FAIL=1; [ "$4" = 1 ] && CRIT=1; fi
}
nohdr() { # url header-name label
  if hdr "$1" | grep -qi "^$2:"; then echo "  FAIL $3 (has $2, it should not)"; FAIL=1; CRIT=1; else echo "  ok   $3"; fi
}
if [ -n "${PZ_TEST:-}" ]; then W="${PZ_TEST_WWW}"; else W="https://www.$HOST"; fi
want "$BASE/" 200 - 1 "home page opens"
want "$BASE/azmoon-online" 200 - 1 "guide page opens"
want "$BASE/q/abc123" 200 "^x-robots-tag: noindex" 1 "quiz link has noindex"
want "$BASE/create" 200 "^x-robots-tag: noindex" 0 "create page has noindex"
want "$BASE/terms" 200 - 0 "/terms opens"
want "$BASE/support" 200 - 0 "/support opens"
nohdr "$BASE/" "x-robots-tag" "home page has no noindex"
nohdr "$BASE/azmoon-online" "x-robots-tag" "guide page has no noindex"
want "$W/azmoon-testi" 301 "^location: https://$HOST/azmoon-testi" 0 "www redirects to $HOST"
if grep -qF "$MARK cache" "$NG"; then
  V=$(grep -o 'app\.js?v=[0-9a-f]*' "${PZ_WEB:-/var/www/pazmoonak}/index.html" 2>/dev/null | head -1)
  [ -n "$V" ] && want "$BASE/$V" 200 "^cache-control: public, max-age=31536000" 0 "app.js cached 1 year"
  want "$BASE/vazirmatn.woff2" 200 "^cache-control: public, max-age=2592000" 0 "font cached 30 days"
  want "$BASE/" 200 "^cache-control: no-cache" 1 "home page still no-cache"
fi
if [ "$CRIT" = 1 ]; then
  echo "ERR: the main site did not answer correctly, so the old nginx config was restored. Send me the lines above."
  restore; exit 2
fi
echo
[ "$FAIL" = 0 ] && echo "Done ✅" || echo "Done, with the warnings above (main site OK). Send me the FAIL lines."
echo "Backups:$BKLIST"
echo "Undo:  for p in$BKLIST; do cp -p \"\${p#*=}\" \"\${p%%=*}\"; done; rm -f $MAPF; nginx -t && systemctl reload nginx"
