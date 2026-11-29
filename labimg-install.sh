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
L2FwaS5vcGVuYWkuY29tL3YxL2ltYWdlcy9nZW5lcmF0aW9ucyI7Ci8vIE9wZW5BSSDYp9iyIElQ
INin24zYsdin2YYg2KzZiNin2Kgg2YbZhduM4oCM2K/Zh9iv2Jsg2Kfar9ixINmI2KfYs9i32Yfi
gIzbjCBWZXJjZWwgKNiu2KfYsdisINin2LIg2KfbjNix2KfZhikg2KrZhti424zZhSDYtNiv2Ycg
2KjYp9i02K8g2K/Ysdiu2YjYp9iz2Kog2KfYsiDYotmGINmF24zigIzar9iw2LHYrwpjb25zdCBS
RUxBWSA9IChEZW5vLmVudi5nZXQoIlBQTFhfUkVMQVkiKSB8fCAiIikudHJpbSgpOwpjb25zdCBS
RUxBWV9LRVkgPSBEZW5vLmVudi5nZXQoIlBQTFhfUkVMQVlfS0VZIikgfHwgIiI7CmNvbnN0IE1P
REVMUyA9IHsKICAiZ3B0LWltYWdlLTIuNi1zdW5idXJzdCI6IDI2LAogICJncHQtaW1hZ2UtMi42
LWZsYXJlIjogMjYsCiAgImdwdC1pbWFnZS0yLjUtc3VuYnVyc3QiOiAyNSwKICAiZ3B0LWltYWdl
LTIuNS1mbGFyZSI6IDI1Cn07CmNvbnN0IFFVQUxJVFkgPSBbImF1dG8iLCAibG93IiwgIm1lZGl1
bSIsICJoaWdoIiwgInhoaWdoIiwgIm1heCJdOwpjb25zdCBDT01QTEVYSVRZID0gWyJsb3ciLCAi
bWVkaXVtIiwgImhpZ2giXTsKY29uc3QgTUlNRSA9IHsgcG5nOiAiaW1hZ2UvcG5nIiwganBlZzog
ImltYWdlL2pwZWciLCB3ZWJwOiAiaW1hZ2Uvd2VicCIsIHN2ZzogImltYWdlL3N2Zyt4bWwiLCBn
aWY6ICJpbWFnZS9naWYiIH07CmNvbnN0IE1BWF9QUk9NUFQgPSA0ZTM7CmNvbnN0IFRJTUVPVVRf
TVMgPSAyOGU0OwpsZXQgcnVubmluZyA9IDA7CgpmdW5jdGlvbiBzaXplRXJyb3IocykgewogIGlm
IChzID09PSAiYXV0byIpIHJldHVybiAiIjsKICBjb25zdCBtID0gL14oXGR7Myw0fSl4KFxkezMs
NH0pJC8uZXhlYyhzKTsKICBpZiAoIW0pIHJldHVybiAi2KfZhtiv2KfYstmH4oCM24wg2KrYtdmI
24zYsSDZhtin2YXYudiq2KjYsSDYp9iz2KouIjsKICBjb25zdCB3ID0gTnVtYmVyKG1bMV0pLCBo
ID0gTnVtYmVyKG1bMl0pOwogIGlmICh3ICUgMTYgfHwgaCAlIDE2KSByZXR1cm4gIti32YjZhCDZ
iCDYudix2LYg2KjYp9uM2K8g2YXYttix2Kgg27HbtiDYqNin2LTZhtivLiI7CiAgaWYgKHcgPiAz
ODQwIHx8IGggPiAzODQwKSByZXR1cm4gItmH2LEg2LbZhNi5INit2K/Yp9qp2KvYsSDbs9u427Tb
sCDZvtuM2qnYs9mEINin2LPYqi4iOwogIGNvbnN0IHB4ID0gdyAqIGg7CiAgaWYgKHB4IDwgNjU1
MzYwIHx8IHB4ID4gODI5NDQwMCkgcmV0dXJuICLYqti52K/Yp9ivINqp2YQg2b7bjNqp2LPZhOKA
jNmH2Kcg2K7Yp9ix2Kwg2KfYsiDZhdit2K/ZiNiv2Ycg2KfYs9iqLiI7CiAgY29uc3QgciA9IHcg
LyBoOwogIGlmIChyID4gMyB8fCByIDwgMSAvIDMpIHJldHVybiAi2YbYs9io2Kog2LfZiNmEINio
2Ycg2LnYsdi2INio2KfbjNivINio24zZhiDbsSDYqNmHINuzINmIINuzINio2Ycg27Eg2KjYp9i0
2K8uIjsKICByZXR1cm4gIiI7Cn0KYXN5bmMgZnVuY3Rpb24gaXNBZG1pbih0b2tlbikgewogIGlm
ICghU0JfVVJMKSByZXR1cm4gZmFsc2U7CiAgY29uc3QgY3RsID0gbmV3IEFib3J0Q29udHJvbGxl
cigpOwogIGNvbnN0IHRpbWVyID0gc2V0VGltZW91dCgoKSA9PiBjdGwuYWJvcnQoKSwgOGUzKTsK
ICB0cnkgewogICAgY29uc3QgciA9IGF3YWl0IGZldGNoKFNCX1VSTCArICIvcmVzdC92MS9ycGMv
YWRtaW5fY2hlY2siLCB7CiAgICAgIG1ldGhvZDogIlBPU1QiLAogICAgICBoZWFkZXJzOiB7ICJD
b250ZW50LVR5cGUiOiAiYXBwbGljYXRpb24vanNvbiIsIGFwaWtleTogImFub24iIH0sCiAgICAg
IGJvZHk6IEpTT04uc3RyaW5naWZ5KHsgcF90b2tlbjogdG9rZW4gfSksCiAgICAgIHNpZ25hbDog
Y3RsLnNpZ25hbAogICAgfSk7CiAgICBpZiAoIXIub2spIHJldHVybiBmYWxzZTsKICAgIHJldHVy
biBhd2FpdCByLmpzb24oKSA9PT0gdHJ1ZTsKICB9IGNhdGNoIHsKICAgIHJldHVybiBmYWxzZTsK
ICB9IGZpbmFsbHkgewogICAgY2xlYXJUaW1lb3V0KHRpbWVyKTsKICB9Cn0KZnVuY3Rpb24gd2h5
RmFpbGVkKHN0YXR1cywgY29kZSwgbXNnKSB7CiAgY29uc3QgbSA9IFN0cmluZyhtc2cgfHwgIiIp
OwogIGlmIChjb2RlID09PSAibW9kZXJhdGlvbl9ibG9ja2VkIiB8fCAvc2FmZXR5IHN5c3RlbXxt
b2RlcmF0aW9uL2kudGVzdChtKSkgcmV0dXJuICLYr9ix2K7ZiNin2LPYqiDYqtmI2LPYtyDZgduM
2YTYqtixINin24zZhdmG24wgT3BlbkFJINix2K8g2LTYry4g2YXYqtmGINix2Kcg2KrYutuM24zY
sSDYqNiv2YcuIjsKICBpZiAoc3RhdHVzID09PSA0MDEpIHJldHVybiAi2qnZhNuM2K8gT3BlbkFJ
INix2YjbjCDYs9ix2YjYsSDZgtio2YjZhCDZhti02K8uINqp2YTbjNivINix2Kcg2KjYsdix2LPb
jCDaqdmGLiI7CiAgaWYgKHN0YXR1cyA9PT0gNDAyIHx8IGNvZGUgPT09ICJpbnN1ZmZpY2llbnRf
cXVvdGEiIHx8IGNvZGUgPT09ICJiaWxsaW5nX2hhcmRfbGltaXRfcmVhY2hlZCIgfHwgL3F1b3Rh
fGJpbGxpbmcvaS50ZXN0KG0pKSByZXR1cm4gItin2LnYqtio2KfYsSDYrdiz2KfYqCBPcGVuQUkg
2KrZhdin2YUg2LTYr9mHINuM2Kcg2KjZhyDYs9mC2YEg2LHYs9uM2K/ZhyDYp9iz2KouIjsKICBp
ZiAoc3RhdHVzID09PSA0MDMpIHJldHVybiAiT3BlbkFJINiv2LPYqtix2LPbjCDYsdinINix2K8g
2qnYsdivLiDZhdmF2qnZhiDYp9iz2KogwqvYqtij24zbjNivINiz2KfYstmF2KfZhsK7IChPcmdh
bml6YXRpb24gVmVyaWZpY2F0aW9uKSDZhNin2LLZhSDYqNin2LTYryDbjNinINin24zZhiDZhdiv
2YQg2KjYsdin24wg2K3Ys9in2Kgg2KjYp9iyINmG2LTYr9mHINio2KfYtNivLiI7CiAgaWYgKHN0
YXR1cyA9PT0gNDA0KSByZXR1cm4gItin24zZhiDZhdiv2YQg2KjYsdin24wg2KfbjNmGINqp2YTb
jNivINiv2LEg2K/Ys9iq2LHYsyDZhtuM2LPYqi4iOwogIGlmIChzdGF0dXMgPT09IDQyOSkgcmV0
dXJuICLYs9mC2YEg2KrYudiv2KfYryDYr9ix2K7ZiNin2LPYqiBPcGVuQUkg2b7YsSDYtNiv2YfY
myDaqdmF24wg2KjYudivINiv2YjYqNin2LHZhyDYqNiy2YYuIjsKICBpZiAoc3RhdHVzID09PSA0
MDApIHJldHVybiAiT3BlbkFJINiq2YbYuNuM2YXYp9iqINuM2Kcg2YXYqtmGINix2Kcg2YbZvtiw
24zYsdmB2KouIjsKICBpZiAoc3RhdHVzID49IDUwMCkgcmV0dXJuICLYs9ix2YjbjNizIE9wZW5B
SSDYrti32Kcg2K/Yp9iv2Jsg2K/ZiNio2KfYsdmHINiq2YTYp9i0INqp2YYuIjsKICByZXR1cm4g
Itiq2YjZhNuM2K8g2KrYtdmI24zYsSDYp9mG2KzYp9mFINmG2LTYry4iOwp9CmFzeW5jIGZ1bmN0
aW9uIGdlbmVyYXRlKHApIHsKICBjb25zdCBrZXkgPSAoRGVuby5lbnYuZ2V0KCJPUEVOQUlfQVBJ
X0tFWSIpIHx8ICIiKS50cmltKCk7CiAgaWYgKCFrZXkpIHJldHVybiB7IGVycm9yOiAi2qnZhNuM
2K8gT3BlbkFJINix2YjbjCDYs9ix2YjYsSDYqtmG2LjbjNmFINmG2LTYr9mHINin2LPYqi4iIH07
CiAgY29uc3QgYm9keSA9IHsgbW9kZWw6IHAubW9kZWwsIHByb21wdDogcC5wcm9tcHQsIHNpemU6
IHAuc2l6ZSwgcXVhbGl0eTogcC5xdWFsaXR5LCBvdXRwdXRfZm9ybWF0OiBwLmZvcm1hdCwgbjog
cC5uIH07CiAgaWYgKHAuYmFja2dyb3VuZCAhPT0gImF1dG8iKSBib2R5LmJhY2tncm91bmQgPSBw
LmJhY2tncm91bmQ7CiAgaWYgKHAuY29tcGxleGl0eSkgYm9keS5jb21wbGV4aXR5ID0gcC5jb21w
bGV4aXR5OwogIGNvbnN0IGN0bCA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTsKICBjb25zdCB0aW1l
ciA9IHNldFRpbWVvdXQoKCkgPT4gY3RsLmFib3J0KCksIFRJTUVPVVRfTVMpOwogIGNvbnN0IHQw
ID0gRGF0ZS5ub3coKTsKICBsZXQgcmVzOwogIGNvbnN0IGhlYWRlcnMgPSB7ICJjb250ZW50LXR5
cGUiOiAiYXBwbGljYXRpb24vanNvbiIsIGF1dGhvcml6YXRpb246ICJCZWFyZXIgIiArIGtleSB9
OwogIGlmIChSRUxBWSkgewogICAgaGVhZGVyc1sieC1yZWxheS10YXJnZXQiXSA9IFVSTF9HRU47
CiAgICBoZWFkZXJzWyJ4LXJlbGF5LWtleSJdID0gUkVMQVlfS0VZOwogIH0KICB0cnkgewogICAg
cmVzID0gYXdhaXQgZmV0Y2goUkVMQVkgfHwgVVJMX0dFTiwgewogICAgICBtZXRob2Q6ICJQT1NU
IiwKICAgICAgaGVhZGVycywKICAgICAgYm9keTogSlNPTi5zdHJpbmdpZnkoYm9keSksCiAgICAg
IHNpZ25hbDogY3RsLnNpZ25hbAogICAgfSk7CiAgfSBjYXRjaCAoZSkgewogICAgY29uc29sZS5l
cnJvcigibGFiaW1nIG5ldHdvcmsiLCBTdHJpbmcoZSAmJiBlLm5hbWUgfHwgZSkuc2xpY2UoMCwg
NjApLCAiYWZ0ZXI9IiArIChEYXRlLm5vdygpIC0gdDApICsgIm1zIik7CiAgICByZXR1cm4geyBl
cnJvcjogY3RsLnNpZ25hbC5hYm9ydGVkID8gItiq2YjZhNuM2K8g2KrYtdmI24zYsSDYqNuM2LQg
2KfYsiDYrdivINi32YjZhCDaqdi024zYryDZiCDZgti32Lkg2LTYry4g2qnbjNmB24zYqiDbjNin
INin2YbYr9in2LLZhyDYsdinINqp2YXYqtixINqp2YYuIiA6ICLYqNmHIE9wZW5BSSDZiNi12YQg
2YbYtNivLiDYr9mI2KjYp9ix2Ycg2KrZhNin2LQg2qnZhi4iIH07CiAgfSBmaW5hbGx5IHsKICAg
IGNsZWFyVGltZW91dCh0aW1lcik7CiAgfQogIGxldCByYXcgPSAiIjsKICB0cnkgewogICAgcmF3
ID0gYXdhaXQgcmVzLnRleHQoKTsKICB9IGNhdGNoIHsKICAgIHJldHVybiB7IGVycm9yOiAi2b7Y
p9iz2K4gT3BlbkFJINmG24zZhdmH4oCM2qnYp9ix2Ycg2YLYt9i5INi02K8uINiv2YjYqNin2LHZ
hyDYqtmE2KfYtCDaqdmGLiIgfTsKICB9CiAgbGV0IGogPSBudWxsOwogIHRyeSB7CiAgICBqID0g
SlNPTi5wYXJzZShyYXcpOwogIH0gY2F0Y2ggewogIH0KICBpZiAoIXJlcy5vaykgewogICAgY29u
c3QgZSA9IGogJiYgai5lcnJvciAmJiB0eXBlb2Ygai5lcnJvciA9PT0gIm9iamVjdCIgPyBqLmVy
cm9yIDoge307CiAgICBjb25zdCBkZXRhaWwgPSBTdHJpbmcoZS5tZXNzYWdlIHx8IHJhdykucmVw
bGFjZSgvXHMrL2csICIgIikuc2xpY2UoMCwgMzAwKTsKICAgIGNvbnNvbGUuZXJyb3IoImxhYmlt
ZyB1cHN0cmVhbSIsIHJlcy5zdGF0dXMsIFN0cmluZyhlLmNvZGUgfHwgZS50eXBlIHx8ICIiKS5z
bGljZSgwLCA2MCksIGRldGFpbC5zbGljZSgwLCAxNjApKTsKICAgIGNvbnN0IGh0bWwgPSAvXlxz
KjwvLnRlc3QocmF3KSB8fCAvdGV4dFwvKGh0bWx8cGxhaW4pL2kudGVzdChyZXMuaGVhZGVycy5n
ZXQoImNvbnRlbnQtdHlwZSIpIHx8ICIiKTsKICAgIGlmIChyZXMuc3RhdHVzID09PSA0MDMgJiYg
L2hvc3Qgbm90IGFsbG93ZWQvaS50ZXN0KHJhdykpIHJldHVybiB7IGVycm9yOiAi2YjYp9iz2LfZ
h+KAjNuMIFZlcmNlbCDZh9mG2YjYsiDYqNix2KfbjCBPcGVuQUkg2KjZh+KAjNix2YjYsiDZhti0
2K/ZhyDYp9iz2KogKNmB2KfbjNmEIGFwaS9yZWxheS5qcyDYsdinINiv2LEg2q/bjNiq4oCM2YfY
p9ioINio2q/YsNin2LEg2Ygg2LXYqNixINqp2YYgVmVyY2VsINiv2YjYqNin2LHZhyDYqNiz2KfY
stivKS4iLCBkZXRhaWw6ICJob3N0IG5vdCBhbGxvd2VkIiB9OwogICAgaWYgKHJlcy5zdGF0dXMg
PT09IDQwMyAmJiAvXmZvcmJpZGRlbi9pLnRlc3QocmF3LnRyaW0oKSkpIHJldHVybiB7IGVycm9y
OiAi2qnZhNuM2K8g2YjYp9iz2LfZhyAoUFBMWF9SRUxBWV9LRVkpINio2Kcg2qnZhNuM2K8g2LHZ
iNuMIFZlcmNlbCDbjNqp24wg2YbbjNiz2KouIiwgZGV0YWlsOiAicmVsYXkgZm9yYmlkZGVuIiB9
OwogICAgaWYgKHJlcy5zdGF0dXMgPT09IDQwMyAmJiBodG1sKSByZXR1cm4geyBlcnJvcjogItmI
2KfYs9i32Ycg2K/Ysdiu2YjYp9iz2Kog2LHYpyDZhtm+2LDbjNix2YHYqi4g2KrZhti424zZhSDZ
iNin2LPYt9mHINix2Kcg2KjYsdix2LPbjCDaqdmGLiIsIGRldGFpbDogZGV0YWlsLnNsaWNlKDAs
IDEyMCkgfTsKICAgIGlmIChyZXMuc3RhdHVzID09PSA1MDIgJiYgL15yZWxheSBlcnJvci9pLnRl
c3QocmF3LnRyaW0oKSkpIHJldHVybiB7IGVycm9yOiAi2YjYp9iz2LfZhyDYqNmHIE9wZW5BSSDZ
iNi12YQg2YbYtNivLiDYr9mI2KjYp9ix2Ycg2KrZhNin2LQg2qnZhi4iLCBkZXRhaWw6IHJhdy5z
bGljZSgwLCAxNjApIH07CiAgICByZXR1cm4geyBlcnJvcjogd2h5RmFpbGVkKHJlcy5zdGF0dXMs
IGUuY29kZSwgZGV0YWlsKSArICIgKEhUVFAgIiArIHJlcy5zdGF0dXMgKyAiKSIsIGRldGFpbCB9
OwogIH0KICBjb25zdCBsaXN0ID0gQXJyYXkuaXNBcnJheShqICYmIGouZGF0YSkgPyBqLmRhdGEu
bWFwKCh4KSA9PiB4ICYmIHR5cGVvZiB4LmI2NF9qc29uID09PSAic3RyaW5nIiA/IHguYjY0X2pz
b24gOiAiIikuZmlsdGVyKEJvb2xlYW4pIDogW107CiAgaWYgKCFsaXN0Lmxlbmd0aCkgcmV0dXJu
IHsgZXJyb3I6ICJPcGVuQUkg2KrYtdmI24zYsduMINio2LHZhtqv2LHYr9in2YbYry4iLCBkZXRh
aWw6IHJhdy5zbGljZSgwLCAyMDApLnJlcGxhY2UoL1xzKy9nLCAiICIpIH07CiAgY29uc3QgdSA9
IGoudXNhZ2UgJiYgdHlwZW9mIGoudXNhZ2UgPT09ICJvYmplY3QiID8gai51c2FnZSA6IHt9Owog
IGNvbnN0IG51bSA9ICh2KSA9PiBOdW1iZXIuaXNGaW5pdGUoTnVtYmVyKHYpKSA/IE51bWJlcih2
KSA6IHZvaWQgMDsKICByZXR1cm4geyBpbWc6IGxpc3QsIG1pbWU6IE1JTUVbcC5mb3JtYXRdIHx8
ICJpbWFnZS9wbmciLCBtczogRGF0ZS5ub3coKSAtIHQwLCB1c2FnZTogeyBpbjogbnVtKHUuaW5w
dXRfdG9rZW5zKSwgb3V0OiBudW0odS5vdXRwdXRfdG9rZW5zKSwgdG90YWw6IG51bSh1LnRvdGFs
X3Rva2VucykgfSB9Owp9CkRlbm8uc2VydmUoYXN5bmMgKHJlcSkgPT4gewogIGlmIChyZXEubWV0
aG9kID09PSAiT1BUSU9OUyIpIHJldHVybiBuZXcgUmVzcG9uc2UobnVsbCwgeyBzdGF0dXM6IDIw
NCwgaGVhZGVyczogQ09SUyB9KTsKICBpZiAocmVxLm1ldGhvZCAhPT0gIlBPU1QiKSByZXR1cm4g
anNvbih7IGVycm9yOiAi2LHZiNi0INiv2LHYrtmI2KfYs9iqINmG2KfZhdi52KrYqNixINin2LPY
qi4iIH0sIDQwNSk7CiAgaWYgKCFTQl9VUkwpIHJldHVybiBqc29uKHsgZXJyb3I6ICLYqtmG2Ljb
jNmF2KfYqiDYs9ix2YjYsSDaqdin2YXZhCDZhtuM2LPYqi4iIH0sIDUwMCk7CiAgbGV0IGI7CiAg
dHJ5IHsKICAgIGIgPSBhd2FpdCByZXEuanNvbigpOwogIH0gY2F0Y2ggewogICAgcmV0dXJuIGpz
b24oeyBlcnJvcjogItiv2LHYrtmI2KfYs9iqINmG2KfZhdi52KrYqNixINin2LPYqi4iIH0sIDQw
MCk7CiAgfQogIGNvbnN0IHRva2VuID0gU3RyaW5nKGIgJiYgYi50b2tlbiB8fCAiIik7CiAgaWYg
KCEvXlswLTlhLWZdezY0fSQvLnRlc3QodG9rZW4pKSByZXR1cm4ganNvbih7IGVycm9yOiAi2YjY
p9ix2K8g2K3Ys9in2Kgg2K7ZiNivINi02YjbjNivLiIsIGNvZGU6ICJub19zZXNzaW9uIiB9LCA0
MDEpOwogIGlmICghYXdhaXQgaXNBZG1pbih0b2tlbikpIHJldHVybiBqc29uKHsgZXJyb3I6ICLY
p9uM2YYg2KjYrti0INmB2YLYtyDYqNix2KfbjCDZhdiv24zYsSDYp9iz2KouIiwgY29kZTogImZv
cmJpZGRlbiIgfSwgNDAzKTsKICBpZiAoYiAmJiBiLmFjdGlvbiA9PT0gInBpbmciKSByZXR1cm4g
anNvbih7IG9rOiB0cnVlLCBtb2RlbHM6IE9iamVjdC5rZXlzKE1PREVMUyksIGtleTogISEoRGVu
by5lbnYuZ2V0KCJPUEVOQUlfQVBJX0tFWSIpIHx8ICIiKS50cmltKCkgfSk7CiAgaWYgKCFiIHx8
IGIuYWN0aW9uICE9PSAiaW1hZ2UiKSByZXR1cm4ganNvbih7IGVycm9yOiAi2K/Ysdiu2YjYp9iz
2Kog2YbYp9mF2LnYqtio2LEg2KfYs9iqLiIgfSwgNDAwKTsKICBjb25zdCBtb2RlbCA9IFN0cmlu
ZyhiLm1vZGVsIHx8ICIiKTsKICBpZiAoIU9iamVjdC5wcm90b3R5cGUuaGFzT3duUHJvcGVydHku
Y2FsbChNT0RFTFMsIG1vZGVsKSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItin24zZhiDZhdiv2YQg
2K/YsSDZgdmH2LHYs9iqINmG24zYs9iqLiIgfSwgNDAwKTsKICBjb25zdCB2ID0gTU9ERUxTW21v
ZGVsXTsKICBjb25zdCBwcm9tcHQgPSBTdHJpbmcoYi5wcm9tcHQgfHwgIiIpLnRyaW0oKTsKICBp
ZiAoIXByb21wdCkgcmV0dXJuIGpzb24oeyBlcnJvcjogItiq2YjYtduM2YEg2KrYtdmI24zYsSDY
sdinINio2YbZiNuM2LMuIiB9LCA0MDApOwogIGlmIChwcm9tcHQubGVuZ3RoID4gTUFYX1BST01Q
VCkgcmV0dXJuIGpzb24oeyBlcnJvcjogItmF2KrZhiDYqNuM2LQg2KfYsiDYrdivINio2YTZhtiv
INin2LPYqiAo2K3Yr9in2qnYq9ixINu027DbsNuwINmG2YjbjNiz2YcpLiIgfSwgNDAwKTsKICBj
b25zdCBzaXplID0gU3RyaW5nKGIuc2l6ZSB8fCAiYXV0byIpOwogIGNvbnN0IHNlID0gc2l6ZUVy
cm9yKHNpemUpOwogIGlmIChzZSkgcmV0dXJuIGpzb24oeyBlcnJvcjogc2UgfSwgNDAwKTsKICBj
b25zdCBxdWFsaXR5ID0gU3RyaW5nKGIucXVhbGl0eSB8fCAibWVkaXVtIik7CiAgaWYgKCFRVUFM
SVRZLmluY2x1ZGVzKHF1YWxpdHkpKSByZXR1cm4ganNvbih7IGVycm9yOiAi2qnbjNmB24zYqiDZ
htin2YXYudiq2KjYsSDYp9iz2KouIiB9LCA0MDApOwogIGNvbnN0IGZvcm1hdCA9IFN0cmluZyhi
LmZvcm1hdCB8fCAicG5nIik7CiAgY29uc3Qgb2tGb3JtYXRzID0gdiA+PSAyNiA/IFsicG5nIiwg
ImpwZWciLCAid2VicCIsICJzdmciLCAiZ2lmIl0gOiBbInBuZyIsICJqcGVnIiwgIndlYnAiXTsK
ICBpZiAoIW9rRm9ybWF0cy5pbmNsdWRlcyhmb3JtYXQpKSByZXR1cm4ganNvbih7IGVycm9yOiAi
2KfbjNmGINmC2KfZhNioINio2LHYp9uMINin24zZhiDZhdiv2YQg2b7YtNiq24zYqNin2YbbjCDZ
htmF24zigIzYtNmI2K8uIiB9LCA0MDApOwogIGxldCBuID0gTWF0aC5mbG9vcihOdW1iZXIoYi5u
KSB8fCAxKTsKICBuID0gTWF0aC5tYXgoMSwgTWF0aC5taW4oNCwgbikpOwogIGlmIChmb3JtYXQg
PT09ICJzdmciKSBuID0gMTsKICBjb25zdCBiYWNrZ3JvdW5kID0gU3RyaW5nKGIuYmFja2dyb3Vu
ZCB8fCAiYXV0byIpOwogIGlmICghWyJhdXRvIiwgInRyYW5zcGFyZW50IiwgIm9wYXF1ZSJdLmlu
Y2x1ZGVzKGJhY2tncm91bmQpKSByZXR1cm4ganNvbih7IGVycm9yOiAi2b7Ys+KAjNiy2YXbjNmG
2Ycg2YbYp9mF2LnYqtio2LEg2KfYs9iqLiIgfSwgNDAwKTsKICBpZiAoYmFja2dyb3VuZCA9PT0g
InRyYW5zcGFyZW50IiAmJiAhKGZvcm1hdCA9PT0gInBuZyIgfHwgZm9ybWF0ID09PSAid2VicCIp
KSByZXR1cm4ganNvbih7IGVycm9yOiAi2b7Ys+KAjNiy2YXbjNmG2YfigIzbjCDYtNmB2KfZgSDZ
gdmC2Lcg2KjYpyBQTkcg24zYpyBXZWJQINmF2YXaqdmGINin2LPYqi4iIH0sIDQwMCk7CiAgbGV0
IGNvbXBsZXhpdHkgPSAiIjsKICBpZiAodiA+PSAyNiAmJiBiLmNvbXBsZXhpdHkpIHsKICAgIGNv
bXBsZXhpdHkgPSBTdHJpbmcoYi5jb21wbGV4aXR5KTsKICAgIGlmICghQ09NUExFWElUWS5pbmNs
dWRlcyhjb21wbGV4aXR5KSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItmF2YLYr9in2LEg2b7bjNqG
24zYr9qv24wg2YbYp9mF2LnYqtio2LEg2KfYs9iqLiIgfSwgNDAwKTsKICB9CiAgaWYgKHJ1bm5p
bmcgPj0gMikgcmV0dXJuIGpzb24oeyBlcnJvcjogItiv2Ygg2KrYtdmI24zYsSDZh9mF4oCM2LLZ
hdin2YYg2K/YsSDYrdin2YQg2LPYp9iu2Kog2KfYs9iq2Jsg2qnZhduMINi12KjYsSDaqdmGLiIg
fSwgNDI5KTsKICBjb25zdCBwYXJhbXMgPSB7IG1vZGVsLCBwcm9tcHQsIHNpemUsIHF1YWxpdHks
IGZvcm1hdCwgbiwgYmFja2dyb3VuZCwgY29tcGxleGl0eSB9OwogIHJ1bm5pbmcrKzsKICBjb25z
dCBlbmMgPSBuZXcgVGV4dEVuY29kZXIoKTsKICBsZXQgY2xvc2VkID0gZmFsc2U7CiAgY29uc3Qg
c3RyZWFtID0gbmV3IFJlYWRhYmxlU3RyZWFtKHsKICAgIGFzeW5jIHN0YXJ0KGN0cmwpIHsKICAg
ICAgY29uc3Qgc2VuZCA9IChvKSA9PiB7CiAgICAgICAgaWYgKGNsb3NlZCkgcmV0dXJuOwogICAg
ICAgIHRyeSB7CiAgICAgICAgICBjdHJsLmVucXVldWUoZW5jLmVuY29kZSgiZGF0YTogIiArIEpT
T04uc3RyaW5naWZ5KG8pICsgIlxuXG4iKSk7CiAgICAgICAgfSBjYXRjaCB7CiAgICAgICAgICBj
bG9zZWQgPSB0cnVlOwogICAgICAgIH0KICAgICAgfTsKICAgICAgY29uc3QgaGIgPSBzZXRJbnRl
cnZhbCgoKSA9PiB7CiAgICAgICAgaWYgKGNsb3NlZCkgcmV0dXJuOwogICAgICAgIHRyeSB7CiAg
ICAgICAgICBjdHJsLmVucXVldWUoZW5jLmVuY29kZSgiOiBwaW5nXG5cbiIpKTsKICAgICAgICB9
IGNhdGNoIHsKICAgICAgICAgIGNsb3NlZCA9IHRydWU7CiAgICAgICAgfQogICAgICB9LCAxNWUz
KTsKICAgICAgdHJ5IHsKICAgICAgICBzZW5kKHsgc3RhcnRlZDogdHJ1ZSB9KTsKICAgICAgICBz
ZW5kKGF3YWl0IGdlbmVyYXRlKHBhcmFtcykpOwogICAgICB9IGNhdGNoIChlKSB7CiAgICAgICAg
Y29uc29sZS5lcnJvcigibGFiaW1nIGNyYXNoIiwgU3RyaW5nKGUpLnNsaWNlKDAsIDEyMCkpOwog
ICAgICAgIHNlbmQoeyBlcnJvcjogItiu2LfYp9uMINi624zYsdmF2YbYqti42LHZhyDYr9ixINiz
2LHZiNixLiIgfSk7CiAgICAgIH0gZmluYWxseSB7CiAgICAgICAgY2xlYXJJbnRlcnZhbChoYik7
CiAgICAgICAgcnVubmluZy0tOwogICAgICAgIHRyeSB7CiAgICAgICAgICBjdHJsLmNsb3NlKCk7
CiAgICAgICAgfSBjYXRjaCB7CiAgICAgICAgfQogICAgICB9CiAgICB9LAogICAgY2FuY2VsKCkg
ewogICAgICBjbG9zZWQgPSB0cnVlOwogICAgfQogIH0pOwogIHJldHVybiBuZXcgUmVzcG9uc2Uo
c3RyZWFtLCB7IHN0YXR1czogMjAwLCBoZWFkZXJzOiB7IC4uLkNPUlMsICJDb250ZW50LVR5cGUi
OiAidGV4dC9ldmVudC1zdHJlYW07IGNoYXJzZXQ9dXRmLTgiLCAiQ2FjaGUtQ29udHJvbCI6ICJu
by1jYWNoZSwgbm8tdHJhbnNmb3JtIiwgIlgtQWNjZWwtQnVmZmVyaW5nIjogIm5vIiB9IH0pOwp9
KTsK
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

echo "[6/6] checking that this server can reach OpenAI with your key (same route the site uses)"
cat > "$T/oai-test.js" <<'PZTEST_END'
require(process.argv[2]);
const ids = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare"];
(async () => {
  const key = process.env.OPENAI_API_KEY || "";
  let ok = 0;
  for (const id of ids) {
    let line;
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
      const target = "https://api.openai.com/v1/models/" + id, relay = (process.env.PPLX_RELAY || "").trim();
      const hh = { authorization: "Bearer " + key };
      if (relay) { hh["x-relay-target"] = target; hh["x-relay-key"] = process.env.PPLX_RELAY_KEY || ""; }
      const r = await fetch(relay || target, { headers: hh, signal: ctl.signal });
      clearTimeout(t);
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { /* not json */ }
      const msg = j && j.error && j.error.message ? String(j.error.message).split(key).join("***").replace(/\s+/g, " ").slice(0, 110) : "";
      const html = /^\s*</.test(txt);
      if (r.status === 200) { line = "OK"; ok++; }
      else if (r.status === 401) line = "KEY REJECTED (401) " + msg;
      else if (r.status === 403 && /host not allowed/i.test(txt)) line = "RELAY NOT UPDATED (403): upload api/relay.js to GitHub, wait ~1 minute for Vercel, then run this installer again";
      else if (r.status === 403 && /^forbidden/i.test(txt.trim())) line = "RELAY KEY MISMATCH (403): PPLX_RELAY_KEY here differs from RELAY_KEY on Vercel";
      else if (r.status === 403) line = html ? "RELAY REFUSED (403): " + txt.replace(/\s+/g, " ").slice(0, 60) : "BLOCKED (403) " + msg;
      else if (r.status === 404) line = "NOT AVAILABLE to this key (404) " + msg;
      else line = "HTTP " + r.status + " " + msg;
    } catch (e) { line = "NO CONNECTION (" + String((e && e.cause && e.cause.code) || (e && e.name) || e).slice(0, 40) + ")"; }
    console.log("  " + id + ": " + line);
  }
  console.log("  RESULT " + ok + "/4");
  process.exit(0);
})();
PZTEST_END
if [ -n "$(getv PPLX_RELAY)" ]; then echo "  (route: Vercel relay)"; else echo "  WARN: PPLX_RELAY is not set; trying the other route (OpenAI usually refuses Iranian IPs)"; fi
R=$(OPENAI_API_KEY="$(getv OPENAI_API_KEY)" PPLX_RELAY="$(getv PPLX_RELAY)" PPLX_RELAY_KEY="$(getv PPLX_RELAY_KEY)" AI_RELAY="$(getv AI_RELAY)" AI_RELAY_KEY="$(getv AI_RELAY_KEY)" "$NODE" "$T/oai-test.js" "$APP/deno-shim.js" 2>&1)
echo "$R"
case "$R" in *"RESULT 4/4"*) echo "DONE: installed, and all 4 models answer from this server. Now upload app.js and run pz-front.";;
  *"RESULT 0/4"*) echo "DONE with a problem: installed, but this server cannot use the image models yet (see the lines above). Send me those lines (they contain no key).";;
  *) echo "DONE with a partial result: installed; some models are not available to this key (see above). The site will still work for the ones marked OK.";; esac
echo "Undo if ever needed:  cp /root/server.js.bak-labimg $S && rm -f $F && $RESTART"
