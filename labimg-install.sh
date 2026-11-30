#!/bin/bash
# Image tab for the model lab (admin only): adds the "labimg" function and route.
# Run as root:  bash labimg-install.sh      Safe to run more than once. Never prints any key.
set -u
APP="${PZ_APP:-/opt/pazmoonak}"
ENVF="${PZ_ENV:-/etc/pazmoonak/env}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
NODE="$(command -v node || echo /usr/bin/node)"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
getv() { grep -m1 "^$1=" "$ENVF" 2>/dev/null | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }

echo "[1/6] checking"
[ -f "$APP/server.js" ] && [ -d "$APP/fn" ] || { echo "ERR: $APP is not the pazmoonak folder"; exit 1; }
[ -f "$APP/fn/lab.js" ] && echo "OK lab function exists" || echo "WARN: fn/lab.js is missing (the lab panel itself is not installed; the image tab needs it)"
[ -n "$(getv OPENAI_API_KEY)" ] && echo "OK OPENAI_API_KEY is set (value not shown)" || { echo "ERR: OPENAI_API_KEY is not set in $ENVF"; exit 1; }
grep -q "^SUPABASE_URL=." "$ENVF" 2>/dev/null && echo "OK SUPABASE_URL is set" || echo "WARN: SUPABASE_URL not found in $ENVF (the service may set it elsewhere)"

echo "[2/6] installing the image function"
cat > "$T/labimg.b64" <<'PZIMG_END'
Ly8g2KrZiNmE24zYryDYqti12YjbjNixINio2Kcg2YXYr9mE4oCM2YfYp9uMIGdwdC1pbWFnZSDY
r9ixIMKr2KLYstmF2KfbjNi02q/Yp9mHINmF2K/ZhMK7ICjZgdmC2Lcg2YXYr9uM2LEpCmNvbnN0
IENPUlMgPSB7CiAgIkFjY2Vzcy1Db250cm9sLUFsbG93LU9yaWdpbiI6ICIqIiwKICAiQWNjZXNz
LUNvbnRyb2wtQWxsb3ctSGVhZGVycyI6ICJhdXRob3JpemF0aW9uLCB4LWNsaWVudC1pbmZvLCBh
cGlrZXksIGNvbnRlbnQtdHlwZSIsCiAgIkFjY2Vzcy1Db250cm9sLUFsbG93LU1ldGhvZHMiOiAi
UE9TVCwgT1BUSU9OUyIKfTsKY29uc3QganNvbiA9IChvYmosIHN0YXR1cyA9IDIwMCkgPT4gbmV3
IFJlc3BvbnNlKEpTT04uc3RyaW5naWZ5KG9iaiksIHsgc3RhdHVzLCBoZWFkZXJzOiB7IC4uLkNP
UlMsICJDb250ZW50LVR5cGUiOiAiYXBwbGljYXRpb24vanNvbiIsICJDYWNoZS1Db250cm9sIjog
Im5vLXN0b3JlIiB9IH0pOwpjb25zdCBTQl9VUkwgPSAoRGVuby5lbnYuZ2V0KCJTVVBBQkFTRV9V
UkwiKSB8fCAiIikucmVwbGFjZSgvXC8rJC8sICIiKTsKY29uc3QgVVJMX0dFTiA9ICJodHRwczov
L2FwaS5vcGVuYWkuY29tL3YxL2ltYWdlcy9nZW5lcmF0aW9ucyI7Ci8vINiv2LHYrtmI2KfYs9iq
INmF2LPYqtmC24zZhSDZiCDYqNiv2YjZhiDZh9uM2oYg2YjYp9iz2LfZh+KAjNin24wg2KfYsiDZ
h9mF24zZhiDYs9ix2YjYsSDYqNmHIE9wZW5BSSDZhduM4oCM2LHZiNivICjYp9iyIGZldGNoINiz
2LHYp9iz2LHbjCDYp9iz2KrZgdin2K/ZhyDZhtmF24zigIzYtNmI2K/YjCDahtmI2YYg2KLZhiDZ
hdmF2qnZhiDYp9iz2Kog2K/Ysdiu2YjYp9iz2Kog2LHYpyDYp9iyINmI2KfYs9i32YfigIzbjCDY
r9uM2q/YsduMINix2K8g2qnZhtivKQpjb25zdCBodHRwcyA9IHJlcXVpcmUoIm5vZGU6aHR0cHMi
KTsKZnVuY3Rpb24gZGVmYXVsdFBvc3QodXJsU3RyLCBoZWFkZXJzLCBib2R5LCBtcykgewogIHJl
dHVybiBuZXcgUHJvbWlzZSgocmVzb2x2ZSwgcmVqZWN0KSA9PiB7CiAgICBjb25zdCB1ID0gbmV3
IFVSTCh1cmxTdHIpOwogICAgbGV0IHRpbWVyID0gbnVsbDsKICAgIGNvbnN0IHJlcSA9IGh0dHBz
LnJlcXVlc3QoeyBtZXRob2Q6ICJQT1NUIiwgaG9zdG5hbWU6IHUuaG9zdG5hbWUsIHBvcnQ6IHUu
cG9ydCA/IE51bWJlcih1LnBvcnQpIDogNDQzLCBwYXRoOiB1LnBhdGhuYW1lICsgdS5zZWFyY2gs
IGhlYWRlcnM6IE9iamVjdC5hc3NpZ24oeyAiY29udGVudC1sZW5ndGgiOiBCdWZmZXIuYnl0ZUxl
bmd0aChib2R5KSB9LCBoZWFkZXJzKSB9LCAocmVzKSA9PiB7CiAgICAgIGNvbnN0IHBhcnRzID0g
W107CiAgICAgIHJlcy5vbigiZGF0YSIsIChjKSA9PiBwYXJ0cy5wdXNoKGMpKTsKICAgICAgcmVz
Lm9uKCJlbmQiLCAoKSA9PiB7IGNsZWFyVGltZW91dCh0aW1lcik7IHJlc29sdmUoeyBzdGF0dXM6
IHJlcy5zdGF0dXNDb2RlLCBjdHlwZTogU3RyaW5nKHJlcy5oZWFkZXJzWyJjb250ZW50LXR5cGUi
XSB8fCAiIiksIHRleHQ6IEJ1ZmZlci5jb25jYXQocGFydHMpLnRvU3RyaW5nKCJ1dGY4IikgfSk7
IH0pOwogICAgICByZXMub24oImVycm9yIiwgKCkgPT4geyBjbGVhclRpbWVvdXQodGltZXIpOyBj
b25zdCBlID0gbmV3IEVycm9yKCJwYXJ0aWFsIik7IGUucGFydGlhbCA9IHRydWU7IHJlamVjdChl
KTsgfSk7CiAgICAgIHJlcy5vbigiYWJvcnRlZCIsICgpID0+IHsgY2xlYXJUaW1lb3V0KHRpbWVy
KTsgY29uc3QgZSA9IG5ldyBFcnJvcigicGFydGlhbCIpOyBlLnBhcnRpYWwgPSB0cnVlOyByZWpl
Y3QoZSk7IH0pOwogICAgfSk7CiAgICB0aW1lciA9IHNldFRpbWVvdXQoKCkgPT4geyBjb25zdCBl
ID0gbmV3IEVycm9yKCJ0aW1lb3V0Iik7IGUudGltZWRPdXQgPSB0cnVlOyByZWplY3QoZSk7IHJl
cS5kZXN0cm95KCk7IH0sIG1zKTsKICAgIHJlcS5vbigiZXJyb3IiLCAoZSkgPT4geyBjbGVhclRp
bWVvdXQodGltZXIpOyByZWplY3QoZSk7IH0pOwogICAgcmVxLmVuZChib2R5KTsKICB9KTsKfQpj
b25zdCBwb3N0ID0gKHUsIGgsIGIsIG1zKSA9PiAoZ2xvYmFsVGhpcy5fX2xhYmltZ1Bvc3QgfHwg
ZGVmYXVsdFBvc3QpKHUsIGgsIGIsIG1zKTsKY29uc3QgTU9ERUxTID0gewogICJncHQtaW1hZ2Ut
Mi42LXN1bmJ1cnN0IjogMjYsCiAgImdwdC1pbWFnZS0yLjYtZmxhcmUiOiAyNiwKICAiZ3B0LWlt
YWdlLTIuNS1zdW5idXJzdCI6IDI1LAogICJncHQtaW1hZ2UtMi41LWZsYXJlIjogMjUKfTsKY29u
c3QgUVVBTElUWSA9IFsiYXV0byIsICJsb3ciLCAibWVkaXVtIiwgImhpZ2giLCAieGhpZ2giLCAi
bWF4Il07CmNvbnN0IENPTVBMRVhJVFkgPSBbImxvdyIsICJtZWRpdW0iLCAiaGlnaCJdOwpjb25z
dCBNSU1FID0geyBwbmc6ICJpbWFnZS9wbmciLCBqcGVnOiAiaW1hZ2UvanBlZyIsIHdlYnA6ICJp
bWFnZS93ZWJwIiwgc3ZnOiAiaW1hZ2Uvc3ZnK3htbCIsIGdpZjogImltYWdlL2dpZiIgfTsKY29u
c3QgTUFYX1BST01QVCA9IDRlMzsKY29uc3QgVElNRU9VVF9NUyA9IDI4ZTQ7CmxldCBydW5uaW5n
ID0gMDsKCmZ1bmN0aW9uIHNpemVFcnJvcihzKSB7CiAgaWYgKHMgPT09ICJhdXRvIikgcmV0dXJu
ICIiOwogIGNvbnN0IG0gPSAvXihcZHszLDR9KXgoXGR7Myw0fSkkLy5leGVjKHMpOwogIGlmICgh
bSkgcmV0dXJuICLYp9mG2K/Yp9iy2YfigIzbjCDYqti12YjbjNixINmG2KfZhdi52KrYqNixINin
2LPYqi4iOwogIGNvbnN0IHcgPSBOdW1iZXIobVsxXSksIGggPSBOdW1iZXIobVsyXSk7CiAgaWYg
KHcgJSAxNiB8fCBoICUgMTYpIHJldHVybiAi2LfZiNmEINmIINi52LHYtiDYqNin24zYryDZhdi2
2LHYqCDbsdu2INio2KfYtNmG2K8uIjsKICBpZiAodyA+IDM4NDAgfHwgaCA+IDM4NDApIHJldHVy
biAi2YfYsSDYttmE2Lkg2K3Yr9in2qnYq9ixINuz27jbtNuwINm+24zaqdiz2YQg2KfYs9iqLiI7
CiAgY29uc3QgcHggPSB3ICogaDsKICBpZiAocHggPCA2NTUzNjAgfHwgcHggPiA4Mjk0NDAwKSBy
ZXR1cm4gItiq2LnYr9in2K8g2qnZhCDZvtuM2qnYs9mE4oCM2YfYpyDYrtin2LHYrCDYp9iyINmF
2K3Yr9mI2K/ZhyDYp9iz2KouIjsKICBjb25zdCByID0gdyAvIGg7CiAgaWYgKHIgPiAzIHx8IHIg
PCAxIC8gMykgcmV0dXJuICLZhtiz2KjYqiDYt9mI2YQg2KjZhyDYudix2LYg2KjYp9uM2K8g2Kjb
jNmGINuxINio2Ycg27Mg2Ygg27Mg2KjZhyDbsSDYqNin2LTYry4iOwogIHJldHVybiAiIjsKfQph
c3luYyBmdW5jdGlvbiBpc0FkbWluKHRva2VuKSB7CiAgaWYgKCFTQl9VUkwpIHJldHVybiBmYWxz
ZTsKICBjb25zdCBjdGwgPSBuZXcgQWJvcnRDb250cm9sbGVyKCk7CiAgY29uc3QgdGltZXIgPSBz
ZXRUaW1lb3V0KCgpID0+IGN0bC5hYm9ydCgpLCA4ZTMpOwogIHRyeSB7CiAgICBjb25zdCByID0g
YXdhaXQgZmV0Y2goU0JfVVJMICsgIi9yZXN0L3YxL3JwYy9hZG1pbl9jaGVjayIsIHsKICAgICAg
bWV0aG9kOiAiUE9TVCIsCiAgICAgIGhlYWRlcnM6IHsgIkNvbnRlbnQtVHlwZSI6ICJhcHBsaWNh
dGlvbi9qc29uIiwgYXBpa2V5OiAiYW5vbiIgfSwKICAgICAgYm9keTogSlNPTi5zdHJpbmdpZnko
eyBwX3Rva2VuOiB0b2tlbiB9KSwKICAgICAgc2lnbmFsOiBjdGwuc2lnbmFsCiAgICB9KTsKICAg
IGlmICghci5vaykgcmV0dXJuIGZhbHNlOwogICAgcmV0dXJuIGF3YWl0IHIuanNvbigpID09PSB0
cnVlOwogIH0gY2F0Y2ggewogICAgcmV0dXJuIGZhbHNlOwogIH0gZmluYWxseSB7CiAgICBjbGVh
clRpbWVvdXQodGltZXIpOwogIH0KfQpmdW5jdGlvbiB3aHlGYWlsZWQoc3RhdHVzLCBjb2RlLCBt
c2cpIHsKICBjb25zdCBtID0gU3RyaW5nKG1zZyB8fCAiIik7CiAgaWYgKGNvZGUgPT09ICJtb2Rl
cmF0aW9uX2Jsb2NrZWQiIHx8IC9zYWZldHkgc3lzdGVtfG1vZGVyYXRpb24vaS50ZXN0KG0pKSBy
ZXR1cm4gItiv2LHYrtmI2KfYs9iqINiq2YjYs9i3INmB24zZhNiq2LEg2KfbjNmF2YbbjCBPcGVu
QUkg2LHYryDYtNivLiDZhdiq2YYg2LHYpyDYqti624zbjNixINio2K/Zhy4iOwogIGlmIChzdGF0
dXMgPT09IDQwMSkgcmV0dXJuICLaqdmE24zYryBPcGVuQUkg2LHZiNuMINiz2LHZiNixINmC2KjZ
iNmEINmG2LTYry4g2qnZhNuM2K8g2LHYpyDYqNix2LHYs9uMINqp2YYuIjsKICBpZiAoc3RhdHVz
ID09PSA0MDIgfHwgY29kZSA9PT0gImluc3VmZmljaWVudF9xdW90YSIgfHwgY29kZSA9PT0gImJp
bGxpbmdfaGFyZF9saW1pdF9yZWFjaGVkIiB8fCAvcXVvdGF8YmlsbGluZy9pLnRlc3QobSkpIHJl
dHVybiAi2KfYudiq2KjYp9ixINit2LPYp9ioIE9wZW5BSSDYqtmF2KfZhSDYtNiv2Ycg24zYpyDY
qNmHINiz2YLZgSDYsdiz24zYr9mHINin2LPYqi4iOwogIGlmIChzdGF0dXMgPT09IDQwMykgcmV0
dXJuICJPcGVuQUkg2K/Ys9iq2LHYs9uMINix2Kcg2LHYryDaqdix2K8uINmF2YXaqdmGINin2LPY
qiDCq9iq2KPbjNuM2K8g2LPYp9iy2YXYp9mGwrsgKE9yZ2FuaXphdGlvbiBWZXJpZmljYXRpb24p
INmE2KfYstmFINio2KfYtNivINuM2Kcg2KfbjNmGINmF2K/ZhCDYqNix2KfbjCDYrdiz2KfYqCDY
qNin2LIg2YbYtNiv2Ycg2KjYp9i02K8uIjsKICBpZiAoc3RhdHVzID09PSA0MDQpIHJldHVybiAi
2KfbjNmGINmF2K/ZhCDYqNix2KfbjCDYp9uM2YYg2qnZhNuM2K8g2K/YsSDYr9iz2KrYsdizINmG
24zYs9iqLiI7CiAgaWYgKHN0YXR1cyA9PT0gNDI5KSByZXR1cm4gItiz2YLZgSDYqti52K/Yp9iv
INiv2LHYrtmI2KfYs9iqIE9wZW5BSSDZvtixINi02K/Zh9ibINqp2YXbjCDYqNi52K8g2K/ZiNio
2KfYsdmHINio2LLZhi4iOwogIGlmIChzdGF0dXMgPT09IDQwMCkgcmV0dXJuICJPcGVuQUkg2KrZ
hti424zZhdin2Kog24zYpyDZhdiq2YYg2LHYpyDZhtm+2LDbjNix2YHYqi4iOwogIGlmIChzdGF0
dXMgPj0gNTAwKSByZXR1cm4gItiz2LHZiNuM2LMgT3BlbkFJINiu2LfYpyDYr9in2K/YmyDYr9mI
2KjYp9ix2Ycg2KrZhNin2LQg2qnZhi4iOwogIHJldHVybiAi2KrZiNmE24zYryDYqti12YjbjNix
INin2YbYrNin2YUg2YbYtNivLiI7Cn0KYXN5bmMgZnVuY3Rpb24gZ2VuZXJhdGUocCkgewogIGNv
bnN0IGtleSA9IChEZW5vLmVudi5nZXQoIk9QRU5BSV9BUElfS0VZIikgfHwgIiIpLnRyaW0oKTsK
ICBpZiAoIWtleSkgcmV0dXJuIHsgZXJyb3I6ICLaqdmE24zYryBPcGVuQUkg2LHZiNuMINiz2LHZ
iNixINiq2YbYuNuM2YUg2YbYtNiv2Ycg2KfYs9iqLiIgfTsKICBjb25zdCBib2R5ID0geyBtb2Rl
bDogcC5tb2RlbCwgcHJvbXB0OiBwLnByb21wdCwgc2l6ZTogcC5zaXplLCBxdWFsaXR5OiBwLnF1
YWxpdHksIG91dHB1dF9mb3JtYXQ6IHAuZm9ybWF0LCBuOiBwLm4gfTsKICBpZiAocC5iYWNrZ3Jv
dW5kICE9PSAiYXV0byIpIGJvZHkuYmFja2dyb3VuZCA9IHAuYmFja2dyb3VuZDsKICBpZiAocC5j
b21wbGV4aXR5KSBib2R5LmNvbXBsZXhpdHkgPSBwLmNvbXBsZXhpdHk7CiAgY29uc3QgdDAgPSBE
YXRlLm5vdygpOwogIGxldCByOwogIHRyeSB7CiAgICByID0gYXdhaXQgcG9zdChVUkxfR0VOLCB7
ICJjb250ZW50LXR5cGUiOiAiYXBwbGljYXRpb24vanNvbiIsIGF1dGhvcml6YXRpb246ICJCZWFy
ZXIgIiArIGtleSB9LCBKU09OLnN0cmluZ2lmeShib2R5KSwgVElNRU9VVF9NUyk7CiAgfSBjYXRj
aCAoZSkgewogICAgY29uc29sZS5lcnJvcigibGFiaW1nIG5ldHdvcmsiLCBTdHJpbmcoZSAmJiAo
ZS5jb2RlIHx8IGUubWVzc2FnZSkgfHwgZSkuc2xpY2UoMCwgNjApLCAiYWZ0ZXI9IiArIChEYXRl
Lm5vdygpIC0gdDApICsgIm1zIik7CiAgICBpZiAoZSAmJiBlLnRpbWVkT3V0KSByZXR1cm4geyBl
cnJvcjogItiq2YjZhNuM2K8g2KrYtdmI24zYsSDYqNuM2LQg2KfYsiDYrdivINi32YjZhCDaqdi0
24zYryDZiCDZgti32Lkg2LTYry4g2qnbjNmB24zYqiDbjNinINin2YbYr9in2LLZhyDYsdinINqp
2YXYqtixINqp2YYuIiB9OwogICAgaWYgKGUgJiYgZS5wYXJ0aWFsKSByZXR1cm4geyBlcnJvcjog
Itm+2KfYs9iuIE9wZW5BSSDZhtuM2YXZh+KAjNqp2KfYsdmHINmC2LfYuSDYtNivLiDYr9mI2KjY
p9ix2Ycg2KrZhNin2LQg2qnZhi4iIH07CiAgICByZXR1cm4geyBlcnJvcjogItio2YcgT3BlbkFJ
INmI2LXZhCDZhti02K8uINiv2YjYqNin2LHZhyDYqtmE2KfYtCDaqdmGLiIgfTsKICB9CiAgY29u
c3QgcmF3ID0gci50ZXh0OwogIGxldCBqID0gbnVsbDsKICB0cnkgewogICAgaiA9IEpTT04ucGFy
c2UocmF3KTsKICB9IGNhdGNoIHsKICB9CiAgaWYgKHIuc3RhdHVzIDwgMjAwIHx8IHIuc3RhdHVz
ID49IDMwMCkgewogICAgY29uc3QgZSA9IGogJiYgai5lcnJvciAmJiB0eXBlb2Ygai5lcnJvciA9
PT0gIm9iamVjdCIgPyBqLmVycm9yIDoge307CiAgICBjb25zdCBkZXRhaWwgPSBTdHJpbmcoZS5t
ZXNzYWdlIHx8IHJhdykucmVwbGFjZSgvXHMrL2csICIgIikuc2xpY2UoMCwgMzAwKTsKICAgIGNv
bnNvbGUuZXJyb3IoImxhYmltZyB1cHN0cmVhbSIsIHIuc3RhdHVzLCBTdHJpbmcoZS5jb2RlIHx8
IGUudHlwZSB8fCAiIikuc2xpY2UoMCwgNjApLCBkZXRhaWwuc2xpY2UoMCwgMTYwKSk7CiAgICBj
b25zdCBodG1sID0gL15ccyo8Ly50ZXN0KHJhdykgfHwgL3RleHRcLyhodG1sfHBsYWluKS9pLnRl
c3Qoci5jdHlwZSk7CiAgICBpZiAoci5zdGF0dXMgPT09IDQwMyAmJiBodG1sKSByZXR1cm4geyBl
cnJvcjogIk9wZW5BSSDYr9iz2KrYsdiz24wg2LHYpyDYsdivINqp2LHYryAo2LXZgdit2YfigIzb
jCDZhdiz2K/ZiNiv2LPYp9iy24wpLiIsIGRldGFpbDogZGV0YWlsLnNsaWNlKDAsIDEyMCkgfTsK
ICAgIHJldHVybiB7IGVycm9yOiB3aHlGYWlsZWQoci5zdGF0dXMsIGUuY29kZSwgZGV0YWlsKSAr
ICIgKEhUVFAgIiArIHIuc3RhdHVzICsgIikiLCBkZXRhaWwgfTsKICB9CiAgY29uc3QgbGlzdCA9
IEFycmF5LmlzQXJyYXkoaiAmJiBqLmRhdGEpID8gai5kYXRhLm1hcCgoeCkgPT4geCAmJiB0eXBl
b2YgeC5iNjRfanNvbiA9PT0gInN0cmluZyIgPyB4LmI2NF9qc29uIDogIiIpLmZpbHRlcihCb29s
ZWFuKSA6IFtdOwogIGlmICghbGlzdC5sZW5ndGgpIHJldHVybiB7IGVycm9yOiAiT3BlbkFJINiq
2LXZiNuM2LHbjCDYqNix2Ybar9ix2K/Yp9mG2K8uIiwgZGV0YWlsOiByYXcuc2xpY2UoMCwgMjAw
KS5yZXBsYWNlKC9ccysvZywgIiAiKSB9OwogIGNvbnN0IHUgPSBqLnVzYWdlICYmIHR5cGVvZiBq
LnVzYWdlID09PSAib2JqZWN0IiA/IGoudXNhZ2UgOiB7fTsKICBjb25zdCBudW0gPSAodikgPT4g
TnVtYmVyLmlzRmluaXRlKE51bWJlcih2KSkgPyBOdW1iZXIodikgOiB2b2lkIDA7CiAgcmV0dXJu
IHsgaW1nOiBsaXN0LCBtaW1lOiBNSU1FW3AuZm9ybWF0XSB8fCAiaW1hZ2UvcG5nIiwgbXM6IERh
dGUubm93KCkgLSB0MCwgdXNhZ2U6IHsgaW46IG51bSh1LmlucHV0X3Rva2VucyksIG91dDogbnVt
KHUub3V0cHV0X3Rva2VucyksIHRvdGFsOiBudW0odS50b3RhbF90b2tlbnMpIH0gfTsKfQpEZW5v
LnNlcnZlKGFzeW5jIChyZXEpID0+IHsKICBpZiAocmVxLm1ldGhvZCA9PT0gIk9QVElPTlMiKSBy
ZXR1cm4gbmV3IFJlc3BvbnNlKG51bGwsIHsgc3RhdHVzOiAyMDQsIGhlYWRlcnM6IENPUlMgfSk7
CiAgaWYgKHJlcS5tZXRob2QgIT09ICJQT1NUIikgcmV0dXJuIGpzb24oeyBlcnJvcjogItix2YjY
tCDYr9ix2K7ZiNin2LPYqiDZhtin2YXYudiq2KjYsSDYp9iz2KouIiB9LCA0MDUpOwogIGlmICgh
U0JfVVJMKSByZXR1cm4ganNvbih7IGVycm9yOiAi2KrZhti424zZhdin2Kog2LPYsdmI2LEg2qnY
p9mF2YQg2YbbjNiz2KouIiB9LCA1MDApOwogIGxldCBiOwogIHRyeSB7CiAgICBiID0gYXdhaXQg
cmVxLmpzb24oKTsKICB9IGNhdGNoIHsKICAgIHJldHVybiBqc29uKHsgZXJyb3I6ICLYr9ix2K7Z
iNin2LPYqiDZhtin2YXYudiq2KjYsSDYp9iz2KouIiB9LCA0MDApOwogIH0KICBjb25zdCB0b2tl
biA9IFN0cmluZyhiICYmIGIudG9rZW4gfHwgIiIpOwogIGlmICghL15bMC05YS1mXXs2NH0kLy50
ZXN0KHRva2VuKSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItmI2KfYsdivINit2LPYp9ioINiu2YjY
ryDYtNmI24zYry4iLCBjb2RlOiAibm9fc2Vzc2lvbiIgfSwgNDAxKTsKICBpZiAoIWF3YWl0IGlz
QWRtaW4odG9rZW4pKSByZXR1cm4ganNvbih7IGVycm9yOiAi2KfbjNmGINio2K7YtCDZgdmC2Lcg
2KjYsdin24wg2YXYr9uM2LEg2KfYs9iqLiIsIGNvZGU6ICJmb3JiaWRkZW4iIH0sIDQwMyk7CiAg
aWYgKGIgJiYgYi5hY3Rpb24gPT09ICJwaW5nIikgcmV0dXJuIGpzb24oeyBvazogdHJ1ZSwgbW9k
ZWxzOiBPYmplY3Qua2V5cyhNT0RFTFMpLCBrZXk6ICEhKERlbm8uZW52LmdldCgiT1BFTkFJX0FQ
SV9LRVkiKSB8fCAiIikudHJpbSgpIH0pOwogIGlmICghYiB8fCBiLmFjdGlvbiAhPT0gImltYWdl
IikgcmV0dXJuIGpzb24oeyBlcnJvcjogItiv2LHYrtmI2KfYs9iqINmG2KfZhdi52KrYqNixINin
2LPYqi4iIH0sIDQwMCk7CiAgY29uc3QgbW9kZWwgPSBTdHJpbmcoYi5tb2RlbCB8fCAiIik7CiAg
aWYgKCFPYmplY3QucHJvdG90eXBlLmhhc093blByb3BlcnR5LmNhbGwoTU9ERUxTLCBtb2RlbCkp
IHJldHVybiBqc29uKHsgZXJyb3I6ICLYp9uM2YYg2YXYr9mEINiv2LEg2YHZh9ix2LPYqiDZhtuM
2LPYqi4iIH0sIDQwMCk7CiAgY29uc3QgdiA9IE1PREVMU1ttb2RlbF07CiAgY29uc3QgcHJvbXB0
ID0gU3RyaW5nKGIucHJvbXB0IHx8ICIiKS50cmltKCk7CiAgaWYgKCFwcm9tcHQpIHJldHVybiBq
c29uKHsgZXJyb3I6ICLYqtmI2LXbjNmBINiq2LXZiNuM2LEg2LHYpyDYqNmG2YjbjNizLiIgfSwg
NDAwKTsKICBpZiAocHJvbXB0Lmxlbmd0aCA+IE1BWF9QUk9NUFQpIHJldHVybiBqc29uKHsgZXJy
b3I6ICLZhdiq2YYg2KjbjNi0INin2LIg2K3YryDYqNmE2YbYryDYp9iz2KogKNit2K/Yp9qp2KvY
sSDbtNuw27DbsCDZhtmI24zYs9mHKS4iIH0sIDQwMCk7CiAgY29uc3Qgc2l6ZSA9IFN0cmluZyhi
LnNpemUgfHwgImF1dG8iKTsKICBjb25zdCBzZSA9IHNpemVFcnJvcihzaXplKTsKICBpZiAoc2Up
IHJldHVybiBqc29uKHsgZXJyb3I6IHNlIH0sIDQwMCk7CiAgY29uc3QgcXVhbGl0eSA9IFN0cmlu
ZyhiLnF1YWxpdHkgfHwgIm1lZGl1bSIpOwogIGlmICghUVVBTElUWS5pbmNsdWRlcyhxdWFsaXR5
KSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItqp24zZgduM2Kog2YbYp9mF2LnYqtio2LEg2KfYs9iq
LiIgfSwgNDAwKTsKICBjb25zdCBmb3JtYXQgPSBTdHJpbmcoYi5mb3JtYXQgfHwgInBuZyIpOwog
IGNvbnN0IG9rRm9ybWF0cyA9IHYgPj0gMjYgPyBbInBuZyIsICJqcGVnIiwgIndlYnAiLCAic3Zn
IiwgImdpZiJdIDogWyJwbmciLCAianBlZyIsICJ3ZWJwIl07CiAgaWYgKCFva0Zvcm1hdHMuaW5j
bHVkZXMoZm9ybWF0KSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItin24zZhiDZgtin2YTYqCDYqNix
2KfbjCDYp9uM2YYg2YXYr9mEINm+2LTYqtuM2KjYp9mG24wg2YbZhduM4oCM2LTZiNivLiIgfSwg
NDAwKTsKICBsZXQgbiA9IE1hdGguZmxvb3IoTnVtYmVyKGIubikgfHwgMSk7CiAgbiA9IE1hdGgu
bWF4KDEsIE1hdGgubWluKDQsIG4pKTsKICBpZiAoZm9ybWF0ID09PSAic3ZnIikgbiA9IDE7CiAg
Y29uc3QgYmFja2dyb3VuZCA9IFN0cmluZyhiLmJhY2tncm91bmQgfHwgImF1dG8iKTsKICBpZiAo
IVsiYXV0byIsICJ0cmFuc3BhcmVudCIsICJvcGFxdWUiXS5pbmNsdWRlcyhiYWNrZ3JvdW5kKSkg
cmV0dXJuIGpzb24oeyBlcnJvcjogItm+2LPigIzYstmF24zZhtmHINmG2KfZhdi52KrYqNixINin
2LPYqi4iIH0sIDQwMCk7CiAgaWYgKGJhY2tncm91bmQgPT09ICJ0cmFuc3BhcmVudCIgJiYgIShm
b3JtYXQgPT09ICJwbmciIHx8IGZvcm1hdCA9PT0gIndlYnAiKSkgcmV0dXJuIGpzb24oeyBlcnJv
cjogItm+2LPigIzYstmF24zZhtmH4oCM24wg2LTZgdin2YEg2YHZgti3INio2KcgUE5HINuM2Kcg
V2ViUCDZhdmF2qnZhiDYp9iz2KouIiB9LCA0MDApOwogIGxldCBjb21wbGV4aXR5ID0gIiI7CiAg
aWYgKHYgPj0gMjYgJiYgYi5jb21wbGV4aXR5KSB7CiAgICBjb21wbGV4aXR5ID0gU3RyaW5nKGIu
Y29tcGxleGl0eSk7CiAgICBpZiAoIUNPTVBMRVhJVFkuaW5jbHVkZXMoY29tcGxleGl0eSkpIHJl
dHVybiBqc29uKHsgZXJyb3I6ICLZhdmC2K/Yp9ixINm+24zahtuM2K/ar9uMINmG2KfZhdi52KrY
qNixINin2LPYqi4iIH0sIDQwMCk7CiAgfQogIGlmIChydW5uaW5nID49IDIpIHJldHVybiBqc29u
KHsgZXJyb3I6ICLYr9mIINiq2LXZiNuM2LEg2YfZheKAjNiy2YXYp9mGINiv2LEg2K3Yp9mEINiz
2KfYrtiqINin2LPYqtibINqp2YXbjCDYtdio2LEg2qnZhi4iIH0sIDQyOSk7CiAgY29uc3QgcGFy
YW1zID0geyBtb2RlbCwgcHJvbXB0LCBzaXplLCBxdWFsaXR5LCBmb3JtYXQsIG4sIGJhY2tncm91
bmQsIGNvbXBsZXhpdHkgfTsKICBydW5uaW5nKys7CiAgY29uc3QgZW5jID0gbmV3IFRleHRFbmNv
ZGVyKCk7CiAgbGV0IGNsb3NlZCA9IGZhbHNlOwogIGNvbnN0IHN0cmVhbSA9IG5ldyBSZWFkYWJs
ZVN0cmVhbSh7CiAgICBhc3luYyBzdGFydChjdHJsKSB7CiAgICAgIGNvbnN0IHNlbmQgPSAobykg
PT4gewogICAgICAgIGlmIChjbG9zZWQpIHJldHVybjsKICAgICAgICB0cnkgewogICAgICAgICAg
Y3RybC5lbnF1ZXVlKGVuYy5lbmNvZGUoImRhdGE6ICIgKyBKU09OLnN0cmluZ2lmeShvKSArICJc
blxuIikpOwogICAgICAgIH0gY2F0Y2ggewogICAgICAgICAgY2xvc2VkID0gdHJ1ZTsKICAgICAg
ICB9CiAgICAgIH07CiAgICAgIGNvbnN0IGhiID0gc2V0SW50ZXJ2YWwoKCkgPT4gewogICAgICAg
IGlmIChjbG9zZWQpIHJldHVybjsKICAgICAgICB0cnkgewogICAgICAgICAgY3RybC5lbnF1ZXVl
KGVuYy5lbmNvZGUoIjogcGluZ1xuXG4iKSk7CiAgICAgICAgfSBjYXRjaCB7CiAgICAgICAgICBj
bG9zZWQgPSB0cnVlOwogICAgICAgIH0KICAgICAgfSwgMTVlMyk7CiAgICAgIHRyeSB7CiAgICAg
ICAgc2VuZCh7IHN0YXJ0ZWQ6IHRydWUgfSk7CiAgICAgICAgc2VuZChhd2FpdCBnZW5lcmF0ZShw
YXJhbXMpKTsKICAgICAgfSBjYXRjaCAoZSkgewogICAgICAgIGNvbnNvbGUuZXJyb3IoImxhYmlt
ZyBjcmFzaCIsIFN0cmluZyhlKS5zbGljZSgwLCAxMjApKTsKICAgICAgICBzZW5kKHsgZXJyb3I6
ICLYrti32KfbjCDYutuM2LHZhdmG2KrYuNix2Ycg2K/YsSDYs9ix2YjYsS4iIH0pOwogICAgICB9
IGZpbmFsbHkgewogICAgICAgIGNsZWFySW50ZXJ2YWwoaGIpOwogICAgICAgIHJ1bm5pbmctLTsK
ICAgICAgICB0cnkgewogICAgICAgICAgY3RybC5jbG9zZSgpOwogICAgICAgIH0gY2F0Y2ggewog
ICAgICAgIH0KICAgICAgfQogICAgfSwKICAgIGNhbmNlbCgpIHsKICAgICAgY2xvc2VkID0gdHJ1
ZTsKICAgIH0KICB9KTsKICByZXR1cm4gbmV3IFJlc3BvbnNlKHN0cmVhbSwgeyBzdGF0dXM6IDIw
MCwgaGVhZGVyczogeyAuLi5DT1JTLCAiQ29udGVudC1UeXBlIjogInRleHQvZXZlbnQtc3RyZWFt
OyBjaGFyc2V0PXV0Zi04IiwgIkNhY2hlLUNvbnRyb2wiOiAibm8tY2FjaGUsIG5vLXRyYW5zZm9y
bSIsICJYLUFjY2VsLUJ1ZmZlcmluZyI6ICJubyIgfSB9KTsKfSk7Cg==
PZIMG_END
base64 -d "$T/labimg.b64" > "$T/labimg.js" || { echo "ERR: decode failed"; exit 1; }
[ -s "$T/labimg.js" ] || { echo "ERR: empty file"; exit 1; }
"$NODE" --check "$T/labimg.js" 2>/dev/null || { echo "ERR: bad function file"; exit 1; }
F="$APP/fn/labimg.js"
install -m 640 "$T/labimg.js" "$F.new"
REF="$APP/fn/lab.js"; [ -f "$REF" ] || REF="$APP/fn/tutor.js"; [ -f "$REF" ] || REF="$APP/fn/node-api.js"
if [ -f "$REF" ]; then chown --reference="$REF" "$F.new"; chmod --reference="$REF" "$F.new"; else chown root:pazmoonak "$F.new" 2>/dev/null; fi
mv -f "$F.new" "$F"
echo "OK"

echo "[3/6] adding the route"
S="$APP/server.js"
if grep -q "'labimg': 'labimg'" "$S"; then
  echo "OK (already there)"
else
  cp -f "$S" /root/server.js.bak-labimg
  sed -i "s/const FN_ROUTES = {/const FN_ROUTES = { 'labimg': 'labimg',/" "$S"
  grep -q "'labimg': 'labimg'" "$S" || { echo "ERR: could not add the route (backup: /root/server.js.bak-labimg)"; exit 1; }
  "$NODE" --check "$S" 2>/dev/null || { cp -f /root/server.js.bak-labimg "$S"; echo "ERR: server.js broke, restored the old one"; exit 1; }
  echo "OK (backup: /root/server.js.bak-labimg)"
fi

echo "[4/6] restarting the service"
$RESTART
up=0; for i in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 1; if curl -fsS "$API/healthz" >/dev/null 2>&1; then up=1; break; fi; done
[ "$up" = "1" ] && echo "OK" || { echo "ERR: service did not come up. Undo: cp /root/server.js.bak-labimg $S && rm -f $F && $RESTART"; exit 1; }

echo "[5/6] checking the route is closed to non-admins"
c=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{"action":"ping","token":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}' "$API/functions/v1/labimg")
if [ "$c" = "403" ]; then echo "OK (403 for a non-admin)"; else echo "ERR: unexpected answer $c. Undo: cp /root/server.js.bak-labimg $S && rm -f $F && $RESTART"; exit 1; fi

echo "[6/6] checking that this server can reach OpenAI directly with your key (no relay)"
cat > "$T/oai-test.js" <<'PZTEST_END'
const https = require("node:https");
const ids = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare"];
const key = process.env.OPENAI_API_KEY || "";
function get(id) {
  return new Promise((resolve, reject) => {
    const req = https.request({ method: "GET", hostname: "api.openai.com", path: "/v1/models/" + id, headers: { authorization: "Bearer " + key } }, (res) => {
      const parts = []; res.on("data", (c) => parts.push(c));
      res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(parts).toString("utf8") }));
      res.on("error", reject);
    });
    const t = setTimeout(() => { req.destroy(new Error("timeout")); }, 25000);
    req.on("error", (e) => { clearTimeout(t); reject(e); });
    req.on("close", () => clearTimeout(t));
    req.end();
  });
}
(async () => {
  let ok = 0;
  for (const id of ids) {
    let line;
    try {
      const r = await get(id), txt = r.text;
      let j = null; try { j = JSON.parse(txt); } catch (e) { /* not json */ }
      const msg = j && j.error && j.error.message ? String(j.error.message).split(key).join("***").replace(/\s+/g, " ").slice(0, 110) : "";
      if (r.status === 200) { line = "OK"; ok++; }
      else if (r.status === 401) line = "KEY REJECTED (401) " + msg;
      else if (r.status === 403) line = "BLOCKED (403) " + (/^\s*</.test(txt) ? "html page" : msg);
      else if (r.status === 404) line = "NOT AVAILABLE to this key (404) " + msg;
      else line = "HTTP " + r.status + " " + msg;
    } catch (e) { line = "NO CONNECTION (" + String((e && e.code) || (e && e.message) || e).slice(0, 40) + ")"; }
    console.log("  " + id + ": " + line);
  }
  console.log("  RESULT " + ok + "/4");
  process.exit(0);
})();
PZTEST_END
R=$(OPENAI_API_KEY="$(getv OPENAI_API_KEY)" "$NODE" "$T/oai-test.js" 2>&1)
echo "$R"
case "$R" in *"RESULT 4/4"*) echo "DONE: installed, and all 4 models answer from this server. Now upload app.js and run pz-front.";;
  *"RESULT 0/4"*) echo "DONE with a problem: installed, but this server cannot use the image models yet (see the lines above). Send me those lines (they contain no key).";;
  *) echo "DONE with a partial result: installed; some models are not available to this key (see above). The site will still work for the ones marked OK.";; esac
echo "Undo if ever needed:  cp /root/server.js.bak-labimg $S && rm -f $F && $RESTART"
