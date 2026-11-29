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
L2FwaS5vcGVuYWkuY29tL3YxL2ltYWdlcy9nZW5lcmF0aW9ucyI7CmNvbnN0IE1PREVMUyA9IHsK
ICAiZ3B0LWltYWdlLTIuNi1zdW5idXJzdCI6IDI2LAogICJncHQtaW1hZ2UtMi42LWZsYXJlIjog
MjYsCiAgImdwdC1pbWFnZS0yLjUtc3VuYnVyc3QiOiAyNSwKICAiZ3B0LWltYWdlLTIuNS1mbGFy
ZSI6IDI1Cn07CmNvbnN0IFFVQUxJVFkgPSBbImF1dG8iLCAibG93IiwgIm1lZGl1bSIsICJoaWdo
IiwgInhoaWdoIiwgIm1heCJdOwpjb25zdCBDT01QTEVYSVRZID0gWyJsb3ciLCAibWVkaXVtIiwg
ImhpZ2giXTsKY29uc3QgTUlNRSA9IHsgcG5nOiAiaW1hZ2UvcG5nIiwganBlZzogImltYWdlL2pw
ZWciLCB3ZWJwOiAiaW1hZ2Uvd2VicCIsIHN2ZzogImltYWdlL3N2Zyt4bWwiLCBnaWY6ICJpbWFn
ZS9naWYiIH07CmNvbnN0IE1BWF9QUk9NUFQgPSA0ZTM7CmNvbnN0IFRJTUVPVVRfTVMgPSAyOGU0
OwpsZXQgcnVubmluZyA9IDA7CgpmdW5jdGlvbiBzaXplRXJyb3IocykgewogIGlmIChzID09PSAi
YXV0byIpIHJldHVybiAiIjsKICBjb25zdCBtID0gL14oXGR7Myw0fSl4KFxkezMsNH0pJC8uZXhl
YyhzKTsKICBpZiAoIW0pIHJldHVybiAi2KfZhtiv2KfYstmH4oCM24wg2KrYtdmI24zYsSDZhtin
2YXYudiq2KjYsSDYp9iz2KouIjsKICBjb25zdCB3ID0gTnVtYmVyKG1bMV0pLCBoID0gTnVtYmVy
KG1bMl0pOwogIGlmICh3ICUgMTYgfHwgaCAlIDE2KSByZXR1cm4gIti32YjZhCDZiCDYudix2LYg
2KjYp9uM2K8g2YXYttix2Kgg27HbtiDYqNin2LTZhtivLiI7CiAgaWYgKHcgPiAzODQwIHx8IGgg
PiAzODQwKSByZXR1cm4gItmH2LEg2LbZhNi5INit2K/Yp9qp2KvYsSDbs9u427TbsCDZvtuM2qnY
s9mEINin2LPYqi4iOwogIGNvbnN0IHB4ID0gdyAqIGg7CiAgaWYgKHB4IDwgNjU1MzYwIHx8IHB4
ID4gODI5NDQwMCkgcmV0dXJuICLYqti52K/Yp9ivINqp2YQg2b7bjNqp2LPZhOKAjNmH2Kcg2K7Y
p9ix2Kwg2KfYsiDZhdit2K/ZiNiv2Ycg2KfYs9iqLiI7CiAgY29uc3QgciA9IHcgLyBoOwogIGlm
IChyID4gMyB8fCByIDwgMSAvIDMpIHJldHVybiAi2YbYs9io2Kog2LfZiNmEINio2Ycg2LnYsdi2
INio2KfbjNivINio24zZhiDbsSDYqNmHINuzINmIINuzINio2Ycg27Eg2KjYp9i02K8uIjsKICBy
ZXR1cm4gIiI7Cn0KYXN5bmMgZnVuY3Rpb24gaXNBZG1pbih0b2tlbikgewogIGlmICghU0JfVVJM
KSByZXR1cm4gZmFsc2U7CiAgY29uc3QgY3RsID0gbmV3IEFib3J0Q29udHJvbGxlcigpOwogIGNv
bnN0IHRpbWVyID0gc2V0VGltZW91dCgoKSA9PiBjdGwuYWJvcnQoKSwgOGUzKTsKICB0cnkgewog
ICAgY29uc3QgciA9IGF3YWl0IGZldGNoKFNCX1VSTCArICIvcmVzdC92MS9ycGMvYWRtaW5fY2hl
Y2siLCB7CiAgICAgIG1ldGhvZDogIlBPU1QiLAogICAgICBoZWFkZXJzOiB7ICJDb250ZW50LVR5
cGUiOiAiYXBwbGljYXRpb24vanNvbiIsIGFwaWtleTogImFub24iIH0sCiAgICAgIGJvZHk6IEpT
T04uc3RyaW5naWZ5KHsgcF90b2tlbjogdG9rZW4gfSksCiAgICAgIHNpZ25hbDogY3RsLnNpZ25h
bAogICAgfSk7CiAgICBpZiAoIXIub2spIHJldHVybiBmYWxzZTsKICAgIHJldHVybiBhd2FpdCBy
Lmpzb24oKSA9PT0gdHJ1ZTsKICB9IGNhdGNoIHsKICAgIHJldHVybiBmYWxzZTsKICB9IGZpbmFs
bHkgewogICAgY2xlYXJUaW1lb3V0KHRpbWVyKTsKICB9Cn0KZnVuY3Rpb24gd2h5RmFpbGVkKHN0
YXR1cywgY29kZSwgbXNnKSB7CiAgY29uc3QgbSA9IFN0cmluZyhtc2cgfHwgIiIpOwogIGlmIChj
b2RlID09PSAibW9kZXJhdGlvbl9ibG9ja2VkIiB8fCAvc2FmZXR5IHN5c3RlbXxtb2RlcmF0aW9u
L2kudGVzdChtKSkgcmV0dXJuICLYr9ix2K7ZiNin2LPYqiDYqtmI2LPYtyDZgduM2YTYqtixINin
24zZhdmG24wgT3BlbkFJINix2K8g2LTYry4g2YXYqtmGINix2Kcg2KrYutuM24zYsSDYqNiv2Ycu
IjsKICBpZiAoc3RhdHVzID09PSA0MDEpIHJldHVybiAi2qnZhNuM2K8gT3BlbkFJINix2YjbjCDY
s9ix2YjYsSDZgtio2YjZhCDZhti02K8uINqp2YTbjNivINix2Kcg2KjYsdix2LPbjCDaqdmGLiI7
CiAgaWYgKHN0YXR1cyA9PT0gNDAyIHx8IGNvZGUgPT09ICJpbnN1ZmZpY2llbnRfcXVvdGEiIHx8
IGNvZGUgPT09ICJiaWxsaW5nX2hhcmRfbGltaXRfcmVhY2hlZCIgfHwgL3F1b3RhfGJpbGxpbmcv
aS50ZXN0KG0pKSByZXR1cm4gItin2LnYqtio2KfYsSDYrdiz2KfYqCBPcGVuQUkg2KrZhdin2YUg
2LTYr9mHINuM2Kcg2KjZhyDYs9mC2YEg2LHYs9uM2K/ZhyDYp9iz2KouIjsKICBpZiAoc3RhdHVz
ID09PSA0MDMpIHJldHVybiAiT3BlbkFJINiv2LPYqtix2LPbjCDYsdinINix2K8g2qnYsdivLiDZ
hdmF2qnZhiDYp9iz2KogwqvYqtij24zbjNivINiz2KfYstmF2KfZhsK7IChPcmdhbml6YXRpb24g
VmVyaWZpY2F0aW9uKSDZhNin2LLZhSDYqNin2LTYryDbjNinINin24zZhiDZhdiv2YQg2KjYsdin
24wg2K3Ys9in2Kgg2KjYp9iyINmG2LTYr9mHINio2KfYtNivLiI7CiAgaWYgKHN0YXR1cyA9PT0g
NDA0KSByZXR1cm4gItin24zZhiDZhdiv2YQg2KjYsdin24wg2KfbjNmGINqp2YTbjNivINiv2LEg
2K/Ys9iq2LHYsyDZhtuM2LPYqi4iOwogIGlmIChzdGF0dXMgPT09IDQyOSkgcmV0dXJuICLYs9mC
2YEg2KrYudiv2KfYryDYr9ix2K7ZiNin2LPYqiBPcGVuQUkg2b7YsSDYtNiv2YfYmyDaqdmF24wg
2KjYudivINiv2YjYqNin2LHZhyDYqNiy2YYuIjsKICBpZiAoc3RhdHVzID09PSA0MDApIHJldHVy
biAiT3BlbkFJINiq2YbYuNuM2YXYp9iqINuM2Kcg2YXYqtmGINix2Kcg2YbZvtiw24zYsdmB2Kou
IjsKICBpZiAoc3RhdHVzID49IDUwMCkgcmV0dXJuICLYs9ix2YjbjNizIE9wZW5BSSDYrti32Kcg
2K/Yp9iv2Jsg2K/ZiNio2KfYsdmHINiq2YTYp9i0INqp2YYuIjsKICByZXR1cm4gItiq2YjZhNuM
2K8g2KrYtdmI24zYsSDYp9mG2KzYp9mFINmG2LTYry4iOwp9CmFzeW5jIGZ1bmN0aW9uIGdlbmVy
YXRlKHApIHsKICBjb25zdCBrZXkgPSAoRGVuby5lbnYuZ2V0KCJPUEVOQUlfQVBJX0tFWSIpIHx8
ICIiKS50cmltKCk7CiAgaWYgKCFrZXkpIHJldHVybiB7IGVycm9yOiAi2qnZhNuM2K8gT3BlbkFJ
INix2YjbjCDYs9ix2YjYsSDYqtmG2LjbjNmFINmG2LTYr9mHINin2LPYqi4iIH07CiAgY29uc3Qg
Ym9keSA9IHsgbW9kZWw6IHAubW9kZWwsIHByb21wdDogcC5wcm9tcHQsIHNpemU6IHAuc2l6ZSwg
cXVhbGl0eTogcC5xdWFsaXR5LCBvdXRwdXRfZm9ybWF0OiBwLmZvcm1hdCwgbjogcC5uIH07CiAg
aWYgKHAuYmFja2dyb3VuZCAhPT0gImF1dG8iKSBib2R5LmJhY2tncm91bmQgPSBwLmJhY2tncm91
bmQ7CiAgaWYgKHAuY29tcGxleGl0eSkgYm9keS5jb21wbGV4aXR5ID0gcC5jb21wbGV4aXR5Owog
IGNvbnN0IGN0bCA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTsKICBjb25zdCB0aW1lciA9IHNldFRp
bWVvdXQoKCkgPT4gY3RsLmFib3J0KCksIFRJTUVPVVRfTVMpOwogIGNvbnN0IHQwID0gRGF0ZS5u
b3coKTsKICBsZXQgcmVzOwogIHRyeSB7CiAgICByZXMgPSBhd2FpdCBmZXRjaChVUkxfR0VOLCB7
CiAgICAgIG1ldGhvZDogIlBPU1QiLAogICAgICBoZWFkZXJzOiB7ICJjb250ZW50LXR5cGUiOiAi
YXBwbGljYXRpb24vanNvbiIsIGF1dGhvcml6YXRpb246ICJCZWFyZXIgIiArIGtleSB9LAogICAg
ICBib2R5OiBKU09OLnN0cmluZ2lmeShib2R5KSwKICAgICAgc2lnbmFsOiBjdGwuc2lnbmFsCiAg
ICB9KTsKICB9IGNhdGNoIChlKSB7CiAgICBjb25zb2xlLmVycm9yKCJsYWJpbWcgbmV0d29yayIs
IFN0cmluZyhlICYmIGUubmFtZSB8fCBlKS5zbGljZSgwLCA2MCksICJhZnRlcj0iICsgKERhdGUu
bm93KCkgLSB0MCkgKyAibXMiKTsKICAgIHJldHVybiB7IGVycm9yOiBjdGwuc2lnbmFsLmFib3J0
ZWQgPyAi2KrZiNmE24zYryDYqti12YjbjNixINio24zYtCDYp9iyINit2K8g2LfZiNmEINqp2LTb
jNivINmIINmC2LfYuSDYtNivLiDaqduM2YHbjNiqINuM2Kcg2KfZhtiv2KfYstmHINix2Kcg2qnZ
hdiq2LEg2qnZhi4iIDogItio2YcgT3BlbkFJINmI2LXZhCDZhti02K8uINiv2YjYqNin2LHZhyDY
qtmE2KfYtCDaqdmGLiIgfTsKICB9IGZpbmFsbHkgewogICAgY2xlYXJUaW1lb3V0KHRpbWVyKTsK
ICB9CiAgbGV0IHJhdyA9ICIiOwogIHRyeSB7CiAgICByYXcgPSBhd2FpdCByZXMudGV4dCgpOwog
IH0gY2F0Y2ggewogICAgcmV0dXJuIHsgZXJyb3I6ICLZvtin2LPYriBPcGVuQUkg2YbbjNmF2Yfi
gIzaqdin2LHZhyDZgti32Lkg2LTYry4g2K/ZiNio2KfYsdmHINiq2YTYp9i0INqp2YYuIiB9Owog
IH0KICBsZXQgaiA9IG51bGw7CiAgdHJ5IHsKICAgIGogPSBKU09OLnBhcnNlKHJhdyk7CiAgfSBj
YXRjaCB7CiAgfQogIGlmICghcmVzLm9rKSB7CiAgICBjb25zdCBlID0gaiAmJiBqLmVycm9yICYm
IHR5cGVvZiBqLmVycm9yID09PSAib2JqZWN0IiA/IGouZXJyb3IgOiB7fTsKICAgIGNvbnN0IGRl
dGFpbCA9IFN0cmluZyhlLm1lc3NhZ2UgfHwgcmF3KS5yZXBsYWNlKC9ccysvZywgIiAiKS5zbGlj
ZSgwLCAzMDApOwogICAgY29uc29sZS5lcnJvcigibGFiaW1nIHVwc3RyZWFtIiwgcmVzLnN0YXR1
cywgU3RyaW5nKGUuY29kZSB8fCBlLnR5cGUgfHwgIiIpLnNsaWNlKDAsIDYwKSwgZGV0YWlsLnNs
aWNlKDAsIDE2MCkpOwogICAgY29uc3QgaHRtbCA9IC9eXHMqPC8udGVzdChyYXcpIHx8IC90ZXh0
XC8oaHRtbHxwbGFpbikvaS50ZXN0KHJlcy5oZWFkZXJzLmdldCgiY29udGVudC10eXBlIikgfHwg
IiIpOwogICAgaWYgKHJlcy5zdGF0dXMgPT09IDQwMyAmJiBodG1sKSByZXR1cm4geyBlcnJvcjog
ItmI2KfYs9i32YcgKHJlbGF5KSDYr9ix2K7ZiNin2LPYqiDYsdinINmG2b7YsNuM2LHZgdiqLiDY
qtmG2LjbjNmFINmI2KfYs9i32Ycg2KjYsdin24wgYXBpLm9wZW5haS5jb20g2LHYpyDYqNix2LHY
s9uMINqp2YYuIiwgZGV0YWlsOiBkZXRhaWwuc2xpY2UoMCwgMTIwKSB9OwogICAgcmV0dXJuIHsg
ZXJyb3I6IHdoeUZhaWxlZChyZXMuc3RhdHVzLCBlLmNvZGUsIGRldGFpbCkgKyAiIChIVFRQICIg
KyByZXMuc3RhdHVzICsgIikiLCBkZXRhaWwgfTsKICB9CiAgY29uc3QgbGlzdCA9IEFycmF5Lmlz
QXJyYXkoaiAmJiBqLmRhdGEpID8gai5kYXRhLm1hcCgoeCkgPT4geCAmJiB0eXBlb2YgeC5iNjRf
anNvbiA9PT0gInN0cmluZyIgPyB4LmI2NF9qc29uIDogIiIpLmZpbHRlcihCb29sZWFuKSA6IFtd
OwogIGlmICghbGlzdC5sZW5ndGgpIHJldHVybiB7IGVycm9yOiAiT3BlbkFJINiq2LXZiNuM2LHb
jCDYqNix2Ybar9ix2K/Yp9mG2K8uIiwgZGV0YWlsOiByYXcuc2xpY2UoMCwgMjAwKS5yZXBsYWNl
KC9ccysvZywgIiAiKSB9OwogIGNvbnN0IHUgPSBqLnVzYWdlICYmIHR5cGVvZiBqLnVzYWdlID09
PSAib2JqZWN0IiA/IGoudXNhZ2UgOiB7fTsKICBjb25zdCBudW0gPSAodikgPT4gTnVtYmVyLmlz
RmluaXRlKE51bWJlcih2KSkgPyBOdW1iZXIodikgOiB2b2lkIDA7CiAgcmV0dXJuIHsgaW1nOiBs
aXN0LCBtaW1lOiBNSU1FW3AuZm9ybWF0XSB8fCAiaW1hZ2UvcG5nIiwgbXM6IERhdGUubm93KCkg
LSB0MCwgdXNhZ2U6IHsgaW46IG51bSh1LmlucHV0X3Rva2VucyksIG91dDogbnVtKHUub3V0cHV0
X3Rva2VucyksIHRvdGFsOiBudW0odS50b3RhbF90b2tlbnMpIH0gfTsKfQpEZW5vLnNlcnZlKGFz
eW5jIChyZXEpID0+IHsKICBpZiAocmVxLm1ldGhvZCA9PT0gIk9QVElPTlMiKSByZXR1cm4gbmV3
IFJlc3BvbnNlKG51bGwsIHsgc3RhdHVzOiAyMDQsIGhlYWRlcnM6IENPUlMgfSk7CiAgaWYgKHJl
cS5tZXRob2QgIT09ICJQT1NUIikgcmV0dXJuIGpzb24oeyBlcnJvcjogItix2YjYtCDYr9ix2K7Z
iNin2LPYqiDZhtin2YXYudiq2KjYsSDYp9iz2KouIiB9LCA0MDUpOwogIGlmICghU0JfVVJMKSBy
ZXR1cm4ganNvbih7IGVycm9yOiAi2KrZhti424zZhdin2Kog2LPYsdmI2LEg2qnYp9mF2YQg2Ybb
jNiz2KouIiB9LCA1MDApOwogIGxldCBiOwogIHRyeSB7CiAgICBiID0gYXdhaXQgcmVxLmpzb24o
KTsKICB9IGNhdGNoIHsKICAgIHJldHVybiBqc29uKHsgZXJyb3I6ICLYr9ix2K7ZiNin2LPYqiDZ
htin2YXYudiq2KjYsSDYp9iz2KouIiB9LCA0MDApOwogIH0KICBjb25zdCB0b2tlbiA9IFN0cmlu
ZyhiICYmIGIudG9rZW4gfHwgIiIpOwogIGlmICghL15bMC05YS1mXXs2NH0kLy50ZXN0KHRva2Vu
KSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItmI2KfYsdivINit2LPYp9ioINiu2YjYryDYtNmI24zY
ry4iLCBjb2RlOiAibm9fc2Vzc2lvbiIgfSwgNDAxKTsKICBpZiAoIWF3YWl0IGlzQWRtaW4odG9r
ZW4pKSByZXR1cm4ganNvbih7IGVycm9yOiAi2KfbjNmGINio2K7YtCDZgdmC2Lcg2KjYsdin24wg
2YXYr9uM2LEg2KfYs9iqLiIsIGNvZGU6ICJmb3JiaWRkZW4iIH0sIDQwMyk7CiAgaWYgKGIgJiYg
Yi5hY3Rpb24gPT09ICJwaW5nIikgcmV0dXJuIGpzb24oeyBvazogdHJ1ZSwgbW9kZWxzOiBPYmpl
Y3Qua2V5cyhNT0RFTFMpLCBrZXk6ICEhKERlbm8uZW52LmdldCgiT1BFTkFJX0FQSV9LRVkiKSB8
fCAiIikudHJpbSgpIH0pOwogIGlmICghYiB8fCBiLmFjdGlvbiAhPT0gImltYWdlIikgcmV0dXJu
IGpzb24oeyBlcnJvcjogItiv2LHYrtmI2KfYs9iqINmG2KfZhdi52KrYqNixINin2LPYqi4iIH0s
IDQwMCk7CiAgY29uc3QgbW9kZWwgPSBTdHJpbmcoYi5tb2RlbCB8fCAiIik7CiAgaWYgKCFPYmpl
Y3QucHJvdG90eXBlLmhhc093blByb3BlcnR5LmNhbGwoTU9ERUxTLCBtb2RlbCkpIHJldHVybiBq
c29uKHsgZXJyb3I6ICLYp9uM2YYg2YXYr9mEINiv2LEg2YHZh9ix2LPYqiDZhtuM2LPYqi4iIH0s
IDQwMCk7CiAgY29uc3QgdiA9IE1PREVMU1ttb2RlbF07CiAgY29uc3QgcHJvbXB0ID0gU3RyaW5n
KGIucHJvbXB0IHx8ICIiKS50cmltKCk7CiAgaWYgKCFwcm9tcHQpIHJldHVybiBqc29uKHsgZXJy
b3I6ICLYqtmI2LXbjNmBINiq2LXZiNuM2LEg2LHYpyDYqNmG2YjbjNizLiIgfSwgNDAwKTsKICBp
ZiAocHJvbXB0Lmxlbmd0aCA+IE1BWF9QUk9NUFQpIHJldHVybiBqc29uKHsgZXJyb3I6ICLZhdiq
2YYg2KjbjNi0INin2LIg2K3YryDYqNmE2YbYryDYp9iz2KogKNit2K/Yp9qp2KvYsSDbtNuw27Db
sCDZhtmI24zYs9mHKS4iIH0sIDQwMCk7CiAgY29uc3Qgc2l6ZSA9IFN0cmluZyhiLnNpemUgfHwg
ImF1dG8iKTsKICBjb25zdCBzZSA9IHNpemVFcnJvcihzaXplKTsKICBpZiAoc2UpIHJldHVybiBq
c29uKHsgZXJyb3I6IHNlIH0sIDQwMCk7CiAgY29uc3QgcXVhbGl0eSA9IFN0cmluZyhiLnF1YWxp
dHkgfHwgIm1lZGl1bSIpOwogIGlmICghUVVBTElUWS5pbmNsdWRlcyhxdWFsaXR5KSkgcmV0dXJu
IGpzb24oeyBlcnJvcjogItqp24zZgduM2Kog2YbYp9mF2LnYqtio2LEg2KfYs9iqLiIgfSwgNDAw
KTsKICBjb25zdCBmb3JtYXQgPSBTdHJpbmcoYi5mb3JtYXQgfHwgInBuZyIpOwogIGNvbnN0IG9r
Rm9ybWF0cyA9IHYgPj0gMjYgPyBbInBuZyIsICJqcGVnIiwgIndlYnAiLCAic3ZnIiwgImdpZiJd
IDogWyJwbmciLCAianBlZyIsICJ3ZWJwIl07CiAgaWYgKCFva0Zvcm1hdHMuaW5jbHVkZXMoZm9y
bWF0KSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItin24zZhiDZgtin2YTYqCDYqNix2KfbjCDYp9uM
2YYg2YXYr9mEINm+2LTYqtuM2KjYp9mG24wg2YbZhduM4oCM2LTZiNivLiIgfSwgNDAwKTsKICBs
ZXQgbiA9IE1hdGguZmxvb3IoTnVtYmVyKGIubikgfHwgMSk7CiAgbiA9IE1hdGgubWF4KDEsIE1h
dGgubWluKDQsIG4pKTsKICBpZiAoZm9ybWF0ID09PSAic3ZnIikgbiA9IDE7CiAgY29uc3QgYmFj
a2dyb3VuZCA9IFN0cmluZyhiLmJhY2tncm91bmQgfHwgImF1dG8iKTsKICBpZiAoIVsiYXV0byIs
ICJ0cmFuc3BhcmVudCIsICJvcGFxdWUiXS5pbmNsdWRlcyhiYWNrZ3JvdW5kKSkgcmV0dXJuIGpz
b24oeyBlcnJvcjogItm+2LPigIzYstmF24zZhtmHINmG2KfZhdi52KrYqNixINin2LPYqi4iIH0s
IDQwMCk7CiAgaWYgKGJhY2tncm91bmQgPT09ICJ0cmFuc3BhcmVudCIgJiYgIShmb3JtYXQgPT09
ICJwbmciIHx8IGZvcm1hdCA9PT0gIndlYnAiKSkgcmV0dXJuIGpzb24oeyBlcnJvcjogItm+2LPi
gIzYstmF24zZhtmH4oCM24wg2LTZgdin2YEg2YHZgti3INio2KcgUE5HINuM2KcgV2ViUCDZhdmF
2qnZhiDYp9iz2KouIiB9LCA0MDApOwogIGxldCBjb21wbGV4aXR5ID0gIiI7CiAgaWYgKHYgPj0g
MjYgJiYgYi5jb21wbGV4aXR5KSB7CiAgICBjb21wbGV4aXR5ID0gU3RyaW5nKGIuY29tcGxleGl0
eSk7CiAgICBpZiAoIUNPTVBMRVhJVFkuaW5jbHVkZXMoY29tcGxleGl0eSkpIHJldHVybiBqc29u
KHsgZXJyb3I6ICLZhdmC2K/Yp9ixINm+24zahtuM2K/ar9uMINmG2KfZhdi52KrYqNixINin2LPY
qi4iIH0sIDQwMCk7CiAgfQogIGlmIChydW5uaW5nID49IDIpIHJldHVybiBqc29uKHsgZXJyb3I6
ICLYr9mIINiq2LXZiNuM2LEg2YfZheKAjNiy2YXYp9mGINiv2LEg2K3Yp9mEINiz2KfYrtiqINin
2LPYqtibINqp2YXbjCDYtdio2LEg2qnZhi4iIH0sIDQyOSk7CiAgY29uc3QgcGFyYW1zID0geyBt
b2RlbCwgcHJvbXB0LCBzaXplLCBxdWFsaXR5LCBmb3JtYXQsIG4sIGJhY2tncm91bmQsIGNvbXBs
ZXhpdHkgfTsKICBydW5uaW5nKys7CiAgY29uc3QgZW5jID0gbmV3IFRleHRFbmNvZGVyKCk7CiAg
bGV0IGNsb3NlZCA9IGZhbHNlOwogIGNvbnN0IHN0cmVhbSA9IG5ldyBSZWFkYWJsZVN0cmVhbSh7
CiAgICBhc3luYyBzdGFydChjdHJsKSB7CiAgICAgIGNvbnN0IHNlbmQgPSAobykgPT4gewogICAg
ICAgIGlmIChjbG9zZWQpIHJldHVybjsKICAgICAgICB0cnkgewogICAgICAgICAgY3RybC5lbnF1
ZXVlKGVuYy5lbmNvZGUoImRhdGE6ICIgKyBKU09OLnN0cmluZ2lmeShvKSArICJcblxuIikpOwog
ICAgICAgIH0gY2F0Y2ggewogICAgICAgICAgY2xvc2VkID0gdHJ1ZTsKICAgICAgICB9CiAgICAg
IH07CiAgICAgIGNvbnN0IGhiID0gc2V0SW50ZXJ2YWwoKCkgPT4gewogICAgICAgIGlmIChjbG9z
ZWQpIHJldHVybjsKICAgICAgICB0cnkgewogICAgICAgICAgY3RybC5lbnF1ZXVlKGVuYy5lbmNv
ZGUoIjogcGluZ1xuXG4iKSk7CiAgICAgICAgfSBjYXRjaCB7CiAgICAgICAgICBjbG9zZWQgPSB0
cnVlOwogICAgICAgIH0KICAgICAgfSwgMTVlMyk7CiAgICAgIHRyeSB7CiAgICAgICAgc2VuZCh7
IHN0YXJ0ZWQ6IHRydWUgfSk7CiAgICAgICAgc2VuZChhd2FpdCBnZW5lcmF0ZShwYXJhbXMpKTsK
ICAgICAgfSBjYXRjaCAoZSkgewogICAgICAgIGNvbnNvbGUuZXJyb3IoImxhYmltZyBjcmFzaCIs
IFN0cmluZyhlKS5zbGljZSgwLCAxMjApKTsKICAgICAgICBzZW5kKHsgZXJyb3I6ICLYrti32Kfb
jCDYutuM2LHZhdmG2KrYuNix2Ycg2K/YsSDYs9ix2YjYsS4iIH0pOwogICAgICB9IGZpbmFsbHkg
ewogICAgICAgIGNsZWFySW50ZXJ2YWwoaGIpOwogICAgICAgIHJ1bm5pbmctLTsKICAgICAgICB0
cnkgewogICAgICAgICAgY3RybC5jbG9zZSgpOwogICAgICAgIH0gY2F0Y2ggewogICAgICAgIH0K
ICAgICAgfQogICAgfSwKICAgIGNhbmNlbCgpIHsKICAgICAgY2xvc2VkID0gdHJ1ZTsKICAgIH0K
ICB9KTsKICByZXR1cm4gbmV3IFJlc3BvbnNlKHN0cmVhbSwgeyBzdGF0dXM6IDIwMCwgaGVhZGVy
czogeyAuLi5DT1JTLCAiQ29udGVudC1UeXBlIjogInRleHQvZXZlbnQtc3RyZWFtOyBjaGFyc2V0
PXV0Zi04IiwgIkNhY2hlLUNvbnRyb2wiOiAibm8tY2FjaGUsIG5vLXRyYW5zZm9ybSIsICJYLUFj
Y2VsLUJ1ZmZlcmluZyI6ICJubyIgfSB9KTsKfSk7Cg==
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
      const r = await fetch("https://api.openai.com/v1/models/" + id, { headers: { authorization: "Bearer " + key }, signal: ctl.signal });
      clearTimeout(t);
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { /* not json */ }
      const msg = j && j.error && j.error.message ? String(j.error.message).split(key).join("***").replace(/\s+/g, " ").slice(0, 110) : "";
      const html = /^\s*</.test(txt);
      if (r.status === 200) { line = "OK"; ok++; }
      else if (r.status === 401) line = "KEY REJECTED (401) " + msg;
      else if (r.status === 403) line = html ? "RELAY REFUSED (403): the relay does not let api.openai.com through" : "BLOCKED (403) " + msg;
      else if (r.status === 404) line = "NOT AVAILABLE to this key (404) " + msg;
      else line = "HTTP " + r.status + " " + msg;
    } catch (e) { line = "NO CONNECTION (" + String((e && e.cause && e.cause.code) || (e && e.name) || e).slice(0, 40) + ")"; }
    console.log("  " + id + ": " + line);
  }
  console.log("  RESULT " + ok + "/4");
  process.exit(0);
})();
PZTEST_END
R=$(OPENAI_API_KEY="$(getv OPENAI_API_KEY)" AI_RELAY="$(getv AI_RELAY)" AI_RELAY_KEY="$(getv AI_RELAY_KEY)" "$NODE" "$T/oai-test.js" "$APP/deno-shim.js" 2>&1)
echo "$R"
case "$R" in *"RESULT 4/4"*) echo "DONE: installed, and all 4 models answer from this server. Now upload app.js and run pz-front.";;
  *"RESULT 0/4"*) echo "DONE with a problem: installed, but this server cannot use the image models yet (see the lines above). Send me those lines (they contain no key).";;
  *) echo "DONE with a partial result: installed; some models are not available to this key (see above). The site will still work for the ones marked OK.";; esac
echo "Undo if ever needed:  cp /root/server.js.bak-labimg $S && rm -f $F && $RESTART"
