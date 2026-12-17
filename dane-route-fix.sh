#!/bin/bash
# Pazmoonak: makes https://pazmoonak.com/dane open the site on refresh / direct link (it showed the 404 page).
# The web server only serves the app for the pages on its list (wallet, tutor, support, ...); this adds "dane" next to "wallet".
# Keeps a backup, checks the web server config, and puts the old file back by itself if the check fails.
# Run as root:  bash dane-route-fix.sh      Safe to run more than once.
set -u
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
WEB="${PZ_WEB:-/var/www/pazmoonak}"
BK="/root/dane-route-backup-$(date +%Y%m%d-%H%M%S)"

code() { curl --noproxy "*" -sk -o /dev/null -m 10 -w "%{http_code}" --resolve pazmoonak.com:443:127.0.0.1 "https://pazmoonak.com/$1" 2>/dev/null; }

echo "[1/4] looking for the page list"
CANDS=$( { grep -rlE '\bwallet\b' /etc/nginx 2>/dev/null; grep -rlE --exclude-dir=node_modules --include='*nginx*' --include='*.conf' '\bwallet\b' /opt/pazmoonak 2>/dev/null; for f in $(command -v pz-front 2>/dev/null) /usr/local/bin/pz-front /usr/local/sbin/pz-front /usr/bin/pz-front; do [ -f "$f" ] && grep -lE '\bwallet\b' "$f"; done; } | sort -u)
LIST=""
for f in $CANDS; do
  if grep -E '\bwallet\b' "$f" | grep -qE '\btutor\b'; then LIST="$LIST $f"; fi
done
if [ -z "$LIST" ]; then
  echo "  not found automatically. Nothing was changed. Send me this output:"
  for f in $CANDS; do echo "--- $f"; grep -nE 'wallet|tutor|try_files|error_page' "$f" | head -20; done
  grep -rnE --include='*.js' --include='*.mjs' --exclude-dir=node_modules '\bwallet\b.*\btutor\b|\btutor\b.*\bwallet\b' /opt/pazmoonak 2>/dev/null | cut -c1-200 | head -10
  ls -d "$WEB"/wallet "$WEB"/tutor 2>/dev/null
  exit 1
fi
echo "  found in:$LIST"
if grep -hE '\bwallet\b' $LIST | grep -E '\btutor\b' | grep -qE '\bdane\b'; then
  echo "  dane is already on the list"
  NEED=0
else
  NEED=1
fi

echo "[2/4] adding dane"
NGX=0; FRONT=0
if [ "$NEED" = "1" ]; then
  mkdir -p "$BK"
  for f in $LIST; do
    n=$((${n:-0}+1)); cp -p "$f" "$BK/f$n" && printf '%s\t%s\n' "$BK/f$n" "$f" >> "$BK/map"
    # same separator as the list uses:  a|wallet|b  ->  a|wallet|dane|b      a wallet b  ->  a wallet dane b
    sed -i -E '/\bwallet\b/{/\btutor\b/{/\bdane\b/!{s/\|wallet\b/|wallet|dane/;t;s/\bwallet\|/wallet|dane|/;t;s/ wallet\b/ wallet dane/}}}' "$f"
    if grep -E '\bwallet\b' "$f" | grep -E '\btutor\b' | grep -qE '\bdane\b'; then
      echo "  ok   $f"
      case "$f" in /etc/nginx/*) NGX=1;; *) FRONT=1;; esac
    else
      echo "  FAIL could not add it in $f (list written in another way); putting the old file back"
      cp -p "$BK/f$n" "$f"
    fi
  done
fi
# if every page has its own copy of index.html, give dane one too
if [ -f "$WEB/wallet/index.html" ] && [ ! -f "$WEB/dane/index.html" ] && [ -f "$WEB/index.html" ]; then
  mkdir -p "$WEB/dane" && cp -p "$WEB/wallet/index.html" "$WEB/dane/index.html" && chown --reference="$WEB/wallet/index.html" "$WEB/dane" "$WEB/dane/index.html" 2>/dev/null
  echo "  ok   $WEB/dane/index.html"
fi

echo "[3/4] checking the web server"
if [ "$NGX" = "1" ]; then
  if nginx -t >/dev/null 2>&1; then
    systemctl reload nginx 2>/dev/null || nginx -s reload
    echo "  ok   config is valid, web server reloaded (no downtime)"
  else
    echo "  FAIL the web server config check failed; putting the old files back"
    while IFS="$(printf '\t')" read -r b o; do case "$o" in /etc/nginx/*) cp -p "$b" "$o";; esac; done < "$BK/map"
    nginx -t 2>&1 | tail -3
    exit 1
  fi
fi
if [ "$FRONT" = "1" ]; then
  echo "  the list was in pz-front: running it once"
  pz-front >/dev/null 2>&1 && echo "  ok   pz-front ran" || echo "  FAIL pz-front returned an error"
fi

echo "[4/4] result"
sleep 1
W=$(code wallet); D=$(code dane); X=$(code this-page-does-not-exist-123)
echo "  /wallet $W   /dane $D   (a wrong address: $X)"
if [ "$D" = "$W" ] && [ "$D" != "$X" ]; then
  echo "DONE. /dane now opens like the other pages. Press Ctrl+Shift+R on it in the browser."
else
  echo "PROBLEM: /dane still does not answer like /wallet. Send me this output."
fi
[ -d "$BK" ] && echo "Backup of the old files: $BK"
