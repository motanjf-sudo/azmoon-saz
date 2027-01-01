#!/bin/bash
# Pazmoonak: pictures and figures in questions.
#   1) the teacher can put a picture on any question (new quiz or edit)     2) the AI can draw a figure for a question or use a figure of the uploaded file
# Run as root:   bash quiz-img-install.sh        Safe to run more than once.
# Order: run this FIRST, then pz-front. Until this has run, the site simply does not show the picture buttons.
# It adds two tables (quiz_images, quiz_image_refs) and a few functions; existing quizzes are not touched.
# Undo: bash <backup folder>/undo.sh   (the folder is printed at the end; pictures already uploaded stay in the database)
set -u
APP="${PZ_APP:-/opt/pazmoonak}"; DB="${PZ_DB:-pazmoonak}"; API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
if [ -z "${PZ_SKIP_ROOT:-}" ]; then [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }; fi
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
Q() { eval "$PZ_PSQLCMD"; }
NODE=$(command -v node || echo /usr/bin/node)
FILES="server.js fn/node-api.js gen-worker.js files-worker.js grade-worker.js"

echo "[1/6] checking"
for f in $FILES; do [ -f "$APP/$f" ] || { echo "ERR: $APP/$f not found; nothing was changed"; exit 1; }; done
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
"$NODE" -v >/dev/null 2>&1 || { echo "ERR: node not found"; exit 1; }
mkdir -p "$T/fn"
cat > "$T/figs.js" <<'PZEND_FIGS'
"use strict";
/* Pazmoonak: drawing engine for quiz figures (made from the same code as app.js by img/mkfigs.py; do not edit by hand).
   A figure is a short command, never code: nothing from the model is executed. */
const window = {};
const console = { warn() {} };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FA = "۰۱۲۳۴۵۶۷۸۹";
const faNum = (n) => String(n).replace(/\d/g, (d) => FA[d]);
const faFix = (t) => t;
  const TT_FIG_LOG = (window.__ttBoardLog = window.__ttBoardLog || []);
  const ttFigWarn = (what, why) => {
    if (TT_FIG_LOG.length < 50) TT_FIG_LOG.push({ t: Date.now(), what: String(what).slice(0, 60), why: why });
    try { if (window.console && console.warn) console.warn("[tutor-board]", why, String(what).slice(0, 60)); } catch (e) { /* ignore */ }
  };
  const TT_FIG_ALIAS = {
    "مثلث": "tri", "مثلث_قائم": "tri_right", "مثلث_قائم_الزاویه": "tri_right", "مثلث_متساوی_الاضلاع": "tri_eq", "مثلث_متساوی_الساقین": "tri_iso",
    "مربع": "square", "مستطیل": "rect", "لوزی": "rhombus", "متوازی_الاضلاع": "parallelogram", "ذوزنقه": "trapezoid",
    "دایره": "circle", "قطاع": "sector", "زاویه": "angle", "خطوط_موازی": "parallel", "پاره_خط": "segment",
    "محور_مختصات": "coord", "نمودار_خط": "graph_line", "نمودار_سهمی": "graph_parabola", "نمودار_سینوس": "graph_sin",
    "محور_اعداد": "numline", "کسر": "frac", "کسر_نواری": "frac_bar", "جدول": "table", "نمودار_ستونی": "bars", "نمودار_دایره": "pie", "نمودار_دایره‌ای": "pie",
    "مکعب": "cube", "مکعب_مستطیل": "box", "استوانه": "cylinder", "مخروط": "cone", "کره": "sphere",
    "عملیات_ستونی": "colop", "مدار": "circuit", "اهرم": "lever", "چرخه": "cycle", "اتم": "atom", "فلوچارت": "flow", "نیروها": "forces", "ون": "venn", "خط_زمان": "timeline", "ساعت": "clock",
  };
  const TT_KEY_ALIAS = { "قاعده": "base", "ارتفاع": "h", "شعاع": "r", "قطر": "d", "ضلع": "side", "عرض": "w", "طول": "w", "زاویه": "deg", "ولتاژ": "v", "مقاومت": "r" };
  /* نامِ کد (لاتین یا فارسی) را به کدِ اصلی برمی‌گرداند؛ ناشناخته: "" */
  const ttFigKey = (code) => {
    const c = String(code || "").replace(/[\u200c\s]+/g, "_").replace(/^_+|_+$/g, "");
    const k = (TT_FIG_ALIAS[c] || c).toLowerCase();
    return Object.prototype.hasOwnProperty.call(TT_SHAPES, k) ? k : "";
  };
  /* خطِ شکل را به {code,args,cap} تبدیل می‌کند. فرمتِ اصلی:  [[fig کد(آرگومان‌ها) | توضیح]]
     اگر مدل کمی فرق بنویسد (بدون fig، عنوان قبل از کد، «:» به‌جای «|») هم شکل شناخته می‌شود.
     نتیجه: شکل → {code,args,cap}؛ خطِ شکل‌مانندِ خراب → {bad:true}؛ خطِ معمولی → null */
  function ttFigParse(line) {
    const dm = /^\s*(?:[-*•>]\s*)?`?\[\[\s*(?:draw|رسم|نقاشی)(?![A-Za-z\u0600-\u06FF])([\s\S]*)\]\]`?\s*$/i.exec(line);
    if (dm) return line.length > 6000 ? { bad: true } : { draw: true, body: dm[1], cap: "" };
    if (/^\s*(?:[-*•>]\s*)?`?\[\[\s*(?:draw|رسم|نقاشی)(?![A-Za-z\u0600-\u06FF])/i.test(line)) return { bad: true };
    if (line.length > 700) return /^\s*(?:[-*•>]\s*)?`?\[\[/.test(line) ? { bad: true } : null;
    const m = /^\s*(?:[-*•>]\s*)?`?\[\[([\s\S]*)\]\]`?\s*$/.exec(line);
    if (!m) return /^\s*(?:[-*•>]\s*)?`?\[\[\s*(?:fig|figure|shape|شکل)/i.test(line) ? { bad: true } : null;
    const inner = m[1], kw = /^\s*(?:fig|figure|shape|شکل)\s*[:：]?\s*/i.exec(inner);
    const re = /([A-Za-z_][A-Za-z0-9_]*|[\u0600-\u06FF][\u0600-\u06FF\u200c_ ]*[\u0600-\u06FF]|[\u0600-\u06FF])\s*\(/g;
    let mm, hit = null;
    while ((mm = re.exec(inner))) {
      const nm = mm[1], ascii = /^[A-Za-z_]/.test(nm);
      if ((ascii || kw) && ttFigKey(nm)) { hit = { name: nm, idx: mm.index, open: mm.index + mm[0].length - 1 }; break; }
    }
    if (!hit) return kw ? { bad: true } : null;
    let depth = 0, i = hit.open;
    for (; i < inner.length; i++) { const c = inner.charAt(i); if (c === "(") depth++; else if (c === ")") { depth--; if (!depth) break; } }
    if (depth) return { bad: true };
    const args = inner.slice(hit.open + 1, i);
    const strip = (t) => t.replace(/^[\s|｜:：\-–—،,]+|[\s|｜:：\-–—،,]+$/g, "");
    let before = inner.slice(0, hit.idx);
    if (kw && before.length >= kw[0].length) before = before.slice(kw[0].length);
    const after = strip(inner.slice(i + 1));
    return { code: hit.name, args: args, cap: (after || strip(before)).slice(0, 220) };
  }
  const ttFigNum = (s) => String(s).replace(/[۰-۹]/g, (c) => "۰۱۲۳۴۵۶۷۸۹".indexOf(c)).replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c)).replace(/[−–—]/g, "-").replace(/[٫]/g, ".");
  /* آرگومان‌ها: جداکننده‌ی «,» «،» «;» بیرون از پرانتز. نتیجه: pos (بدون کلید) ، kv (کلیدِ لاتین/معادل) ، pairs (همه‌ی نام=مقدارها به ترتیب) */
  function ttFigArgs(s) {
    const parts = [];
    let depth = 0, cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s.charAt(i);
      if (c === "(") depth++;
      else if (c === ")") depth = Math.max(0, depth - 1);
      if (!depth && (c === "," || c === "،" || c === ";" || c === "؛")) { parts.push(cur); cur = ""; } else cur += c;
    }
    parts.push(cur);
    const pos = [], kv = {}, pairs = [];
    parts.forEach((p) => {
      p = p.trim();
      if (!p) return;
      const k = /^([^=()]{1,24}?)\s*=\s*([\s\S]*)$/.exec(p);
      if (k) {
        let key = k[1].trim();
        const val = k[2].trim().slice(0, 40);
        pairs.push([key.slice(0, 24), val]);
        key = (TT_KEY_ALIAS[key] || key).toLowerCase();
        if (/^[a-z][a-z0-9_]{0,9}$/.test(key)) kv[key] = val;
      } else pos.push(p.slice(0, 40));
    });
    return { pos: pos, kv: kv, pairs: pairs };
  }
  const ttFigLb = (s, max) => esc(faNum(String(s == null ? "" : s).trim().slice(0, max || 18)).replace(/\*/g, "×").replace(/\?/g, "؟"));
  const FIG_C = ["y", "g", "b", "p"];
  const f1 = (n) => Math.round(n * 10) / 10;
  const D2R = Math.PI / 180;
  const isNumL = (s) => /^[-+−]?[\d۰-۹٫.,/]+/.test(String(s).trim());
  /* سازنده‌ی شکل: خط‌ها (با انیمیشن کشیدن)، متن‌ها و نقطه‌ها جدا نگه داشته می‌شوند */
  function figB() {
    const S = [], T = [];
    let n = 0;
    const dl = () => "--d:" + Math.min(n++ * 0.13, 1.5).toFixed(2) + "s";
    const b = {
      path: (d, c, dash, ex) => { S.push('<path class="c ' + (c || "w") + (dash ? " " + (typeof dash === "string" ? dash : "d") : "") + '" d="' + d + '"' + (dash && (typeof dash !== "string" || dash === "d") ? "" : ' pathLength="1"') + (ex ? " " + ex : "") + ' style="' + dl() + '"/>'); return b; },
      fill: (d, c, ex, op) => { S.push('<path class="fl ' + (c || "y") + '" d="' + d + '"' + (ex ? " " + ex : "") + ' style="' + dl() + (op ? ";fill-opacity:" + op : "") + '"/>'); return b; },
      text: (x, y, s, c, sz, o) => { if (s == null || String(s).trim() === "") return b; if (/^[?؟]$/.test(String(s).trim())) sz = Math.round((sz || 16) * 1.25); T.push('<text class="t ' + (c || "w") + (o ? " " + o : "") + '" x="' + f1(x) + '" y="' + f1(y) + '"' + (sz ? ' font-size="' + sz + '"' : "") + ' style="' + dl() + '">' + ttFigLb(s, 40) + "</text>"); return b; },
      dot: (x, y, c, r) => { T.push('<circle class="dt ' + (c || "w") + '" cx="' + f1(x) + '" cy="' + f1(y) + '" r="' + (r || 3.4) + '" style="' + dl() + '"/>'); return b; },
      line: (x1, y1, x2, y2, c, dash, ex) => b.path("M" + f1(x1) + " " + f1(y1) + "L" + f1(x2) + " " + f1(y2), c, dash, ex),
      poly: (pts, c, dash) => b.path("M" + pts.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + "Z", c, dash),
      circ: (cx, cy, r, c, dash) => b.path("M" + f1(cx - r) + " " + f1(cy) + "a" + f1(r) + " " + f1(r) + " 0 1 0 " + f1(2 * r) + " 0a" + f1(r) + " " + f1(r) + " 0 1 0 " + f1(-2 * r) + " 0", c, dash),
      /* کمان از زاویه‌ی a0 تا a1 (درجه، خلاف ساعت‌گرد، محور y بالا) */
      arc: (cx, cy, r, a0, a1, c, dash) => {
        const x0 = cx + r * Math.cos(a0 * D2R), y0 = cy - r * Math.sin(a0 * D2R), x1 = cx + r * Math.cos(a1 * D2R), y1 = cy - r * Math.sin(a1 * D2R);
        return b.path("M" + f1(x0) + " " + f1(y0) + "A" + f1(r) + " " + f1(r) + " 0 " + (Math.abs(a1 - a0) > 180 ? 1 : 0) + " " + (a1 > a0 ? 0 : 1) + " " + f1(x1) + " " + f1(y1), c, dash);
      },
      ell: (cx, cy, rx, ry, c, part) => {   /* part: "all" | "top" | "bot" */
        if (part === "top") return b.path("M" + f1(cx - rx) + " " + f1(cy) + "A" + rx + " " + ry + " 0 0 1 " + f1(cx + rx) + " " + f1(cy), c, part === "dash");
        return b.path("M" + f1(cx - rx) + " " + f1(cy) + "a" + rx + " " + ry + " 0 1 0 " + 2 * rx + " 0a" + rx + " " + ry + " 0 1 0 " + -2 * rx + " 0", c);
      },
      half: (cx, cy, rx, ry, c, front) => b.path("M" + f1(cx - rx) + " " + f1(cy) + "A" + rx + " " + ry + " 0 0 " + (front ? 0 : 1) + " " + f1(cx + rx) + " " + f1(cy), c, !front),
      /* علامتِ زاویه‌ی قائم در رأس v، با جهت‌های u1 و u2 (بردارهای یکه روی صفحه‌ی نمایش) */
      rt: (vx, vy, u1, u2, s, c) => { s = s || 12; return b.path("M" + f1(vx + u1[0] * s) + " " + f1(vy + u1[1] * s) + "L" + f1(vx + (u1[0] + u2[0]) * s) + " " + f1(vy + (u1[1] + u2[1]) * s) + "L" + f1(vx + u2[0] * s) + " " + f1(vy + u2[1] * s), c || "g"); },
      tick: (x1, y1, x2, y2, k, c) => {   /* k خط کوتاهِ عمود در وسطِ ضلع (نشانه‌ی برابری) */
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, L = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / L, ny = (x2 - x1) / L, ux = (x2 - x1) / L, uy = (y2 - y1) / L;
        for (let i = 0; i < k; i++) { const o = (i - (k - 1) / 2) * 6; b.line(mx + ux * o + nx * 6, my + uy * o + ny * 6, mx + ux * o - nx * 6, my + uy * o - ny * 6, c || "y"); }
        return b;
      },
      arrow: (x1, y1, x2, y2, c, dash) => {
        const a = Math.atan2(y2 - y1, x2 - x1), h = 10;
        b.line(x1, y1, x2, y2, c, dash);
        return b.path("M" + f1(x2 - h * Math.cos(a - 0.45)) + " " + f1(y2 - h * Math.sin(a - 0.45)) + "L" + f1(x2) + " " + f1(y2) + "L" + f1(x2 - h * Math.cos(a + 0.45)) + " " + f1(y2 - h * Math.sin(a + 0.45)), c);
      },
      /* برچسبِ ضلع: وسطِ پاره‌خط، به‌اندازه‌ی off دورتر از مرکزِ شکل */
      side: (x1, y1, x2, y2, cen, s, c, off) => {
        if (s == null || s === "") return b;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        let dx = mx - cen[0], dy = my - cen[1];
        const L = Math.hypot(dx, dy) || 1;
        dx /= L; dy /= L;
        return b.text(mx + dx * (off || 16), my + dy * (off || 16) + 5, s, c || "y");
      },
      verts: (pts, names, cen, c) => { pts.forEach((p, i) => { const nm = names[i]; if (nm == null || nm === "-" || nm === "") return; let dx = p[0] - cen[0], dy = p[1] - cen[1]; const L = Math.hypot(dx, dy) || 1; b.text(p[0] + dx / L * 17, p[1] + dy / L * 17 + 6, nm, c || "w", 18); }); return b; },
      defs: [],
      out: () => ({ S: S.join(""), T: T.join(""), defs: b.defs.join("") }),
    };
    return b;
  }
  const nameOf = (a, i, d) => (a[i] != null && !/=/.test(a[i]) ? a[i] : d);
  /* مقدارِ عددی (مثل ۶) با پیشوند «قاعده = » ؛ اگر خودش متن بود همان */
  const nmv = (v, pre) => (v == null || v === "" ? "" : isNumL(v) && pre ? pre + " = " + v : v);
  const fracTxt = (b, x, y, n, d) => { b.text(x, y - 7, n, "y", 22, "n").line(x - 18, y, x + 18, y, "y").text(x, y + 22, d, "y", 22, "n"); };
  const centroid = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  const TT_SHAPES = {
    tri: (b, a, k) => {
      const A = [40, 188], B = [255, 188], C = [175, 42], cen = centroid([A, B, C]);
      b.poly([A, B, C], "w");
      if (k.h != null) { b.line(C[0], C[1], C[0], 188, "g", 1).rt(C[0], 188, [-1, 0], [0, -1], 12, "g"); b.text(C[0] - 9, 158, nmv(k.h, "ارتفاع"), "g", 13.5, "sa"); }
      b.verts([A, B, C], [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C")], cen);
      if (k.base != null) b.text(147, 214, nmv(k.base, "قاعده"), "y");
      b.side(A[0], A[1], C[0], C[1], cen, k.ca != null ? k.ca : k.ac, "y", 20).side(B[0], B[1], C[0], C[1], cen, k.bc, "y", 20);
      if (k.ab != null) b.text(147, 214, k.ab, "y");
      ["a", "b", "c"].forEach((n, i) => { if (k["ang" + n] != null) { const P = [A, B, C][i]; const q = cen; b.text(P[0] + (q[0] - P[0]) * 0.3, P[1] + (q[1] - P[1]) * 0.3 + 5, k["ang" + n], "p", 14); } });
    },
    tri_right: (b, a, k) => {
      const Bp = [62, 188], Cp = [252, 188], Ap = [62, 46], cen = centroid([Ap, Bp, Cp]);
      b.poly([Ap, Bp, Cp], "w").rt(Bp[0], Bp[1], [1, 0], [0, -1], 14, "g");
      b.verts([Ap, Bp, Cp], [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C")], cen);
      b.text(34, 122, k.ab, "y").text(157, 214, k.bc, "y");
      if (k.ca != null || k.ac != null) b.side(Ap[0], Ap[1], Cp[0], Cp[1], cen, k.ca != null ? k.ca : k.ac, "g", 22);
    },
    tri_eq: (b, a, k) => {
      const A = [65, 188], B = [235, 188], C = [150, 41], cen = centroid([A, B, C]);
      b.poly([A, B, C], "w").tick(A[0], A[1], B[0], B[1], 1).tick(B[0], B[1], C[0], C[1], 1).tick(C[0], C[1], A[0], A[1], 1);
      b.verts([A, B, C], [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C")], cen);
      if (k.side != null) b.text(150, 214, k.side, "y");
    },
    tri_iso: (b, a, k) => {
      const A = [60, 188], B = [240, 188], C = [150, 42], cen = centroid([A, B, C]);
      b.poly([A, B, C], "w").tick(A[0], A[1], C[0], C[1], 1).tick(B[0], B[1], C[0], C[1], 1);
      if (k.h != null) { b.line(150, 42, 150, 188, "g", 1).rt(150, 188, [-1, 0], [0, -1], 12, "g").text(150 + 9, 172, nmv(k.h, "ارتفاع"), "g", 13.5, "ea"); }
      b.verts([A, B, C], [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C")], cen);
      if (k.base != null) b.text(150, 214, nmv(k.base, "قاعده"), "y");
      b.side(B[0], B[1], C[0], C[1], cen, k.leg || k.side, "y", 22);
    },
    square: (b, a, k) => {
      const P = [[80, 175], [220, 175], [220, 35], [80, 35]], cen = [150, 105];
      b.poly(P, "w"); [0, 1, 2, 3].forEach((i) => b.tick(P[i][0], P[i][1], P[(i + 1) % 4][0], P[(i + 1) % 4][1], 1));
      b.verts(P, [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C"), nameOf(a, 3, "D")], cen);
      if (k.side != null) b.text(150, 212, k.side, "y");
      if (k.diag != null) b.line(80, 175, 220, 35, "g", 1).line(220, 175, 80, 35, "g", 1);
    },
    rect: (b, a, k) => {
      const P = [[45, 172], [255, 172], [255, 48], [45, 48]], cen = [150, 110];
      b.poly(P, "w").rt(45, 172, [1, 0], [0, -1], 12, "g").rt(255, 172, [-1, 0], [0, -1], 12, "g").rt(255, 48, [-1, 0], [0, 1], 12, "g").rt(45, 48, [1, 0], [0, 1], 12, "g");
      b.verts(P, [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C"), nameOf(a, 3, "D")], cen);
      if (k.w != null) b.text(150, 212, k.w, "y");
      if (k.h != null) b.text(283, 114, k.h, "g");
      if (k.diag != null) b.line(45, 172, 255, 48, "g", 1);
    },
    rhombus: (b, a, k) => {
      const P = [[50, 110], [150, 176], [250, 110], [150, 44]], cen = [150, 110];
      b.poly(P, "w").tick(50, 110, 150, 176, 1).tick(150, 176, 250, 110, 1).tick(250, 110, 150, 44, 1).tick(150, 44, 50, 110, 1);
      if (k.diag != null) b.line(50, 110, 250, 110, "g", 1).line(150, 44, 150, 176, "g", 1).rt(150, 110, [1, 0], [0, -1], 10, "g");
      b.verts(P, [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C"), nameOf(a, 3, "D")], cen);
      if (k.side != null) b.text(86, 168, k.side, "y");
      if (k.d1 != null) b.text(150, 128, k.d1, "y", 13);
      if (k.d2 != null) b.text(176, 84, k.d2, "y", 13);
    },
    parallelogram: (b, a, k) => {
      const P = [[45, 176], [200, 176], [255, 54], [100, 54]], cen = [150, 115];
      b.poly(P, "w");
      if (k.h != null) { b.line(100, 54, 100, 176, "g", 1).rt(100, 176, [1, 0], [0, -1], 11, "g").text(108, 126, nmv(k.h, "ارتفاع"), "g", 15, "ea"); }
      b.verts(P, [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C"), nameOf(a, 3, "D")], cen);
      if (k.base != null) b.text(122, 211, nmv(k.base, "قاعده"), "y");
      b.side(200, 176, 255, 54, cen, k.side, "y", 24);
    },
    trapezoid: (b, a, k) => {
      const P = [[38, 176], [262, 176], [208, 56], [92, 56]], cen = [150, 115];
      b.poly(P, "w");
      if (k.h != null) { b.line(92, 56, 92, 176, "g", 1).rt(92, 176, [1, 0], [0, -1], 11, "g").text(100, 126, nmv(k.h, "ارتفاع"), "g", 15, "ea"); }
      b.verts(P, [nameOf(a, 0, "A"), nameOf(a, 1, "B"), nameOf(a, 2, "C"), nameOf(a, 3, "D")], cen);
      if (k.b1 != null) b.text(150, 211, k.b1, "y");
      if (k.b2 != null) b.text(150, 34, k.b2, "y");
      b.side(262, 176, 208, 56, cen, k.leg, "y", 22);
    },
    circle: (b, a, k) => {
      const cx = 150, cy = 108, r = 82;
      b.circ(cx, cy, r, "w");
      if (k.d != null) { b.line(cx - r, cy, cx + r, cy, "g", 1).text(cx, cy - 10, nmv(k.d, "d"), "g", 16, "n"); }
      else if (k.r != null || a.length) { b.line(cx, cy, cx + r * Math.cos(32 * D2R), cy - r * Math.sin(32 * D2R), "g", 1); if (k.r != null) b.text(cx + 25, cy - 38, nmv(k.r, "r"), "g", 16, "n"); }
      b.dot(cx, cy, "y");
      if (a.length) b.text(cx - 14, cy + 22, a[0], "y", 18);
    },
    sector: (b, a, k) => {
      const deg = Math.max(10, Math.min(300, parseFloat(ttFigNum(k.deg || "90")) || 90));
      /* قطاع بزرگ هم کامل در کادر جا می‌شود */
      const far0 = deg >= 180 ? -1 : Math.min(0, Math.cos(deg * D2R)), top0 = deg >= 90 ? 1 : Math.sin(deg * D2R), bot0 = deg <= 180 ? 0 : deg >= 270 ? 1 : -Math.sin(deg * D2R);
      const r = Math.min(120, 230 / (1 - far0), 170 / (top0 + bot0)), cx = 150 - r * (1 + far0) / 2, cy = 104 + r * (top0 - bot0) / 2;
      const x1 = cx + r, y1 = cy, x2 = cx + r * Math.cos(deg * D2R), y2 = cy - r * Math.sin(deg * D2R);
      b.fill("M" + cx + " " + cy + "L" + f1(x1) + " " + y1 + "A" + r + " " + r + " 0 " + (deg > 180 ? 1 : 0) + " 0 " + f1(x2) + " " + f1(y2) + "Z", "y");
      b.path("M" + cx + " " + cy + "L" + f1(x1) + " " + y1 + "A" + r + " " + r + " 0 " + (deg > 180 ? 1 : 0) + " 0 " + f1(x2) + " " + f1(y2) + "Z", "w");
      b.arc(cx, cy, 30, 0, deg, "g");
      const mid = deg / 2 * D2R;
      const fs = Math.max(54, 12 / Math.tan(Math.min(80, deg / 2) * D2R) + 14), fr = fs > 100 ? r + 22 : fs;
      b.text(cx + fr * Math.cos(mid), cy - fr * Math.sin(mid) + 5, /°/.test(k.deg || "") || !isNumL(k.deg || "90") ? (k.deg || "") : (k.deg || "90") + "°", "g", 15);
      if (k.r != null) b.text(cx + r / 2, cy + 20, nmv(k.r, "r"), "y", 16, "n");
      b.dot(cx, cy, "y");
      if (a.length) b.text(cx - 14, cy + 20, a[0], "w", 17);
    },
    angle: (b, a, k) => {
      const deg = Math.max(5, Math.min(175, parseFloat(ttFigNum(k.deg || "60")) || 60)), L1 = deg > 92 ? 130 : 190, L2 = deg > 92 ? 124 : 160, vx = deg > 92 ? 24 - L2 * Math.cos(deg * D2R) : 70, vy = 172;
      const x2 = vx + L2 * Math.cos(deg * D2R), y2 = vy - L2 * Math.sin(deg * D2R);
      b.line(vx, vy, vx + L1, vy, "w").line(vx, vy, x2, y2, "w");
      if (deg === 90) b.rt(vx, vy, [1, 0], [0, -1], 18, "g"); else b.arc(vx, vy, 42, 0, deg, "g");
      const mid = deg / 2 * D2R, lab = k.name || (isNumL(k.deg || "60") ? (k.deg || "60") + "°" : k.deg);
      const far = Math.min(168, Math.max(72, 13 / Math.tan(Math.min(80, deg / 2) * D2R) + 16));   /* زاویه‌ی تنگ: دورتر، تا روی ضلع نیفتد */
      if (deg < 11) b.text(vx + L1 + 24, vy - 12, lab, "y", 17); else b.text(vx + far * Math.cos(mid), vy - far * Math.sin(mid) + 5, lab, "y", 17);
      b.dot(vx, vy, "w");
      if (a[0]) b.text(vx + L1 + 14, vy + 6, a[0], "w", 17);
      if (a[1]) b.text(vx - 8, vy + 24, a[1], "w", 17);
      if (a[2]) b.text(x2 + 6, y2 - 10, a[2], "w", 17);
    },
    parallel: (b, a, k) => {
      const mk = String(k.mark || "alt").toLowerCase(), nv = (v) => { const m = /^\s*(\d+(?:\.\d+)?)\s*°?\s*$/.exec(ttFigNum(v == null ? "" : v)); return m ? parseFloat(m[1]) : null; };
      /* خط مورب با همان زاویه‌ای کشیده می‌شود که روی شکل نوشته شده */
      let ang = nv(k.a1); if (ang == null) { ang = nv(k.a2); if (ang != null && mk === "co") ang = 180 - ang; }
      ang = ang == null ? 63.4 : Math.max(28, Math.min(152, ang));
      const y1 = 70, y2 = 150, ct = 1 / Math.tan(ang * D2R), P1 = [150 + 40 * ct, y1], P2 = [150 - 40 * ct, y2], e = Math.min(54, Math.abs(ct) > 0.05 ? 100 / Math.abs(ct) - 40 : 54), ex = Math.max(20, e);
      b.line(25, y1, 275, y1, "w").line(25, y2, 275, y2, "w").line(P2[0] - ex * ct, y2 + ex, P1[0] + ex * ct, y1 - ex, "g");
      b.line(262, y1 - 7, 270, y1, "w").line(270, y1, 262, y1 + 7, "w").line(262, y2 - 7, 270, y2, "w").line(270, y2, 262, y2 + 7, "w");   /* نشانه‌ی موازی */
      const set = mk === "corr" ? [[P1, 0, ang, k.a1], [P2, 0, ang, k.a2]] : mk === "co" ? [[P1, 180, 180 + ang, k.a1], [P2, ang, 180, k.a2]] : mk === "none" ? [] : [[P1, 180, 180 + ang, k.a1], [P2, 0, ang, k.a2]];
      set.forEach((s) => { b.arc(s[0][0], s[0][1], 24, s[1], s[2], "y"); const m = (s[1] + s[2]) / 2 * D2R, R = Math.max(44, 13 / Math.tan((s[2] - s[1]) / 2 * D2R) + 16); b.text(s[0][0] + R * Math.cos(m), s[0][1] - R * Math.sin(m) + 5, s[3], "y", 15); });
      b.text(24, y1 - 10, nameOf(a, 0, "d₁"), "w", 16).text(24, y2 - 10, nameOf(a, 1, "d₂"), "w", 16).text(P1[0] + ex * ct + (ct >= 0 ? 12 : -12), y1 - ex + 12, nameOf(a, 2, "t"), "g", 16);
    },
    segment: (b, a, k) => {
      b.line(40, 110, 260, 110, "w").line(40, 98, 40, 122, "w").line(260, 98, 260, 122, "w").dot(40, 110, "y").dot(260, 110, "y");
      b.text(40, 84, nameOf(a, 0, "A"), "w", 19).text(260, 84, nameOf(a, 1, "B"), "w", 19);
      if (k.len != null) b.text(150, 146, k.len, "y", 17);
    },
    coord: (b, a, k) => planeFig(b, a, k, "pts"),
    graph_line: (b, a, k) => planeFig(b, a, k, "line"),
    graph_parabola: (b, a, k) => planeFig(b, a, k, "parab"),
    graph_sin: (b, a, k) => {
      const ox = 150, oy = 110, X = 118, Y = 68, amp = Math.max(0.2, Math.min(3, parseFloat(ttFigNum(k.a || "1")) || 1));
      b.arrow(18, oy, 286, oy, "w").arrow(ox, 196, ox, 14, "w").text(284, oy + 22, "x", "w", 15).text(ox + 14, 20, "y", "w", 15);
      [-2, -1, 1, 2].forEach((m) => { const x = ox + m * X / 2; b.line(x, oy - 5, x, oy + 5, "w"); b.text(x, oy + 22, (m < 0 ? "−" : "") + (Math.abs(m) === 2 ? "2π" : "π"), "g", 13, "n"); });
      b.line(ox - 5, oy - Y, ox + 5, oy - Y, "w").text(ox - 14, oy - Y + 5, "1", "g", 13, "n");
      let d = "";
      for (let i = 0; i <= 80; i++) { const t = -2 * Math.PI + i / 80 * 4 * Math.PI, x = ox + t / (2 * Math.PI) * X, y = oy - Math.max(-1.45, Math.min(1.45, amp * Math.sin(t))) * Y * 0.9; d += (i ? "L" : "M") + f1(x) + " " + f1(y); }
      b.path(d, "y");
    },
    numline: (b, a, k) => {
      let mn = parseFloat(ttFigNum(k.min != null ? k.min : "-5")), mx = parseFloat(ttFigNum(k.max != null ? k.max : "5"));
      if (!isFinite(mn) || !isFinite(mx) || mx <= mn) { mn = -5; mx = 5; }
      if (mx - mn > 60) { mn = -5; mx = 5; }
      const step = Math.max(1, Math.ceil((mx - mn) / 12)), x0 = 28, x1 = 272, X = (v) => x0 + (v - mn) / (mx - mn) * (x1 - x0), y = 120;
      const sg = /^\s*(-?[\d.]+)\s*(?:\.\.|~|تا)\s*(-?[\d.]+)\s*$/.exec(ttFigNum(k.seg || ""));
      if (sg) { const s0 = Math.max(mn, Math.min(mx, +sg[1])), s1 = Math.max(mn, Math.min(mx, +sg[2])); b.path("M" + f1(X(Math.min(s0, s1))) + " " + y + "L" + f1(X(Math.max(s0, s1))) + " " + y, "g").path("M" + f1(X(Math.min(s0, s1))) + " " + (y - 1) + "L" + f1(X(Math.max(s0, s1))) + " " + (y - 1), "g"); }
      b.arrow(18, y, 284, y, "w");
      for (let v = Math.ceil(mn / step) * step; v <= mx + 1e-9; v += step) { b.line(X(v), y - 7, X(v), y + 7, "w"); b.text(X(v), y + 27, (v < 0 ? "−" : "") + Math.abs(v), "w", 14, "n"); }
      let pn = 0;
      a.forEach((p) => {
        const m = /^([^()]{0,8})\(\s*(-?[\d.]+)\s*\)$/.exec(ttFigNum(p));
        if (!m || pn >= 6) return;
        const v = +m[2];
        if (v < mn || v > mx) return;
        pn++;
        b.dot(X(v), y, "y", 5.5).line(X(v), y - 8, X(v), y - 34, "y", 1).text(X(v), y - 42, (m[1].trim() ? m[1].trim() + " = " : "") + (v < 0 ? "−" : "") + Math.abs(v), "y", 15, "n");
      });
    },
    frac: (b, a, k) => {
      const num = Math.max(0, parseInt(ttFigNum(a[0] || k.n || "1"), 10) || 0), den = Math.max(1, Math.min(12, parseInt(ttFigNum(a[1] || k.d || "2"), 10) || 2)), hid = k.show === "0", cx = 150, cy = hid ? 110 : 92, r = hid ? 88 : 72;
      const sl = Math.min(num, den);
      for (let i = 0; i < sl; i++) {
        const s = 90 - i * 360 / den, e = 90 - (i + 1) * 360 / den;
        b.fill("M" + cx + " " + cy + "L" + f1(cx + r * Math.cos(s * D2R)) + " " + f1(cy - r * Math.sin(s * D2R)) + "A" + r + " " + r + " 0 " + (360 / den > 180 ? 1 : 0) + " 1 " + f1(cx + r * Math.cos(e * D2R)) + " " + f1(cy - r * Math.sin(e * D2R)) + "Z", "y");
      }
      b.circ(cx, cy, r, "w");
      if (den > 1) for (let i = 0; i < den; i++) { const t = (90 - i * 360 / den) * D2R; b.line(cx, cy, cx + r * Math.cos(t), cy - r * Math.sin(t), "w"); }
      if (!hid) fracTxt(b, cx, 196, num, den);
    },
    frac_bar: (b, a, k) => {
      const num = Math.max(0, parseInt(ttFigNum(a[0] || k.n || "1"), 10) || 0), den = Math.max(1, Math.min(16, parseInt(ttFigNum(a[1] || k.d || "2"), 10) || 2)), x0 = 30, W = 240, y0 = k.show === "0" ? 80 : 66, H = 60, w = W / den;
      for (let i = 0; i < Math.min(num, den); i++) b.fill("M" + f1(x0 + i * w) + " " + y0 + "h" + f1(w) + "v" + H + "h" + f1(-w) + "Z", "y");
      b.path("M" + x0 + " " + y0 + "h" + W + "v" + H + "h" + -W + "Z", "w");
      for (let i = 1; i < den; i++) b.line(x0 + i * w, y0, x0 + i * w, y0 + H, "w");
      if (k.show !== "0") fracTxt(b, 150, 188, num, den);
    },
    table: (b, a, k) => {
      const cols = Math.max(1, Math.min(5, parseInt(ttFigNum(k.cols || "2"), 10) || 2)), cells = a.slice(0, 40), rows = Math.min(8, Math.ceil(cells.length / cols));
      if (!cells.length) return;
      const x0 = 25, W = 250, cw = W / cols, ch = Math.min(36, 190 / rows), y0 = Math.max(10, 110 - rows * ch / 2), fs = cols > 3 ? 12 : 15;
      b.path("M" + x0 + " " + f1(y0) + "h" + W + "v" + f1(rows * ch) + "h" + -W + "Z", "w");
      for (let i = 1; i < cols; i++) b.line(x0 + i * cw, y0, x0 + i * cw, y0 + rows * ch, "w");
      for (let j = 1; j < rows; j++) b.line(x0, y0 + j * ch, x0 + W, y0 + j * ch, j === 1 ? "y" : "w");
      for (let i = 0; i < rows * cols && i < cells.length; i++) b.text(x0 + (i % cols + 0.5) * cw, y0 + (Math.floor(i / cols) + 0.5) * ch + 5, cells[i].slice(0, cols > 3 ? 8 : 12), i < cols ? "y" : "w", fs);
    },
    bars: (b, a, k, pr) => {
      const it = pr.filter((p) => isFinite(parseFloat(ttFigNum(p[1])))).slice(0, 7).map((p) => [p[0], parseFloat(ttFigNum(p[1]))]);
      if (!it.length) return;
      const mx = Math.max.apply(null, it.map((x) => Math.abs(x[1]))) || 1, n = it.length, W = 250, bw = Math.min(40, W / n * 0.62), x0 = 25, yb = 180;
      b.arrow(18, yb, 288, yb, "w").arrow(x0, yb + 4, x0, 22, "w");
      it.forEach((x, i) => {
        const cx = x0 + 14 + (i + 0.5) * (W - 14) / n, h = Math.max(2, Math.abs(x[1]) / mx * 130), c = FIG_C[i % 4];
        b.fill("M" + f1(cx - bw / 2) + " " + yb + "v" + -h + "h" + f1(bw) + "v" + h + "Z", c).path("M" + f1(cx - bw / 2) + " " + yb + "v" + -h + "h" + f1(bw) + "v" + h, c);
        b.text(cx, yb - h - 8, x[1], c, 14).text(cx, yb + 22, x[0].slice(0, 9), "w", 13);
      });
    },
    pie: (b, a, k, pr) => {
      const it = pr.filter((p) => parseFloat(ttFigNum(p[1])) > 0).slice(0, 6).map((p) => [p[0], parseFloat(ttFigNum(p[1]))]);
      if (!it.length) return;
      const tot = it.reduce((s, x) => s + x[1], 0), cx = 150, cy = 108, r = 70;
      let ang = 90;
      it.forEach((x, i) => {
        const sw = x[1] / tot * 360, e = ang - sw, c = FIG_C[i % 4];
        if (it.length === 1) b.fill("M" + (cx - r) + " " + cy + "a" + r + " " + r + " 0 1 0 " + 2 * r + " 0a" + r + " " + r + " 0 1 0 " + -2 * r + " 0", c);
        else b.fill("M" + cx + " " + cy + "L" + f1(cx + r * Math.cos(ang * D2R)) + " " + f1(cy - r * Math.sin(ang * D2R)) + "A" + r + " " + r + " 0 " + (sw > 180 ? 1 : 0) + " 1 " + f1(cx + r * Math.cos(e * D2R)) + " " + f1(cy - r * Math.sin(e * D2R)) + "Z", c);
        if (it.length > 1) b.line(cx, cy, cx + r * Math.cos(ang * D2R), cy - r * Math.sin(ang * D2R), "w");
        const m = (ang + e) / 2 * D2R;
        b.text(cx + (r + 26) * Math.cos(m), cy - (r + 26) * Math.sin(m) + 4, x[0].slice(0, 8) + " " + Math.round(x[1] / tot * 100) + "٪", c, 12.5);
        ang = e;
      });
      b.circ(cx, cy, r, "w");
    },
    cube: (b, a, k) => cuboidFig(b, a, k, 120, 120, 56, -46, 1),
    box: (b, a, k) => cuboidFig(b, a, k, 150, 90, 62, -44, 0),
    cylinder: (b, a, k) => {
      const cx = 140, rx = 70, ry = 21, yt = 52, yb = 170;
      b.ell(cx, yt, rx, ry, "w").line(cx - rx, yt, cx - rx, yb, "w").line(cx + rx, yt, cx + rx, yb, "w").half(cx, yb, rx, ry, "w", 1).half(cx, yb, rx, ry, "w", 0);
      if (k.r != null) { b.line(cx, yt, cx + rx, yt, "g", 1).dot(cx, yt, "y").text(cx + rx + 6, yt + 5, nmv(k.r, "r"), "g", 16, "ea n"); }
      if (k.h != null) { b.arrow(cx - rx - 22, yt, cx - rx - 22, yb, "y").text(cx - rx - 30, (yt + yb) / 2 + 5, nmv(k.h, "h"), "y", 16, "sa n"); }
    },
    cone: (b, a, k) => {
      const cx = 140, rx = 78, ry = 22, yt = 34, yb = 168;
      b.line(cx, yt, cx - rx, yb, "w").line(cx, yt, cx + rx, yb, "w").half(cx, yb, rx, ry, "w", 1).half(cx, yb, rx, ry, "w", 0);
      b.line(cx, yt, cx, yb, "g", 1).dot(cx, yb, "y");
      if (k.h != null) b.arrow(cx + rx + 28, yt, cx + rx + 28, yb, "g").text(cx + rx + 36, (yt + yb) / 2 + 5, nmv(k.h, "h"), "g", 16, "ea n");
      if (k.r != null) b.line(cx, yb, cx + rx, yb, "y", 1).text(cx + rx / 2, yb + 40, nmv(k.r, "r"), "y", 16, "n");
      if (k.l != null) b.text(cx - rx / 2 - 14, (yt + yb) / 2 - 6, k.l, "p", 16, "sa n");
    },
    sphere: (b, a, k) => {
      const cx = 150, cy = 108, r = 82;
      b.circ(cx, cy, r, "w").half(cx, cy, r, 24, "w", 1).half(cx, cy, r, 24, "w", 0).dot(cx, cy, "y");
      if (k.r != null) b.line(cx, cy, cx + r * Math.cos(35 * D2R), cy - r * Math.sin(35 * D2R), "g", 1).text(cx + 30, cy - 38, nmv(k.r, "r"), "g", 16, "n");
    },
    colop: (b, a, k) => {
      const op = String(a[0] || "+").trim(), nums = a.slice(1, 4).map((x) => String(ttFigNum(x)).replace(/[^\d.]/g, "").slice(0, 7));
      if (nums.length < 2 || !nums[0] || !nums[1]) return;
      const sg = /^[x*×]$/i.test(op) ? "×" : /^[-−]$/.test(op) ? "−" : /^[+]$/.test(op) ? "+" : /^[/÷:]$/.test(op) ? "÷" : "";
      if (!sg) return;
      if (sg === "÷") { b.text(150, 112, nums[0] + " ÷ " + nums[1] + (nums[2] ? " = " + nums[2] : ""), "w", 30); return; }
      const w = Math.max(nums[0].length, nums[1].length, (nums[2] || "").length), st = 26, xr = 150 + w * st / 2 - 10, dig = (s, y, c) => { for (let i = 0; i < s.length; i++) b.text(xr - (s.length - 1 - i) * st, y, s.charAt(i), c, 32); };
      dig(nums[0], 70, "w"); dig(nums[1], 112, "w");
      b.text(xr - w * st + 2, 112, sg, "g", 30).line(xr - w * st - 8, 124, xr + 18, 124, "w");
      if (nums[2]) dig(nums[2], 160, "y");
    },
    circuit: (b, a, k) => {
      b.path("M50 50H110", "w").path("M190 50H250V170H172", "w").path("M128 170H50V108", "w").path("M50 92V50", "w");
      b.line(32, 92, 68, 92, "w").line(40, 108, 60, 108, "y");   /* باتری: بلند و کوتاه */
      b.path("M110 50L117 38L131 62L145 38L159 62L173 38L187 62L190 50", "y");   /* مقاومت */
      b.line(172, 170, 140, 146, "g").dot(128, 170, "w");   /* کلید باز */
      b.arrow(250, 96, 250, 128, "p");
      if (k.v != null) b.text(98, 106, nmv(k.v, "V"), "y", 17);
      if (k.r != null) b.text(150, 28, nmv(k.r, "R"), "y", 17);
      b.text(276, 118, "I", "p", 17);
    },
    lever: (b, a, k) => {
      b.line(25, 128, 275, 128, "w").poly([[150, 132], [130, 172], [170, 172]], "w").line(112, 172, 188, 172, "w");
      b.arrow(65, 66, 65, 124, "y").arrow(235, 66, 235, 124, "g");
      b.text(65, 52, k.f1 != null ? nmv(k.f1, "F₁") : "", "y", 16).text(235, 52, k.f2 != null ? nmv(k.f2, "F₂") : "", "g", 16);
      b.arrow(150, 194, 65, 194, "y").arrow(150, 194, 235, 194, "g");
      b.text(107, 214, k.d1, "y", 15).text(192, 214, k.d2, "g", 15);
    },
    cycle: (b, a, k) => {
      const it = a.filter((x) => !/=/.test(x)).slice(0, 6);
      if (it.length < 2) return;
      const n = it.length, cx = 150, cy = 108, rx = 98, ry = 68, bw = 84, bh = 28, pos = it.map((_, i) => { const t = (-90 + i * 360 / n) * D2R; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; });
      pos.forEach((p, i) => {
        const q = pos[(i + 1) % n], a0 = Math.atan2(q[1] - p[1], q[0] - p[0]), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const sh = (ang, dx, dy) => { const ax = Math.abs(Math.cos(ang)), ay = Math.abs(Math.sin(ang)); return Math.min(ax ? (bw / 2 + 4) / ax : 1e9, ay ? (bh / 2 + 4) / ay : 1e9); };
        const s0 = sh(a0), e0 = sh(a0 + Math.PI);
        if (L > s0 + e0 + 6) b.arrow(p[0] + Math.cos(a0) * s0, p[1] + Math.sin(a0) * s0, q[0] - Math.cos(a0) * e0, q[1] - Math.sin(a0) * e0, "g");
      });
      pos.forEach((p, i) => { b.path("M" + f1(p[0] - bw / 2) + " " + f1(p[1] - bh / 2) + "h" + bw + "v" + bh + "h" + -bw + "Z", FIG_C[i % 4]).text(p[0], p[1] + 5, it[i].slice(0, 12), "w", 13); });
    },
    atom: (b, a, k) => {
      const e = Math.max(0, Math.min(18, parseInt(ttFigNum(k.e || k.p || "2"), 10) || 0)), p = k.p != null ? k.p : String(e), sh = [2, 8, 8];
      b.circ(150, 108, 19, "y").text(150, 114, "+" + p, "y", 14);
      let left = e;
      sh.forEach((cap, i) => {
        if (left <= 0) return;
        const r = 42 + i * 24, n = Math.min(cap, left);
        left -= n;
        b.circ(150, 108, r, "w", 1);
        for (let j = 0; j < n; j++) { const t = (j / n * 360 + 35 + i * 20) * D2R; b.dot(150 + r * Math.cos(t), 108 - r * Math.sin(t), "g", 4.4); }
      });
    },
    flow: (b, a, k) => {
      const it = a.filter((x) => !/=/.test(x)).slice(0, 5);
      if (!it.length) return;
      const n = it.length, bh = n > 4 ? 28 : 32, gap = Math.min(26, (196 - n * bh) / Math.max(1, n - 1)), y0 = 110 - (n * bh + (n - 1) * gap) / 2;
      it.forEach((s, i) => {
        const y = y0 + i * (bh + gap);
        b.path("M50 " + f1(y) + "h200v" + bh + "h-200Z", FIG_C[i % 4]).text(150, y + bh / 2 + 5, s.slice(0, 26), "w", 14);
        if (i < n - 1) b.arrow(150, y + bh + 2, 150, y + bh + gap - 2, "g");
      });
    },
    forces: (b, a, k) => {
      b.path("M105 80h90v60h-90Z", "w");
      if (k.up != null) b.arrow(150, 78, 150, 24, "g").text(150, 18, k.up, "g", 15);
      if (k.down != null) b.arrow(150, 142, 150, 196, "y").text(150, 214, k.down, "y", 15);
      if (k.left != null) b.arrow(103, 110, 38, 110, "p").text(38, 98, k.left, "p", 15);
      if (k.right != null) b.arrow(197, 110, 262, 110, "b").text(262, 98, k.right, "b", 15);
    },
    venn: (b, a, k) => {
      b.circ(112, 108, 72, "y").circ(188, 108, 72, "g");
      b.text(84, 113, nameOf(a, 0, "A"), "y", 21).text(216, 113, nameOf(a, 1, "B"), "g", 21);
      if (k.ab != null) b.text(150, 113, k.ab, "w", 15);
    },
    timeline: (b, a, k, pr) => {
      const it = pr.slice(0, 6);
      if (!it.length) return;
      b.arrow(15, 112, 288, 112, "w");
      const n = it.length, W = 250;
      it.forEach((p, i) => {
        const x = 28 + (i + 0.5) * W / n, up = i % 2 === 0;
        b.dot(x, 112, "y", 5).line(x, up ? 106 : 118, x, up ? 78 : 146, "y", 1);
        b.text(x, up ? 68 : 166, p[0].slice(0, 9), "y", 14).text(x, up ? 50 : 186, p[1].slice(0, 13), "w", 12.5);
      });
    },
    clock: (b, a, k) => {
      const cx = 150, cy = 108, r = 84, h = parseInt(ttFigNum(k.h || "3"), 10) || 0, m = Math.max(0, Math.min(59, parseInt(ttFigNum(k.m || "0"), 10) || 0));
      b.circ(cx, cy, r, "w").circ(cx, cy, r + 6, "w");
      for (let i = 1; i <= 12; i++) { const t = (90 - i * 30) * D2R; b.text(cx + (r - 18) * Math.cos(t), cy - (r - 18) * Math.sin(t) + 5, i, "w", 16); }
      for (let i = 0; i < 60; i++) { if (i % 5) { const t = (90 - i * 6) * D2R; b.line(cx + (r - 3) * Math.cos(t), cy - (r - 3) * Math.sin(t), cx + (r - 8) * Math.cos(t), cy - (r - 8) * Math.sin(t), "w"); } }
      const ha = (90 - ((h % 12) * 30 + m * 0.5)) * D2R, ma = (90 - m * 6) * D2R;
      b.line(cx, cy, cx + 32 * Math.cos(ha), cy - 32 * Math.sin(ha), "y tk").line(cx, cy, cx + 51 * Math.cos(ma), cy - 51 * Math.sin(ma), "g").dot(cx, cy, "w", 4);
    },
  };
  function cuboidFig(b, a, k, W, H, dx, dy, cube) {
    const x0 = 50 + (cube ? 0 : -6), y1 = cube ? 188 : 196, y0 = y1 - H;
    const F = [[x0, y1], [x0 + W, y1], [x0 + W, y0], [x0, y0]], G = F.map((p) => [p[0] + dx, p[1] + dy]);
    b.poly(F, "w").line(G[3][0], G[3][1], G[2][0], G[2][1], "w").line(G[2][0], G[2][1], G[1][0], G[1][1], "w").line(F[3][0], F[3][1], G[3][0], G[3][1], "w").line(F[2][0], F[2][1], G[2][0], G[2][1], "w").line(F[1][0], F[1][1], G[1][0], G[1][1], "w");
    b.line(F[0][0], F[0][1], G[0][0], G[0][1], "w", 1).line(G[0][0], G[0][1], G[1][0], G[1][1], "w", 1).line(G[0][0], G[0][1], G[3][0], G[3][1], "w", 1);
    if (cube) { if (k.side != null) b.text(x0 + W / 2, y1 + 25, k.side, "y").tick(F[0][0], F[0][1], F[1][0], F[1][1], 1).tick(F[1][0], F[1][1], F[2][0], F[2][1], 1).tick(F[2][0], F[2][1], G[2][0], G[2][1], 1); }
    else { if (k.w != null) b.text(x0 + W / 2, y1 + 18, k.w, "y"); if (k.h != null) b.text(x0 - 22, y1 - H / 2 + 5, k.h, "g"); if (k.d != null) b.text(F[1][0] + dx / 2 + 22, F[1][1] + dy / 2 + 14, k.d, "p"); }
  }
  /* صفحه‌ی مختصات (محور، عددها، نقطه‌ها یا نمودار) */
  function planeFig(b, a, k, mode) {
    const pts = [];
    a.forEach((p) => { const m = /^([^()]{0,6})\(\s*(-?[\d.]+)\s*[,،;]?\s*(-?[\d.]+)\s*\)$/.exec(ttFigNum(p).replace(/\s*[,،]\s*/g, " ")); if (m && pts.length < 8) pts.push([m[1].trim(), +m[2], +m[3]]); });
    let n = parseFloat(ttFigNum(k.n || "")) || 0;
    if (!n) { let mx = 0; pts.forEach((p) => { mx = Math.max(mx, Math.abs(p[1]), Math.abs(p[2])); }); n = Math.max(4, Math.min(10, Math.ceil(mx + 1))); }
    n = Math.max(2, Math.min(12, n));
    const ox = 150, oy = 108, u = 86 / n, X = (v) => ox + v * u, Y = (v) => oy - v * u, st = u < 19 ? (u < 11 ? 3 : 2) : 1;
    b.arrow(14, oy, 288, oy, "w").arrow(ox, 200, ox, 12, "w").text(286, oy + 20, "x", "w", 15).text(ox + 14, 20, "y", "w", 15);
    for (let v = -st * Math.floor(n / st); v <= n; v += st) {
      if (!v) continue;
      if (Math.abs(X(v) - ox) < 125) { b.line(X(v), oy - 4, X(v), oy + 4, "w"); if (!(v < 0 && ox - X(v) < 24)) b.text(X(v), oy + 18, (v < 0 ? "−" : "") + Math.abs(v), "w", 11.5, "n"); }
      if (Math.abs(Y(v) - oy) < 92) { b.line(ox - 4, Y(v), ox + 4, Y(v), "w"); b.text(ox - 15, Y(v) + 4, (v < 0 ? "−" : "") + Math.abs(v), "w", 11.5, "n"); }
    }
    if (mode === "pts") {
      pts.forEach((p) => {
        b.line(X(p[1]), oy, X(p[1]), Y(p[2]), "g", 1).line(ox, Y(p[2]), X(p[1]), Y(p[2]), "g", 1).dot(X(p[1]), Y(p[2]), "y", 4.6);
        b.text(X(p[1]) + (p[1] >= 0 ? 9 : -9), Y(p[2]) + (p[2] >= 0 ? -9 : 17), (p[0] ? p[0] : "") + "(" + p[1] + "," + p[2] + ")", "y", 13, p[1] >= 0 ? "n ea" : "n sa");
      });
      return;
    }
    const m = parseFloat(ttFigNum(k.m != null ? k.m : mode === "line" ? "1" : "0")) || 0, c0 = parseFloat(ttFigNum(k.b != null ? k.b : "0")) || 0, pa = parseFloat(ttFigNum(k.a != null ? k.a : "1")) || 1, pc = parseFloat(ttFigNum(k.c != null ? k.c : "0")) || 0;
    const f = mode === "line" ? (x) => m * x + c0 : (x) => pa * x * x + (parseFloat(ttFigNum(k.b != null ? k.b : "0")) || 0) * x + pc;
    let d = "", pen = false;
    for (let i = 0; i <= 120; i++) {
      const x = -n * 1.4 + i / 120 * n * 2.8, y = f(x);
      if (Math.abs(X(x) - ox) > 128 || Math.abs(Y(y) - oy) > 94) { pen = false; continue; }
      d += (pen ? "L" : "M") + f1(X(x)) + " " + f1(Y(y)); pen = true;
    }
    if (d) b.path(d, "y");
    const lab = k.label || k.name;
    if (lab) b.text(248, 206, lab, "y", 15);
  }
  /* ================= موتور نقاشی تخته (draw) =================
     معلم یک بلوک چندخطی می‌نویسد:
       [[draw
       tri A B C AB=5 BC=12 B=90°
       | توضیح کوتاه ]]
     هر خط یک دستور است. موتور خودش مقیاس، محور، برچسب‌ها و نشانه‌ها را می‌چیند. چیزی از مدل اجرا نمی‌شود (فقط عدد و برچسب). */
  const DV_COL = { w: "w", white: "w", "سفید": "w", y: "y", yellow: "y", "زرد": "y", g: "g", green: "g", "سبز": "g", p: "p", pink: "p", red: "p", r: "p", "صورتی": "p", "قرمز": "p", b: "b", blue: "b", "آبی": "b" };
  const dvCol = (v, d) => DV_COL[String(v || "").toLowerCase()] || d;
  const DV_MINUS = "−";
  /* عدد را زیبا می‌نویسد: بدون ۰.۳۰۰۰۰۰۴ و بدون صفرِ اضافه */
  function dvN(v) {
    if (!isFinite(v)) return v > 0 ? "∞" : v < 0 ? DV_MINUS + "∞" : "?";
    let s = String(parseFloat(Math.abs(v).toPrecision(10)));
    if (/e/i.test(s)) { const n = Math.abs(v); s = n >= 1 ? String(Math.round(n)) : n.toFixed(8).replace(/0+$/, "").replace(/\.$/, ""); }
    if (/^\d{5,}$/.test(s)) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
    return (v < 0 && +s !== 0 ? DV_MINUS : "") + s;
  }
  /* ---- ارزیابِ امنِ عبارت (بدون eval) ---- */
  const DV_F1 = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sqrt: Math.sqrt, abs: Math.abs, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, cbrt: Math.cbrt, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, cot: (x) => 1 / Math.tan(x), sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), sind: (x) => Math.sin(x * D2R), cosd: (x) => Math.cos(x * D2R), tand: (x) => Math.tan(x * D2R) };
  const DV_F2 = { min: Math.min, max: Math.max, pow: Math.pow, mod: (a, b) => a - b * Math.floor(a / b) };
  const DV_FA = { arcsin: "asin", arccos: "acos", arctan: "atan", tg: "tan", cotg: "cot", cotan: "cot", ctg: "cot", "sin⁻¹": "asin", lg: "log10" };
  const DV_FN_RE = /^(arcsin|arccos|arctan|asin|acos|atan|sinh|cosh|tanh|sind|cosd|tand|sqrt|cbrt|log10|log2|cotan|cotg|sin|cos|tan|cot|sec|csc|abs|exp|ln|log|lg|tg|ctg|floor|ceil|round|sign|min|max|pow|mod)/;
  function dvExpr(src, vars) {
    let s = ttFigNum(String(src == null ? "" : src)).replace(/[×·∗]/g, "*").replace(/÷/g, "/").replace(/²/g, "^2").replace(/³/g, "^3").replace(/π/g, "pi").replace(/[\s‌]+/g, "");
    if (!s || s.length > 200) return null;
    const V = vars || { x: 1, y: 1, t: 1 };
    const T = []; let i = 0;
    while (i < s.length) {
      const c = s.charAt(i); let m;
      if ((m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)))) { T.push({ k: "n", v: parseFloat(m[1]) }); i += m[1].length; }
      else if (/[A-Za-z]/.test(c)) {
        let rest = s.slice(i), mm = DV_FN_RE.exec(rest);
        if (mm && /^[(\d.A-Za-z^]/.test(rest.slice(mm[1].length) || "(") && (rest.charAt(mm[1].length) === "(" || !V[mm[1]])) {
          let nm = DV_FA[mm[1]] || mm[1];
          T.push({ k: "f", v: nm }); i += mm[1].length;
        } else if (/^pi/.test(rest)) { T.push({ k: "n", v: Math.PI }); i += 2; }
        else if (/^e(?![A-Za-z])/.test(rest) && !V.e) { T.push({ k: "n", v: Math.E }); i += 1; }
        else if (V[c]) { T.push({ k: "v", v: c }); i += 1; }
        else return null;
      } else if (c === "√") { T.push({ k: "f", v: "sqrt" }); i++; }
      else if ("+-*/^(),|".indexOf(c) >= 0) { T.push({ k: c }); i++; }
      else if (c === DV_MINUS || c === "–") { T.push({ k: "-" }); i++; }
      else return null;
    }
    let p = 0;
    const peek = () => T[p], nx = () => T[p++];
    let absOpen = 0, bad = false;
    const atom = () => {
      const t = nx();
      if (!t) { bad = true; return () => NaN; }
      if (t.k === "n") { const v = t.v; return () => v; }
      if (t.k === "v") { const n = t.v; return (e) => e[n]; }
      if (t.k === "(") { const f = expr(); if (peek() && peek().k === ")") p++; else bad = true; return f; }
      if (t.k === "|") {
        absOpen++; const f = expr(); absOpen--;
        if (peek() && peek().k === "|") p++; else bad = true;
        return (e) => Math.abs(f(e));
      }
      if (t.k === "f") {
        const nm = t.v;
        if (peek() && peek().k === "(") {
          p++;
          const args = [expr()];
          while (peek() && peek().k === ",") { p++; args.push(expr()); }
          if (peek() && peek().k === ")") p++; else bad = true;
          if (DV_F2[nm]) { const g = DV_F2[nm]; return (e) => g(args[0](e), args[1] ? args[1](e) : NaN); }
          const g = DV_F1[nm]; if (!g) { bad = true; return () => NaN; }
          return (e) => g(args[0](e));
        }
        const f = power();   /* sin x  یا  √x */
        const g = DV_F1[nm]; if (!g) { bad = true; return () => NaN; }
        return (e) => g(f(e));
      }
      bad = true; return () => NaN;
    };
    const power = () => {
      const b = atom();
      if (peek() && peek().k === "^") { p++; const ex = unary(); return (e) => Math.pow(b(e), ex(e)); }
      return b;
    };
    const unary = () => {
      const t = peek();
      if (t && t.k === "-") { p++; const f = unary(); return (e) => -f(e); }
      if (t && t.k === "+") { p++; return unary(); }
      return power();
    };
    const term = () => {
      let f = unary();
      for (;;) {
        const t = peek();
        if (!t) break;
        if (t.k === "*" || t.k === "/") {
          p++; const g = unary(), a = f;
          f = t.k === "*" ? (e) => a(e) * g(e) : (e) => a(e) / g(e);
        } else if (t.k === "v" || t.k === "f" || t.k === "(" || t.k === "n" || (t.k === "|" && !absOpen)) {   /* ضرب ضمنی: 2x ، x(x+1) */
          const a = f, g = power();
          f = (e) => a(e) * g(e);
        } else break;
      }
      return f;
    };
    const expr = () => {
      let f = term();
      for (;;) {
        const t = peek();
        if (t && (t.k === "+" || t.k === "-")) {
          p++; const g = term(), a = f;
          f = t.k === "+" ? (e) => a(e) + g(e) : (e) => a(e) - g(e);
        } else break;
      }
      return f;
    };
    const f = expr();
    if (bad || p < T.length) return null;
    return f;
  }
  const dvEval = (src, env) => { const f = dvExpr(src); if (!f) return NaN; try { return f(env || {}); } catch (e) { return NaN; } };
  /* مقدار با واحد/درجه:  "40°" ، "5cm" ، "x" ، "?" */
  function dvVal(s) {
    s = String(s == null ? "" : s).trim();
    const t = s;
    const m = /^([-+−]?\s*(?:\d+\.?\d*|\.\d+)(?:\s*\/\s*\d+)?)\s*(°|درجه|deg)?\s*(.*)$/.exec(ttFigNum(s));
    if (!m) { const v = dvEval(s); return { n: isFinite(v) && /[\d]/.test(s) && !/^[A-Za-z]+$/.test(s) ? v : null, t: t, deg: /°/.test(s) }; }
    const v = dvEval(m[1].replace(/\s+/g, ""));
    return { n: isFinite(v) ? v : null, t: t, deg: !!m[2] || /°/.test(m[3] || ""), unit: m[3] || "" };
  }
  /* ---- کمک‌های هندسی (دو بعدی؛ y بالا) ---- */
  const V = {
    sub: (a, b) => [a[0] - b[0], a[1] - b[1]], add: (a, b) => [a[0] + b[0], a[1] + b[1]], mul: (a, k) => [a[0] * k, a[1] * k],
    len: (a) => Math.hypot(a[0], a[1]), dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
    unit: (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; },
    dot: (a, b) => a[0] * b[0] + a[1] * b[1], cross: (a, b) => a[0] * b[1] - a[1] * b[0],
    ang: (a) => Math.atan2(a[1], a[0]) / D2R, rot: (a, d) => { const c = Math.cos(d * D2R), s = Math.sin(d * D2R); return [a[0] * c - a[1] * s, a[0] * s + a[1] * c]; },
    mid: (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
    cen: (ps) => [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length],
  };
  /* برخوردِ دو خط (هرکدام: نقطه و جهت). null اگر موازی */
  function dvInter(p, d, q, e) {
    const den = V.cross(d, e);
    if (Math.abs(den) < 1e-12) return null;
    const t = V.cross(V.sub(q, p), e) / den;
    return [p[0] + d[0] * t, p[1] + d[1] * t];
  }
  const dvFoot = (P, A, B) => { const d = V.sub(B, A), t = V.dot(V.sub(P, A), d) / (V.dot(d, d) || 1); return [A[0] + d[0] * t, A[1] + d[1] * t]; };
  /* ---- برچسب‌ها: اندازه‌ی تقریبیِ متن و جای‌گذاریِ بدون برخورد ---- */
  function dvTextW(s, sz) {
    let w = 0;
    String(s).split("").forEach((ch) => {
      if (/[0-9۰-۹]/.test(ch)) w += 0.56; else if (/[A-Z]/.test(ch)) w += 0.68; else if (/[a-z]/.test(ch)) w += 0.54;
      else if (/\s/.test(ch)) w += 0.3; else if (/[°′″'.,:٫٬]/.test(ch)) w += 0.34; else if (/[=+<>±×÷−-]/.test(ch)) w += 0.62; else if (/[؀-ۿ]/.test(ch)) w += 0.52; else w += 0.6;
    });
    return w * sz * 1.04;
  }
  /* طولِ بخشی از پاره‌خطِ s که داخل مستطیل r قرار می‌گیرد */
  function dvClip(s, r) {
    let t0 = 0, t1 = 1;
    const dx = s[2] - s[0], dy = s[3] - s[1];
    const P = [-dx, dx, -dy, dy], Q = [s[0] - r[0], r[2] - s[0], s[1] - r[1], r[3] - s[1]];
    for (let i = 0; i < 4; i++) {
      if (P[i] === 0) { if (Q[i] < 0) return 0; }
      else { const t = Q[i] / P[i]; if (P[i] < 0) { if (t > t1) return 0; if (t > t0) t0 = t; } else { if (t < t0) return 0; if (t < t1) t1 = t; } }
    }
    return Math.max(0, t1 - t0) * Math.hypot(dx, dy);
  }
  /* L: [{x,y,s,sz,dirs:[زاویه‌ی ترجیحی (درجه، صفر=راست، ۹۰=بالا)],gap,fixed}] ، obs: [[x1,y1,x2,y2]] ، box: {x0,x1} */
  function dvPlace(L, obs, box, ln) {
    const placed = [];
    const order = L.map((l, i) => i).sort((a, b) => (L[b].prio || 0) - (L[a].prio || 0) || a - b);
    order.forEach((idx) => {
      const l = L[idx];
      let w = dvTextW(l.s, l.sz) + 2, h = l.sz * 1.08, best = null;
      const tryAt = (cx, cy, pen) => {
        const px = l.vtx || l.fixed ? 1.5 : 2.6, py = l.vtx || l.fixed ? 1 : 1.6, r = [cx - w / 2 - px, cy - h / 2 - py, cx + w / 2 + px, cy + h / 2 + py];
        let cost = pen;
        let hit = false;
        for (let i = 0; i < obs.length; i++) { const o = obs[i]; if (o[0] < r[0] - 2 && o[2] < r[0] - 2) continue; const k = dvClip(o, r); if (k > 0) { cost += k * 1.3; hit = true; } }
        if (hit && !l.vtx) cost += 12;   /* هیچ عددی روی خط نیفتد */
        for (let i = 0; i < placed.length; i++) {
          const q = placed[i], sep = l.wedge && q.w ? 7 : 0, ox = sep + Math.min(r[2], q.r[2]) - Math.max(r[0], q.r[0]), oy = Math.min(r[3], q.r[3]) - Math.max(r[1], q.r[1]);
          if (ox > 0 && oy > 0) cost += 40 + ox * oy * 0.7;
        }
        if (box) { if (r[0] < box.x0) cost += (box.x0 - r[0]) * 6; if (r[2] > box.x1) cost += (r[2] - box.x1) * 6; }
        if (l.wedge && ln && (!best || cost < best.cost) && dvPast(l.wedge, cx, cy, ln)) cost += 30;
        /* نزدیک‌ترین خط به هر عدد باید خط خودش باشد */
        if (l.span && ln && !l.dim && (!best || cost < best.cost)) {
          const me = [l.span[0][0], l.span[0][1], l.span[1][0], l.span[1][1]], d0 = dvRectDist(me, r);
          for (let i = 0; i < ln.length; i++) {
            const o = ln[i], dx = l.span[1][0] - l.span[0][0], dy = l.span[1][1] - l.span[0][1], LL = Math.hypot(dx, dy) || 1, z = (x, y) => Math.abs((x - l.span[0][0]) * dy - (y - l.span[0][1]) * dx) / LL;
            if (z(o[0], o[1]) < 1.6 && z(o[2], o[3]) < 1.6) continue;
            const dk = dvRectDist(o, r);
            if (dk < d0 + 7) cost += (d0 + 7 - dk) * 1.1;
          }
        }
        if (!best || cost < best.cost) best = { cost: cost, cx: cx, cy: cy, r: r };
      };
      if (l.fixed) tryAt(l.fixed[0], l.fixed[1], 0);
      else {
        const dirs = l.dirs && l.dirs.length ? l.dirs : [90];
        /* اندازه‌ی زاویه: داخل خود زاویه، روی نیمساز؛ زاویه‌ی تنگ → کمی دورتر از رأس */
        if (l.wedge) {
          const W = l.wedge;
          [0, 0.16, -0.16, 0.3, -0.3].forEach((t) => {
            const th = (dirs[0] + W.a * t) * D2R, ux = Math.cos(th), uy = -Math.sin(th), sup = Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2;
            for (let e = 3; e <= W.max - W.r - sup * 0.5; e += 2.5) tryAt(W.x + ux * (W.r + e + sup), W.y + uy * (W.r + e + sup), (e - 3) * 0.12 + Math.abs(t) * 5);
          });
          if ((!best || best.cost > 12) && l.sz > 13) { l.sz = 12.5; w = dvTextW(l.s, l.sz) + 2; h = l.sz * 1.08; best = null; [0, 0.12, -0.12, 0.24, -0.24, 0.34, -0.34, 0.42, -0.42].forEach((t) => { const th = (dirs[0] + W.a * t) * D2R, ux = Math.cos(th), uy = -Math.sin(th), sup = Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2; for (let e = 2; e <= W.max + 30 - W.r; e += 2) tryAt(W.x + ux * (W.r + e + sup), W.y + uy * (W.r + e + sup), (e - 2) * 0.1 + Math.abs(t) * 5); }); }
        }
        /* اندازه‌ی ضلع: اگر وسط ضلع جا نبود، کمی این‌طرف یا آن‌طرف */
        if (l.slide) [0.12, -0.12, 0.22, -0.22, 0.3, -0.3].forEach((t) => [dirs[0], dirs[0] + 180].forEach((a, si) => [1, 1.7].forEach((m) => {
          const th = a * D2R, ux = Math.cos(th), uy = -Math.sin(th), sup = Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2, d = (l.gap || 6) * m + sup;
          tryAt(l.x + l.slide[0] * t + ux * d, l.y + l.slide[1] * t + uy * d, 2 + Math.abs(t) * 14 + (m - 1) * 3.5 + si * 9);
        })));
        dirs.forEach((th0, di) => {
          [0, 20, -20, 40, -40, 65, -65, 95, -95, 130, -130, 180].forEach((dth) => {
            [1, 1.7, 2.5].forEach((m) => {
              const th = (th0 + dth) * D2R, ux = Math.cos(th), uy = -Math.sin(th), sup = Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2, d = (l.gap || 6) * m + sup;
              tryAt(l.x + ux * d, l.y + uy * d, Math.abs(dth) * 0.05 + (m - 1) * 3.5 + di * 6 + (l.wedge ? 24 : 0));
            });
          });
        });
      }
      placed.push({ r: best.r, w: !!l.wedge, i: idx, cx: best.cx, cy: best.cy });
      l.cost = best.cost; L.cost = (L.cost || 0) + best.cost;
      l.cx = best.cx; l.cy = best.cy; l.w = w; l.h = h;
    });
    return L;
  }

  /* ---------- اندازه‌ای که باید معلوم باشد مال کدام خط است ----------
     اگر خطی (ضلع، قطر، قاعده) با خط یا نقطه‌ی دیگری تکه شده باشد، عددِ کنار آن معلوم نمی‌کند اندازه‌ی کل است یا یک تکه.
     در این حالت اندازه با یک خطِ دوسَر از این سر تا آن سر، بیرون شکل، نشان داده می‌شود. */
  function dvCuts(R, P, Q) {
    const d = V.sub(Q, P), L = V.len(d) || 1, u = [d[0] / L, d[1] / L], S = R.ctx.S;
    const pd = (p) => [V.dot(V.sub(p, P), u) / L, (p[0] - P[0]) * -u[1] + (p[1] - P[1]) * u[0]];
    const mid = (k) => k > 0.04 && k < 0.96;
    let hit = 0;   /* ۱: نقطه‌ای روی آن است ، ۲: خط دیگری از آن گذشته */
    for (const s of R.ctx.ln) {
      const a = pd([s[0], s[1]]), b = pd([s[2], s[3]]);
      if (Math.abs(a[1]) < 1.6 && Math.abs(b[1]) < 1.6) continue;   /* روی همین خط */
      if (Math.abs(a[1]) < 1.6) { if (mid(a[0])) hit = 1; continue; }
      if (Math.abs(b[1]) < 1.6) { if (mid(b[0])) hit = 1; continue; }
      if (a[1] * b[1] < 0 && mid(a[0] + (b[0] - a[0]) * a[1] / (a[1] - b[1]))) return 2;
    }
    if (hit) return 1;
    return Object.keys(S.shown).some((n) => { if (!S.P[n]) return false; const a = pd(R.fit.T(S.P[n])); return Math.abs(a[1]) < 1.6 && mid(a[0]); }) ? 1 : 0;
  }
  const dvCross = (s, o) => {
    const f = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), A = [s[0], s[1]], B = [s[2], s[3]], C = [o[0], o[1]], D = [o[2], o[3]];
    return f(A, B, C) * f(A, B, D) < 0 && f(C, D, A) * f(C, D, B) < 0;
  };
  function dvDimLine(R, l) {
    const { b, obs, ctx, L } = R, [P, Q] = l.span, d = V.sub(Q, P), len = V.len(d), u = V.unit(d), w = dvTextW(l.s, l.sz) + 2, h = l.sz * 1.08, S = ctx.S;
    const along = (x, y) => (x - P[0]) * u[0] + (y - P[1]) * u[1];
    /* بیرون‌زدگی شکل در هر طرف، در محدوده‌ی همین خط */
    const reach = (n) => {
      let m = 0;
      obs.forEach((s) => { for (let i = 0; i <= 8; i++) { const x = s[0] + (s[2] - s[0]) * i / 8, y = s[1] + (s[3] - s[1]) * i / 8, t = along(x, y); if (t > -3 && t < len + 3) m = Math.max(m, (x - P[0]) * n[0] + (y - P[1]) * n[1]); } });
      let need = m + 22;
      Object.keys(S.shown).forEach((k) => { if (!S.P[k] || S.nolab[k]) return; const p = R.fit.T(S.P[k]), t = along(p[0], p[1]), z = (p[0] - P[0]) * n[0] + (p[1] - P[1]) * n[1]; if (t > 8 && t < len - 8 && z > m - 14) need = Math.max(need, z + 37); });
      return need;
    };
    let n = l.nrm || [-u[1], u[0]];
    const m2 = [-n[0], -n[1]];
    let off = reach(n);
    const other = reach(m2), axis = Math.abs(u[0]) < 0.06 || Math.abs(u[1]) < 0.06;
    const pref = (v) => (Math.abs(u[1]) < 0.06 ? v[1] > 0 : v[0] > 0);   /* افقی: پایین ، عمودی: راست */
    const inner = off > 48 && other > 48;
    if (axis) { if (other < off - 6 || (Math.abs(other - off) <= 6 && pref(m2) && !pref(n))) { n = m2; off = other; } }
    else if (inner) off = 13;
    else if (other < off - 6) { n = m2; off = other; }
    const alongside = !axis && inner;
    /* قطرِ موربی که قطر دیگری از رویش گذشته: روی شکل جای خلوتی ندارد؛ زیر شکل «AC = ۹» نوشته می‌شود */
    if (alongside && l.cut === 2) {
      const nm = (p) => Object.keys(S.shown).find((k) => S.P[k] && !S.nolab[k] && V.dist(R.fit.T(S.P[k]), p) < 1.5), a = nm(P), c = nm(Q);
      if (a && c) { l.note = (S.name[a] || a) + (S.name[c] || c) + " = " + l.s; l.skip = true; return; }
    }
    let P2 = null, Q2 = null, M = null, gap = Math.abs(u[0]) * w + Math.abs(u[1]) * h + 7, best = Infinity;
    (alongside ? [n, m2] : [n]).forEach((v) => {
      const p2 = [P[0] + v[0] * off, P[1] + v[1] * off], q2 = [Q[0] + v[0] * off, Q[1] + v[1] * off];
      (alongside ? [0.5, 0.4, 0.6, 0.32, 0.68, 0.25, 0.75] : [0.5]).forEach((t, i) => {
        const c = V.lerp(p2, q2, t), r = [c[0] - w / 2 - 2, c[1] - h / 2 - 2, c[0] + w / 2 + 2, c[1] + h / 2 + 2];
        let k = i * 0.4; obs.forEach((s) => { const z = dvClip(s, r); if (z > 0) k += 6 + z; });
        if (alongside) ctx.ln.forEach((o) => { if (dvCross([p2[0], p2[1], q2[0], q2[1]], o)) k += 9; });
        if (k < best) { best = k; P2 = p2; Q2 = q2; M = c; n = v; }
      });
    });
    const col = l.c || "y", tight = len < gap + 26, tm = V.dist(P2, M), A = V.add(P2, V.mul(u, tm - gap / 2)), B = V.add(P2, V.mul(u, tm + gap / 2));
    const put = (a, c) => { b.line(a[0], a[1], c[0], c[1], col, "th"); obs.push([a[0], a[1], c[0], c[1]]); };
    if (!alongside) [[P, P2], [Q, Q2]].forEach(([a, c]) => { const s = V.add(a, V.mul(n, 5)), e = V.add(c, V.mul(n, 5)); b.line(s[0], s[1], e[0], e[1], "w", "gd"); obs.push([s[0], s[1], e[0], e[1]]); });
    if (tight) { put(P2, Q2); const sup = Math.abs(n[0]) * w / 2 + Math.abs(n[1]) * h / 2 + 4; M = V.add(V.mid(P2, Q2), V.mul(n, sup)); }
    else { put(P2, A); put(B, Q2); }
    const ah = Math.min(7, len * 0.16);
    [[P2, u], [Q2, [-u[0], -u[1]]]].forEach(([e, v]) => { const m = [-v[1], v[0]], a = ah * 0.5; b.path("M" + f1(e[0] + v[0] * ah + m[0] * a) + " " + f1(e[1] + v[1] * ah + m[1] * a) + "L" + f1(e[0]) + " " + f1(e[1]) + "L" + f1(e[0] + v[0] * ah - m[0] * a) + " " + f1(e[1] + v[1] * ah - m[1] * a), col); });
    l.fixed = [M[0], M[1]]; l.prio = 5; l.dim = true;
  }
  function dvDims(R) {
    if (!R.ctx.ln.length || (R.fr && R.fr.axes)) return;
    R.L.forEach((l) => { if (l.span && V.dist(l.span[0], l.span[1]) > 12) l.cut = dvCuts(R, l.span[0], l.span[1]); });
    R.L.filter((l) => l.cut).sort((a, c) => V.dist(a.span[0], a.span[1]) - V.dist(c.span[0], c.span[1])).forEach((l) => dvDimLine(R, l));
    R.notes = R.L.filter((l) => l.note);
    for (let i = R.L.length - 1; i >= 0; i--) if (R.L[i].skip) R.L.splice(i, 1);
  }
  /* فاصله‌ی یک پاره‌خط تا کادر نوشته */
  function dvRectDist(s, r) {
    if (dvClip(s, r) > 0) return 0;
    const dx = s[2] - s[0], dy = s[3] - s[1], L2 = dx * dx + dy * dy || 1;
    let m = Infinity;
    [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].forEach((c) => { const t = Math.max(0, Math.min(1, ((c[0] - s[0]) * dx + (c[1] - s[1]) * dy) / L2)); m = Math.min(m, Math.hypot(c[0] - s[0] - t * dx, c[1] - s[1] - t * dy)); });
    [[s[0], s[1]], [s[2], s[3]]].forEach((p) => { m = Math.min(m, Math.hypot(Math.max(r[0] - p[0], 0, p[0] - r[2]), Math.max(r[1] - p[1], 0, p[1] - r[3]))); });
    return m;
  }
  /* آیا بین رأس زاویه و عددش خطی هست؟ (یعنی عدد از شکل بیرون زده) */
  const dvPast = (W, x, y, ln) => { const d = Math.hypot(x - W.x, y - W.y) || 1, s = [W.x + (x - W.x) / d * 4, W.y + (y - W.y) / d * 4, x, y]; return ln.some((o) => dvCross(s, o)); };
  /* بعد از جاگذاری: عددی که هنوز به خط دیگری نزدیک‌تر است، با خط اندازه نشان داده می‌شود */
  function dvOwnFix(R) {
    const ln = R.ctx.ln; let ch = false;
    if (R.fr && R.fr.axes) return false;
    R.L.forEach((l) => {
      /* عدد زاویه‌ای که داخل خود زاویه جا نشده: زیر شکل نوشته می‌شود */
      if (l.wedge && l.wedge.n && !l.skip) {
        const W = l.wedge, r = [l.cx - l.w / 2, l.cy - l.h * 0.4, l.cx + l.w / 2, l.cy + l.h * 0.4], D = ((Math.atan2(-(l.cy - W.y), l.cx - W.x) / D2R - l.dirs[0]) % 360 + 540) % 360 - 180;
        if (Math.abs(D) > W.a / 2 + 1 || ln.some((o) => dvClip(o, r) > 0) || dvPast(W, l.cx, l.cy, ln)) { l.note = "زاویه‌ی " + W.n + " = " + l.s; l.noteC = "p"; l.skip = true; ch = true; }
        return;
      }
      if (!l.span || l.dim || l.fixed || V.dist(l.span[0], l.span[1]) < 24) return;
      const [P, Q] = l.span, r = [l.cx - l.w / 2, l.cy - l.h * 0.4, l.cx + l.w / 2, l.cy + l.h * 0.4], d0 = dvRectDist([P[0], P[1], Q[0], Q[1]], r), LL = V.dist(P, Q), z = (x, y) => Math.abs((x - P[0]) * (Q[1] - P[1]) - (y - P[1]) * (Q[0] - P[0])) / LL;
      if (d0 > 15 || ln.some((o) => !(z(o[0], o[1]) < 1.6 && z(o[2], o[3]) < 1.6) && dvRectDist(o, r) < d0 + 1.6)) { l.cut = 2; dvDimLine(R, l); ch = true; }
    });
    if (ch) { R.notes = (R.notes || []).concat(R.L.filter((l) => l.note).map((l) => l)); for (let i = R.L.length - 1; i >= 0; i--) if (R.L[i].skip) R.L.splice(i, 1); R.L.cost = (R.L.cost || 0) + 6; }
    return ch;
  }

  /* ---------- صحنه: نقطه‌ها، اجزا، برچسب‌ها و رندر ---------- */
  const DV_UNIT = /^(?:cm|mm|km|m|kg|g|s|N|J|W|V|A|ml|l|سانتی‌?متر|میلی‌?متر|کیلومتر|متر|گرم|کیلوگرم|ثانیه|نیوتن|ژول|وات|ولت|آمپر|لیتر|درجه|°|%|٪|cm²|m²|cm³|m³)$/;
  const DV_PT = /^[A-Z][0-9]*['′’]*$/, DV_PTS = /^(?:[A-Z][0-9]*['′’]*)+$/;
  const dvIsAr = (s) => /[؀-ۿ]/.test(s);
  function dvScene() {
    return { P: {}, shown: {}, name: {}, nolab: {}, inc: {}, items: [], frame: null, eq: 0, par: 0, eqa: 0, tri: null, circ: {}, warn: [], sch: false, rows: null, notes: [], lastPoly: null, legend: [] };
  }
  /* پارامترهای یک دستور: واژه‌ها، کلید=مقدارها، رشته‌های گیومه‌دار */
  function dvArgs(rest) {
    const str = [];
    let s = String(rest || "").replace(/"([^"]*)"|«([^»]*)»|“([^”]*)”/g, (m, a, b, c) => { str.push(a != null ? a : b != null ? b : c); return " \u0001" + (str.length - 1) + " "; });
    const parts = []; let depth = 0, cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s.charAt(i);
      if (c === "(" || c === "[") depth++; else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
      if (!depth && (/\s/.test(c) || c === "," || c === "،")) { if (cur) parts.push(cur); cur = ""; } else cur += c;
    }
    if (cur) parts.push(cur);
    const w = [], kv = {}, ord = [];
    const real = (v) => v.replace(/\u0001(\d+)/g, (m, i) => str[+i]);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const m = /^([A-Za-z؀-ۿ][A-Za-z0-9_'′’؀-ۿ]*)=(.*)$/.exec(p);
      if (m) {
        let v = m[2];
        if (v === "" && parts[i + 1] != null) { v = parts[i + 1]; i++; }
        while (parts[i + 1] != null && DV_UNIT.test(parts[i + 1]) && !/^\u0001/.test(parts[i + 1]) && !(/^[A-Z]$/.test(parts[i + 1]) && parts[i + 2] != null && /^[A-Z][0-9]*['′’]*$/.test(parts[i + 2]))) { v += " " + parts[i + 1]; i++; }
        kv[m[1]] = real(v); ord.push([m[1], real(v)]);
      } else w.push(real(p));
    }
    return { w: w, kv: kv, ord: ord, str: str, raw: rest };
  }
  /* واژه‌ها را به نام نقطه تبدیل می‌کند: «ABC» → A,B,C */
  function dvNames(words) {
    const names = [], other = [];
    words.forEach((t) => {
      if (DV_PT.test(t)) names.push(t.replace(/[′’]/g, "'"));
      else if (DV_PTS.test(t)) (t.match(/[A-Z][0-9]*['′’]*/g) || []).forEach((x) => names.push(x.replace(/[′’]/g, "'")));
      else other.push(t);
    });
    return { names: names, other: other };
  }
  const dvFail = (msg) => { const e = new Error(msg); e.dv = true; return e; };
  const dvGet = (S, n) => { const p = S.P[n]; if (!p) throw dvFail("undefined point " + n); return p; };
  /* نقطه را تعریف می‌کند و (در صورت نیاز) نشان می‌دهد */
  function dvDef(S, n, p, show) {
    if (!p || !isFinite(p[0]) || !isFinite(p[1])) throw dvFail("bad point " + n);
    S.P[n] = [p[0], p[1]];
    if (show) S.shown[n] = true;
  }
  const dvInc = (S, n, q) => { if (n && S.P[n]) (S.inc[n] = S.inc[n] || []).push(q); };
  function dvAdd(S, pts, draw) { S.items.push({ pts: pts || [], draw: draw }); }
  /* ---- رندر ---- */
  function dvBuilder() {
    const b = figB();
    return b;
  }
  /* تبدیلِ مختصات: یکنواخت (kx=ky) یا مستقل برای محور مختصات */
  function dvFit(bb, reg, indep) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    bb.forEach((p) => { if (!p || !isFinite(p[0]) || !isFinite(p[1])) return; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    if (!isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 1; }
    let w = x1 - x0, h = y1 - y0;
    if (w < 1e-9 && h < 1e-9) { w = h = 1; x0 -= 0.5; y0 -= 0.5; x1 += 0.5; y1 += 0.5; }
    let kx, ky;
    if (indep) { kx = reg.w / (w || 1); ky = reg.h / (h || 1); }
    else { kx = ky = Math.min(w > 1e-9 ? reg.w / w : 1e9, h > 1e-9 ? reg.h / h : 1e9); }
    const offx = reg.x + (reg.w - w * kx) / 2, offy = reg.y + (reg.h - h * ky) / 2;
    return { kx: kx, ky: ky, T: (p) => [offx + (p[0] - x0) * kx, offy + (y1 - p[1]) * ky], x0: x0, x1: x1, y0: y0, y1: y1 };
  }
  /* صحنه را در ناحیه‌ی reg می‌کشد و {S,T,box:{x0,y0,x1,y1}} برمی‌گرداند */
  function dvRender(S, reg) {
    const b = dvBuilder();
    const fr = S.frame;
    if (fr && fr.prep) fr.prep(S, reg);
    let pts = [];
    S.items.forEach((it) => { if (it.pts) pts = pts.concat(it.pts); });
    Object.keys(S.shown).forEach((n) => { if (S.P[n]) pts.push(S.P[n]); });
    if (fr && fr.bb) pts = fr.bb.concat(fr.keep ? pts : []);
    const padX = fr && fr.padX != null ? fr.padX : (S.pad || 30), padY = fr && fr.padY != null ? fr.padY : (S.pad ? S.pad * 0.85 : 26);
    const fit = dvFit(pts, { x: reg.x + padX, y: reg.y + padY, w: reg.w - 2 * padX, h: reg.h - 2 * padY }, !!(fr && fr.indep));
    if (fr && fr.adjust) fr.adjust(fit);
    const L = [], obs = [], box = { x0: reg.x + 2, x1: reg.x + reg.w - 2 };
    const ctx = {
      b: b, T: fit.T, kx: fit.kx, ky: fit.ky, k: Math.min(fit.kx, fit.ky), fit: fit, L: L, obs: obs, ln: [], S: S, reg: reg,
      uniform: Math.abs(fit.kx - fit.ky) < 1e-6 * Math.max(fit.kx, fit.ky),
      seg(a, c, col, dash, ex) {
        if (!dash && ctx.ln.some((o) => (Math.hypot(o[0] - a[0], o[1] - a[1]) < 0.5 && Math.hypot(o[2] - c[0], o[3] - c[1]) < 0.5) || (Math.hypot(o[0] - c[0], o[1] - c[1]) < 0.5 && Math.hypot(o[2] - a[0], o[3] - a[1]) < 0.5))) return;   /* همین خط قبلاً کشیده شده */
        b.line(a[0], a[1], c[0], c[1], col, dash); obs.push([a[0], a[1], c[0], c[1]]); ctx.ln.push([a[0], a[1], c[0], c[1]]); },
      poly(sp, col, dash, close) {
        if (sp.length < 2) return;
        b.path("M" + sp.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + (close ? "Z" : ""), col, dash);
        for (let i = 0; i < sp.length - (close ? 0 : 1); i++) { const p = sp[i], q = sp[(i + 1) % sp.length]; obs.push([p[0], p[1], q[0], q[1]]); ctx.ln.push([p[0], p[1], q[0], q[1]]); }
      },
      lab(o) { L.push(o); return o; },
    };
    if (fr && fr.pre) fr.pre(ctx);
    S.items.forEach((it) => { try { it.draw(ctx); } catch (e) { if (!e || !e.dv) ttFigWarn("draw", "item failed: " + (e && e.message)); else ttFigWarn("draw", e.message); } });
    /* برچسبِ نقطه‌ها: جهتِ ترجیحی = دور از خط‌هایی که به نقطه می‌رسند */
    const names = Object.keys(S.shown);
    const scr = names.map((n) => fit.T(S.P[n]));
    const cenAll = scr.length ? V.cen(scr) : [reg.x + reg.w / 2, reg.y + reg.h / 2];
    names.forEach((n, i) => {
      if (S.nolab[n]) return;
      const txt = S.name[n] != null ? S.name[n] : n, p = scr[i];
      if (txt === "") return;
      let sum = [0, 0];
      (S.inc[n] || []).forEach((q) => { const u = V.unit(V.sub(fit.T(q), p)); sum = V.add(sum, u); });
      let ang;
      if (V.len(sum) > 0.35) ang = Math.atan2(-(-sum[1]), -sum[0]) / D2R, ang = Math.atan2(sum[1], -sum[0]) / D2R;   /* y صفحه پایین است */
      else {
        const inc = S.inc[n] || [];
        if (inc.length) { const d = V.sub(fit.T(inc[0]), p), nrm = [-d[1], d[0]], away = V.sub(p, cenAll); ang = Math.atan2(-(V.dot(nrm, away) >= 0 ? nrm[1] : -nrm[1]), V.dot(nrm, away) >= 0 ? nrm[0] : -nrm[0]) / D2R; }
        else { const d = V.sub(p, cenAll); ang = V.len(d) > 2 ? Math.atan2(-d[1], d[0]) / D2R : 90; }
      }
      L.push({ x: p[0], y: p[1], s: txt, sz: fr && fr.axes ? 15 : 18, c: S.col && S.col[n] || "w", dirs: [ang], gap: 5, prio: 3, vtx: true });
    });
    return { b: b, L: L, obs: obs, fit: fit, box: box, ctx: ctx, fr: fr };
  }
  /* برچسب‌ها را جای می‌دهد و متن‌ها را به سازنده می‌افزاید؛ کادرِ نهاییِ محتوا را برمی‌گرداند */
  function dvFinish(R) {
    const { b, L, obs, box } = R;
    dvDims(R);
    dvPlace(L, obs, box, R.ctx.ln);
    for (let i = 0; i < 2 && dvOwnFix(R); i++) { L.cost = 6; dvPlace(L, obs, box, R.ctx.ln); }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const ext = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    obs.forEach((o) => { ext(o[0], o[1]); ext(o[2], o[3]); });
    L.forEach((l) => {
      if (l.cx == null || !l.s && l.s !== 0) return;
      const nCls = dvIsAr(String(l.s)) ? "" : "n";
      b.text(l.cx, l.cy + l.sz * 0.34, l.s, l.c || "w", l.sz, nCls + (l.cls ? " " + l.cls : ""));
      ext(l.cx - l.w / 2, l.cy - l.h / 2); ext(l.cx + l.w / 2, l.cy + l.h / 2);
    });
    (R.extra || []).forEach((p) => ext(p[0], p[1]));
    (R.notes || []).forEach((t, i) => { const w = dvTextW(t.note, 17) + 4, cx = (x0 + x1) / 2; if (i === 0) y1 += 8; b.text(cx, y1 + 17, t.note, t.noteC || "y", 17, dvIsAr(t.note) ? "" : "n"); ext(cx - w / 2, y1 + 22); ext(cx + w / 2, y1); });
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }

  /* ---------- هندسه: مثلث‌حل‌کن، چندضلعی‌ها، دایره، نشانه‌ها ---------- */
  /* مثلث را از داده‌ها می‌سازد. s: ضلع‌های a(BC) b(CA) c(AB) ؛ A: زاویه‌های رأس‌های A,B,C با کلیدِ ضلعِ روبه‌رو (a,b,c) */
  function dvTriSolve(K) {
    const keys = ["a", "b", "c"], R = Math.PI / 180;
    const run = (s0, A0) => {
      const s = Object.assign({}, s0), A = Object.assign({}, A0);
      let ch = true, g = 0;
      const sS = (k, v) => { if (s[k] == null && isFinite(v) && v > 1e-9) { s[k] = v; ch = true; } };
      const sA = (k, v) => { if (A[k] == null && isFinite(v) && v > 1e-6 && v < 180 - 1e-6) { A[k] = v; ch = true; } };
      while (ch && g++ < 30) {
        ch = false;
        (K.eq || []).forEach((p) => { const x = p[0], y = p[1]; if (s[x] != null) sS(y, s[x]); if (s[y] != null) sS(x, s[y]); if (A[x] != null) sA(y, A[x]); if (A[y] != null) sA(x, A[y]); });
        (K.eq || []).forEach((p) => { const z = keys.find((k) => p.indexOf(k) < 0); if (z && A[z] != null && A[p[0]] == null && A[p[1]] == null) { sA(p[0], (180 - A[z]) / 2); sA(p[1], (180 - A[z]) / 2); } });
        const ka = keys.filter((k) => A[k] != null);
        if (ka.length === 2) { const m = keys.find((k) => A[k] == null); sA(m, 180 - A[ka[0]] - A[ka[1]]); }
        let Rr = null;
        keys.forEach((k) => { if (Rr == null && s[k] != null && A[k] != null) Rr = s[k] / Math.sin(A[k] * R); });
        if (Rr != null) keys.forEach((m) => {
          if (A[m] != null && s[m] == null) sS(m, Rr * Math.sin(A[m] * R));
          else if (s[m] != null && A[m] == null && !keys.every((k) => s[k] != null)) {
            const q = s[m] / Rr;
            if (q <= 1 + 1e-9) {
              let x = Math.asin(Math.min(1, q)) / R;
              const sum = keys.reduce((t, k) => t + (A[k] != null ? A[k] : 0), 0);
              if (sum + x > 180 + 1e-6) x = 180 - x;   /* حالتِ مبهمِ ضلع-ضلع-زاویه */
              sA(m, x);
            }
          }
        });
        keys.forEach((z, i) => {
          const x = keys[(i + 1) % 3], y = keys[(i + 2) % 3];
          if (s[x] != null && s[y] != null && A[z] != null && s[z] == null) sS(z, Math.sqrt(s[x] * s[x] + s[y] * s[y] - 2 * s[x] * s[y] * Math.cos(A[z] * R)));
          if (s[x] != null && s[y] != null && s[z] != null && A[z] == null) sA(z, Math.acos(Math.max(-1, Math.min(1, (s[x] * s[x] + s[y] * s[y] - s[z] * s[z]) / (2 * s[x] * s[y])))) / R);
        });
      }
      return { s: s, A: A, ok: keys.every((k) => s[k] != null && A[k] != null) };
    };
    const valid = (r) => {
      if (!r.ok) return false;
      const a = r.s.a, b = r.s.b, c = r.s.c;
      if (!(a + b > c * (1 + 1e-9) && b + c > a * (1 + 1e-9) && a + c > b * (1 + 1e-9))) return false;
      const sum = r.A.a + r.A.b + r.A.c;
      if (Math.abs(sum - 180) > 0.6) return false;
      /* هرچه کاربر داده با نتیجه بخواند (مثلاً دو ضلع و زاویه‌ی ناسازگار) */
      for (const k of keys) {
        if (K.s[k] != null && Math.abs(r.s[k] - K.s[k]) > 1e-6 * Math.max(1, K.s[k])) return false;
        if (K.A[k] != null && Math.abs(r.A[k] - K.A[k]) > 0.3) return false;
      }
      return true;
    };
    let r = run(K.s, K.A);
    if (valid(r)) return r;
    if (r.ok) return null;   /* داده‌ها ناسازگار: شکلِ دروغ نمی‌کشیم */
    /* کم‌داده: فرضیه‌های بی‌خطر (فقط چیزی که هیچ‌جا نوشته نشده) */
    const tries = [];
    const hasS = keys.some((k) => K.s[k] != null), hasA = keys.filter((k) => K.A[k] != null).length;
    const free = keys.filter((k) => K.A[k] == null);
    const right = keys.find((k) => K.A[k] === 90);
    const apex = (K.eq && K.eq[0]) ? keys.find((k) => K.eq[0].indexOf(k) < 0) : null;
    const sc = hasS ? {} : { c: 1 };
    if (apex && K.A[apex] == null) tries.push([sc, { [apex]: 50 }]);
    free.forEach((k) => { tries.push([sc, { [k]: right ? 37 : 70 }]); });
    free.forEach((k) => { tries.push([sc, { [k]: 55 }]); tries.push([sc, { [k]: 100 }]); });
    if (!hasS && hasA >= 1) tries.unshift([{ c: 1 }, {}]);
    for (const t of tries) {
      const s1 = Object.assign({}, K.s, t[0]), A1 = Object.assign({}, K.A, t[1]);
      const rr = run(s1, A1);
      if (rr.ok) {
        const K2 = { s: s1, A: A1 };
        const ok = (() => { const a = rr.s.a, b = rr.s.b, c = rr.s.c; return a + b > c * 1.0000001 && b + c > a * 1.0000001 && a + c > b * 1.0000001 && Math.abs(rr.A.a + rr.A.b + rr.A.c - 180) < 0.6 && keys.every((k) => (K.s[k] == null || Math.abs(rr.s[k] - K.s[k]) < 1e-6 * Math.max(1, K.s[k])) && (K.A[k] == null || Math.abs(rr.A[k] - K.A[k]) < 0.3)); })();
        if (ok) return rr;
      }
    }
    return null;
  }
  /* مختصاتِ رأس‌های A,B,C از نتیجه‌ی حل؛ چیدمانِ کتابی: قائمه پایین‌چپ، متساوی‌الساقین قله بالا، وگرنه BC پایین */
  function dvTriCoords(sol) {
    const { s, A } = sol, R = Math.PI / 180, ks = ["a", "b", "c"];
    const rt = ks.findIndex((k) => Math.abs(A[k] - 90) < 1e-6);
    const tol = (x, y) => Math.abs(x - y) < 1e-6 * Math.max(x, y);
    const place = (O, nx, pv, dn, dp) => { const P = [null, null, null]; P[O] = [0, 0]; P[(O + 1) % 3] = [dn, 0]; P[(O + 2) % 3] = [0, dp]; return P; };
    if (rt >= 0) {   /* O رأسِ قائمه ؛ رأسِ بعدی روی x ؛ رأسِ قبلی روی y */
      const next = (rt + 1) % 3, prev = (rt + 2) % 3, sideOf = (i, j) => s[ks[3 - i - j]];
      return place(rt, next, prev, sideOf(rt, next), sideOf(rt, prev));
    }
    let apexI = -1;
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, k = (i + 2) % 3; if (tol(s[ks[j]], s[ks[k]]) && !tol(s[ks[i]], s[ks[j]])) apexI = i; }
    if (tol(s.a, s.b) && tol(s.b, s.c)) apexI = 0;
    if (apexI >= 0) {
      const l = (apexI + 1) % 3, r = (apexI + 2) % 3, base = s[ks[apexI]], hh = Math.sqrt(Math.max(0, s[ks[l]] * s[ks[l]] - base * base / 4)), P = [null, null, null];
      P[l] = [-base / 2, 0]; P[r] = [base / 2, 0]; P[apexI] = [0, hh];
      return P;
    }
    /* BC پایین، B چپ، C راست */
    const a = s.a, c = s.c, cb = Math.cos(A.b * R), sb = Math.sin(A.b * R);
    return [[c * cb, c * sb], [0, 0], [a, 0]];
  }
  const DV_TRI_DEF = [[0.9, 3.4], [0, 0], [6, 0]];
  const dvSideKeyOf = (names, x, y) => { const i = names.indexOf(x), j = names.indexOf(y); if (i < 0 || j < 0 || i === j) return null; return ["a", "b", "c"][3 - i - j]; };   /* ضلعِ روبه‌روی رأسِ سوم */
  /* نشانه‌ی زاویه (کمان + برچسب) در رأسِ B بین BA و BC */
  function dvAngleMark(S, a, b, c, label, o) {
    o = o || {};
    try {
      const A0 = S.P[a], B0 = S.P[b], C0 = S.P[c];
      if (A0 && B0 && C0) {
        let act = Math.abs(((V.ang(V.sub(C0, B0)) - V.ang(V.sub(A0, B0))) % 360 + 540) % 360 - 180);
        if (o.reflex) act = 360 - act;
        const lv = label ? /^([\d.]+)°$/.exec(ttFigNum(String(label))) : null;
        if (lv && Math.abs(act - parseFloat(lv[1])) > 1.6) S.sch = true;
        if (o.right === true && Math.abs(act - 90) > 1.6) S.sch = true;
      }
    } catch (e) { /* ignore */ }
    dvAdd(S, [], (x) => {
      const A = x.T(dvGet(S, a)), B = x.T(dvGet(S, b)), C = x.T(dvGet(S, c));
      const u1 = V.sub(A, B), u2 = V.sub(C, B), l1 = V.len(u1), l2 = V.len(u2);
      if (l1 < 2 || l2 < 2) return;
      const a1 = Math.atan2(-u1[1], u1[0]) / D2R, a2 = Math.atan2(-u2[1], u2[0]) / D2R;
      let d = ((a2 - a1) % 360 + 540) % 360 - 180;   /* بازه‌ی (-180,180] */
      if (o.reflex) d = d > 0 ? d - 360 : d + 360;
      const n = o.arcs || 1, r0 = o.r || Math.max(10, Math.min(22, 0.38 * Math.min(l1, l2)));
      const col = o.col || "p";
      if (Math.abs(Math.abs(d) - 90) < 0.6 && !o.reflex && o.right !== false && o.arcs == null) {   /* قائمه */
        const e1 = V.unit(u1), e2 = V.unit(u2), s = Math.min(13, 0.34 * Math.min(l1, l2)), P0 = [B[0] + e1[0] * s, B[1] + e1[1] * s], P1 = [B[0] + (e1[0] + e2[0]) * s, B[1] + (e1[1] + e2[1]) * s], P2 = [B[0] + e2[0] * s, B[1] + e2[1] * s];
        x.b.path("M" + f1(P0[0]) + " " + f1(P0[1]) + "L" + f1(P1[0]) + " " + f1(P1[1]) + "L" + f1(P2[0]) + " " + f1(P2[1]), o.col || "g");
        x.obs.push([P0[0], P0[1], P1[0], P1[1]], [P1[0], P1[1], P2[0], P2[1]]);
        if (label) { const m = (a1 + d / 2) * D2R; x.lab({ x: B[0] + Math.cos(m) * s * 1.2, y: B[1] - Math.sin(m) * s * 1.2, s: label, sz: 14, c: o.lc || "p", dirs: [a1 + d / 2], gap: 3, soft: true }); }
        return;
      }
      if (n === 1) { const t2 = (a1 + d) * D2R, t1 = a1 * D2R; x.b.fill("M" + f1(B[0]) + " " + f1(B[1]) + "L" + f1(B[0] + r0 * Math.cos(t1)) + " " + f1(B[1] - r0 * Math.sin(t1)) + "A" + f1(r0) + " " + f1(r0) + " 0 " + (Math.abs(d) > 180 ? 1 : 0) + " " + (d > 0 ? 0 : 1) + " " + f1(B[0] + r0 * Math.cos(t2)) + " " + f1(B[1] - r0 * Math.sin(t2)) + "Z", col, null, 0.13); }
      for (let i = 0; i < n; i++) {
        const r = r0 + i * 4.2;
        x.b.arc(B[0], B[1], r, a1, a1 + d, col);
        let prev = null;
        for (let j = 0; j <= 6; j++) { const t = (a1 + d * j / 6) * D2R, q = [B[0] + r * Math.cos(t), B[1] - r * Math.sin(t)]; if (prev) x.obs.push([prev[0], prev[1], q[0], q[1]]); prev = q; }
      }
      if (label) {
        const m = (a1 + d / 2) * D2R, r = r0 + (n - 1) * 4.2;
        x.lab({ x: B[0] + Math.cos(m) * r, y: B[1] - Math.sin(m) * r, s: label, sz: 15, c: o.lc || "p", dirs: [a1 + d / 2], gap: 3, soft: false, prio: 1, wedge: { x: B[0], y: B[1], n: S.nolab[b] || b.charAt(0) < "A" ? "" : S.name[b] || b, r: r, a: Math.abs(d), max: Math.max(r + 30, Math.min(130, Math.min(l1, l2) * 0.8)) } });
      }
    });
  }
  const dvDeg = (v) => { const t = String(v == null ? "" : v).trim(); return t === "" || t === "?" ? (t === "?" ? "؟" : "") : (/^[-+−]?[\d۰-۹.]+$/.test(ttFigNum(t)) ? dvN(parseFloat(ttFigNum(t))) + "°" : t); };
  /* برچسبِ ضلع: وسطِ پاره‌خط، به سمتِ بیرون از شکل (پایه‌ی cen = مرکزِ شکل در مختصاتِ جهان) */
  function dvSideLabel(S, p, q, text, col, cen, sz) {
    if (text == null || text === "") return;
    dvAdd(S, [], (x) => {
      const P = x.T(p), Q = x.T(q), M = V.mid(P, Q), d = V.sub(Q, P);
      let nrm = V.unit([-d[1], d[0]]);
      const away = V.sub(M, x.T(cen || V.cen([p, q])));
      if (V.dot(nrm, away) < 0) nrm = [-nrm[0], -nrm[1]];
      x.lab({ x: M[0], y: M[1], s: text, sz: sz || 16, c: col || "y", dirs: [Math.atan2(-nrm[1], nrm[0]) / D2R], gap: 4, prio: 2, slide: d, span: [P, Q], nrm: nrm });
    });
  }
  function dvTicks(S, p, q, k, col) {
    dvAdd(S, [], (x) => {
      const P = x.T(p), Q = x.T(q), M = V.mid(P, Q), u = V.unit(V.sub(Q, P)), n = [-u[1], u[0]];
      /* عدد کنار نشانه‌ی برابری نچسبد (وگرنه «۸» مثل «۱۸» خوانده می‌شود) */
      const hw = 9 + (k - 1) * 2.6; [-hw, hw].forEach((t) => x.obs.push([M[0] + u[0] * t + n[0] * 8, M[1] + u[1] * t + n[1] * 8, M[0] + u[0] * t - n[0] * 8, M[1] + u[1] * t - n[1] * 8]));
      for (let i = 0; i < k; i++) { const o = (i - (k - 1) / 2) * 5.2; const c = [M[0] + u[0] * o, M[1] + u[1] * o]; x.b.line(c[0] + n[0] * 5.5 + u[0] * 1.6, c[1] + n[1] * 5.5 + u[1] * 1.6, c[0] - n[0] * 5.5 - u[0] * 1.6, c[1] - n[1] * 5.5 - u[1] * 1.6, col || "y"); x.obs.push([c[0] + n[0] * 8, c[1] + n[1] * 8, c[0] - n[0] * 8, c[1] - n[1] * 8]); }
    });
  }
  /* خطِ بین دو نقطه (پاره‌خط) */
  function dvSeg(S, an, bn, col, dash, ex) {
    const A = dvGet(S, an), B = dvGet(S, bn);
    dvInc(S, an, B); dvInc(S, bn, A);
    dvAdd(S, [A, B], (x) => { x.seg(x.T(A), x.T(B), col || "w", dash); });
  }
  function dvPolyDraw(S, names, col, dash, fill, close) {
    const P = names.map((n) => dvGet(S, n));
    P.forEach((p, i) => {
      const nb = [P[(i + P.length - 1) % P.length], P[(i + 1) % P.length]];
      if (close || (i > 0)) dvInc(S, names[i], nb[0]);
      if (close || (i < P.length - 1)) dvInc(S, names[i], nb[1]);
    });
    dvAdd(S, P, (x) => {
      const sp = P.map((p) => x.T(p));
      if (fill) x.b.fill("M" + sp.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + "Z", fill);
      x.poly(sp, col || "w", dash, close);
    });
  }

  /* ---------- دستورها ---------- */
  const DV_KW = {
    tri: "tri", triangle: "tri", "مثلث": "tri", poly: "poly", polygon: "poly", "چندضلعی": "poly", polyline: "polyline",
    seg: "seg", segment: "seg", "پاره‌خط": "seg", line: "line", "خط": "line", ray: "ray", "نیم‌خط": "ray",
    circle: "circle", "دایره": "circle", arc: "arc", "کمان": "arc", sector: "sector", "قطاع": "sector", radius: "radius", diameter: "diameter", chord: "chord",
    angle: "angle", "زاویه": "angle", right: "right", "قائمه": "right", eq: "eq", "برابر": "eq", eqangle: "eqangle", parallel: "parallel", "موازی": "parallel", perp: "perp", "عمود": "perp",
    dim: "dim", side: "side", label: "label", "برچسب": "label", text: "text", "متن": "text", dot: "dot", pt: "dot", point: "dot", "نقطه": "dot", fill: "fill", "رنگ‌آمیزی": "fill", hide: "hide",
    mid: "mid", "وسط": "mid", on: "on", foot: "foot", inter: "inter", alt: "alt", altitude: "alt", "ارتفاع": "alt", median: "median", "میانه": "median", bis: "bis", bisector: "bis", "نیمساز": "bis", pbis: "pbis",
    centroid: "centroid", incenter: "incenter", circumcenter: "circumcenter", orthocenter: "orthocenter", incircle: "incircle", circumcircle: "circumcircle",
    rect: "rect", "مستطیل": "rect", square: "square", "مربع": "square", rhombus: "rhombus", "لوزی": "rhombus", parallelogram: "parallelogram", "متوازی‌الاضلاع": "parallelogram", trapezoid: "trapezoid", "ذوزنقه": "trapezoid", kite: "kite", "بادبادک": "kite", regpoly: "regpoly",
    tangent: "tangent", tangentat: "tangentat", reflect: "reflect", rotate: "rotate", translate: "translate", dilate: "dilate", ellipse: "ellipse",
  };
  const DV = {};   /* kw → function(S, a) */
  const dvColOf = (a, d) => dvCol(a.kv.color || a.kv["رنگ"] || a.kv.c, d);
  const dvHasW = (a, ...ws) => a.w.some((t) => ws.indexOf(t.toLowerCase()) >= 0);
  const dvStrOf = (a, i) => { const t = a.str[i || 0]; return t == null ? null : t; };
  /* مقدارِ عددی از کلید یا واژه */
  const dvNum = (v, d) => { if (v == null) return d; const r = dvVal(v); return r.n != null ? r.n : d; };
  const dvPos = (S, a) => dvNames(a.w).names.filter((n) => S.P[n]);
  /* ---- نقطه‌ها ---- */
  DV.dot = (S, a) => {
    const { names } = dvNames(a.w), col = dvColOf(a, "y");
    names.forEach((n) => {
      const p = dvGet(S, n); S.shown[n] = true;
      dvAdd(S, [p], (x) => { const q = x.T(p); x.b.dot(q[0], q[1], col, 4.2); x.obs.push([q[0] - 3, q[1], q[0] + 3, q[1]]); });
    });
    if (!names.length) throw dvFail("dot: no point");
  };
  DV.label = (S, a) => {
    const { names } = dvNames(a.w);
    if (!names.length) throw dvFail("label: no point");
    const hide = dvHasW(a, "hide", "none", "پنهان");
    names.forEach((n) => {
      dvGet(S, n); S.shown[n] = true;
      if (hide) S.nolab[n] = true; else if (a.str.length) S.name[n] = a.str[0]; 
      if (a.kv.color || a.kv.c) { S.col = S.col || {}; S.col[n] = dvColOf(a, "w"); }
    });
  };
  DV.hide = (S, a) => { dvNames(a.w).names.forEach((n) => { S.nolab[n] = true; }); };
  DV.text = (S, a) => {
    const nums = a.w.map((t) => dvVal(t)).filter((v) => v.n != null);
    const { names } = dvNames(a.w), txt = dvStrOf(a, 0) || a.w.filter((t) => dvVal(t).n == null && !DV_PTS.test(t)).join(" ");
    if (!txt) throw dvFail("text: empty");
    let p = null;
    if (nums.length >= 2) p = [nums[0].n, nums[1].n]; else if (names.length && S.P[names[0]]) p = S.P[names[0]];
    if (!p) throw dvFail("text: no position");
    const col = dvColOf(a, "y"), sz = dvNum(a.kv.size, 15);
    dvAdd(S, [p], (x) => { const q = x.T(p); x.lab({ x: q[0], y: q[1], s: txt, sz: sz, c: col, fixed: [q[0], q[1]], prio: 4 }); });
  };
  /* ---- پاره‌خط، خط، نیم‌خط ---- */
  DV.seg = (S, a) => {
    const { names } = dvNames(a.w), col = dvColOf(a, "w"), dash = dvHasW(a, "dash", "dashed", "چین") || a.kv.dash != null;
    if (names.length < 2) throw dvFail("seg: need 2 points");
    for (let i = 0; i + 1 < names.length; i += (names.length === 2 ? 1 : 1)) {
      dvSeg(S, names[i], names[i + 1], col, dash);
      if (names.length > 2 && i + 1 >= names.length - 1) break;
    }
    const lab = dvStrOf(a, 0) != null ? dvStrOf(a, 0) : (a.kv.len != null ? a.kv.len : a.kv.v);
    if (lab != null && lab !== "") dvSideLabel(S, dvGet(S, names[0]), dvGet(S, names[1]), lab, "y", null);
    names.forEach((n) => { S.shown[n] = true; });
  };
  DV.polyline = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("polyline");
    dvPolyDraw(S, names, dvColOf(a, "w"), dvHasW(a, "dash"), null, false);
    names.forEach((n) => { S.shown[n] = true; });
  };
  DV.line = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("line: need 2 points");
    const A = dvGet(S, names[0]), B = dvGet(S, names[1]), d = V.sub(B, A), P0 = V.sub(A, V.mul(d, 0.45)), P1 = V.add(B, V.mul(d, 0.45));
    const col = dvColOf(a, "w"), dash = dvHasW(a, "dash", "dashed", "چین"), lab = dvStrOf(a, 0);
    dvInc(S, names[0], B); dvInc(S, names[1], A);
    names.slice(0, 2).forEach((n) => { S.shown[n] = true; });
    dvAdd(S, [P0, P1], (x) => {
      const p = x.T(P0), q = x.T(P1);
      x.seg(p, q, col, dash);
      const u = V.unit(V.sub(q, p)), hd = (e, s) => { const n = [-u[1], u[0]]; x.b.path("M" + f1(e[0] - s * u[0] * 9 + n[0] * 4.5) + " " + f1(e[1] - s * u[1] * 9 + n[1] * 4.5) + "L" + f1(e[0]) + " " + f1(e[1]) + "L" + f1(e[0] - s * u[0] * 9 - n[0] * 4.5) + " " + f1(e[1] - s * u[1] * 9 - n[1] * 4.5), col); };
      hd(q, 1); hd(p, -1);
      if (lab) x.lab({ x: q[0], y: q[1], s: lab, sz: 15, c: "y", dirs: [Math.atan2(-(u[1]), u[0]) / D2R + 90, Math.atan2(-(u[1]), u[0]) / D2R - 90], gap: 8 });
    });
  };
  DV.ray = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("ray");
    const A = dvGet(S, names[0]), B = dvGet(S, names[1]), d = V.sub(B, A), P1 = V.add(B, V.mul(d, 0.5)), col = dvColOf(a, "w");
    dvInc(S, names[0], B); dvInc(S, names[1], A); names.slice(0, 2).forEach((n) => { S.shown[n] = true; });
    dvAdd(S, [A, P1], (x) => {
      const p = x.T(A), q = x.T(P1); x.seg(p, q, col, false);
      const u = V.unit(V.sub(q, p)), n = [-u[1], u[0]];
      x.b.path("M" + f1(q[0] - u[0] * 9 + n[0] * 4.5) + " " + f1(q[1] - u[1] * 9 + n[1] * 4.5) + "L" + f1(q[0]) + " " + f1(q[1]) + "L" + f1(q[0] - u[0] * 9 - n[0] * 4.5) + " " + f1(q[1] - u[1] * 9 - n[1] * 4.5), col);
    });
  };
  /* اگر چند ضلع عددِ برچسب دارند، نسبتِ عددها باید با نسبتِ طول‌های رسم‌شده بخواند؛ وگرنه «شکل مقیاس ندارد» */
  function dvRatioCheck(S, names, P, a) {
    const pr = [];
    a.ord.forEach(([k, v]) => { const m = dvNames([k]); if (m.names.length === 2 && !m.other.length) { const i = names.indexOf(m.names[0]), j = names.indexOf(m.names[1]), n = dvVal(v).n; if (i >= 0 && j >= 0 && n > 0) pr.push([V.dist(P[i], P[j]), n]); } });
    if (pr.length >= 2) { const r0 = pr[0][0] / pr[0][1]; pr.forEach((q) => { if (Math.abs(q[0] / q[1] / r0 - 1) > 0.05) S.sch = true; }); }
  }
  /* ---- چندضلعی ---- */
  function dvPolyCommon(S, names, a, cenW) {
    const N = names.length, P = names.map((n) => dvGet(S, n)), cen = cenW || V.cen(P);
    dvRatioCheck(S, names, P, a);
    /* اندازه‌ی ضلع‌ها: AB=5 */
    a.ord.forEach(([k, v]) => {
      const m = dvNames([k]);
      if (m.names.length === 2 && !m.other.length) {
        const i = names.indexOf(m.names[0]), j = names.indexOf(m.names[1]);
        if (i >= 0 && j >= 0) dvSideLabel(S, P[i], P[j], dvVal(v).t, "y", cen);
      } else if (m.names.length === 1 && names.indexOf(m.names[0]) >= 0 && !(k in { fill: 1 })) {
        const i = names.indexOf(m.names[0]);
        if (String(v) !== "" && String(v).toLowerCase() !== "hide") { const nm = names[(i + N - 1) % N], nx = names[(i + 1) % N]; dvAngleMark(S, nm, names[i], nx, dvDeg(v)); }
      }
    });
  }
  DV.poly = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 3) throw dvFail("poly: need 3+ points");
    const col = dvColOf(a, "w"), fill = a.kv.fill != null ? dvCol(a.kv.fill, "y") : (dvHasW(a, "fill") ? "y" : null);
    dvPolyDraw(S, names, col, dvHasW(a, "dash"), fill, true);
    names.forEach((n) => { S.shown[n] = true; });
    S.lastPoly = names.slice();
    dvPolyCommon(S, names, a);
    dvPolyWords(S, names, a);
  };
  /* واژه‌های «right B» و «eq AB CD» داخل خطِ چندضلعی */
  function dvPolyWords(S, names, a) {
    const w = a.w; let i = 0;
    while (i < w.length) {
      const t = w[i].toLowerCase();
      if (t === "right" || t === "قائمه") {
        const ns = []; i++;
        while (i < w.length && DV_PTS.test(w[i])) { ns.push(w[i]); i++; }
        ns.forEach((n) => { const j = names.indexOf(n); if (j >= 0) dvAngleMark(S, names[(j + names.length - 1) % names.length], n, names[(j + 1) % names.length], "", { right: true }); });
      } else i++;
    }
  }
  function dvTriDefault(f) {
    if (f.right != null) { const r = f.right, P = [null, null, null]; P[r] = [0, 0]; P[(r + 1) % 3] = [6, 0]; P[(r + 2) % 3] = [0, 4]; return P; }
    if (f.eqt) return [[0, 5.2], [-3, 0], [3, 0]];
    if (f.iso != null) { const P = [null, null, null], ap = f.iso; P[ap] = [0, 4.5]; P[(ap + 1) % 3] = [-3, 0]; P[(ap + 2) % 3] = [3, 0]; return P; }
    return DV_TRI_DEF.map((p) => p.slice());
  }
  /* ---- مثلث ---- */
  DV.tri = (S, a) => {
    const w = a.w; let i = 0; const N = [];
    while (i < w.length && DV_PTS.test(w[i]) && N.length < 3) { dvNames([w[i]]).names.forEach((n) => N.push(n)); i++; }
    if (N.length < 3) throw dvFail("tri: need 3 vertices");
    const K = { s: {}, A: {}, eq: [] }, KS = { a: null, b: null, c: null }, KA = { a: null, b: null, c: null }, flags = {};
    const keyOfSide = (t) => { const m = dvNames([t]); if (m.names.length === 2) return dvSideKeyOf(N, m.names[0], m.names[1]); return null; };
    const eqGroups = [];
    const rest = w.slice(i);
    for (let j = 0; j < rest.length; j++) {
      const t = rest[j].toLowerCase();
      if (t === "right" || t === "قائمه") { while (rest[j + 1] && DV_PT.test(rest[j + 1])) { j++; const vi = N.indexOf(rest[j]); if (vi >= 0) { K.A[["a", "b", "c"][vi]] = 90; KA[["a", "b", "c"][vi]] = ""; flags.right = vi; } } }
      else if (t === "eq" || t === "برابر") { const pr = []; while (rest[j + 1] && DV_PTS.test(rest[j + 1])) { j++; const k = keyOfSide(rest[j]); if (k) pr.push(k); } if (pr.length >= 2) { for (let q = 1; q < pr.length; q++) K.eq.push([pr[0], pr[q]]); eqGroups.push(pr); } }
      else if (t === "iso" || t === "isosceles" || t === "متساوی‌الساقین") { const ap = rest[j + 1] && DV_PT.test(rest[j + 1]) ? (j++, N.indexOf(rest[j])) : 0; const ks = ["a", "b", "c"], o = [ks[(ap + 1) % 3], ks[(ap + 2) % 3]]; K.eq.push(o); eqGroups.push(o); flags.iso = ap; }
      else if (t === "equilateral" || t === "eqt" || t === "متساوی‌الاضلاع") { K.eq.push(["a", "b"], ["b", "c"]); eqGroups.push(["a", "b", "c"]); flags.eqt = 1; }
    }
    const R = (a.kv.show || "").toLowerCase();
    a.ord.forEach(([k, v]) => {
      const val = dvVal(v);
      if (k === "a" || k === "b" || k === "c") { KS[k] = val.t; if (val.n != null && val.n > 0) K.s[k] = val.n; return; }
      const m = dvNames([k]);
      if (m.names.length === 2 && !m.other.length) { const kk = dvSideKeyOf(N, m.names[0], m.names[1]); if (kk) { KS[kk] = val.t; if (val.n != null && val.n > 0) K.s[kk] = val.n; } return; }
      if (m.names.length === 1 && !m.other.length && N.indexOf(m.names[0]) >= 0) { const kk = ["a", "b", "c"][N.indexOf(m.names[0])]; KA[kk] = String(v); if (val.n != null && val.n > 0 && val.n < 180) K.A[kk] = val.n; if (val.n === 90) flags.right = N.indexOf(m.names[0]); return; }
    });
    const base = a.kv.base != null ? a.kv.base : a.kv["قاعده"], hgt = a.kv.h != null ? a.kv.h : a.kv["ارتفاع"];
    const defined = N.every((n) => S.P[n]);
    let sol = null, schematic = false, coords;
    if (defined) coords = N.map((n) => S.P[n]);
    else {
      const bv = base != null ? dvVal(base) : null, hv = hgt != null ? dvVal(hgt) : null;
      if (bv && bv.n && !K.s.a) { K.s.a = bv.n; KS.a = KS.a || bv.t; }
      const onlyBH = hv && hv.n && K.s.a && !K.s.b && !K.s.c && !Object.keys(K.A).length && (!K.eq.length || (K.eq.length === 1 && K.eq[0].indexOf("a") < 0));
      if (onlyBH) { coords = [[K.s.a * (K.eq.length ? 0.5 : 0.62), hv.n], [0, 0], [K.s.a, 0]]; }
      else {
        sol = dvTriSolve(K);
        if (sol) coords = dvTriCoords(sol);
        else { schematic = true; S.sch = true; coords = dvTriDefault(flags); }
      }
      N.forEach((n, ii) => dvDef(S, n, coords[ii], true));
    }
    N.forEach((n) => { S.shown[n] = true; });
    S.tri = { names: N.slice(), sol: sol };
    const col = dvColOf(a, "w"), fill = a.kv.fill != null ? dvCol(a.kv.fill, "y") : (dvHasW(a, "fill") ? "y" : null);
    dvPolyDraw(S, N, col, false, fill, true);
    S.lastPoly = N.slice();
    const P = N.map((n) => S.P[n]), cen = V.cen(P), ks = ["a", "b", "c"];
    const showAll = R === "all" || R === "sides", showAng = R === "all" || R === "angles";
    /* ضلع‌ها */
    [[1, 2, "a"], [2, 0, "b"], [0, 1, "c"]].forEach(([p, q, k]) => {
      let txt = KS[k];
      if ((txt == null || txt === "") && showAll) txt = sol ? dvN(Math.round(sol.s[k] * 100) / 100) : null;
      if (txt != null && txt !== "") dvSideLabel(S, P[p], P[q], txt, "y", cen);
    });
    if (base != null && KS.a == null) { const bi = [[1, 2], [2, 0], [0, 1]].map((pq) => (P[pq[0]][1] + P[pq[1]][1]) / 2).reduce((m, v, ii, arr) => (v < arr[m] ? ii : m), 0), pq = [[1, 2], [2, 0], [0, 1]][bi]; dvSideLabel(S, P[pq[0]], P[pq[1]], dvVal(base).t, "y", cen); }
    /* زاویه‌ها */
    N.forEach((n, vi) => {
      const k = ks[vi], prev = N[(vi + 2) % 3], nxt = N[(vi + 1) % 3];
      const isRight = (flags.right === vi) || (sol && Math.abs(sol.A[k] - 90) < 1e-6) || (KA[k] != null && dvVal(KA[k]).n === 90);
      if (isRight) { dvAngleMark(S, prev, n, nxt, "", { right: true }); return; }
      let txt = KA[k];
      if (txt != null && txt !== "") dvAngleMark(S, prev, n, nxt, dvDeg(txt), {});
      else if (showAng && sol) dvAngleMark(S, prev, n, nxt, dvN(Math.round(sol.A[k] * 10) / 10) + "°", {});
    });
    /* ارتفاع */
    if (hgt != null) {
      const top = P.reduce((m, p, ii) => (p[1] > P[m][1] ? ii : m), 0), o1 = P[(top + 1) % 3], o2 = P[(top + 2) % 3];
      dvAltitude(S, P[top], o1, o2, dvVal(hgt).t);
    }
    /* نشانه‌ی ساقِ برابر */
    eqGroups.forEach((g, gi) => { const cnt = (S.eq++ % 3) + 1; g.forEach((k) => { const ix = ks.indexOf(k), pq = [[1, 2], [2, 0], [0, 1]][ix]; dvTicks(S, P[pq[0]], P[pq[1]], cnt, "y"); }); });
    if (flags.eqt) { /* متساوی‌الاضلاع: همه‌ی ضلع‌ها نشانه دارند (بالا انجام شد) */ }
  };
  /* ارتفاعی که از رأسِ V به خطِ PQ می‌آید؛ زاویه‌ی قائمه و (در صورت لزوم) امتدادِ ضلع */
  function dvAltitude(S, Vp, Pp, Qp, label, o) {
    o = o || {};
    const H = dvFoot(Vp, Pp, Qp);
    dvAdd(S, [Vp, H], (x) => {
      const v = x.T(Vp), h = x.T(H), p = x.T(Pp), q = x.T(Qp);
      x.seg(v, h, o.col || "g", "d");
      const t = V.dot(V.sub(H, Pp), V.sub(Qp, Pp)) / (V.dot(V.sub(Qp, Pp), V.sub(Qp, Pp)) || 1);
      if (t < -0.001) x.seg(p, h, o.col || "g", "d"); else if (t > 1.001) x.seg(q, h, o.col || "g", "d");
      const u1 = V.unit(V.sub(v, h)), far = t < 0.5 ? q : p, u2 = V.unit(V.sub(far, h)), s = 11;
      if (V.len(V.sub(v, h)) > 20) {
        x.b.path("M" + f1(h[0] + u1[0] * s) + " " + f1(h[1] + u1[1] * s) + "L" + f1(h[0] + (u1[0] + u2[0]) * s) + " " + f1(h[1] + (u1[1] + u2[1]) * s) + "L" + f1(h[0] + u2[0] * s) + " " + f1(h[1] + u2[1] * s), "g");
      }
      if (label) { const m = V.mid(v, h), nrm = V.unit([-(v[1] - h[1]), v[0] - h[0]]), cen = x.T(V.cen([Vp, Pp, Qp])), sg = V.dot(nrm, V.sub(m, cen)) >= 0 ? -1 : 1, an = Math.atan2(-nrm[1] * sg, nrm[0] * sg) / D2R; x.lab({ x: m[0], y: m[1], s: label, sz: 16, c: "g", dirs: [an, an + 180], gap: 5, prio: 2, slide: V.sub(h, v), span: [v, h], nrm: [nrm[0] * sg, nrm[1] * sg] }); }
    });
    return H;
  }

  /* ---------- دایره و کمان ---------- */
  function dvCircPts(x, c, r, n) { const o = []; for (let i = 0; i <= n; i++) { const t = i / n * 2 * Math.PI; o.push(x.T([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)])); } return o; }
  function dvDrawCircle(S, c, r, col, dash, fill, nm) {
    const bb = [[c[0] - r, c[1] - r], [c[0] + r, c[1] + r]];
    dvAdd(S, bb, (x) => {
      const o = x.T(c);
      if (x.uniform) {
        const rr = r * x.k;
        if (fill) x.b.fill("M" + f1(o[0] - rr) + " " + f1(o[1]) + "a" + f1(rr) + " " + f1(rr) + " 0 1 0 " + f1(2 * rr) + " 0a" + f1(rr) + " " + f1(rr) + " 0 1 0 " + f1(-2 * rr) + " 0", fill);
        x.b.circ(o[0], o[1], rr, col, dash);
        const pp = dvCircPts(x, c, r, 32); for (let i = 0; i < 32; i++) x.obs.push([pp[i][0], pp[i][1], pp[i + 1][0], pp[i + 1][1]]);
      } else {
        const pp = dvCircPts(x, c, r, 90), d = "M" + pp.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + "Z";
        if (fill) x.b.fill(d, fill);
        x.b.path(d, col, dash);
        for (let i = 0; i < 90; i += 3) x.obs.push([pp[i][0], pp[i][1], pp[i + 3][0], pp[i + 3][1]]);
      }
    });
  }
  DV.circle = (S, a) => {
    const { names } = dvNames(a.w.filter((t) => !/@/.test(t))), col = dvColOf(a, "w");
    const onp = a.w.map((t) => /^([A-Z][0-9]*['′’]*)@(-?[\d.]+)°?$/.exec(ttFigNum(t))).filter(Boolean);
    const fill = a.kv.fill != null ? dvCol(a.kv.fill, "y") : (dvHasW(a, "fill") ? "y" : null);
    let c, r, cn = null;
    if (dvHasW(a, "diameter", "قطر") && names.length >= 2) { const A = dvGet(S, names[0]), B = dvGet(S, names[1]); c = V.mid(A, B); r = V.dist(A, B) / 2; }
    else if (names.length >= 3 && a.kv.r == null && a.kv["شعاع"] == null && !names.some((n) => !S.P[n])) {
      const [A, B, C] = names.slice(0, 3).map((n) => dvGet(S, n)), d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1]));
      if (Math.abs(d) < 1e-9) throw dvFail("circle: collinear");
      const ux = ((A[0] ** 2 + A[1] ** 2) * (B[1] - C[1]) + (B[0] ** 2 + B[1] ** 2) * (C[1] - A[1]) + (C[0] ** 2 + C[1] ** 2) * (A[1] - B[1])) / d, uy = ((A[0] ** 2 + A[1] ** 2) * (C[0] - B[0]) + (B[0] ** 2 + B[1] ** 2) * (A[0] - C[0]) + (C[0] ** 2 + C[1] ** 2) * (B[0] - A[0])) / d;
      c = [ux, uy]; r = V.dist(c, A);
    } else {
      cn = names[0] || "O";
      if (!S.P[cn]) dvDef(S, cn, [0, 0], false);
      c = S.P[cn];
      const rv = a.kv.r != null ? a.kv.r : a.kv["شعاع"] != null ? a.kv["شعاع"] : a.kv.radius;
      if (rv != null) r = dvNum(rv, NaN);
      else if (names[1] && S.P[names[1]]) r = V.dist(c, S.P[names[1]]);
      else { const nw = a.w.map((t) => dvVal(t)).find((v, i) => v.n != null && !DV_PTS.test(a.w[i])); r = nw ? nw.n : NaN; }
      if (!isFinite(r) || r <= 0) r = 1;
      S.circ[cn] = { c: c, r: r };
      if (!dvHasW(a, "nodot")) { S.shown[cn] = true; dvAdd(S, [c], (x) => { const q = x.T(c); x.b.dot(q[0], q[1], "w", 3.6); }); }
    }
    if (!(r > 0) || !isFinite(r)) throw dvFail("circle: bad radius");
    dvDrawCircle(S, c, r, col, dvHasW(a, "dash"), fill);
    onp.forEach((m) => {
      const t = parseFloat(m[2]) * D2R, P = [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
      dvDef(S, m[1].replace(/[′’]/g, "'"), P, true);
      if (cn) dvInc(S, m[1].replace(/[′’]/g, "'"), c);
      const nm = m[1].replace(/[′’]/g, "'");
      dvAdd(S, [P], (x) => { const q = x.T(P); x.b.dot(q[0], q[1], "y", 3.8); });
    });
    const lab = dvStrOf(a, 0);
    if (lab) { const P = [c[0] + r * Math.cos(35 * D2R), c[1] + r * Math.sin(35 * D2R)]; dvAdd(S, [P], (x) => { const q = x.T(P); x.lab({ x: q[0], y: q[1], s: lab, sz: 15, c: "y", dirs: [35], gap: 4 }); }); }
  };
  DV.radius = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("radius");
    dvSeg(S, names[0], names[1], dvColOf(a, "g"), false); S.shown[names[0]] = S.shown[names[1]] = true;
    const lab = dvStrOf(a, 0); if (lab) dvSideLabel(S, dvGet(S, names[0]), dvGet(S, names[1]), lab, "y", null);
  };
  DV.diameter = (S, a) => { DV.radius(S, a); };
  DV.chord = DV.seg;
  /* کمان: arc O A B (از OA تا OB خلافِ ساعت) یا arc O r a0 a1 */
  function dvArcSpec(S, a) {
    const { names } = dvNames(a.w);
    const O = dvGet(S, names[0]);
    let r, a0, a1;
    if (names.length >= 3) { const A = dvGet(S, names[1]), B = dvGet(S, names[2]); r = V.dist(O, A); a0 = V.ang(V.sub(A, O)); a1 = V.ang(V.sub(B, O)); while (a1 <= a0) a1 += 360; }
    else {
      const nums = a.w.filter((t) => !DV_PTS.test(t)).map((t) => dvVal(t).n).filter((v) => v != null);
      const rv = a.kv.r != null ? dvNum(a.kv.r, NaN) : nums.shift();
      r = rv; a0 = a.kv.from != null ? dvNum(a.kv.from, 0) : (nums.length >= 2 ? nums[0] : 0);
      a1 = a.kv.to != null ? dvNum(a.kv.to, NaN) : (nums.length >= 2 ? nums[1] : (a.kv.deg != null ? a0 + dvNum(a.kv.deg, NaN) : nums[0]));
      if (a.kv.deg != null && a.kv.to == null) a1 = a0 + dvNum(a.kv.deg, NaN);
    }
    if (!isFinite(r) || r <= 0 || !isFinite(a0) || !isFinite(a1)) throw dvFail("arc: bad values");
    return { n: names[0], O: O, r: r, a0: a0, a1: a1 };
  }
  function dvArcDraw(x, O, r, a0, a1, col, dash) {
    if (x.uniform) {
      const o = x.T(O); x.b.arc(o[0], o[1], r * x.k, a0, a1, col, dash);
    } else {
      const N = Math.max(8, Math.ceil(Math.abs(a1 - a0) / 4)), pts = [];
      for (let i = 0; i <= N; i++) { const t = (a0 + (a1 - a0) * i / N) * D2R; pts.push(x.T([O[0] + r * Math.cos(t), O[1] + r * Math.sin(t)])); }
      x.b.path("M" + pts.map((p) => f1(p[0]) + " " + f1(p[1])).join("L"), col, dash);
    }
  }
  DV.arc = (S, a) => {
    const sp = dvArcSpec(S, a), col = dvColOf(a, "w"), lab = dvStrOf(a, 0);
    const bb = [[sp.O[0] - sp.r, sp.O[1] - sp.r], [sp.O[0] + sp.r, sp.O[1] + sp.r]];
    dvAdd(S, bb.map((p) => p).slice(0, 0).concat([sp.O, [sp.O[0] + sp.r * Math.cos(sp.a0 * D2R), sp.O[1] + sp.r * Math.sin(sp.a0 * D2R)], [sp.O[0] + sp.r * Math.cos(sp.a1 * D2R), sp.O[1] + sp.r * Math.sin(sp.a1 * D2R)], [sp.O[0] + sp.r * Math.cos((sp.a0 + sp.a1) / 2 * D2R), sp.O[1] + sp.r * Math.sin((sp.a0 + sp.a1) / 2 * D2R)]]), (x) => {
      dvArcDraw(x, sp.O, sp.r, sp.a0, sp.a1, col, dvHasW(a, "dash"));
      if (lab) { const m = (sp.a0 + sp.a1) / 2 * D2R, q = x.T([sp.O[0] + sp.r * Math.cos(m), sp.O[1] + sp.r * Math.sin(m)]); x.lab({ x: q[0], y: q[1], s: lab, sz: 15, c: "y", dirs: [(sp.a0 + sp.a1) / 2], gap: 4 }); }
    });
    if (a.w.length && DV_PT.test(a.w[0])) { S.shown[sp.n] = true; }
  };
  DV.sector = (S, a) => {
    const sp = dvArcSpec(S, a), col = dvColOf(a, "w"), fill = a.kv.fill != null ? dvCol(a.kv.fill, "y") : "y", lab = dvStrOf(a, 0) != null ? dvStrOf(a, 0) : a.kv.label;
    const P0 = [sp.O[0] + sp.r * Math.cos(sp.a0 * D2R), sp.O[1] + sp.r * Math.sin(sp.a0 * D2R)], P1 = [sp.O[0] + sp.r * Math.cos(sp.a1 * D2R), sp.O[1] + sp.r * Math.sin(sp.a1 * D2R)], Pm = [sp.O[0] + sp.r * Math.cos((sp.a0 + sp.a1) / 2 * D2R), sp.O[1] + sp.r * Math.sin((sp.a0 + sp.a1) / 2 * D2R)];
    const bbPts = [sp.O, P0, P1, Pm];
    for (let t = Math.ceil(sp.a0 / 90) * 90; t < sp.a1; t += 90) bbPts.push([sp.O[0] + sp.r * Math.cos(t * D2R), sp.O[1] + sp.r * Math.sin(t * D2R)]);
    if (sp.a1 - sp.a0 > 359.9) throw dvFail("sector: full circle");
    dvAdd(S, bbPts, (x) => {
      const o = x.T(sp.O), p0 = x.T(P0), p1 = x.T(P1), n = Math.max(8, Math.ceil((sp.a1 - sp.a0) / 4)), pts = [o, p0];
      for (let i = 1; i <= n; i++) { const t = (sp.a0 + (sp.a1 - sp.a0) * i / n) * D2R; pts.push(x.T([sp.O[0] + sp.r * Math.cos(t), sp.O[1] + sp.r * Math.sin(t)])); }
      const d = "M" + pts.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + "Z";
      if (fill) x.b.fill(d, fill);
      x.seg(o, p0, col, false); x.seg(o, p1, col, false); dvArcDraw(x, sp.O, sp.r, sp.a0, sp.a1, col, false);
      for (let i = 1; i < pts.length - 1; i += 2) x.obs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
      if (lab) { const m = (sp.a0 + sp.a1) / 2 * D2R, q = x.T([sp.O[0] + sp.r * 0.55 * Math.cos(m), sp.O[1] + sp.r * 0.55 * Math.sin(m)]); x.lab({ x: q[0], y: q[1], s: dvDeg(lab), sz: 15, c: "y", fixed: [q[0], q[1]], prio: 2 }); }
    });
    if (a.w.length && DV_PT.test(a.w[0])) { dvInc(S, sp.n, P0); dvInc(S, sp.n, P1); S.shown[sp.n] = true; }
    const nms = dvNames(a.w).names; if (nms.length >= 3) { dvInc(S, nms[1], sp.O); dvInc(S, nms[2], sp.O); S.shown[nms[1]] = S.shown[nms[2]] = true; }
  };
  /* ---- نشانه‌ها ---- */
  DV.angle = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 3) throw dvFail("angle: need 3 points");
    let lab = dvStrOf(a, 0);
    if (lab == null) { const t = a.w.find((w2) => /^=/.test(w2)); if (t) lab = t.replace(/^=/, ""); else if (a.kv.v != null) lab = a.kv.v; else { const num = a.w.find((w2) => !DV_PTS.test(w2) && /^[\d.]+°?$/.test(ttFigNum(w2))); if (num) lab = num; } }
    dvAngleMark(S, names[0], names[1], names[2], lab != null ? dvDeg(lab) : "", { arcs: a.kv.arcs ? Math.max(1, Math.min(3, parseInt(a.kv.arcs, 10) || 1)) : null, reflex: dvHasW(a, "reflex", "بزرگ"), col: dvColOf(a, "p"), lc: dvColOf(a, "p") });
    names.slice(0, 3).forEach((n) => { if (S.P[n]) S.shown[n] = S.shown[n] || false; });
  };
  DV.right = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 3) throw dvFail("right: need 3 points");
    dvAngleMark(S, names[0], names[1], names[2], "", { right: true });
  };
  DV.eq = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2 || names.length % 2) throw dvFail("eq: need point pairs");
    const cnt = (S.eq++ % 3) + 1, ln0 = V.dist(dvGet(S, names[0]), dvGet(S, names[1]));
    for (let i = 0; i < names.length; i += 2) {
      const ln = V.dist(dvGet(S, names[i]), dvGet(S, names[i + 1]));
      if (Math.abs(ln - ln0) > 0.03 * Math.max(ln, ln0)) S.sch = true;
      dvTicks(S, dvGet(S, names[i]), dvGet(S, names[i + 1]), cnt, dvColOf(a, "y"));
    }
  };
  DV.eqangle = (S, a) => {
    const g = (S.eqa++ % 3) + 1;
    a.w.forEach((t) => { const m = dvNames([t]).names; if (m.length === 3) dvAngleMark(S, m[0], m[1], m[2], "", { arcs: g, right: false }); });
  };
  DV.parallel = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 4 || names.length % 2) throw dvFail("parallel: need 2 segments");
    const g = (S.par++ % 3) + 1, d0 = V.unit(V.sub(dvGet(S, names[1]), dvGet(S, names[0])));
    for (let i = 0; i < names.length; i += 2) {
      const A = dvGet(S, names[i]), B = dvGet(S, names[i + 1]);
      if (Math.abs(V.cross(d0, V.unit(V.sub(B, A)))) > 0.03) S.sch = true;
      dvAdd(S, [], (x) => {
        const P = x.T(A), Q = x.T(B), M = V.mid(P, Q), u = V.unit(V.sub(Q, P)), n = [-u[1], u[0]];
        for (let j = 0; j < g; j++) { const c = [M[0] + u[0] * (j - (g - 1) / 2) * 6, M[1] + u[1] * (j - (g - 1) / 2) * 6]; x.b.path("M" + f1(c[0] - u[0] * 4 + n[0] * 5) + " " + f1(c[1] - u[1] * 4 + n[1] * 5) + "L" + f1(c[0] + u[0] * 2) + " " + f1(c[1] + u[1] * 2) + "L" + f1(c[0] - u[0] * 4 - n[0] * 5) + " " + f1(c[1] - u[1] * 4 - n[1] * 5), dvColOf(a, "y")); x.obs.push([c[0] - n[0] * 5, c[1] - n[1] * 5, c[0] + n[0] * 5, c[1] + n[1] * 5]); }
      });
    }
  };
  DV.perp = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 4) throw dvFail("perp: need 2 segments");
    const A = dvGet(S, names[0]), B = dvGet(S, names[1]), C = dvGet(S, names[2]), D = dvGet(S, names[3]);
    const X = dvInter(A, V.sub(B, A), C, V.sub(D, C));
    if (!X) throw dvFail("perp: parallel");
    const far1 = V.dist(X, A) > V.dist(X, B) ? A : B, far2 = V.dist(X, C) > V.dist(X, D) ? C : D;
    dvAdd(S, [], (x) => {
      const o = x.T(X), e1 = V.unit(V.sub(x.T(far1), o)), e2 = V.unit(V.sub(x.T(far2), o)), s = 11;
      x.b.path("M" + f1(o[0] + e1[0] * s) + " " + f1(o[1] + e1[1] * s) + "L" + f1(o[0] + (e1[0] + e2[0]) * s) + " " + f1(o[1] + (e1[1] + e2[1]) * s) + "L" + f1(o[0] + e2[0] * s) + " " + f1(o[1] + e2[1] * s), "g");
    });
  };
  /* خطِ اندازه‌گذاری با پیکان‌های دوسر */
  DV.dim = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("dim: need 2 points");
    const A = dvGet(S, names[0]), B = dvGet(S, names[1]), lab = dvStrOf(a, 0) != null ? dvStrOf(a, 0) : (a.kv.v || "");
    const side = (a.kv.side || "").toLowerCase(), off = dvNum(a.kv.off, 17), col = dvColOf(a, "y");
    dvAdd(S, [A, B], (x) => {
      const P = x.T(A), Q = x.T(B), u = V.unit(V.sub(Q, P));
      let n = [-u[1], u[0]];
      const cen = x.fit.T(V.cen([A, B].concat(Object.keys(S.shown).map((k) => S.P[k]).filter(Boolean))));
      const away = V.sub(V.mid(P, Q), cen);
      let sg = V.dot(n, away) >= 0 ? 1 : -1;
      if (side === "in" || side === "inside") sg = -sg; else if (side === "left" || side === "چپ") sg = (n[0] < 0 ? 1 : -1) * (Math.abs(n[0]) > Math.abs(n[1]) ? 1 : sg); else if (side === "right" || side === "راست") sg = (n[0] > 0 ? 1 : -1) * (Math.abs(n[0]) > Math.abs(n[1]) ? 1 : sg);
      else if (side === "top" || side === "بالا") sg = n[1] < 0 ? 1 : -1; else if (side === "bottom" || side === "پایین") sg = n[1] > 0 ? 1 : -1;
      n = [n[0] * sg, n[1] * sg];
      const P2 = [P[0] + n[0] * off, P[1] + n[1] * off], Q2 = [Q[0] + n[0] * off, Q[1] + n[1] * off];
      x.b.line(P[0] + n[0] * 3, P[1] + n[1] * 3, P2[0] + n[0] * 4, P2[1] + n[1] * 4, col, "th");
      x.b.line(Q[0] + n[0] * 3, Q[1] + n[1] * 3, Q2[0] + n[0] * 4, Q2[1] + n[1] * 4, col, "th");
      x.b.line(P2[0], P2[1], Q2[0], Q2[1], col, "th");
      [[P2, u], [Q2, [-u[0], -u[1]]]].forEach(([e, d]) => { const m = [-d[1], d[0]]; x.b.path("M" + f1(e[0] + d[0] * 8 + m[0] * 3.6) + " " + f1(e[1] + d[1] * 8 + m[1] * 3.6) + "L" + f1(e[0]) + " " + f1(e[1]) + "L" + f1(e[0] + d[0] * 8 - m[0] * 3.6) + " " + f1(e[1] + d[1] * 8 - m[1] * 3.6), col); });
      x.obs.push([P2[0], P2[1], Q2[0], Q2[1]]);
      if (lab) { const M = V.mid(P2, Q2); x.lab({ x: M[0], y: M[1], s: lab, sz: 15, c: col, dirs: [Math.atan2(-n[1], n[0]) / D2R], gap: 2, prio: 2 }); }
    });
  };
  DV.side = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("side: need 2 points");
    const lab = dvStrOf(a, 0) != null ? dvStrOf(a, 0) : a.kv.v;
    if (lab == null) throw dvFail("side: no label");
    const A = dvGet(S, names[0]), B = dvGet(S, names[1]), cen = S.lastPoly && S.lastPoly.length ? V.cen(S.lastPoly.map((n) => S.P[n])) : null;
    dvSideLabel(S, A, B, lab, dvColOf(a, "y"), cen);
  };
  DV.fill = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 3) throw dvFail("fill: need 3+ points");
    const P = names.map((n) => dvGet(S, n)), col = dvColOf(a, "y");
    dvAdd(S, P, (x) => { x.b.fill("M" + P.map((p) => { const q = x.T(p); return f1(q[0]) + " " + f1(q[1]); }).join("L") + "Z", col, null, a.kv.op); });
  };
  /* ---- ساخت‌های هندسی ---- */
  DV.mid = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 3) throw dvFail("mid: M A B");
    const M = V.mid(dvGet(S, names[1]), dvGet(S, names[2]));
    dvDef(S, names[0], M, true);
    const cnt = (S.eq++ % 3) + 1, A = S.P[names[1]], B = S.P[names[2]];
    dvAdd(S, [M], (x) => { const q = x.T(M); x.b.dot(q[0], q[1], "y", 3.8); });
    if (!dvHasW(a, "noticks")) { dvTicks(S, A, M, cnt, "y"); dvTicks(S, M, B, cnt, "y"); }
    dvInc(S, names[0], A); dvInc(S, names[0], B);
  };
  DV.on = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 3) throw dvFail("on: P A B t");
    const A = dvGet(S, names[1]), B = dvGet(S, names[2]);
    let t = 0.5;
    const tv = a.kv.t != null ? a.kv.t : a.w.find((w2) => !DV_PTS.test(w2) && dvVal(w2).n != null);
    const rt = a.kv.ratio != null ? a.kv.ratio : a.w.find((w2) => /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(ttFigNum(w2)));
    if (rt) { const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ttFigNum(rt)); if (m && +m[1] + +m[2] > 0) t = +m[1] / (+m[1] + +m[2]); }
    else if (tv != null) t = dvNum(tv, 0.5);
    dvDef(S, names[0], V.lerp(A, B, t), true);
    const P = S.P[names[0]];
    dvAdd(S, [P], (x) => { const q = x.T(P); x.b.dot(q[0], q[1], "y", 3.8); });
    dvInc(S, names[0], A); dvInc(S, names[0], B);
  };
  DV.foot = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 4) throw dvFail("foot: H P A B");
    const H = dvFoot(dvGet(S, names[1]), dvGet(S, names[2]), dvGet(S, names[3]));
    dvDef(S, names[0], H, true);
    dvAdd(S, [H], (x) => { const q = x.T(H); x.b.dot(q[0], q[1], "y", 3.8); });
    dvSeg(S, names[1], names[0], "g", true);
    DV.right(S, { w: [names[1], names[0], (V.dist(H, S.P[names[2]]) > V.dist(H, S.P[names[3]]) ? names[2] : names[3])], kv: {}, ord: [], str: [] });
  };
  DV.inter = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 5) throw dvFail("inter: X A B C D");
    const A = dvGet(S, names[1]), B = dvGet(S, names[2]), C = dvGet(S, names[3]), D = dvGet(S, names[4]), X = dvInter(A, V.sub(B, A), C, V.sub(D, C));
    if (!X) throw dvFail("inter: parallel");
    dvDef(S, names[0], X, true);
    dvAdd(S, [X], (x) => { const q = x.T(X); x.b.dot(q[0], q[1], "y", 3.8); });
    [names[1], names[2], names[3], names[4]].forEach((n) => { /* نقطه‌ی برخورد روی خط‌ها: جهتِ برچسب */ });
    dvInc(S, names[0], A); dvInc(S, names[0], B); dvInc(S, names[0], C); dvInc(S, names[0], D);
  };
  const dvTriArg = (S, a) => {
    const t = S.tri;
    if (!t) { if (S.lastPoly && S.lastPoly.length === 3) return S.lastPoly; throw dvFail("no triangle"); }
    return t.names;
  };
  DV.alt = (S, a) => {
    const N = dvTriArg(S, a), { names } = dvNames(a.w);
    const v = names.find((n) => N.indexOf(n) >= 0) || N[0], o = N.filter((n) => n !== v);
    const hn = names.find((n) => N.indexOf(n) < 0), H = dvFoot(S.P[v], S.P[o[0]], S.P[o[1]]);
    dvAltitude(S, S.P[v], S.P[o[0]], S.P[o[1]], dvStrOf(a, 0) != null ? dvStrOf(a, 0) : (a.kv.h || ""));
    if (hn) { dvDef(S, hn, H, true); dvInc(S, hn, S.P[v]); dvAdd(S, [H], (x) => { const q = x.T(H); x.b.dot(q[0], q[1], "y", 3.8); }); }
  };
  DV.median = (S, a) => {
    const N = dvTriArg(S, a), { names } = dvNames(a.w);
    const v = names.find((n) => N.indexOf(n) >= 0) || N[0], o = N.filter((n) => n !== v), M = V.mid(S.P[o[0]], S.P[o[1]]), mn = names.find((n) => N.indexOf(n) < 0);
    dvAdd(S, [S.P[v], M], (x) => { x.seg(x.T(S.P[v]), x.T(M), "g", "d"); });
    const cnt = (S.eq++ % 3) + 1; dvTicks(S, S.P[o[0]], M, cnt, "y"); dvTicks(S, M, S.P[o[1]], cnt, "y");
    if (mn) { dvDef(S, mn, M, true); dvInc(S, mn, S.P[o[0]]); dvInc(S, mn, S.P[o[1]]); dvAdd(S, [M], (x) => { const q = x.T(M); x.b.dot(q[0], q[1], "y", 3.8); }); }
  };
  DV.bis = (S, a) => {
    const N = dvTriArg(S, a), { names } = dvNames(a.w);
    const v = names.find((n) => N.indexOf(n) >= 0) || N[0], o = N.filter((n) => n !== v), P = S.P[v], B = S.P[o[0]], C = S.P[o[1]], dn = names.find((n) => N.indexOf(n) < 0);
    const lb = V.dist(P, B), lc = V.dist(P, C), D = V.lerp(B, C, lb / (lb + lc));
    dvAdd(S, [P, D], (x) => { x.seg(x.T(P), x.T(D), "g", "d"); });
    const g = (S.eqa++ % 3) + 1;
    S.P["\u0001bis" + S.eqa] = D; const tmp = "\u0001bis" + S.eqa;
    dvAngleMark(S, o[0], v, tmp, "", { arcs: g, right: false }); dvAngleMark(S, tmp, v, o[1], "", { arcs: g, right: false });
    if (dn) { dvDef(S, dn, D, true); dvInc(S, dn, B); dvInc(S, dn, C); dvAdd(S, [D], (x) => { const q = x.T(D); x.b.dot(q[0], q[1], "y", 3.8); }); }
  };
  DV.pbis = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("pbis: AB");
    const A = dvGet(S, names[0]), B = dvGet(S, names[1]), M = V.mid(A, B), d = V.sub(B, A), n = V.unit([-d[1], d[0]]), L = V.len(d) * 0.55, P0 = V.add(M, V.mul(n, L)), P1 = V.sub(M, V.mul(n, L));
    dvAdd(S, [P0, P1], (x) => { x.seg(x.T(P0), x.T(P1), "g", "d"); });
    const cnt = (S.eq++ % 3) + 1; dvTicks(S, A, M, cnt, "y"); dvTicks(S, M, B, cnt, "y");
    dvAdd(S, [], (x) => { const o = x.T(M), e1 = V.unit(V.sub(x.T(B), o)), e2 = V.unit(V.sub(x.T(P0), o)), s = 9; x.b.path("M" + f1(o[0] + e1[0] * s) + " " + f1(o[1] + e1[1] * s) + "L" + f1(o[0] + (e1[0] + e2[0]) * s) + " " + f1(o[1] + (e1[1] + e2[1]) * s) + "L" + f1(o[0] + e2[0] * s) + " " + f1(o[1] + e2[1] * s), "g"); });
    if (names[2]) { dvDef(S, names[2], M, true); dvAdd(S, [M], (x) => { const q = x.T(M); x.b.dot(q[0], q[1], "y", 3.8); }); }
  };
  const dvCenterOf = (S, a, kind) => {
    const { names } = dvNames(a.w), tn = names.length >= 4 ? names.slice(1, 4) : dvTriArg(S, a), cn = names.length >= 4 || (names.length === 1 && !S.P[names[0]]) || (names.length && !S.tri) ? names[0] : names[0];
    const P = tn.map((n) => dvGet(S, n)), [A, B, C] = P, la = V.dist(B, C), lb = V.dist(C, A), lc = V.dist(A, B);
    let c;
    if (kind === "centroid") c = V.cen(P);
    else if (kind === "incenter") { const t = la + lb + lc; c = [(la * A[0] + lb * B[0] + lc * C[0]) / t, (la * A[1] + lb * B[1] + lc * C[1]) / t]; }
    else if (kind === "circumcenter") { const d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1])); c = [((A[0] ** 2 + A[1] ** 2) * (B[1] - C[1]) + (B[0] ** 2 + B[1] ** 2) * (C[1] - A[1]) + (C[0] ** 2 + C[1] ** 2) * (A[1] - B[1])) / d, ((A[0] ** 2 + A[1] ** 2) * (C[0] - B[0]) + (B[0] ** 2 + B[1] ** 2) * (A[0] - C[0]) + (C[0] ** 2 + C[1] ** 2) * (B[0] - A[0])) / d]; }
    else { const G = V.cen(P), d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1])), O = [((A[0] ** 2 + A[1] ** 2) * (B[1] - C[1]) + (B[0] ** 2 + B[1] ** 2) * (C[1] - A[1]) + (C[0] ** 2 + C[1] ** 2) * (A[1] - B[1])) / d, ((A[0] ** 2 + A[1] ** 2) * (C[0] - B[0]) + (B[0] ** 2 + B[1] ** 2) * (A[0] - C[0]) + (C[0] ** 2 + C[1] ** 2) * (B[0] - A[0])) / d]; c = [3 * G[0] - 2 * O[0], 3 * G[1] - 2 * O[1]]; }
    if (!isFinite(c[0]) || !isFinite(c[1])) throw dvFail("center failed");
    return { c: c, P: P, name: names.length && !S.tri ? names[0] : (names.find((n) => tn.indexOf(n) < 0) || null), la: la, lb: lb, lc: lc };
  };
  ["centroid", "incenter", "circumcenter", "orthocenter"].forEach((kind) => {
    DV[kind] = (S, a) => {
      const r = dvCenterOf(S, a, kind), nm = r.name || { centroid: "G", incenter: "I", circumcenter: "O", orthocenter: "H" }[kind];
      dvDef(S, nm, r.c, true);
      dvAdd(S, [r.c], (x) => { const q = x.T(r.c); x.b.dot(q[0], q[1], "y", 4); });
    };
  });
  DV.incircle = (S, a) => {
    const { names } = dvNames(a.w);
    let c, r;
    const pn = names.length >= 4 ? names.slice(0, 4) : (S.lastPoly && S.lastPoly.length === 4 && names.length <= 1 ? S.lastPoly : null);
    if (pn) {   /* مربع/لوزی/بادبادک: مرکزِ قطرها */
      const P = pn.map((n) => dvGet(S, n)), X = dvInter(P[0], V.sub(P[2], P[0]), P[1], V.sub(P[3], P[1]));
      const ds = [0, 1, 2, 3].map((i) => { const A = P[i], B = P[(i + 1) % 4], d = V.sub(B, A); return Math.abs(V.cross(d, V.sub(X, A))) / (V.len(d) || 1); });
      if (!X || Math.max.apply(null, ds) - Math.min.apply(null, ds) > 0.02 * Math.max.apply(null, ds)) throw dvFail("incircle: not tangential");
      c = X; r = ds[0];
    } else { const q = dvCenterOf(S, a, "incenter"), A = q.P[0], B = q.P[1]; c = q.c; r = Math.abs(V.cross(V.sub(B, A), V.sub(c, A))) / (V.dist(A, B) || 1); }
    dvDrawCircle(S, c, r, dvColOf(a, "g"), false, null);
    dvAdd(S, [c], (x) => { const q = x.T(c); x.b.dot(q[0], q[1], "y", 3.6); });
    if (names.length === 1 && !S.P[names[0]]) dvDef(S, names[0], c, true);   /* نام مرکز هم دیده شود */
  };
  DV.circumcircle = (S, a) => {
    const { names } = dvNames(a.w);
    let c, r;
    const pn = names.length >= 4 ? names.slice(0, 4) : (S.lastPoly && S.lastPoly.length === 4 && names.length <= 1 ? S.lastPoly : null);
    if (pn) {
      const P = pn.map((n) => dvGet(S, n)); c = V.cen(P); r = V.dist(c, P[0]);
      if (P.some((p) => Math.abs(V.dist(c, p) - r) > 0.02 * r)) throw dvFail("circumcircle: not cyclic");
    } else { const q = dvCenterOf(S, a, "circumcenter"); c = q.c; r = V.dist(c, q.P[0]); }
    dvDrawCircle(S, c, r, dvColOf(a, "g"), false, null);
    dvAdd(S, [c], (x) => { const q = x.T(c); x.b.dot(q[0], q[1], "y", 3.6); });
    if (names.length === 1 && !S.P[names[0]]) dvDef(S, names[0], c, true);   /* نام مرکز هم دیده شود */
  };

  /* ---------- چهارضلعی‌های آماده و چندضلعی منتظم ---------- */
  const dvK = (a, ...ks) => { for (const k of ks) if (a.kv[k] != null && a.kv[k] !== "") return a.kv[k]; return null; };
  function dvQuad(S, a, kind) {
    let N = dvNames(a.w).names.slice(0, 4);
    if (N.length < 4) N = ["A", "B", "C", "D"];
    const num = (v, d) => (v == null ? d : (dvVal(v).n != null && dvVal(v).n > 0 ? dvVal(v).n : d));
    const txt = (v) => (v == null ? null : dvVal(v).t);
    let P, lab = [null, null, null, null], extra = null;
    const Kw = dvK(a, "w", "width", "عرض", "طول"), Kh = dvK(a, "h", "height", "ارتفاع"), Ks = dvK(a, "side", "ضلع", "s");
    if (kind === "rect") {
      const KW = Kw != null ? Kw : a.kv.AB, KH = Kh != null ? Kh : a.kv.BC;
      let w = num(KW, null), h = num(KH, null);
      if (w == null && h == null) { w = 6; h = 4; } else if (h == null) h = w * 0.62; else if (w == null) w = h * 1.6;
      P = [[0, 0], [w, 0], [w, h], [0, h]]; lab[0] = txt(KW); lab[1] = txt(KH);
    } else if (kind === "square") {
      const s = num(Ks != null ? Ks : a.kv.AB, 4); P = [[0, 0], [s, 0], [s, s], [0, s]]; lab[0] = txt(Ks != null ? Ks : a.kv.AB);
    } else if (kind === "rhombus") {
      const d1 = dvK(a, "d1", "قطر1"), d2 = dvK(a, "d2", "قطر2");
      if (d1 != null && d2 != null && dvVal(d1).n != null && dvVal(d2).n != null) { const p = num(d1, 6) / 2, q = num(d2, 4) / 2; P = [[-p, 0], [0, -q], [p, 0], [0, q]]; extra = { d1: txt(d1), d2: txt(d2) }; }
      else {
        const s = num(Ks, 4), ang = Math.max(20, Math.min(160, num(dvK(a, "angle", "deg", "زاویه"), 60))) * D2R, p = s * Math.cos(ang / 2), q = s * Math.sin(ang / 2);
        P = ang > Math.PI / 2 + 0.01 ? [[0, -p], [q, 0], [0, p], [-q, 0]] : [[-p, 0], [0, -q], [p, 0], [0, q]]; lab[0] = txt(Ks);   /* زاویه‌ی باز پایین می‌آید تا جای عددش باز باشد */
      }
      P = P.map((p) => [p[0], p[1]]);
    } else if (kind === "parallelogram") {
      const b = num(dvK(a, "base", "b", "قاعده", "w"), 6), sd = num(Ks != null ? Ks : dvK(a, "AD", "BC"), 4), ang = Math.max(20, Math.min(160, num(dvK(a, "angle", "deg", "زاویه"), 60))) * D2R, hv = dvK(a, "h", "height", "ارتفاع");
      let hh = sd * Math.sin(ang), dx = sd * Math.cos(ang);
      if (hv != null && dvVal(hv).n != null && Ks == null && dvK(a, "angle", "deg", "زاویه") == null) { hh = num(hv, 3.2); dx = Math.sqrt(Math.max(0.2, 4.2 * 4.2 - hh * hh)) * 0.6; }
      P = [[0, 0], [b, 0], [b + dx, hh], [dx, hh]]; lab[0] = txt(dvK(a, "base", "b", "قاعده", "w")); lab[1] = txt(Ks);
      extra = { h: hv != null ? txt(hv) : null };
    } else if (kind === "trapezoid") {
      const b1 = num(dvK(a, "b1", "base", "قاعده"), 8), b2 = num(dvK(a, "b2", "top"), Math.max(b1 * 0.55, 2));
      let hh = num(dvK(a, "h", "height", "ارتفاع"), Math.min(b1, 6) * 0.5);
      const leg = dvK(a, "leg", "ساق"), off = dvHasW(a, "right") ? 0 : (b1 - b2) / 2;
      if (leg != null && dvVal(leg).n != null && dvK(a, "h", "height", "ارتفاع") == null) { const l = dvVal(leg).n; if (l > Math.abs(off)) hh = Math.sqrt(l * l - off * off); }
      P = [[0, 0], [b1, 0], [off + b2, hh], [off, hh]]; lab[0] = txt(dvK(a, "b1", "base", "قاعده")); lab[2] = txt(dvK(a, "b2", "top")); lab[1] = txt(leg);
      extra = { h: dvK(a, "h", "height", "ارتفاع") != null ? txt(dvK(a, "h", "height", "ارتفاع")) : null, iso: !dvHasW(a, "right") };
    } else {   /* kite */
      const d1 = num(dvK(a, "d1"), 7), d2 = num(dvK(a, "d2"), 4.4); P = [[0, 0], [d2 / 2, d1 * 0.32], [0, d1], [-d2 / 2, d1 * 0.32]]; const q1 = dvK(a, "d1", "قطر1"), q2 = dvK(a, "d2", "قطر2"); extra = { kite: true, d1: q1 != null ? txt(q1) : null, d2: q2 != null ? txt(q2) : null };
    }
    N.forEach((n, i) => dvDef(S, n, P[i], true));
    const col = dvColOf(a, "w"), fill = a.kv.fill != null ? dvCol(a.kv.fill, "y") : (dvHasW(a, "fill") ? "y" : null);
    dvPolyDraw(S, N, col, false, fill, true); S.lastPoly = N.slice();
    const cen = V.cen(P);
    lab.forEach((t, i) => { if (t != null && t !== "") dvSideLabel(S, P[i], P[(i + 1) % 4], t, "y", cen); });
    dvPolyCommon(S, N, a, cen);
    dvPolyWords(S, N, a);
    if (kind === "rect" || kind === "square") { for (let i = 0; i < 4; i++) dvAngleMark(S, N[(i + 3) % 4], N[i], N[(i + 1) % 4], "", { right: true }); }
    if (kind === "square" || kind === "rhombus") { for (let i = 0; i < 4; i++) dvTicks(S, P[i], P[(i + 1) % 4], 1, "y"); }
    if (kind === "rect" || kind === "square") { if (dvHasW(a, "diag", "diagonal", "قطر")) { dvSeg(S, N[0], N[2], "g", true); dvSeg(S, N[1], N[3], "g", true); } }
    if (kind === "rhombus" || kind === "kite") {
      const O = kind === "kite" ? [0, P[1][1]] : [0, 0];
      if (dvHasW(a, "diag", "diagonal", "قطر") || (extra && (extra.d1 || extra.d2))) {
        dvAdd(S, [], (x) => { x.seg(x.T(P[0]), x.T(P[2]), "g", "d"); x.seg(x.T(P[1]), x.T(P[3]), "g", "d"); const o = x.T(O), s = 8, e1 = V.unit(V.sub(x.T(P[2]), o)), e2 = V.unit(V.sub(x.T(P[3]), o)); x.b.path("M" + f1(o[0] + e1[0] * s) + " " + f1(o[1] + e1[1] * s) + "L" + f1(o[0] + (e1[0] + e2[0]) * s) + " " + f1(o[1] + (e1[1] + e2[1]) * s) + "L" + f1(o[0] + e2[0] * s) + " " + f1(o[1] + e2[1] * s), "g"); });
        if (extra && extra.d1) dvSideLabel(S, P[0], P[2], extra.d1, "y", [0, -0.01]);
        if (extra && extra.d2) dvSideLabel(S, P[1], P[3], extra.d2, "y", [0.01, 0]);
      }
    }
    if ((kind === "parallelogram" || kind === "trapezoid") && extra && extra.h != null) {
      const i3 = kind === "parallelogram" ? 3 : 3, top = P[i3], foot = [top[0], 0];
      dvAltitude(S, top, P[0], P[1], extra.h);
    }
    if (kind === "trapezoid" && extra && extra.iso && !a.kv.leg && !dvHasW(a, "right")) dvTicks(S, P[1], P[2], 1, "y"), dvTicks(S, P[3], P[0], 1, "y");
    if (kind === "parallelogram" || kind === "rect") { dvAdd(S, [], () => {}); }
    const gv = kind === "parallelogram" || (kind === "rhombus" && !extra) ? dvK(a, "angle", "deg", "زاویه") : null;
    if (gv != null) dvAngleMark(S, N[1], N[0], N[3], dvDeg(gv));
    if (kind === "parallelogram") { if (!extra || extra.h == null) { dvTicks(S, P[0], P[1], 1, "y"); dvTicks(S, P[3], P[2], 1, "y"); } dvTicks(S, P[1], P[2], 2, "y"); dvTicks(S, P[0], P[3], 2, "y"); }
    if (kind === "kite") { dvTicks(S, P[0], P[1], 1, "y"); dvTicks(S, P[0], P[3], 1, "y"); dvTicks(S, P[2], P[1], 2, "y"); dvTicks(S, P[2], P[3], 2, "y"); }
  }
  ["rect", "square", "rhombus", "parallelogram", "trapezoid", "kite"].forEach((k) => { DV[k] = (S, a) => dvQuad(S, a, k); });
  /* چندضلعیِ منتظم: regpoly n A B C ... r= یا side= یا in=O (روی دایره‌ی O) */
  DV.regpoly = (S, a) => {
    const nw = a.w.find((t) => /^\d+$/.test(ttFigNum(t)));
    const n = nw ? parseInt(ttFigNum(nw), 10) : parseInt(ttFigNum(a.kv.n || "5"), 10);
    if (!(n >= 3 && n <= 12)) throw dvFail("regpoly: n=3..12");
    const names = dvNames(a.w.filter((t) => t !== nw)).names;
    const nm = []; for (let i = 0; i < n; i++) nm.push(names[i] || String.fromCharCode(65 + i));
    let c = [0, 0], r = 3;
    const inN = a.kv.in || a.kv.on || a.kv["داخل"];
    if (inN && S.P[inN]) { c = S.P[inN]; r = S.circ[inN] ? S.circ[inN].r : r; }
    if (a.kv.r != null) r = dvNum(a.kv.r, r);
    else if (a.kv.side != null && dvVal(a.kv.side).n) r = dvVal(a.kv.side).n / (2 * Math.sin(Math.PI / n));
    const rot = dvNum(a.kv.rot, 0), P = [];
    for (let i = 0; i < n; i++) { const t = (-90 - 180 / n + i * 360 / n + rot) * D2R; P.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
    nm.forEach((q, i) => dvDef(S, q, P[i], true));
    dvPolyDraw(S, nm, dvColOf(a, "w"), false, a.kv.fill != null ? dvCol(a.kv.fill, "y") : null, true); S.lastPoly = nm.slice();
    const cen = c;
    if (a.kv.side != null) dvSideLabel(S, P[0], P[1], dvVal(a.kv.side).t, "y", cen);
    if (dvHasW(a, "ticks", "eq")) for (let i = 0; i < n; i++) dvTicks(S, P[i], P[(i + 1) % n], 1, "y");
  };
  /* مماس‌ها */
  DV.tangentat = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("tangentat: O A");
    const O = dvGet(S, names[0]), A = dvGet(S, names[1]), r = V.dist(O, A), d = V.unit(V.sub(A, O)), t = [-d[1], d[0]], P0 = V.add(A, V.mul(t, r * 0.9)), P1 = V.sub(A, V.mul(t, r * 0.9));
    dvAdd(S, [P0, P1], (x) => { x.seg(x.T(P0), x.T(P1), dvColOf(a, "g"), false); });
    dvAngleMark(S, names[0], names[1], "\u0001t" + names[1], "", { right: true });
    S.P["\u0001t" + names[1]] = P0;
    S.shown[names[0]] = S.shown[names[1]] = true; dvInc(S, names[1], O);
    dvSeg(S, names[0], names[1], "g", true);
  };
  DV.tangent = (S, a) => {
    const { names } = dvNames(a.w);
    if (names.length < 2) throw dvFail("tangent: P O");
    const P = dvGet(S, names[0]), O = dvGet(S, names[1]), ci = S.circ[names[1]];
    if (!ci) throw dvFail("tangent: no circle at " + names[1]);
    const d = V.dist(P, O), r = ci.r;
    if (d <= r * 1.0001) throw dvFail("tangent: point inside");
    const base = V.ang(V.sub(P, O)), da = Math.acos(r / d) / D2R, T1 = V.add(O, V.mul([Math.cos((base + da) * D2R), Math.sin((base + da) * D2R)], r)), T2 = V.add(O, V.mul([Math.cos((base - da) * D2R), Math.sin((base - da) * D2R)], r));
    const t1 = names[2] || "T1", t2 = names[3] || "T2";
    dvDef(S, t1, T1, true); dvDef(S, t2, T2, true); S.shown[names[0]] = true;
    dvInc(S, t1, O); dvInc(S, t2, O);
    dvSeg(S, names[0], t1, "w", false); dvSeg(S, names[0], t2, "w", false);
    dvAdd(S, [T1, T2], (x) => { [T1, T2].forEach((q) => { const s = x.T(q); x.b.dot(s[0], s[1], "y", 3.8); }); });
    if (dvHasW(a, "radii", "radius")) { dvSeg(S, names[1], t1, "g", true); dvSeg(S, names[1], t2, "g", true); dvAngleMark(S, names[1], t1, names[0], "", { right: true }); dvAngleMark(S, names[1], t2, names[0], "", { right: true }); }
    if (dvHasW(a, "eq")) { const c = (S.eq++ % 3) + 1; dvTicks(S, P, T1, c, "y"); dvTicks(S, P, T2, c, "y"); }
  };

  /* ---------- اجرای بلوکِ draw ---------- */
  const DV_CORE = { tri: 1, poly: 1, polyline: 1, seg: 1, line: 1, ray: 1, circle: 1, arc: 1, sector: 1, rect: 1, square: 1, rhombus: 1, parallelogram: 1, trapezoid: 1, kite: 1, regpoly: 1, mid: 1, on: 1, foot: 1, inter: 1, centroid: 1, incenter: 1, circumcenter: 1, orthocenter: 1, incircle: 1, circumcircle: 1, tangent: 1, tangentat: 1, alt: 1, median: 1, bis: 1, pbis: 1, radius: 1, diameter: 1, chord: 1 };
  /* متنِ بلوک را به دستورها و توضیح تقسیم می‌کند */
  function dvSplit(body) {
    let src = ttFigNum(String(body || "")).replace(/\r/g, "").replace(/^\s*(?:draw|رسم|نقاشی)\b[:：]?/i, "");
    let cap = "";
    const m = /(^|\s)[|｜](?=\s)/.exec(src);
    if (m) { cap = src.slice(m.index + m[0].length).replace(/\s*\n\s*/g, " ").trim(); src = src.slice(0, m.index); }
    const lines = []; let cur = "", q = false, par = 0;
    for (let i = 0; i < src.length; i++) {
      const c = src.charAt(i);
      if (c === '"') q = !q; else if (c === "«" || c === "“") q = true; else if (c === "»" || c === "”") q = false;
      if (!q) { if (c === "(") par++; else if (c === ")") par = Math.max(0, par - 1); }
      if (!q && (c === "\n" || (c === ";" && !par))) { lines.push(cur); cur = ""; } else cur += c;
    }
    lines.push(cur);
    return { stmts: lines.map((l) => l.trim()).filter((l) => l && !/^(?:\/\/|#)/.test(l)), cap: cap };
  }
  /* «A(1,2)» را به نقطه تبدیل می‌کند و از خط برمی‌دارد */
  function dvExtractPts(S, line) {
    let out = "", i = 0, n = 0;
    const re = /([A-Z][0-9]*['′’]*)\s*=?\s*\(/g;
    let m, last = 0;
    while ((m = re.exec(line))) {
      const open = m.index + m[0].length - 1;
      let d = 0, j = open;
      for (; j < line.length; j++) { const c = line.charAt(j); if (c === "(") d++; else if (c === ")") { d--; if (!d) break; } }
      if (d) break;
      const inner = line.slice(open + 1, j), parts = []; let dd = 0, cu = "";
      for (let k = 0; k < inner.length; k++) { const c = inner.charAt(k); if (c === "(") dd++; else if (c === ")") dd--; if (!dd && (c === "," || c === "،")) { parts.push(cu); cu = ""; } else cu += c; }
      parts.push(cu);
      if (parts.length !== 2 && parts.length !== 3) continue;
      const xs = parts.map((p) => dvEval(p));
      if (!xs.every((v) => isFinite(v))) continue;
      const nm = m[1].replace(/[′’]/g, "'");
      S.P[nm] = [xs[0], xs[1]];
      out += line.slice(last, m.index) + nm; last = j + 1; re.lastIndex = j + 1; n++;
    }
    return { line: out + line.slice(last), n: n };
  }
  const DV_PLOT_KW = {};   /* دستورهایی که عبارت دارند و نباید از آن‌ها نقطه بیرون کشید */
  function dvBuild(body) {
    const sp = dvSplit(body), scenes = [];
    let S = dvScene(), title = null;
    const titles = [];
    scenes.push(S);
    let fail = false;
    sp.stmts.forEach((st) => {
      if (fail) return;
      let line = st.replace(/^[\s\-–•*]+/, "").replace(/\s*:\s*$/, "");
      const kw0 = (/^([A-Za-z؀-ۿ‌‌\-]+)/.exec(line) || [])[1];
      const kwl = kw0 ? kw0.toLowerCase().replace(/‌/g, "‌") : "";
      if (/^panel$|^صفحه$|^---+$|^===+$/.test(kwl || line)) {
        if (S.items.length || S.frame) { S = dvScene(); scenes.push(S); }
        const a = dvArgs(line.replace(/^[A-Za-z؀-ۿ-]+/, "")); titles[scenes.length - 1] = a.str[0] || null;
        return;
      }
      let kwKey = DV_KW[kwl] || (DV_EXT && DV_EXT[kwl]) || null;
      if (!kwKey && /^(?:y|x|f\(x\)|g\(x\)|h\(x\))\s*=/i.test(line.replace(/\s+/g, " "))) { kwKey = "fn"; line = "fn " + line; }
      if (!kwKey || DV_PLOT_KW[kwKey]) { /* بدونِ دستور: شاید فقط تعریف نقطه */ }
      let work = line;
      if (!(kwKey && DV_PLOT_KW[kwKey])) { const ex = dvExtractPts(S, line); work = ex.line; if (!kwKey && ex.n && !/[A-Za-z؀-ۿ]{2,}/.test(work.replace(/[A-Z][0-9]*['′’]*/g, ""))) return; }
      if (!kwKey) { ttFigWarn(line, "unknown draw statement"); return; }
      const rest = work.replace(/^[A-Za-z؀-ۿ‌-]+/, "");
      const NLK = { numline: 1, mark: 1, open: 1, closed: 1, range: 1, jump: 1, gap: 1 };
      if (S.nl && !NLK[kwKey] && kwKey !== "ineq") { ttFigWarn(line, "mixing number line with other drawing"); return; }
      if (!S.nl && !S.frame && NLK[kwKey] && (S.items.length || Object.keys(S.P).length)) { ttFigWarn(line, "mixing number line with other drawing"); return; }
      const a = dvArgs(rest); a.__kw = kwl;
      const fn = (DV_EXT && DV_EXT[kwKey]) || DV[kwKey];
      try { fn(S, a, rest); }
      catch (e) {
        ttFigWarn(line, (e && e.message) || "draw error");
        if (DV_CORE[kwKey] || (e && !e.dv)) fail = true;
      }
    });
    return { scenes: scenes.filter((s) => s.items.length || s.frame), titles: titles, cap: sp.cap, fail: fail };
  }
  var DV_EXT = {};
  const DV_W = 300, DV_H = 220;
  function dvDrawAll(B) {
    const sc = B.scenes, n = sc.length;
    if (!n || B.fail) return null;
    const pw = DV_W / n, parts = [];
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    sc.forEach((S, i) => {
      const hasT = !!B.titles[i], reg = { x: i * pw, y: hasT ? 16 : 0, w: pw, h: DV_H - (hasT ? 16 : 0) };
      let R, bx;
      if (S.frame && S.frame.padX != null) { R = dvRender(S, reg); bx = dvFinish(R); }
      else {
        let bestSc = Infinity;
        [24, 36, 48, 60].forEach((p) => {
          S.pad = p;
          const R1 = dvRender(S, reg), b1 = dvFinish(R1), sc1 = (R1.L.cost || 0) + (p - 24) * 0.3;
          if (sc1 < bestSc - 1e-9) { bestSc = sc1; R = R1; bx = b1; }
        });
      }
      if (B.titles[i]) { R.b.text(reg.x + pw / 2, 14, B.titles[i], "y", 14); bx.y0 = Math.min(bx.y0, 2); }
      parts.push(R.b.out());
      if (isFinite(bx.x0)) { bx0 = Math.min(bx0, bx.x0); bx1 = Math.max(bx1, bx.x1); by0 = Math.min(by0, bx.y0); by1 = Math.max(by1, bx.y1); }
    });
    if (!isFinite(bx0)) return null;
    if (bx0 < -130 || bx1 > DV_W + 130 || by1 - by0 > 700) { ttFigWarn("draw", "figure too large/degenerate"); return null; }
    const pad = 12;
    let top = by0 - pad, h = by1 - by0 + 2 * pad;
    if (h < 96) { top -= (96 - h) / 2; h = 96; }
    if (h > 330) h = 330;
    let vx = 0, vw = DV_W;
    if (bx0 < 2 || bx1 > DV_W - 2) { vx = Math.min(0, bx0 - 4); vw = Math.max(DV_W, bx1 + 4) - vx; }
    return { S: parts.map((p) => p.S).join(""), T: parts.map((p) => p.T).join(""), defs: parts.map((p) => p.defs).join(""), vb: [f1(vx), f1(top), f1(vw), f1(h)], sch: sc.some((s) => s.sch) };
  }
  function ttDrawHtml(fg, still) {
    let B;
    try { B = dvBuild(fg.body); } catch (e) { ttFigWarn("draw", "build failed: " + (e && e.message)); return null; }
    let R;
    try { R = dvDrawAll(B); } catch (e) { ttFigWarn("draw", "render failed: " + (e && e.message)); return null; }
    if (!R) { ttFigWarn("draw", "empty or failed figure"); return null; }
    let cap = fg.cap || B.cap || "";
    if (R.sch) cap = (cap ? cap + " " : "") + "(شکل مقیاس ندارد)";
    const fc = cap ? '<figcaption>' + esc(faFix(faNum(cap))) + "</figcaption>" : "";
    const vb = R.vb;
    return '<figure class="tt-fig"><svg class="tt-fg' + (still ? " still" : "") + '" viewBox="' + vb.join(" ") + '" role="img" aria-label="' + esc(cap || "شکل") + '" xmlns="http://www.w3.org/2000/svg">' + (R.defs ? "<defs>" + R.defs + "</defs>" : "") + '<g class="rg">' + R.S + "</g>" + R.T + "</svg>" + fc + "</figure>";
  }

  /* ---------- محور اعداد هوشمند ---------- */
  Object.assign(DV_KW, { numline: "numline", "محور_اعداد": "numline", mark: "mark", open: "open", closed: "closed", range: "range", "بازه": "range", ineq: "ineq", "نامعادله": "ineq", jump: "jump", gap: "gap" });
  ["numline", "mark", "open", "closed", "range", "ineq", "jump", "gap"].forEach((k) => { DV_PLOT_KW[k] = 1; });
  function dvNiceStep(span, maxTicks) {
    const raw = span / Math.max(2, maxTicks), p = Math.pow(10, Math.floor(Math.log10(raw)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw * (1 - 1e-9)) return m * p;
    return 10 * p;
  }
  const dvInfV = (t) => { const s = String(t).replace(/\s+/g, "").toLowerCase(); if (/^[+]?(∞|inf|infinity|oo|بی‌?نهایت)$/.test(s)) return Infinity; if (/^[-−](∞|inf|infinity|oo|بی‌?نهایت)$/.test(s)) return -Infinity; return null; };
  const dvNumTok = (t) => { const i = dvInfV(t); if (i != null) return i; const v = dvEval(String(t).replace(/°/g, "")); return isFinite(v) ? v : NaN; };
  /* کسر کوچک: «۳/۴» → [3,4] */
  function dvFracOf(v, den) { const k = Math.round(v * den); if (Math.abs(v * den - k) > 1e-7) return null; let n = k, d = den; const g = (a, b) => (b ? g(b, a % b) : Math.abs(a)); const q = g(n, d) || 1; return [n / q, d / q]; }
  DV.numline = (S, a) => {
    S.nl = S.nl || { rows: [] };
    const row = { min: null, max: null, step: null, minor: null, frac: 0, items: [], title: dvStrOf(a, 0), expl: false, br: dvHasW(a, "break", "شکست"), both: false, unit: a.kv.unit || null, ends: dvHasW(a, "ends") };
    const raw = a.raw || "";
    const m = /(-?[\d.]+(?:\/\d+)?)\s*(?:\.\.|…|~|تا|to)\s*(-?[\d.]+(?:\/\d+)?)/.exec(ttFigNum(raw));
    if (m) { row.min = dvNumTok(m[1]); row.max = dvNumTok(m[2]); }
    if (a.kv.min != null) row.min = dvNumTok(a.kv.min);
    if (a.kv.max != null) row.max = dvNumTok(a.kv.max);
    if (!(row.min != null && row.max != null && isFinite(row.min) && isFinite(row.max) && row.max > row.min)) { row.min = null; row.max = null; } else row.expl = true;
    if (a.kv.step != null) { const v = dvNumTok(a.kv.step); if (v > 0) row.step = v; }
    if (a.kv.minor != null) row.minor = parseInt(a.kv.minor, 10);
    if (a.kv.frac != null) row.frac = Math.max(0, Math.min(12, parseInt(ttFigNum(a.kv.frac), 10) || 0));
    if (dvHasW(a, "both", "دوطرفه")) row.both = true;
    S.nl.rows.push(row);
    S.frame = { nl: true, bb: [[0, 0], [1, 1]], padX: 0, padY: 0, pre: (ctx) => dvNlDraw(S, ctx) };
  };
  const dvNlRow = (S) => { if (!S.nl || !S.nl.rows.length) DV.numline(S, dvArgs("")); return S.nl.rows[S.nl.rows.length - 1]; };
  const dvNlPoint = (S, a, kind) => {
    const row = dvNlRow(S);
    const w = a.w.filter((t) => !DV_UNIT.test(t));
    const vt = w.find((t) => isFinite(dvNumTok(t)) && dvInfV(t) == null);
    if (vt == null) throw dvFail("mark: need a number");
    const v = dvNumTok(vt), nm = dvStrOf(a, 0) != null ? dvStrOf(a, 0) : w.find((t) => t !== vt && !/^(below|under|پایین|above|بالا|none|hide)$/i.test(t) && !DV_UNIT.test(t) && !/^[-+\d.]/.test(t));
    row.items.push({ t: "pt", v: v, kind: kind, name: nm || null, col: dvColOf(a, kind === "open" ? "g" : "y"), below: dvHasW(a, "below", "under", "پایین"), hideval: dvHasW(a, "none", "hide") });
  };
  DV.mark = (S, a) => dvNlPoint(S, a, "dot");
  DV.open = (S, a) => dvNlPoint(S, a, "open");
  DV.closed = (S, a) => dvNlPoint(S, a, "closed");
  /* بازه: range [2,5)  یا  range 2..5  یا  range (-∞,3] */
  function dvParseRanges(raw) {
    const s = ttFigNum(String(raw || "")).replace(/∪|\bor\b|یا/gi, "|");
    const out = [];
    s.split("|").forEach((part) => {
      const m = /([\[\(\]])\s*([^,;،\]\)\[]+?)\s*[,;،]\s*([^,;،\]\)\[]+?)\s*([\]\)\[])/.exec(part);
      if (m) {
        const lo = dvNumTok(m[2]), hi = dvNumTok(m[3]);
        if (!isNaN(lo) && !isNaN(hi) && lo <= hi) out.push({ lo: lo, hi: hi, lo_o: m[1] !== "[" || !isFinite(lo), hi_o: m[4] !== "]" || !isFinite(hi) });
        return;
      }
      const d = /(-?[\d.]+(?:\/\d+)?)\s*(?:\.\.|…|~|تا|to)\s*(-?[\d.]+(?:\/\d+)?)/.exec(part);
      if (d) { const lo = dvNumTok(d[1]), hi = dvNumTok(d[2]); if (isFinite(lo) && isFinite(hi) && lo <= hi) out.push({ lo: lo, hi: hi, lo_o: false, hi_o: false }); }
    });
    return out;
  }
  DV.range = (S, a) => {
    const row = dvNlRow(S), rs = dvParseRanges(a.raw);
    if (!rs.length) throw dvFail("range: bad interval");
    const col = dvColOf(a, "g"), lab = dvStrOf(a, 0);
    rs.forEach((r) => row.items.push({ t: "rng", r: r, col: col, name: lab }));
    if (dvHasW(a, "open")) rs.forEach((r) => { r.lo_o = r.hi_o = true; });
  };
  /* نامعادله‌ی تک‌متغیره → بازه‌ها */
  function dvParseIneq(raw) {
    let s = ttFigNum(String(raw || "")).replace(/≥|⩾|=>|>=/g, "≥").replace(/≤|⩽|<=|=</g, "≤").replace(/≠|!=|<>/g, "≠").replace(/[−–]/g, "-");
    const groups = s.split(/\bor\b|یا|∪/i), res = [];
    groups.forEach((g) => {
      const parts = g.split(/\band\b|و|∩/i);
      let cur = [{ lo: -Infinity, hi: Infinity, lo_o: true, hi_o: true }];
      parts.forEach((p) => {
        const vr = /[A-Za-z]/.exec(p.replace(/\b(?:and|or)\b/g, "")); if (!vr) return;
        const x = vr[0];
        const ch = new RegExp("^\\s*(.+?)\\s*([<>≤≥])\\s*" + x + "\\s*([<>≤≥])\\s*(.+?)\\s*$").exec(p);
        let cons = [];
        if (ch) { const A = dvNumTok(ch[1]), B = dvNumTok(ch[4]); if (ch[2] === "<" || ch[2] === "≤") cons.push({ lo: A, lo_o: ch[2] === "<" }); else cons.push({ hi: A, hi_o: ch[2] === ">" }); if (ch[3] === "<" || ch[3] === "≤") cons.push({ hi: B, hi_o: ch[3] === "<" }); else cons.push({ lo: B, lo_o: ch[3] === ">" }); }
        else {
          const m1 = new RegExp("^\\s*" + x + "\\s*([<>≤≥≠=])\\s*(.+?)\\s*$").exec(p), m2 = new RegExp("^\\s*(.+?)\\s*([<>≤≥≠=])\\s*" + x + "\\s*$").exec(p);
          if (m1) { const v = dvNumTok(m1[2]), o = m1[1]; if (o === ">") cons.push({ lo: v, lo_o: true }); else if (o === "≥") cons.push({ lo: v, lo_o: false }); else if (o === "<") cons.push({ hi: v, hi_o: true }); else if (o === "≤") cons.push({ hi: v, hi_o: false }); else if (o === "=") cons.push({ lo: v, hi: v, lo_o: false, hi_o: false }); else cons.push({ ne: v }); }
          else if (m2) { const v = dvNumTok(m2[1]), o = m2[2]; if (o === "<") cons.push({ lo: v, lo_o: true }); else if (o === "≤") cons.push({ lo: v, lo_o: false }); else if (o === ">") cons.push({ hi: v, hi_o: true }); else if (o === "≥") cons.push({ hi: v, hi_o: false }); else if (o === "=") cons.push({ lo: v, hi: v, lo_o: false, hi_o: false }); else cons.push({ ne: v }); }
        }
        cons.forEach((c) => {
          const nx = [];
          cur.forEach((r) => {
            if (c.ne != null) { if (isFinite(c.ne) && c.ne > r.lo && c.ne < r.hi) { nx.push({ lo: r.lo, hi: c.ne, lo_o: r.lo_o, hi_o: true }); nx.push({ lo: c.ne, hi: r.hi, lo_o: true, hi_o: r.hi_o }); } else nx.push(r); return; }
            const q = Object.assign({}, r);
            if (c.lo != null && !isNaN(c.lo)) { if (c.lo > q.lo || (c.lo === q.lo && c.lo_o)) { q.lo = c.lo; q.lo_o = c.lo_o; } }
            if (c.hi != null && !isNaN(c.hi)) { if (c.hi < q.hi || (c.hi === q.hi && c.hi_o)) { q.hi = c.hi; q.hi_o = c.hi_o; } }
            if (q.lo < q.hi || (q.lo === q.hi && !q.lo_o && !q.hi_o)) nx.push(q);
          });
          cur = nx;
        });
      });
      cur.forEach((r) => res.push(r));
    });
    return res;
  }
  DV.ineq = (S, a) => {
    const row = dvNlRow(S), rs = dvParseIneq(a.raw);
    if (!rs.length) throw dvFail("ineq: empty/unparsable");
    const col = dvColOf(a, "g");
    rs.forEach((r) => row.items.push({ t: "rng", r: r, col: col, name: dvStrOf(a, 0) }));
  };
  DV.jump = (S, a) => {
    const row = dvNlRow(S);
    const nums = a.w.filter((t) => !DV_UNIT.test(t)).map((t) => ({ t: t, v: dvNumTok(t) })).filter((o) => isFinite(o.v));
    if (nums.length < 2) throw dvFail("jump: start and steps");
    let cur = nums[0].v; const steps = nums.slice(1).map((o) => o.v);
    const cnt = a.kv.count != null ? Math.max(1, Math.min(12, parseInt(ttFigNum(a.kv.count), 10) || 1)) : 1;
    const seq = []; for (let i = 0; i < cnt; i++) steps.forEach((s) => seq.push(s));
    if (row.step == null && steps.length && steps.every((q) => Math.abs(q) === Math.abs(steps[0])) && Math.abs(steps[0]) > 0) row.step = Math.abs(steps[0]);
    seq.forEach((st) => { row.items.push({ t: "jmp", a: cur, b: cur + st, d: st, col: dvColOf(a, "p") }); cur += st; });
  };
  DV.gap = (S, a) => {
    const row = dvNlRow(S), nums = a.w.map((t) => dvNumTok(t)).filter((v) => isFinite(v));
    if (nums.length < 2) throw dvFail("gap: a b");
    row.items.push({ t: "gap", a: Math.min(nums[0], nums[1]), b: Math.max(nums[0], nums[1]), name: dvStrOf(a, 0), col: dvColOf(a, "b") });
  };
  /* ---- ترسیم ---- */
  function dvNlDraw(S, ctx) {
    const b = ctx.b, rows = S.nl.rows;
    let y0 = 8;
    rows.forEach((row, ri) => { y0 += dvNlRowDraw(ctx, row, y0, ri, rows.length) + 8; });
  }
  function dvFmtV(v, row) {
    if (row.frac) { const f = dvFracOf(Math.abs(v), row.frac); if (f && f[1] > 1) return { f: [f[0], f[1]], neg: v < 0 }; }
    return dvN(Math.abs(v) < 1e-12 ? 0 : v);
  }
  function dvNlRowDraw(ctx, row, top, ri, nRows) {
    const b = ctx.b, X0 = 18, X1 = 282, hasJ = row.items.some((i) => i.t === "jmp" || i.t === "gap"), hasPt = row.items.some((i) => i.t === "pt");
    /* ۱) دامنه‌ی داده */
    let vals = [];
    row.items.forEach((i) => { if (i.t === "pt") vals.push(i.v); else if (i.t === "rng") { [i.r.lo, i.r.hi].forEach((q) => { if (isFinite(q)) vals.push(q); }); } else if (i.t === "jmp" || i.t === "gap") { vals.push(i.a, i.b); } });
    let lo = row.min, hi = row.max, infL = row.items.some((i) => i.t === "rng" && i.r.lo === -Infinity), infR = row.items.some((i) => i.t === "rng" && i.r.hi === Infinity);
    if (lo == null) {
      if (!vals.length) { lo = -5; hi = 5; }
      else {
        let mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
        if (mx - mn < 1e-9) { const u = Math.max(1, Math.pow(10, Math.floor(Math.log10(Math.max(Math.abs(mn), 1))))); mn -= 4 * u; mx += 4 * u; }
        else { const sp = mx - mn, pd = Math.max(sp * 0.2, 1.2 * (vals.every((q) => Math.abs(Math.round(q) - q) < 1e-9) ? 1 : 0)); mn -= (infL ? Math.max(pd, sp * 0.6) : pd); mx += (infR ? Math.max(pd, sp * 0.6) : pd); }
        if (mn > 0 && mn < (mx - mn) * 0.6) mn = 0;
        if (mx < 0 && -mx < (mx - mn) * 0.6) mx = 0;
        const allInt = vals.every((q) => Math.abs(Math.round(q) - q) < 1e-9);
        if (allInt) { mn = Math.floor(mn); mx = Math.ceil(mx); }
        lo = mn; hi = mx;
      }
    } else if (vals.length) { const mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals); if (mn < lo) lo = mn; if (mx > hi) hi = mx; }
    /* ۲) گامِ هوشمند */
    const axisPx = (X1 - 14) - (X0 + 8);
    let step = row.step;
    const labW = (st) => {
      const dec = st >= 1 ? (Math.abs(st * 10 - Math.round(st * 10)) > 1e-9 && Math.abs(st - Math.round(st)) > 1e-9 ? 1 : 0) : Math.min(8, Math.ceil(-Math.log10(st) - 1e-9));
      const mk = (v) => { const f = row.frac ? dvFracOf(Math.abs(v), row.frac) : null; if (f && f[1] > 1) return 22; return dvTextW((v < 0 ? DV_MINUS : "") + (dec ? Math.abs(v).toFixed(dec) : String(Math.round(Math.abs(v)))), 14); };
      return Math.max(mk(lo), mk(hi), mk(Math.ceil(lo / st) * st), mk(Math.floor(hi / st) * st));
    };
    const span0 = hi - lo;
    if (row.frac) { step = 1 / row.frac; if (span0 / step > 14) step = null; }
    if (!step) {
      step = dvNiceStep(span0, Math.min(12, Math.max(2, Math.floor(axisPx / (labW(dvNiceStep(span0, 8)) + 8)))));
      for (let k = 0; k < 3; k++) { const w2 = labW(step), mt = Math.min(12, Math.max(2, Math.floor(axisPx / (w2 + 8)))), st2 = dvNiceStep(span0, mt); if (st2 <= step + 1e-12) break; step = st2; }
      if (span0 <= 15 && Math.abs(Math.round(lo) - lo) < 1e-9 && Math.abs(Math.round(hi) - hi) < 1e-9 && span0 / 1 * (labW(1) + 3) <= axisPx) step = 1;
    } else {
      const w2 = labW(step); let guard = 0;
      while (span0 / step * (w2 + 6) > axisPx * 1.02 && guard++ < 60) step *= 2;
    }
    /* ۳) نگاشتِ مقدار به پیکسل با فاصله‌ی امن تا انتهای محور */
    const negs = lo < 0 || row.both, padL = negs ? 16 : 8, padR = 18;
    const ppu = (X1 - padR - (X0 + padL)) / (hi - lo), X = (v) => X0 + padL + (v - lo) * ppu;
    const hasG = row.items.some((i) => i.t === "gap"), upSpace = (hasPt ? 52 : 26) + (hasJ ? 34 : 0) + (hasG && hasPt ? 40 : 0) + (row.title ? 12 : 0), y = top + upSpace;
    const axisL = X0, axisR = X1;
    /* دایره‌های باز: محور در آن‌ها قطع می‌شود */
    const gaps = [];
    row.items.forEach((i) => { if (i.t === "pt" && i.kind === "open") gaps.push([X(i.v) - 5.6, X(i.v) + 5.6]); else if (i.t === "rng") { if (i.r.lo_o && isFinite(i.r.lo)) gaps.push([X(i.r.lo) - 5.6, X(i.r.lo) + 5.6]); if (i.r.hi_o && isFinite(i.r.hi)) gaps.push([X(i.r.hi) - 5.6, X(i.r.hi) + 5.6]); } });
    gaps.sort((p, q) => p[0] - q[0]);
    const segs = []; let cx = axisL;
    gaps.forEach((g) => { if (g[0] > cx) segs.push([cx, g[0]]); cx = Math.max(cx, g[1]); });
    segs.push([cx, axisR]);
    const brk = row.br || (lo > 0 && lo > (hi - lo) * 1.2 && !row.expl) || (row.br);
    segs.forEach((s, k) => { if (s[1] - s[0] > 0.5) { b.line(s[0], y, s[1], y, "w"); ctx.obs.push([s[0], y, s[1], y]); } });
    /* پیکانِ راست (و چپ) */
    b.path("M" + f1(axisR - 9) + " " + f1(y - 5.5) + "L" + f1(axisR + 1) + " " + f1(y) + "L" + f1(axisR - 9) + " " + f1(y + 5.5), "w");
    if (negs || row.both) b.path("M" + f1(axisL + 9) + " " + f1(y - 5.5) + "L" + f1(axisL - 1) + " " + f1(y) + "L" + f1(axisL + 9) + " " + f1(y + 5.5), "w");
    if (brk) { const bx = X0 + padL * 0.5 + 4; b.path("M" + f1(bx - 2) + " " + f1(y - 7) + "L" + f1(bx + 3) + " " + f1(y - 1) + "L" + f1(bx - 3) + " " + f1(y + 1) + "L" + f1(bx + 2) + " " + f1(y + 7), "w"); }
    /* ۴) تیک‌ها و برچسب‌ها */
    const first = Math.ceil(lo / step - 1e-9), last = Math.floor(hi / step + 1e-9), tickV = [];
    for (let k = first; k <= last; k++) tickV.push(parseFloat((k * step).toPrecision(12)));
    const labeled = [];
    const minorN = row.minor != null ? row.minor : (row.frac ? 0 : (() => { const m = step / Math.pow(10, Math.floor(Math.log10(step) + 1e-9)); return Math.abs(m - 1) < 1e-9 ? 5 : Math.abs(m - 2) < 1e-9 ? 4 : Math.abs(m - 2.5) < 1e-9 ? 5 : Math.abs(m - 5) < 1e-9 ? 5 : 0; })());
    if (minorN > 1 && step * ppu / minorN >= 5.2 && span0 / step < 40) {
      for (let k = first - 1; k <= last; k++) for (let j = 1; j < minorN; j++) { const v = (k + j / minorN) * step; if (v < lo - 1e-9 || v > hi + 1e-9) continue; const px = X(v); b.line(px, y - 3, px, y + 3, "w", "mn"); }
    }
    const ends = [];
    if (row.expl || row.ends) { ends.push([lo, 2], [hi, 2]); }
    row.items.forEach((it) => {
      if (it.t === "rng") { if (isFinite(it.r.lo)) ends.push([it.r.lo, 3]); if (isFinite(it.r.hi)) ends.push([it.r.hi, 3]); }
      else if (it.t === "jmp") { ends.push([it.a, 3]); ends.push([it.b, 3]); }
      else if (it.t === "gap") { ends.push([it.a, 3]); ends.push([it.b, 3]); }
    });
    const isTick = (v) => tickV.some((t) => Math.abs(t - v) < 1e-9);
    tickV.forEach((v) => { const px = X(v); b.line(px, y - 7, px, y + 7, "w"); ctx.obs.push([px, y - 7, px, y + 7]); });
    const lw = (v) => { const t = dvFmtV(v, row); return typeof t === "string" ? dvTextW(t, 14) : 22; };
    const cand = tickV.map((v) => ({ v: v, pr: 1 }));
    const seen = [];
    ends.forEach((e) => { if (e[0] < lo - 1e-9 || e[0] > hi + 1e-9) return; if (seen.some((q) => Math.abs(q - e[0]) < 1e-9)) return; seen.push(e[0]); const ex = cand.find((c) => Math.abs(c.v - e[0]) < 1e-9); if (ex) ex.pr = Math.max(ex.pr, e[1]); else { cand.push({ v: e[0], pr: e[1], extra: true }); b.line(X(e[0]), y - 7, X(e[0]), y + 7, "w"); ctx.obs.push([X(e[0]), y - 7, X(e[0]), y + 7]); } });
    const showLab = (v) => {
      const px = X(v), t = dvFmtV(v, row);
      if (typeof t === "object") { const x2 = px; ctx.lab({ x: x2, y: y + 17, s: String(t.f[0]), sz: 12.5, c: "w", fixed: [x2, y + 17], prio: 5 }); b.line(x2 - 8, y + 24.5, x2 + 8, y + 24.5, "w", "mn"); ctx.lab({ x: x2, y: y + 32, s: String(t.f[1]), sz: 12.5, c: "w", fixed: [x2, y + 32], prio: 5 }); if (t.neg) ctx.lab({ x: x2 - 13, y: y + 24, s: DV_MINUS, sz: 13, c: "w", fixed: [x2 - 14, y + 24], prio: 5 }); return; }
      ctx.lab({ x: px, y: y + 20, s: t, sz: 14, c: "w", fixed: [px, y + 21], prio: 5 });
    };
    const acc = [];
    cand.slice().sort((p1, q1) => q1.pr - p1.pr || p1.v - q1.v).forEach((c) => {
      const px = X(c.v), w = lw(c.v) + 5, lo2 = px - w / 2, hi2 = px + w / 2;
      if (acc.some((q) => lo2 < q[1] && hi2 > q[0])) return;
      acc.push([lo2, hi2]); showLab(c.v);
    });
    /* اگر یک انتها برچسب نخورد چون به تیک نزدیک بود، چیزی لازم نیست */
    /* ۵) عنصرها */
    const bandY = y;
    const unitStem = 24;
    row.items.forEach((it) => {
      if (it.t === "rng") {
        const r = it.r, xa = isFinite(r.lo) ? X(r.lo) : axisL + (negs ? 4 : 2), xb = isFinite(r.hi) ? X(r.hi) : axisR - 2;
        const xs = xa + (r.lo_o && isFinite(r.lo) ? 5.6 : 0), xe = xb - (r.hi_o && isFinite(r.hi) ? 5.6 : 0);
        if (xe > xs) { b.line(xs, y, xe, y, it.col, "tk"); ctx.obs.push([xs, y - 2, xe, y - 2]); }
        if (isFinite(r.lo)) dvNlEnd(b, xa, y, r.lo_o, it.col);
        else if (true) { b.path("M" + f1(axisL + 12) + " " + f1(y - 6.5) + "L" + f1(axisL + 2) + " " + f1(y) + "L" + f1(axisL + 12) + " " + f1(y + 6.5), it.col); }
        if (isFinite(r.hi)) dvNlEnd(b, xb, y, r.hi_o, it.col);
        else b.path("M" + f1(axisR - 12) + " " + f1(y - 6.5) + "L" + f1(axisR - 2) + " " + f1(y) + "L" + f1(axisR - 12) + " " + f1(y + 6.5), it.col);
        if (it.name) { const mid = (isFinite(r.lo) ? xa : axisL + 14) / 2 + (isFinite(r.hi) ? xb : axisR - 14) / 2; ctx.lab({ x: mid, y: y - 10, s: it.name, sz: 14, c: it.col, fixed: [mid, y - 17], prio: 4 }); }
      } else if (it.t === "pt") {
        const px = X(it.v), tk = isTick(it.v);
        if (it.kind === "open") dvNlEnd(b, px, y, true, it.col); else dvNlEnd(b, px, y, false, it.col);
        const up = !it.below, vt = dvFmtV(it.v, row), vs = typeof vt === "string" ? vt : (vt.neg ? DV_MINUS : "") + vt.f[0] + "/" + vt.f[1];
        const txt = it.name ? (it.hideval || tk ? it.name : it.name + " = " + vs) : (tk || it.hideval ? "" : vs);
        if (txt) { if (up) { b.line(px, y - 9, px, y - 9 - unitStem + 6, it.col, "th"); ctx.lab({ x: px, y: y - 9 - unitStem, s: txt, sz: 15, c: it.col, fixed: [px, y - 9 - unitStem - 4], prio: 4 }); } else ctx.lab({ x: px, y: y + 40, s: txt, sz: 15, c: it.col, fixed: [px, y + 42], prio: 4 }); }
      } else if (it.t === "jmp") {
        const xa = X(it.a), xb = X(it.b), h = 24, mid = (xa + xb) / 2, dirn = xb >= xa ? 1 : -1;
        b.path("M" + f1(xa) + " " + f1(y - 6) + "Q" + f1(mid) + " " + f1(y - 6 - h * 1.7) + " " + f1(xb) + " " + f1(y - 6), it.col);
        b.path("M" + f1(xb - dirn * 7) + " " + f1(y - 14) + "L" + f1(xb) + " " + f1(y - 6) + "L" + f1(xb - dirn * 1) + " " + f1(y - 17.5), it.col);
        ctx.obs.push([xa, y - 6, mid, y - 6 - h * 0.85], [mid, y - 6 - h * 0.85, xb, y - 6]);
        ctx.lab({ x: mid, y: y - 6 - h * 0.85, s: (it.d > 0 ? "+" : DV_MINUS) + dvN(Math.abs(it.d)), sz: 14, c: it.col, fixed: [mid, y - 6 - h * 0.85 - 11], prio: 4 });
      } else if (it.t === "gap") {
        const xa = X(it.a), xb = X(it.b), yy = y - 20 - (hasPt ? 42 : 0);
        b.path("M" + f1(xa) + " " + f1(yy + 7) + "L" + f1(xa) + " " + f1(yy) + "L" + f1(xb) + " " + f1(yy) + "L" + f1(xb) + " " + f1(yy + 7), it.col);
        ctx.obs.push([xa, yy, xb, yy]);
        ctx.lab({ x: (xa + xb) / 2, y: yy - 8, s: it.name != null ? it.name : dvN(it.b - it.a), sz: 14, c: it.col, fixed: [(xa + xb) / 2, yy - 9], prio: 4 });
      }
    });
    if (row.title) ctx.lab({ x: axisL + 2, y: top + 6, s: row.title, sz: 14, c: "y", fixed: [axisL + 4 + dvTextW(row.title, 14) / 2, top + 8], prio: 4 });
    return upSpace + 40 + (hasJ ? 0 : 0);
  }
  /* سرِ بازه: دایره‌ی توپر یا توخالی */
  function dvNlEnd(b, x, y, open, col) {
    if (open) b.circ(x, y, 5, col, null);
    else b.dot(x, y, col, 5.2);
  }

  /* ---------- صفحه‌ی مختصات و نمودار ---------- */
  Object.assign(DV_KW, { axes: "axes", "محور": "axes", fn: "fn", "تابع": "fn", curve: "curve", vline: "vline", hline: "hline", asym: "vline", area: "area", "مساحت": "area", grid: "grid" });
  ["axes", "fn", "curve", "vline", "hline", "area", "grid", "ineq", "tangent"].forEach((k) => { DV_PLOT_KW[k] = 1; });
  let DV_CP = 0;
  const dvRw = (a) => String(a.raw || "").replace(/"[^"]*"|«[^»]*»|“[^”]*”/g, " ");
  const dvPiTxt = (k, d) => { /* k/d × π */ const g = (a, b) => (b ? g(b, a % b) : Math.abs(a)), q = g(k, d) || 1, n = k / q, m = d / q; if (n === 0) return "0"; const s = n < 0 ? DV_MINUS : "", an = Math.abs(n); return s + (an === 1 ? "" : String(an)) + "π" + (m === 1 ? "" : "/" + m); };
  function dvRobustRange(vs) {
    vs = vs.filter((v) => isFinite(v)).sort((p, q) => p - q);
    if (!vs.length) return [-5, 5];
    const lo = vs[Math.floor(vs.length * 0.04)], hi = vs[Math.min(vs.length - 1, Math.ceil(vs.length * 0.96))];
    const mn = vs[0], mx = vs[vs.length - 1];
    if (mx - mn <= (hi - lo) * 3.2) return [mn, mx];
    return [lo - (hi - lo) * 0.25, hi + (hi - lo) * 0.25];
  }
  function dvNiceRange(mn, mx, incl0, pad) {
    if (!(mx > mn)) { mn -= 1; mx += 1; }
    let sp = mx - mn; mn -= sp * (pad == null ? 0.1 : pad); mx += sp * (pad == null ? 0.1 : pad);
    sp = mx - mn;
    if (incl0) { if (mn > 0 && mn < sp * 1.6) mn = 0; if (mx < 0 && -mx < sp * 1.6) mx = 0; }
    const st = dvNiceStep(mx - mn, 7);
    return [Math.floor(mn / st + 1e-9) * st, Math.ceil(mx / st - 1e-9) * st];
  }
  const dvNeedFrame = (S) => {
    if (S.nl) throw dvFail("axes: numline scene");
    if (!S.frame) DV.axes(S, dvArgs(""));
    return S.frame;
  };
  DV.axes = (S, a) => {
    if (S.nl) throw dvFail("axes with numline");
    const fr = { axes: true, xr: null, yr: null, grid: dvHasW(a, "grid", "شبکه") || a.kv.grid != null, equal: null, xl: "x", yl: "y", padX: 32, padY: 26, keep: false, items: [], piX: dvHasW(a, "pi", "xpi") || String(a.kv.xunit || "").toLowerCase() === "pi", noO: dvHasW(a, "noorigin"), tick: null, hideNum: dvHasW(a, "nonumbers", "nolabels") };
    const nums = [...ttFigNum(dvRw(a) || "").matchAll(/(-?[\d.]+(?:\/\d+)?(?:\*?π|pi)?)\s*(?:\.\.|…|~|تا|to)\s*(-?[\d.]+(?:\/\d+)?(?:\*?π|pi)?)/g)];
    const pr = (m) => { const lo = dvEval(m[1].replace(/π/g, "pi")), hi = dvEval(m[2].replace(/π/g, "pi")); return isFinite(lo) && isFinite(hi) && hi > lo ? [lo, hi] : null; };
    if (nums[0]) fr.xr = pr(nums[0]); if (nums[1]) fr.yr = pr(nums[1]);
    if (a.kv.x != null) { const m = /^(.+?)(?:\.\.|~)(.+)$/.exec(ttFigNum(a.kv.x)); if (m) { const lo = dvEval(m[1]), hi = dvEval(m[2]); if (hi > lo) fr.xr = [lo, hi]; } }
    if (a.kv.y != null) { const m = /^(.+?)(?:\.\.|~)(.+)$/.exec(ttFigNum(a.kv.y)); if (m) { const lo = dvEval(m[1]), hi = dvEval(m[2]); if (hi > lo) fr.yr = [lo, hi]; } }
    if (dvHasW(a, "equal", "هم‌مقیاس")) fr.equal = true; if (dvHasW(a, "free", "scale=free") || String(a.kv.scale || "") === "free") fr.equal = false;
    if (a.kv.labels != null) { const p = String(a.kv.labels).split(/[,،/]/); if (p[0]) fr.xl = p[0]; if (p[1]) fr.yl = p[1]; }
    if (a.str.length) { fr.xl = a.str[0] || fr.xl; if (a.str[1]) fr.yl = a.str[1]; }
    if (a.kv.xlabel != null) fr.xl = a.kv.xlabel; if (a.kv.ylabel != null) fr.yl = a.kv.ylabel;
    fr.prep = (S2, reg) => dvAxesPrep(S2, fr, reg);
    fr.pre = (ctx) => dvAxesDraw(S, fr, ctx);
    fr.bb = [[0, 0], [1, 1]];
    S.frame = fr;
  };
  DV.grid = (S, a) => { dvNeedFrame(S).grid = true; };
  function dvAxesPrep(S, fr, reg) {
    let xs = [], ys = [], geo = false;
    S.items.forEach((it) => { if (it.fn) { if (it.fn.dom) { xs.push(it.fn.dom[0], it.fn.dom[1]); } } else if (it.pts && it.pts.length) { geo = true; it.pts.forEach((p) => { xs.push(p[0]); ys.push(p[1]); }); } });
    Object.keys(S.shown).forEach((n) => { if (S.P[n]) { xs.push(S.P[n][0]); ys.push(S.P[n][1]); geo = true; } });
    S.items.forEach((it) => { if (it.xr) { xs.push(it.xr[0], it.xr[1]); } if (it.yv) ys.push(it.yv); if (it.xv != null) xs.push(it.xv); });
    let xr = fr.xr, yr = fr.yr;
    const fns = S.items.filter((it) => it.fn);
    if (!xr) { xr = xs.length ? dvNiceRange(Math.min.apply(null, xs), Math.max.apply(null, xs), true, 0.12) : [-5, 5]; if (xs.length && fns.length) { /* دامنه‌ی تابع‌ها هم دیده شود */ } if (!xs.length && fns.some((f) => f.fn.kind === "x")) xr = [-5, 5]; }
    fr.xrr = xr;
    if (!yr) {
      const yy = ys.slice();
      fns.forEach((it) => { if (it.fn.kind === "y") { const a0 = it.fn.dom ? it.fn.dom[0] : xr[0], b0 = it.fn.dom ? it.fn.dom[1] : xr[1], vals = []; for (let i = 0; i <= 240; i++) { const x = a0 + (b0 - a0) * i / 240, v = it.fn.f({ x: x }); if (isFinite(v)) vals.push(v); } const rr = dvRobustRange(vals); yy.push(rr[0], rr[1]); } });
      S.items.forEach((it) => { if (it.ysamp) it.ysamp(xr).forEach((v) => yy.push(v)); });
      yr = yy.length ? dvNiceRange(Math.min.apply(null, yy), Math.max.apply(null, yy), true, 0.1) : [-5, 5];
      fns.forEach((it) => { if (it.fn.kind === "x") { /* x=g(y): دامنه‌ی y را از xr می‌گیریم */ } });
      if (!yy.length && fns.length) yr = xr.slice();
    }
    if (xr[1] - xr[0] < 1e-9) xr = [xr[0] - 1, xr[1] + 1]; if (yr[1] - yr[0] < 1e-9) yr = [yr[0] - 1, yr[1] + 1];
    fr.rng = { x0: xr[0], x1: xr[1], y0: yr[0], y1: yr[1] };
    const eq = fr.equal != null ? fr.equal : (geo || S.items.some((it) => it.imp));
    fr.indep = !eq;
    fr.bb = [[xr[0], yr[0]], [xr[1], yr[1]]];
  }
  function dvTicksFor(lo, hi, px, vertical, minGap) {
    let last = null;
    for (let mt = 14; mt >= 2; mt--) {
      const st = dvNiceStep(hi - lo, mt), v = [];
      if (mt > 2 && Math.abs(Math.round(st / Math.pow(10, Math.floor(Math.log10(st)))* 100) / 100 - 2.5) < 1e-6) continue;
      for (let k = Math.ceil(lo / st - 1e-9); k <= Math.floor(hi / st + 1e-9); k++) v.push(parseFloat((k * st).toPrecision(12)));
      last = { st: st, v: v };
      const w = vertical ? 15 : Math.max.apply(null, v.map((q) => dvTextW(dvN(q), 13.5)).concat([8]));
      if (px / Math.max(v.length - 1, 1) >= w + (minGap || 10)) return last;
    }
    return last;
  }
  function dvAxesDraw(S, fr, ctx) {
    const b = ctx.b, T = ctx.T, R = fr.rng, fit = ctx.fit;
    const ax = Math.min(Math.max(0, R.y0), R.y1), ay = Math.min(Math.max(0, R.x0), R.x1);
    const id = "dvcp" + (++DV_CP);
    const tl = T([R.x0, R.y1]), br = T([R.x1, R.y0]);
    b.defs.push('<clipPath id="' + id + '"><rect x="' + f1(tl[0] - 1) + '" y="' + f1(tl[1] - 1) + '" width="' + f1(br[0] - tl[0] + 2) + '" height="' + f1(br[1] - tl[1] + 2) + '"/></clipPath>');
    ctx.clip = 'clip-path="url(#' + id + ')"'; ctx.rng = R;
    const pxX = Math.abs(br[0] - tl[0]), pxY = Math.abs(br[1] - tl[1]);
    let xt, yt;
    if (fr.piX) {
      const spanP = (R.x1 - R.x0) / Math.PI, d = spanP > 6 ? 1 : (pxX / (spanP * 2) > 34 ? 2 : 1), step = Math.PI / d, v = [];
      for (let k = Math.ceil(R.x0 / step - 1e-9); k <= Math.floor(R.x1 / step + 1e-9); k++) v.push({ x: k * step, t: dvPiTxt(k, d) });
      xt = { v: v.map((o) => o.x), txt: v.map((o) => o.t), st: step };
    } else xt = dvTicksFor(R.x0, R.x1, pxX, false, 12);
    yt = dvTicksFor(R.y0, R.y1, pxY, true, 6);
    if (!fr.indep && !fr.piX && Math.abs(xt.st - yt.st) > 1e-9) { const st = Math.max(xt.st, yt.st), mk = (lo, hi) => { const o = []; for (let k = Math.ceil(lo / st - 1e-9); k <= Math.floor(hi / st + 1e-9); k++) o.push(parseFloat((k * st).toPrecision(12))); return o; }; xt = { st: st, v: mk(R.x0, R.x1) }; yt = { st: st, v: mk(R.y0, R.y1) }; }
    /* شبکه */
    if (fr.grid) {
      xt.v.forEach((v) => { if (v === 0 && ay === 0) return; const p = T([v, R.y0]), q = T([v, R.y1]); b.line(p[0], p[1], q[0], q[1], "w", "gr"); });
      yt.v.forEach((v) => { if (v === 0 && ax === 0) return; const p = T([R.x0, v]), q = T([R.x1, v]); b.line(p[0], p[1], q[0], q[1], "w", "gr"); });
    }
    /* محورها با پیکان */
    const xa = T([R.x0, ax]), xb = T([R.x1, ax]), ya = T([ay, R.y0]), yb = T([ay, R.y1]);
    b.line(xa[0] - 2, xa[1], xb[0] + 4, xb[1], "w"); b.line(ya[0], ya[1] + 2, yb[0], yb[1] - 4, "w");
    ctx.obs.push([xa[0], xa[1], xb[0], xb[1]], [ya[0], ya[1], yb[0], yb[1]]);
    b.path("M" + f1(xb[0] - 6) + " " + f1(xb[1] - 5) + "L" + f1(xb[0] + 4) + " " + f1(xb[1]) + "L" + f1(xb[0] - 6) + " " + f1(xb[1] + 5), "w");
    b.path("M" + f1(yb[0] - 5) + " " + f1(yb[1] + 6) + "L" + f1(yb[0]) + " " + f1(yb[1] - 4) + "L" + f1(yb[0] + 5) + " " + f1(yb[1] + 6), "w");
    ctx.lab({ x: xb[0], y: xb[1], s: fr.xl, sz: 15, c: "w", fixed: [xb[0] - 4, xb[1] - 14], prio: 5 });
    ctx.lab({ x: yb[0], y: yb[1], s: fr.yl, sz: 15, c: "w", fixed: [yb[0] + 13, yb[1] + 3], prio: 5 });
    /* تیک‌ها و عددها */
    xt.v.forEach((v, i) => {
      if (v === 0 && ay === T([0, 0])[0] && false) return;
      const p = T([v, ax]); if (Math.abs(v) < 1e-12 && R.x0 <= 0 && R.x1 >= 0) return;
      b.line(p[0], p[1] - 4, p[0], p[1] + 4, "w"); ctx.obs.push([p[0], p[1] - 4, p[0], p[1] + 4]);
      if (!fr.hideNum) ctx.lab({ x: p[0], y: p[1], s: xt.txt ? xt.txt[i] : dvN(v), sz: 13.5, c: "w", dirs: [270], gap: 5, prio: 5 });
    });
    yt.v.forEach((v) => {
      if (Math.abs(v) < 1e-12 && R.y0 <= 0 && R.y1 >= 0) return;
      const p = T([ay, v]);
      b.line(p[0] - 4, p[1], p[0] + 4, p[1], "w"); ctx.obs.push([p[0] - 4, p[1], p[0] + 4, p[1]]);
      if (!fr.hideNum) ctx.lab({ x: p[0], y: p[1], s: dvN(v), sz: 13.5, c: "w", dirs: [180], gap: 5, prio: 5 });
    });
    if (R.x0 <= 0 && R.x1 >= 0 && R.y0 <= 0 && R.y1 >= 0 && !fr.noO) { const o = T([0, 0]); ctx.lab({ x: o[0], y: o[1], s: "O", sz: 14, c: "w", dirs: [225, 180, 270], gap: 3, prio: 6 }); }
  }
  /* ---- نمونه‌برداری از تابع ---- */
  function dvSampleFn(f, a, b, yspan, n) {
    const segs = []; let cur = [], py = null;
    for (let i = 0; i <= n; i++) {
      const x = a + (b - a) * i / n; let y; try { y = f({ x: x }); } catch (e) { y = NaN; }
      if (!isFinite(y) || Math.abs(y) > 1e5 * (yspan || 1)) { if (cur.length > 1) segs.push(cur); cur = []; py = null; continue; }
      if (py != null && Math.abs(y - py) > 1.2 * yspan) { if (cur.length > 1) segs.push(cur); cur = []; }
      cur.push([x, y]); py = y;
    }
    if (cur.length > 1) segs.push(cur);
    return segs;
  }
  /* «y = ...» ، «x = ...» یا ضمنی؛ گزینه‌ها بیرون کشیده می‌شوند */
  function dvParseEq(raw) {
    let t = ttFigNum(String(raw || "")), o = { dom: null, domOpen: [false, false], dash: false, col: null, rest: "" };
    t = t.replace(/\b(?:color|colour|c)\s*=\s*([A-Za-z؀-ۿ]+)/i, (m, c) => { o.col = dvCol(c, null); return " "; });
    t = t.replace(/\bdash(?:ed)?\b|چین/gi, () => { o.dash = true; return " "; });
    const dm = /(?:\b(?:dom|domain|on|for)\b\s*[=:]?\s*|x\s*[∈∊]\s*)([\[\(]?)\s*(-?[\d.]+(?:\/\d+)?(?:\*?(?:π|pi))?|[-+]?(?:π|pi))\s*(?:\.\.|…|,|تا|to)\s*(-?[\d.]+(?:\/\d+)?(?:\*?(?:π|pi))?|[-+]?(?:π|pi))\s*([\]\)]?)/i.exec(t);
    if (dm) { const lo = dvEval(dm[2].replace(/π/g, "pi")), hi = dvEval(dm[3].replace(/π/g, "pi")); if (isFinite(lo) && isFinite(hi) && hi > lo) { o.dom = [lo, hi]; o.domOpen = [dm[1] === "(", dm[4] === ")"]; o.domMark = !!(dm[1] || dm[4]); } t = t.replace(dm[0], " "); }
    const dm2 = /(-?[\d.]+)\s*(<=|≤|<)\s*x\s*(<=|≤|<)\s*(-?[\d.]+)/.exec(t);
    if (dm2) { o.dom = [parseFloat(dm2[1]), parseFloat(dm2[4])]; o.domOpen = [dm2[2] === "<", dm2[3] === "<"]; o.domMark = true; t = t.replace(dm2[0], " "); }
    o.rest = t.replace(/\s+/g, " ").trim();
    return o;
  }
  function dvCompileEq(rest) {
    const m = /^(.+?)=(.+)$/.exec(rest);
    if (!m) return null;
    const L = m[1].trim().replace(/\s+/g, ""), Rh = m[2].trim();
    if (/^(?:y|f\(x\)|g\(x\)|h\(x\)|f|g|h|y\(x\))$/.test(L) && !/\by\b/.test(Rh)) { const f = dvExpr(Rh, { x: 1 }); if (f) return { kind: "y", f: f, expr: Rh }; }
    if (/^x$/.test(L) && !/\bx\b/.test(Rh)) { const f = dvExpr(Rh, { y: 1 }); if (f) return { kind: "x", f: (e) => f({ y: e.x }), expr: Rh, fy: f }; }
    const lf = dvExpr(L, { x: 1, y: 1 }), rf = dvExpr(Rh, { x: 1, y: 1 });
    if (lf && rf) return { kind: "imp", f: (e) => lf(e) - rf(e) };
    return null;
  }
  const dvSvgPath = (ctx, pts) => "M" + pts.map((q) => { const p = ctx.T(q); return f1(p[0]) + " " + f1(p[1]); }).join("L");
  const dvObsPts = (ctx, pts, step) => { const R = ctx.rng; let pv = null; for (let i = 0; i < pts.length; i += step || 5) { const q = pts[i]; if (q[0] < R.x0 || q[0] > R.x1 || q[1] < R.y0 || q[1] > R.y1) { pv = null; continue; } const p = ctx.T(q); if (pv) ctx.obs.push([pv[0], pv[1], p[0], p[1]]); pv = p; } };
  /* خطِ y=f(x) یا x=g(y) یا ضمنی روی صفحه (با برش به کادر) */
  function dvDrawCurve(ctx, eq, dom, col, dash, markEnds, open) {
    const R = ctx.rng;
    if (eq.kind === "y") {
      const a = dom ? dom[0] : R.x0, bb = dom ? dom[1] : R.x1, yspan = R.y1 - R.y0, segs = dvSampleFn(eq.f, a, bb, yspan, 420);
      segs.forEach((sg) => { ctx.b.path(dvSvgPath(ctx, sg), col, dash, ctx.clip); dvObsPts(ctx, sg, 6); });
      return segs;
    }
    if (eq.kind === "x") {
      const a = R.y0, bb = R.y1, xspan = R.x1 - R.x0, segs = dvSampleFn((e) => eq.fy({ y: e.x }), a, bb, xspan, 420).map((sg) => sg.map((p) => [p[1], p[0]]));
      segs.forEach((sg) => { ctx.b.path(dvSvgPath(ctx, sg), col, dash, ctx.clip); dvObsPts(ctx, sg, 6); });
      return segs;
    }
    /* ضمنی: مارچینگ‌اسکوئرز */
    const G = 130, x0 = R.x0, x1 = R.x1, y0 = R.y0, y1 = R.y1, vals = [];
    for (let j = 0; j <= G; j++) { const row = []; for (let i = 0; i <= G; i++) { let v; try { v = eq.f({ x: x0 + (x1 - x0) * i / G, y: y0 + (y1 - y0) * j / G }); } catch (e) { v = NaN; } row.push(v); } vals.push(row); }
    let d = "", cnt = 0;
    const P = (i, j) => [x0 + (x1 - x0) * i / G, y0 + (y1 - y0) * j / G];
    const itp = (p, q, vp, vq) => { const t = vp / (vp - vq); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    const segsOut = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const v = [vals[j][i], vals[j][i + 1], vals[j + 1][i + 1], vals[j + 1][i]];
      if (v.some((q) => !isFinite(q))) continue;
      const pts = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], hit = [];
      for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; if ((v[k] < 0) !== (v[k2] < 0)) hit.push(itp(pts[k], pts[k2], v[k], v[k2])); }
      if (hit.length === 2) segsOut.push([hit[0], hit[1]]); else if (hit.length === 4) { segsOut.push([hit[0], hit[1]]); segsOut.push([hit[2], hit[3]]); }
    }
    /* پیوند دادنِ تکه‌ها به مسیرهای پیوسته */
    const key = (p) => Math.round(p[0] / (x1 - x0) * 1e5) + "," + Math.round(p[1] / (y1 - y0) * 1e5), map = {};
    segsOut.forEach((sg, i) => { sg.forEach((p) => { (map[key(p)] = map[key(p)] || []).push(i); }); });
    const used = new Array(segsOut.length).fill(false), paths = [];
    for (let i = 0; i < segsOut.length; i++) {
      if (used[i]) continue; used[i] = true;
      let chain = [segsOut[i][0], segsOut[i][1]];
      for (let dir = 0; dir < 2; dir++) {
        for (let g = 0; g < 4000; g++) {
          const end = chain[chain.length - 1], cand = (map[key(end)] || []).find((q) => !used[q]);
          if (cand == null) break; used[cand] = true;
          const sg = segsOut[cand], nxt = key(sg[0]) === key(end) ? sg[1] : sg[0]; chain.push(nxt);
        }
        chain.reverse();
      }
      paths.push(chain);
    }
    paths.forEach((ch) => { ctx.b.path(dvSvgPath(ctx, ch), col, dash, ctx.clip); dvObsPts(ctx, ch, 7); });
    return paths;
  }
  /* ---- دستورهای نمودار ---- */
  DV.fn = (S, a, raw) => {
    const fr = dvNeedFrame(S), o = dvParseEq(dvRw(a));
    const eq = dvCompileEq(o.rest);
    if (!eq) throw dvFail("fn: cannot parse equation");
    const col = o.col || dvColOf(a, "y"), lab = dvStrOf(a, 0), dom = o.dom;
    const it = { pts: [], fn: { kind: eq.kind, f: eq.f, dom: dom }, draw: null, imp: eq.kind === "imp" };
    if (eq.kind === "imp") it.ysamp = (xr) => { const h = Math.max(Math.abs(xr[0]), Math.abs(xr[1])) * 1.6 + 1, G = 90, out = []; for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const x0 = xr[0] + (xr[1] - xr[0]) * i / G, x1 = xr[0] + (xr[1] - xr[0]) * (i + 1) / G, y0 = -h + 2 * h * j / G, y1 = -h + 2 * h * (j + 1) / G, v = [eq.f({ x: x0, y: y0 }), eq.f({ x: x1, y: y0 }), eq.f({ x: x1, y: y1 }), eq.f({ x: x0, y: y1 })]; if (v.every(isFinite) && v.some((q) => q < 0) && v.some((q) => q >= 0)) out.push((y0 + y1) / 2); } return out.length ? [Math.min.apply(null, out), Math.max.apply(null, out)] : []; };
    it.draw = (x) => {
      const segs = dvDrawCurve(x, eq, dom, col, o.dash, o.domMark, o.domOpen);
      if (dom && o.domMark && eq.kind === "y") {
        [[dom[0], o.domOpen[0]], [dom[1], o.domOpen[1]]].forEach(([xv, op]) => { const yv = eq.f({ x: xv }); if (isFinite(yv)) { const q = x.T([xv, yv]); if (op) x.b.circ(q[0], q[1], 4.6, col, null); else x.b.dot(q[0], q[1], col, 4.4); } });
      }
      if (lab && segs.length) {
        const R = x.rng, all = [].concat.apply([], segs).filter((p) => p[0] >= R.x0 && p[0] <= R.x1 && p[1] >= R.y0 && p[1] <= R.y1);
        if (all.length) { const pick = all[Math.min(all.length - 1, Math.floor(all.length * 0.88))], q = x.T(pick); x.lab({ x: q[0], y: q[1], s: lab, sz: 14, c: col, dirs: [90, 60, 120, 0, 180], gap: 7, prio: 3 }); }
      }
    };
    S.items.push(it);
  };
  DV.curve = DV.fn;
  const dvLineOrig = DV.line;
  DV.line = (S, a, raw) => { if (/=/.test(dvRw(a) || "") && /[xy]/i.test(dvRw(a)) && !/^\s*[A-Z]/.test(dvRw(a))) return DV.fn(S, a, raw); return dvLineOrig(S, a, raw); };
  DV.vline = (S, a) => {
    dvNeedFrame(S);
    const m = /(?:x\s*=\s*)?(-?[\d.]+(?:\/\d+)?(?:\*?π|pi)?)/.exec(ttFigNum(dvRw(a) || ""));
    const v = m ? dvEval(m[1].replace(/π/g, "pi")) : NaN; if (!isFinite(v)) throw dvFail("vline: x=a");
    const lab = dvStrOf(a, 0), col = dvColOf(a, "b");
    S.items.push({ pts: [], xv: v, draw: (x) => { const R = x.rng, p = x.T([v, R.y0]), q = x.T([v, R.y1]); x.b.line(p[0], p[1], q[0], q[1], col, a.kv.solid != null || dvHasW(a, "solid") ? false : "d", x.clip); x.obs.push([p[0], p[1], q[0], q[1]]); if (lab) x.lab({ x: q[0], y: q[1], s: lab, sz: 14, c: col, dirs: [0, 180], gap: 5, prio: 3, fixed: null }); } });
  };
  DV.hline = (S, a) => {
    dvNeedFrame(S);
    const m = /(?:y\s*=\s*)?(-?[\d.]+(?:\/\d+)?)/.exec(ttFigNum(dvRw(a) || ""));
    const v = m ? dvEval(m[1]) : NaN; if (!isFinite(v)) throw dvFail("hline: y=a");
    const lab = dvStrOf(a, 0), col = dvColOf(a, "b");
    S.items.push({ pts: [], yv: v, draw: (x) => { const R = x.rng, p = x.T([R.x0, v]), q = x.T([R.x1, v]); x.b.line(p[0], p[1], q[0], q[1], col, dvHasW(a, "solid") ? false : "d", x.clip); x.obs.push([p[0], p[1], q[0], q[1]]); if (lab) x.lab({ x: q[0], y: q[1], s: lab, sz: 14, c: col, dirs: [90, 270], gap: 5, prio: 3 }); } });
  };
  /* ناحیه‌ی زیرِ منحنی یا بینِ دو منحنی */
  DV.area = (S, a) => {
    const fr = dvNeedFrame(S), o = dvParseEq(dvRw(a).replace(/\bbetween\b/i, "between ")), parts = o.rest.split(/\bbetween\b/i);
    const e1 = dvCompileEq(parts[0].replace(/\bfrom\b.*$/i, "").trim()), e2 = parts[1] ? dvCompileEq(parts[1].trim()) : null;
    if (!e1 || e1.kind !== "y") throw dvFail("area: need y=f(x)");
    let dom = o.dom;
    const fm = /\bfrom\s+(-?[\d.]+)\s+to\s+(-?[\d.]+)/i.exec(o.rest);
    if (!dom && fm) dom = [parseFloat(fm[1]), parseFloat(fm[2])];
    if (!dom) throw dvFail("area: need a range (from a to b)");
    const col = o.col || dvColOf(a, "g");
    S.items.push({ pts: [], xr: dom, fn: null, draw: (x) => {
      const n = 160, up = [], dn = [];
      for (let i = 0; i <= n; i++) { const xv = dom[0] + (dom[1] - dom[0]) * i / n; up.push([xv, e1.f({ x: xv })]); dn.push([xv, e2 && e2.kind === "y" ? e2.f({ x: xv }) : 0]); }
      if (!up.concat(dn).every((p) => isFinite(p[1]))) return;
      const pts = up.concat(dn.slice().reverse());
      x.b.fill("M" + pts.map((q) => { const p = x.T(q); return f1(p[0]) + " " + f1(p[1]); }).join("L") + "Z", col, x.clip);
      [dom[0], dom[1]].forEach((xv) => { const p = x.T([xv, e1.f({ x: xv })]), q = x.T([xv, e2 && e2.kind === "y" ? e2.f({ x: xv }) : 0]); x.b.line(p[0], p[1], q[0], q[1], col, "d"); });
    } });
  };
  /* نامعادله‌ی دومتغیره: سایه‌ی ناحیه + مرزِ چین/پیوسته */
  const dvNlIneqFn = DV.ineq;
  DV.ineq = (S, a) => {
    if (S.nl) return dvNlIneqFn(S, a);
    const fr = dvNeedFrame(S);
    let t = ttFigNum(dvRw(a) || "").replace(/≥|⩾|=>|>=/g, "≥").replace(/≤|⩽|<=|=</g, "≤");
    const o = dvParseEq(t), m = /^(.+?)([<>≤≥])(.+)$/.exec(o.rest);
    if (!m) throw dvFail("ineq: cannot parse");
    const lf = dvExpr(m[1], { x: 1, y: 1 }), rf = dvExpr(m[3], { x: 1, y: 1 });
    if (!lf || !rf) throw dvFail("ineq: bad expression");
    const op = m[2], strict = op === "<" || op === ">", pos = op === ">" || op === "≥", G = (e) => lf(e) - rf(e), col = o.col || dvColOf(a, "g");
    const explicit = /^\s*y\s*$/.test(m[1]) && !/\by\b/.test(m[3]) ? { kind: "y", f: dvExpr(m[3], { x: 1 }) } : (/^\s*x\s*$/.test(m[1]) && !/\bx\b/.test(m[3]) ? { kind: "x", fy: dvExpr(m[3], { y: 1 }) } : null);
    S.items.push({ pts: [], draw: (x) => {
      const R = x.rng, rows = 120, cols = 240, parts = [];
      for (let j = 0; j < rows; j++) {
        const yv = R.y0 + (R.y1 - R.y0) * (j + 0.5) / rows; let prevV = null, prevX = null, start = null; const runs = [];
        for (let i = 0; i <= cols; i++) {
          const xv = R.x0 + (R.x1 - R.x0) * i / cols; let g; try { g = G({ x: xv, y: yv }); } catch (e) { g = NaN; }
          const ok = isFinite(g) && (pos ? g > 0 : g < 0);
          if (prevV !== null) {
            const pOk = isFinite(prevV) && (pos ? prevV > 0 : prevV < 0);
            if (ok && !pOk) { start = isFinite(prevV) && isFinite(g) && prevV !== g ? prevX + (xv - prevX) * (0 - prevV) / (g - prevV) : xv; }
            else if (!ok && pOk && start !== null) { const e2 = isFinite(g) && prevV !== g ? prevX + (xv - prevX) * (0 - prevV) / (g - prevV) : prevX; runs.push([start, e2]); start = null; }
          } else if (ok) start = xv;
          prevV = g; prevX = xv;
        }
        if (start !== null) runs.push([start, R.x1]);
        runs.forEach((r) => { const p = x.T([Math.max(R.x0, r[0]), yv + (R.y1 - R.y0) / rows * 0.6]), q = x.T([Math.min(R.x1, r[1]), yv - (R.y1 - R.y0) / rows * 0.6]); if (q[0] > p[0]) parts.push("M" + f1(p[0]) + " " + f1(p[1]) + "H" + f1(q[0]) + "V" + f1(q[1]) + "H" + f1(p[0]) + "Z"); });
      }
      if (parts.length) x.b.fill(parts.join(""), col, x.clip, 0.24);
      const bd = explicit && explicit.kind === "y" ? { kind: "y", f: explicit.f } : (explicit ? { kind: "x", fy: explicit.fy } : { kind: "imp", f: G });
      dvDrawCurve(x, bd, null, col, strict ? "d" : false, false, null);
    } });
  };
  /* مماس بر نمودار */
  const dvTanOrig = DV.tangent;
  DV.tangent = (S, a) => {
    if (!/=/.test(dvRw(a) || "")) return dvTanOrig(S, a);
    const fr = dvNeedFrame(S), o = dvParseEq(dvRw(a).replace(/\bat\b.*$/i, "")), eq = dvCompileEq(o.rest), am = /\bat\s*(?:x\s*=\s*)?(-?[\d.]+(?:\/\d+)?(?:\*?π|pi)?)/i.exec(ttFigNum(dvRw(a)));
    if (!eq || eq.kind !== "y" || !am) throw dvFail("tangent: y=f(x) at x=a");
    const x0 = dvEval(am[1].replace(/π/g, "pi")), y0 = eq.f({ x: x0 }), h = 1e-5 * Math.max(1, Math.abs(x0)), m = (eq.f({ x: x0 + h }) - eq.f({ x: x0 - h })) / (2 * h);
    if (!isFinite(y0) || !isFinite(m)) throw dvFail("tangent: undefined");
    const lab = dvStrOf(a, 0), col = dvColOf(a, "p");
    S.items.push({ pts: [], xv: x0, yv: y0, draw: (x) => {
      const R = x.rng, p = x.T([R.x0, y0 + m * (R.x0 - x0)]), q = x.T([R.x1, y0 + m * (R.x1 - x0)]);
      x.b.line(p[0], p[1], q[0], q[1], col, false, x.clip); x.obs.push([p[0], p[1], q[0], q[1]]);
      const d = x.T([x0, y0]); x.b.dot(d[0], d[1], "y", 4.4);
      if (lab) x.lab({ x: d[0], y: d[1], s: lab, sz: 14, c: col, dirs: [60, 120, 0], gap: 7, prio: 3 });
    } });
  };
  /* برخوردِ دو نمودار: inter y=f y=g */
  const dvInterOrig = DV.inter;
  DV.inter = (S, a) => {
    if (!/=/.test(dvRw(a) || "")) return dvInterOrig(S, a);
    const fr = dvNeedFrame(S), eqs = (dvRw(a) || "").split(/\s{1,}(?=[yfgh]\s*(?:\(x\))?\s*=)/i).map((s) => dvCompileEq(s.trim())).filter((q) => q && q.kind === "y");
    if (eqs.length < 2) throw dvFail("inter: two y=f(x)");
    S.items.push({ pts: [], draw: (x) => {
      const R = x.rng, f = eqs[0].f, g = eqs[1].f, n = 800, roots = [];
      let pv = null;
      for (let i = 0; i <= n; i++) {
        const xv = R.x0 + (R.x1 - R.x0) * i / n, d = f({ x: xv }) - g({ x: xv });
        if (isFinite(d) && d === 0) { if (!roots.some((r) => Math.abs(r - xv) < 1e-6)) roots.push(xv); }
        else if (isFinite(d) && pv && isFinite(pv[1]) && pv[1] !== 0 && (pv[1] < 0) !== (d < 0) && Math.abs(d - pv[1]) < (R.y1 - R.y0)) {
          let lo = pv[0], hi = xv;
          for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2, dm = f({ x: mid }) - g({ x: mid }); if ((dm < 0) === (f({ x: lo }) - g({ x: lo }) < 0)) lo = mid; else hi = mid; }
          const rx = (lo + hi) / 2; if (!roots.some((r) => Math.abs(r - rx) < 1e-6)) roots.push(rx);
        }
        pv = [xv, d];
      }
      roots.slice(0, 6).forEach((rx) => { const ry = f({ x: rx }), q = x.T([rx, ry]); x.b.dot(q[0], q[1], "y", 4.6); x.lab({ x: q[0], y: q[1], s: "(" + dvN(Math.round(rx * 100) / 100) + "," + dvN(Math.round(ry * 100) / 100) + ")", sz: 12.5, c: "y", dirs: [45, 135, 315], gap: 7, prio: 3 }); });
    } });
  };
  /* نقطه در صفحه‌ی مختصات: مختصات و خط‌چین‌های تصویر */
  const dvDotOrig = DV.dot;
  DV.dot = (S, a) => {
    if (S.nl) { const w = a.w.filter((t) => isFinite(dvNumTok(t)) && !DV_PTS.test(t)); if (w.length) return DV.mark(S, a); }
    dvDotOrig(S, a);
    if (S.frame && S.frame.axes && !S.nl) {
      const { names } = dvNames(a.w), crd = dvHasW(a, "coords", "coord", "مختصات"), drop = dvHasW(a, "drop", "project");
      names.forEach((n) => {
        const p = S.P[n]; if (!p) return;
        if (crd) S.name[n] = n + "(" + dvN(Math.round(p[0] * 100) / 100) + "," + dvN(Math.round(p[1] * 100) / 100) + ")";
        if (drop) S.items.push({ pts: [], draw: (x) => { const R = x.rng, o = x.T(p), ax = x.T([p[0], Math.min(Math.max(0, R.y0), R.y1)]), ay = x.T([Math.min(Math.max(0, R.x0), R.x1), p[1]]); x.b.line(o[0], o[1], ax[0], ax[1], "g", "d"); x.b.line(o[0], o[1], ay[0], ay[1], "g", "d"); } });
      });
    }
  };

  /* ---------- تبدیل‌ها: قرینه، دوران، انتقال، تجانس ---------- */
  function dvPtArg(S, v) {
    v = String(v == null ? "" : v).trim();
    if (S.P[v]) return S.P[v];
    if (/^(origin|مبدا|مبدأ|o)$/i.test(v)) return [0, 0];
    const m = /^\(?\s*([^,،]+)[,،]\s*([^,،)]+?)\s*\)?$/.exec(v);
    if (m) { const x = dvEval(m[1]), y = dvEval(m[2]); if (isFinite(x) && isFinite(y)) return [x, y]; }
    return null;
  }
  function dvImgName(S, n) { let q = n + "'"; while (S.P[q]) q += "'"; return q; }
  function dvXform(S, a, f, what) {
    const names = dvNames(a.w).names.filter((n) => S.P[n]);
    if (!names.length) throw dvFail(what + ": no points");
    const col = dvColOf(a, "y"), outN = [];
    names.forEach((n) => { const q = dvImgName(S, n); dvDef(S, q, f(S.P[n]), true); outN.push(q); });
    if (names.length >= 3) { dvPolyDraw(S, outN, col, dvHasW(a, "dash"), null, true); S.lastPoly = outN.slice(); }
    else if (names.length === 2) dvPolyDraw(S, outN, col, dvHasW(a, "dash"), null, false);
    else dvAdd(S, [S.P[outN[0]]], (x) => { const p = x.T(S.P[outN[0]]); x.b.dot(p[0], p[1], col, 4.2); });
    S.col = S.col || {}; outN.forEach((q) => { S.col[q] = col; });
    if (dvHasW(a, "link", "arrows")) names.forEach((n, i) => { const p = S.P[n], q = S.P[outN[i]]; dvAdd(S, [p, q], (x) => { const u = x.T(p), v = x.T(q); x.b.line(u[0], u[1], v[0], v[1], "g", "d"); }); });
  }
  const dvReflF = (S, a) => {
    let ax = a.kv.axis != null ? a.kv.axis : (a.kv.over != null ? a.kv.over : a.kv["in"]);
    if (ax == null) { const w = a.w.find((t) => /^(x-?axis|y-?axis|محور_?x|محور_?y)$/i.test(t)); if (w) ax = /x/i.test(w) ? "x" : "y"; }
    if (ax == null) throw dvFail("reflect: axis=...");
    ax = String(ax).replace(/\s+/g, "");
    let P, Q;
    if (/^x(-?axis)?$/i.test(ax)) { P = [0, 0]; Q = [1, 0]; }
    else if (/^y(-?axis)?$/i.test(ax)) { P = [0, 0]; Q = [0, 1]; }
    else if (/^y=x$/i.test(ax)) { P = [0, 0]; Q = [1, 1]; }
    else if (/^y=-x$/i.test(ax)) { P = [0, 0]; Q = [1, -1]; }
    else if (/^x=/.test(ax)) { const v = dvEval(ax.slice(2)); if (!isFinite(v)) throw dvFail("reflect: x=a"); P = [v, 0]; Q = [v, 1]; }
    else if (/^y=/.test(ax)) { const v = dvEval(ax.slice(2)); if (!isFinite(v)) throw dvFail("reflect: y=a"); P = [0, v]; Q = [1, v]; }
    else { const nm = dvNames([ax]).names; if (nm.length === 2 && S.P[nm[0]] && S.P[nm[1]]) { P = S.P[nm[0]]; Q = S.P[nm[1]]; } else throw dvFail("reflect: bad axis"); }
    const d = V.unit(V.sub(Q, P));
    return { f: (p) => { const t = V.dot(V.sub(p, P), d), F = V.add(P, V.mul(d, t)); return V.sub(V.mul(F, 2), p); }, P: P, Q: Q };
  };
  DV.reflect = (S, a) => {
    const r = dvReflF(S, a);
    dvXform(S, a, r.f, "reflect");
    const P = r.P, Q = r.Q, d = V.unit(V.sub(Q, P));
    const isAx = S.frame && S.frame.axes, trivial = isAx && /^(x|y)(-?axis)?$/i.test(String(a.kv.axis != null ? a.kv.axis : a.kv.over != null ? a.kv.over : a.kv["in"] || "").replace(/\s+/g, ""));
    if (!trivial && (dvHasW(a, "showaxis", "axisline") || a.kv.axis != null || a.kv.over != null)) {
      const ts = Object.keys(S.P).map((n) => V.dot(V.sub(S.P[n], P), d));
      let lo = Math.min.apply(null, ts), hi = Math.max.apply(null, ts); const m = (hi - lo) * 0.12 + 0.3; lo -= m; hi += m;
      if (S.frame && S.frame.axes) { lo = -60; hi = 60; }
      const ps = [V.add(P, V.mul(d, lo)), V.add(P, V.mul(d, hi))];
      S.items.push({ pts: S.frame && S.frame.axes ? [] : ps, draw: (x) => { const u = x.T(ps[0]), v = x.T(ps[1]); x.b.line(u[0], u[1], v[0], v[1], "b", "d", x.clip); if (!isAx) x.obs.push([u[0], u[1], v[0], v[1]]); } });
    }
  };
  DV.rotate = (S, a) => {
    const c = dvPtArg(S, a.kv.about != null ? a.kv.about : (a.kv.center != null ? a.kv.center : "origin"));
    if (!c) throw dvFail("rotate: about=");
    let ang = dvNum(a.kv.angle != null ? a.kv.angle : a.kv.deg, NaN);
    if (!isFinite(ang)) { const w = a.w.find((t) => /^-?[\d.]+°?$/.test(t)); if (w) ang = parseFloat(w); }
    if (!isFinite(ang)) throw dvFail("rotate: angle=");
    if (dvHasW(a, "cw", "clockwise", "ساعتگرد")) ang = -ang;
    const co = Math.cos(ang * D2R), si = Math.sin(ang * D2R);
    dvXform(S, a, (p) => [c[0] + (p[0] - c[0]) * co - (p[1] - c[1]) * si, c[1] + (p[0] - c[0]) * si + (p[1] - c[1]) * co], "rotate");
  };
  DV.translate = (S, a) => {
    const by = dvPtArg(S, a.kv.by != null ? a.kv.by : a.kv.vec);
    if (!by) throw dvFail("translate: by=(dx,dy)");
    dvXform(S, a, (p) => [p[0] + by[0], p[1] + by[1]], "translate");
  };
  DV.dilate = (S, a) => {
    const c = dvPtArg(S, a.kv.center != null ? a.kv.center : (a.kv.about != null ? a.kv.about : "origin")), k = dvNum(a.kv.k != null ? a.kv.k : a.kv.ratio, NaN);
    if (!c || !isFinite(k) || k === 0) throw dvFail("dilate: center= k=");
    dvXform(S, a, (p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k], "dilate");
  };
  DV_PLOT_KW.reflect = DV_PLOT_KW.rotate = DV_PLOT_KW.translate = DV_PLOT_KW.dilate = 0;

  /* ---------- شکل‌های فضایی (تصویر مایل با یال‌های نامرئیِ خط‌چین) ---------- */
  Object.assign(DV_KW, { box: "box", "مکعب_مستطیل": "box", cuboid: "box", cube: "box", "مکعب": "box", pyramid: "pyramid", "هرم": "pyramid", prism: "prism", "منشور": "prism" });
  ["box", "pyramid", "prism"].forEach((k) => { DV_PLOT_KW[k] = 0; });
  const DV_OBL = { k: 0.5, a: 40 * D2R };
  const dvOb = (x, y, z) => [x + DV_OBL.k * y * Math.cos(DV_OBL.a), z + DV_OBL.k * y * Math.sin(DV_OBL.a)];
  const dvLbV = (S, a, key) => { const v = a.kv[key]; return v == null ? null : String(v); };
  function dvSolid(S, a, kind) {
    const col = dvColOf(a, "w"), nm = (a.w.filter((t) => DV_PTS.test(t)).join("").match(/[A-Z][0-9]*['′’]*/g) || []).map((x) => x.replace(/[′’]/g, "'"));
    let V3, E, hid, names, dims = [];
    const num = (k, d) => dvNum(a.kv[k], d);
    if (kind === "box") {
      const cube = /^(cube|مکعب)$/i.test(a.__kw || "");
      let w = num("w", NaN), d = num("d", NaN), h = num("h", NaN), s = num("side", num("a", NaN));
      if (isFinite(s)) { if (!isFinite(w)) w = s; if (!isFinite(d)) d = s; if (!isFinite(h)) h = s; }
      if (!isFinite(w)) w = isFinite(d) ? d : 4; if (!isFinite(d)) d = cube ? w : (isFinite(a.kv.d) ? 3 : 3); if (!isFinite(h)) h = cube ? w : 3;
      const L = { w: w, d: d, h: h };
      /* برای شکل: اگر عددها واقعی‌اند، نسبت‌ها حفظ می‌شود (با کران‌گذاری برای خوانایی) */
      const cl = (v, mn, mx) => Math.max(mn, Math.min(mx, v)), mxv = Math.max(w, d, h);
      const W = cl(w / mxv * 5, 2, 5), D = cl(d / mxv * 5, 1.6, 5), H = cl(h / mxv * 5, 2, 5);
      names = nm.length >= 8 ? nm.slice(0, 8) : "ABCDEFGH".split("");
      V3 = [[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0], [0, 0, H], [W, 0, H], [W, D, H], [0, D, H]];
      E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
      hid = { "0,3": 1, "2,3": 1, "3,7": 1 };
      if (a.kv.w != null || a.kv.side != null || a.kv.a != null) dims.push([0, 1, dvLbV(S, a, "w") != null ? dvLbV(S, a, "w") : dvLbV(S, a, "side") != null ? dvLbV(S, a, "side") : dvLbV(S, a, "a")]);
      if (a.kv.d != null || a.kv.side != null || a.kv.a != null) dims.push([1, 2, a.kv.d != null ? dvLbV(S, a, "d") : (dvLbV(S, a, "side") != null ? dvLbV(S, a, "side") : dvLbV(S, a, "a"))]);
      if (a.kv.h != null || a.kv.side != null || a.kv.a != null) dims.push([1, 5, a.kv.h != null ? dvLbV(S, a, "h") : (dvLbV(S, a, "side") != null ? dvLbV(S, a, "side") : dvLbV(S, a, "a"))]);
    } else if (kind === "pyramid" || kind === "prism") {
      const n = Math.round(num("n", num("sides", 4)));
      if (n !== 3 && n !== 4) throw dvFail(kind + ": n=3 or 4");
      const h = num("h", 4), side = num("side", num("base", 4));
      const W = 4.2, H = 4.6, D = n === 4 ? 3.2 : 3.2;
      const base = n === 4 ? [[0, 0, 0], [W, 0, 0], [W, D, 0], [0, D, 0]] : [[0, 0, 0], [W, 0, 0], [W / 2, D, 0]];
      if (kind === "pyramid") {
        const cx = base.reduce((s2, p) => s2 + p[0], 0) / n, cy = base.reduce((s2, p) => s2 + p[1], 0) / n;
        V3 = base.concat([[cx, cy, H]]);
        names = nm.length >= n + 1 ? nm.slice(0, n + 1) : (n === 4 ? ["A", "B", "C", "D", "S"] : ["A", "B", "C", "S"]);
        E = []; for (let i = 0; i < n; i++) { E.push([i, (i + 1) % n]); E.push([i, n]); }
        hid = n === 4 ? { "2,3": 1, "0,3": 1, "3,4": 1 } : { "0,2": 1 };
        if (a.kv.h != null) dims.push([n, -1, dvLbV(S, a, "h")]);
        if (a.kv.side != null || a.kv.base != null) dims.push([0, 1, dvLbV(S, a, "side") != null ? dvLbV(S, a, "side") : dvLbV(S, a, "base")]);
      } else {
        V3 = base.concat(base.map((p) => [p[0], p[1], H]));
        names = nm.length >= 2 * n ? nm.slice(0, 2 * n) : (n === 4 ? "ABCDEFGH".split("") : "ABCDEF".split(""));
        E = []; for (let i = 0; i < n; i++) { E.push([i, (i + 1) % n]); E.push([n + i, n + (i + 1) % n]); E.push([i, n + i]); }
        hid = n === 4 ? { "0,3": 1, "2,3": 1, "3,7": 1 } : { "0,2": 1 };
        if (a.kv.h != null) dims.push([1, n + 1, dvLbV(S, a, "h")]);
        if (a.kv.side != null || a.kv.base != null) dims.push([0, 1, dvLbV(S, a, "side") != null ? dvLbV(S, a, "side") : dvLbV(S, a, "base")]);
      }
    }
    const P2 = V3.map((p) => dvOb(p[0], p[1], p[2]));
    names.forEach((n, i) => { if (S.P[n]) throw dvFail("solid: name in use " + n); dvDef(S, n, P2[i], true); });
    const hk = (i, j) => (hid[i + "," + j] || hid[j + "," + i]) ? 1 : 0;
    E.forEach(([i, j]) => { dvInc(S, names[i], P2[j]); dvInc(S, names[j], P2[i]); });
    const cen = P2.reduce((s2, p) => [s2[0] + p[0] / P2.length, s2[1] + p[1] / P2.length], [0, 0]);
    dvAdd(S, P2, (x) => {
      E.forEach(([i, j]) => { const u = x.T(P2[i]), v = x.T(P2[j]); x.seg(u, v, col, hk(i, j) ? "d" : false); });
      dims.forEach(([i, j, txt]) => {
        if (txt == null || txt === "") return;
        let u, v;
        if (j < 0) { const top = x.T(P2[i]); const bb = V3[i]; const foot = x.T(dvOb(bb[0], bb[1], 0)); u = foot; v = top; x.b.line(u[0], u[1], v[0], v[1], "g", "d"); }
        else { u = x.T(P2[i]); v = x.T(P2[j]); }
        const m = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2], c0 = x.T(cen), dir = Math.atan2(-(m[1] - c0[1]), m[0] - c0[0]) / D2R;
        x.lab({ x: m[0], y: m[1], s: String(txt), sz: 15, c: "y", dirs: [dir, dir + 40, dir - 40], gap: 4, prio: 4 });
      });
    });
    S.solid = true;
  }
  DV.box = (S, a, raw) => { dvSolid(S, a, "box"); };
  DV.pyramid = (S, a) => dvSolid(S, a, "pyramid");
  DV.prism = (S, a) => dvSolid(S, a, "prism");

  /* شکل را به HTML تبدیل می‌کند؛ اگر کد ناشناخته یا خراب بود null */
  function ttFigHtml(fg, still) {
    if (fg.draw) return ttDrawHtml(fg, still);
    const code = ttFigKey(fg.code);
    const fn = code ? TT_SHAPES[code] : null;
    if (!fn) { ttFigWarn(fg.code, "unknown shape code"); return null; }
    const ar = ttFigArgs(fg.args || "");
    const b = figB();
    try { fn(b, ar.pos, ar.kv, ar.pairs); } catch (e) { ttFigWarn(fg.code, "shape failed: " + (e && e.message)); return null; }
    const o = b.out();
    if (!o.S && !o.T) { ttFigWarn(fg.code, "empty shape (bad arguments)"); return null; }
    const cap = fg.cap ? '<figcaption>' + esc(faFix(faNum(fg.cap))) + "</figcaption>" : "";
    return '<figure class="tt-fig"><svg class="tt-fg' + (still ? " still" : "") + '" viewBox="0 0 300 220" role="img" aria-label="' + esc(fg.cap || "شکل") + '" xmlns="http://www.w3.org/2000/svg"><g class="rg">' + o.S + "</g>" + o.T + "</svg>" + cap + "</figure>";
  }
  /* ---- هیچ نوشته‌ای روی خط نیفتد: خط‌های شکل از خود SVG خوانده می‌شود و نوشته‌ای که به خط یا نوشته‌ی دیگر خورده، به نزدیک‌ترین جای خالی می‌رود ---- */
  function figGeo(svg) {
    const segs = [], num = (s) => (s.match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).map(Number);
    svg.replace(/<defs>[\s\S]*?<\/defs>/g, "").replace(/<path class="(c[^"]*)" d="([^"]*)"/g, (m, cls, d) => {
      const th = cls.indexOf(" gr") >= 0;
      let x = 0, y = 0, sx = 0, sy = 0;
      const to = (a, b) => { if (!th) segs.push([x, y, a, b]); x = a; y = b; };
      (d.match(/[A-Za-z][^A-Za-z]*/g) || []).forEach((t) => {
        const c = t.charAt(0), n = num(t.slice(1)), rel = c === c.toLowerCase();
        if (c === "M" || c === "m") { x = (rel ? x : 0) + n[0]; y = (rel ? y : 0) + n[1]; sx = x; sy = y; for (let i = 2; i + 1 < n.length; i += 2) to((rel ? x : 0) + n[i], (rel ? y : 0) + n[i + 1]); }
        else if (c === "L" || c === "l") for (let i = 0; i + 1 < n.length; i += 2) to((rel ? x : 0) + n[i], (rel ? y : 0) + n[i + 1]);
        else if (c === "H" || c === "h") to((rel ? x : 0) + n[0], y);
        else if (c === "V" || c === "v") to(x, (rel ? y : 0) + n[0]);
        else if (c === "Z" || c === "z") to(sx, sy);
        else if (c === "A" || c === "a") for (let i = 0; i + 6 < n.length; i += 7) {
          /* کمان بیضی به پاره‌خط‌های کوتاه */
          let rx = Math.abs(n[i]) || 1e-6, ry = Math.abs(n[i + 1]) || 1e-6; const x2 = (rel ? x : 0) + n[i + 5], y2 = (rel ? y : 0) + n[i + 6], x1 = x, y1 = y;
          const u = (x1 - x2) / 2 / rx, v = (y1 - y2) / 2 / ry, q = Math.hypot(u, v); if (q > 1) { rx *= q; ry *= q; }
          const a = (x1 - x2) / 2 / rx, b = (y1 - y2) / 2 / ry, w = a * a + b * b, k = (n[i + 3] === n[i + 4] ? -1 : 1) * Math.sqrt(Math.max(0, 1 / (w || 1e-9) - 1));
          const cx = (x1 + x2) / 2 + k * b * rx, cy = (y1 + y2) / 2 - k * a * ry;
          const t1 = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx); let dt = Math.atan2((y2 - cy) / ry, (x2 - cx) / rx) - t1;
          if (n[i + 4] && dt < 0) dt += 2 * Math.PI; if (!n[i + 4] && dt > 0) dt -= 2 * Math.PI;
          const N = Math.max(3, Math.min(40, Math.ceil(Math.abs(dt) * Math.max(rx, ry) / 7)));
          for (let j = 1; j <= N; j++) to(cx + rx * Math.cos(t1 + dt * j / N), cy + ry * Math.sin(t1 + dt * j / N));
        }
      });
      return m;
    });
    const un = (s) => s.replace(/&[a-z#0-9]+;/gi, "x"), labs = [];
    svg.replace(/<text class="([^"]*)" x="(-?[\d.]+)" y="(-?[\d.]+)"(?: font-size="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g, (m, cls, x, y, sz, s) => {
      const z = Number(sz) || 16, w = dvTextW(un(s), z), n = / n\b/.test(cls), ea = / ea\b/.test(cls), sa = / sa\b/.test(cls), X = Number(x), Y = Number(y);
      /* FIG_DCSS: در متن چپ‌به‌راست، ea یعنی شروع از x و sa یعنی پایان در x؛ در بقیه برعکس است */
      const rtl = !n && dvIsAr(s), x0 = ea || sa ? ((n ? ea : rtl ? ea : sa) ? X : X - w) : X - w / 2;
      labs.push({ m: m, x: X, y: Y, r: [x0, Y - z * 0.78, x0 + w, Y + z * (/[gjpqy]/.test(s) || (rtl && /[^\d۰-۹\s.٫=؟?]/.test(s)) ? 0.26 : 0.06)] });
      return m;
    });
    return { segs: segs, labs: labs };
  }
  const figHit = (r, g, me, pad) => {
    const q = [r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad];
    let c = 0;
    for (let i = 0; i < g.segs.length; i++) { const s = g.segs[i]; if (Math.max(s[0], s[2]) < q[0] || Math.min(s[0], s[2]) > q[2] || Math.max(s[1], s[3]) < q[1] || Math.min(s[1], s[3]) > q[3]) continue; c += dvClip(s, q); }
    for (let i = 0; i < g.labs.length; i++) { if (i === me) continue; const o = g.labs[i].r, w = Math.min(q[2], o[2]) - Math.max(q[0], o[0]), h = Math.min(q[3], o[3]) - Math.max(q[1], o[1]); if (w > 0 && h > 0) c += 4 + Math.min(w, h) * 2; }
    return c;
  };
  /* ---- مقدارِ خواسته‌شده «؟» است، نه x: فقط وقتی خود سؤال هم از آن حرف استفاده نکرده باشد ---- */
  function figAsk(s, q) {
    if (!q || typeof q.text !== "string" || /\b(?:axes|numline|fn|ineq|curve|area|tangent|vline|hline)\b/i.test(s)) return s;
    const said = (q.text + " " + (Array.isArray(q.options) ? q.options.join(" ") : "")).replace(/\\[a-z]+/gi, " "), TOK = /((?:^|[\s,(;])([^\s,(;="]{1,12})\s*=\s*|")([a-zαβγθ])(°?)(?=\s*(?:"|,|;|\)|\s|$))/g, seen = {};
    const skip = (k) => /^(?:fill|col|color|c|style|mark|show|n|cols)$/.test(k || "");
    s.replace(TOK, (m, a, k, v) => { if (!skip(k)) seen[v] = (seen[v] || 0) + 1; return m; });
    Object.keys(seen).forEach((v) => {
      if (seen[v] > 1 || new RegExp("\\d\\s*" + v + "(?![A-Za-z])|(?:^|[^A-Za-z])" + v + "\\s*[+\\-*/^]").test(s) || new RegExp("(?:^|[^A-Za-z])" + v + "(?![A-Za-z])", "i").test(said)) delete seen[v];
    });
    return s.replace(TOK, (m, a, k, v) => (!skip(k) && seen[v] ? a + "?" : m));
  }
  /* جای نوشته‌هایی که به خط خورده‌اند کمی عوض می‌شود */
  const FIG_PLAIN = /^\s*(?:draw|fig\s+(?:tri|square|rect|rhombus|parallel|trapezoid|circle|sector|angle))/i;
  function figTidy(svg, spec) {
    if (!FIG_PLAIN.test(spec) || /\b(?:axes|numline)\b/i.test(spec)) return svg;
    const g = figGeo(svg);
    if (g.labs.length > 40 || g.segs.length > 1500) return svg;
    g.labs.forEach((l, i) => {
      if (figHit(l.r, g, i, 1.3) < 0.5) return;
      for (let d = 2; d <= 30; d += 2) for (let k = 0; k < 16; k++) {
        const t = k * Math.PI / 8, dx = d * Math.cos(t), dy = d * Math.sin(t), r = [l.r[0] + dx, l.r[1] + dy, l.r[2] + dx, l.r[3] + dy];
        if (figHit(r, g, i, 2) > 0) continue;
        const n = l.m.replace(/ x="[^"]*" y="[^"]*"/, ' x="' + f1(l.x + dx) + '" y="' + f1(l.y + dy) + '"');
        svg = svg.replace(l.m, () => n); l.r = r;
        return;
      }
    });
    return svg;
  }
  /* ---- شکل‌های آماده‌ی قدیمی (fig tri, rhombus, …) اندازه‌ی واقعی نداشتند؛ همان داده‌ها با موتور دقیق کشیده می‌شود ---- */
  function figLegacy(s) {
    const m = /^\s*fig\s+(tri|tri_right|tri_eq|tri_iso|square|rect|rhombus|parallelogram|trapezoid|segment|circle)\s*\(([\s\S]*)\)\s*$/i.exec(s);
    if (!m) return s;
    const t = m[1].toLowerCase(), N = [], k = {};
    let bad = false;
    m[2].split(/[,،;؛]/).forEach((p) => {
      p = p.trim(); if (!p) return;
      const q = /^([^=]+?)\s*=\s*(.+)$/.exec(p);
      if (q) { const v = q[2].replace(/["'«»\u0001]/g, "").trim(); k[q[1].trim().toLowerCase()] = v; if (/^[A-Z]$/.test(q[1].trim())) k["@" + q[1].trim()] = v; }
      else if (/^[A-Z][0-9]?'*$/.test(p)) N.push(p); else bad = true;
    });
    if (bad) return s;
    "ABCD".split("").forEach((c, i) => { if (N.length <= i) N.push(N.indexOf(c) < 0 ? c : "KLMN"[i]); });
    const q = (v) => (/\s/.test(v) ? '"' + v + '"' : v), kv = (n, v) => (v == null || v === "" ? "" : " " + n + "=" + q(v)), [A, B, C, D] = N, T = A + " " + B + " " + C;
    const pick = (...n) => { for (const x of n) if (k[x] != null) return k[x]; return null; };
    const sides = kv(A + B, k.ab) + kv(B + C, k.bc) + kv(C + A, pick("ca", "ac")), angs = [A, B, C].map((n, i) => kv(n, pick("ang" + "abc"[i], "@" + n))).join("");
    const X4 = A + " " + B + " " + C + " " + D, diag = k.diag != null ? " ; seg " + A + " " + C + (/[\d?xX]/.test(k.diag) ? ' "' + k.diag + '"' : "") : "";
    if (t === "tri") return "draw tri " + (k.h != null || k.base != null ? C + " " + A + " " + B + (k.ab == null ? kv("base", k.base) : "") : T) + sides + angs + kv("h", k.h);
    if (t === "tri_right") return "draw tri " + T + " " + B + "=90" + sides + angs.replace(new RegExp(" " + B + "=\\S+"), "");
    if (t === "tri_eq") return "draw tri " + C + " " + A + " " + B + " equilateral" + kv(A + B, pick("side", "ab", "bc", "ca", "ac")) + kv("h", k.h);
    if (t === "tri_iso") {
      if (k.ab != null && k.leg == null && k.side == null && (k.bc != null || k.ac != null || k.ca != null)) return "draw tri " + T + " iso " + (k.bc != null && k.bc === k.ab ? B + sides : A + kv(A + B, k.ab) + kv(B + C, k.bc)) + angs + kv("h", k.h);
      return "draw tri " + C + " " + A + " " + B + " iso " + C + kv(C + A, pick("leg", "side", "ac", "ca", "bc")) + kv("base", pick("base", "ab")) + angs + kv("h", k.h);
    }
    if (t === "square") return "draw square " + X4 + kv("side", pick("side", "a", "ab", "w")) + diag;
    if (t === "rect") return "draw rect " + X4 + kv("w", pick("w", "ab", "base", "length", "l")) + kv("h", pick("h", "bc", "height", "width")) + diag;
    if (t === "rhombus") return "draw rhombus " + X4 + (k.d1 != null && k.d2 != null ? kv("d1", k.d1) + kv("d2", k.d2) : kv("side", pick("side", "ab")) + kv("angle", k.angle));
    if (t === "parallelogram") return "draw parallelogram " + X4 + kv("base", pick("base", "ab", "b")) + kv("side", pick("side", "bc")) + kv("h", k.h) + kv("angle", k.angle);
    if (t === "trapezoid") return "draw trapezoid " + X4 + kv("b1", pick("b1", "ab", "base")) + kv("b2", pick("b2", "cd", "top")) + kv("h", k.h) + kv("leg", k.leg);
    if (t === "segment") {
      const n = N.slice(0, Math.max(2, m[2].split(/[,،;؛]/).filter((p) => /^\s*[A-Z][0-9]?'*\s*$/.test(p)).length)), P = [0], L = [];
      for (let i = 0; i + 1 < n.length; i++) { const v = k[(n[i] + n[i + 1]).toLowerCase()], x = parseFloat(String(v == null ? "" : ttFigNum(v))); L.push(v == null && n.length === 2 ? k.len : v); P.push(P[i] + (x > 0 ? x : 4)); }
      const all = k[(n[0] + n[n.length - 1]).toLowerCase()];
      return "draw " + n.map((x, i) => x + "(" + P[i] + ",0)").join(" ") + n.slice(1).map((x, i) => " ; seg " + n[i] + " " + x + (L[i] != null ? ' "' + L[i] + '"' : "")).join("") + (n.length > 2 && all != null ? " ; side " + n[0] + " " + n[n.length - 1] + ' "' + all + '"' : "") + " ; dot " + n.join(" ");
    }
    /* circle */
    const O = /^\s*[A-Z]/.test(m[2]) ? A : "O", num = (v) => { const x = parseFloat(ttFigNum(v || "")); return x > 0 ? x : 5; }, e = "PQRS".split("").filter((c) => c !== O);
    if (k.d != null) return "draw circle " + O + " r=" + num(k.d) / 2 + " " + e[0] + "@180 " + e[1] + "@0 ; hide " + e[0] + " " + e[1] + " ; diameter " + e[0] + " " + e[1] + ' "' + k.d + '"';
    return "draw circle " + O + " r=" + num(k.r) + (k.r != null ? " " + e[0] + "@32 ; hide " + e[0] + " ; radius " + O + " " + e[0] + ' "' + k.r + '"' : "");
  }
  /* دستوری که قبل از کشیدن کامل می‌شود */
  const figSpec = (s) => {
    s = figLegacy(s.replace(/([;\n])\s*(?:draw|fig)\s+(?=[a-z])/gi, "$1 "));
    /* جسم‌های گرد فقط به شکل آماده هست */
    s = s.replace(/^\s*draw\s+(cylinder|cone|sphere)\b([^;]*)$/i, (m, n, r) => { const k = r.match(/[A-Za-z]+\s*=\s*(?:"[^"]*"|[^\s,;"]+)/g) || []; return "fig " + n.toLowerCase() + "(" + k.map((x) => x.replace(/"/g, "").replace(/\s*=\s*/, "=")).join(",") + ")"; });
    /* دایره‌ی تنها: شعاعش هم کشیده می‌شود، وگرنه عدد هیچ‌جا دیده نمی‌شود */
    s = s.replace(/^\s*draw\s+circle\s+([A-Z])\s+r\s*=\s*("[^"]*"|[^\s;"]+(?:\s*(?:cm|m|mm|km|سانتی‌?متر|متر))?)\s*$/i, (m, o, r) => { const v = r.replace(/"/g, ""), e = o === "P" ? "Q" : "P"; return "draw circle " + o + " r=" + (parseFloat(ttFigNum(v)) || 5) + " " + e + "@32 ; hide " + e + " ; radius " + o + " " + e + ' "' + v + '"'; });
    /* کسرِ زیر شکل جواب را لو می‌دهد؛ در سؤال فقط خود شکل می‌آید */
    return s.replace(/^(\s*fig\s+frac(?:_bar)?\s*\()([^()]*)\)/i, (m, a, b) => (/show\s*=/.test(b) ? m : a + b + ",show=0)"));
  };
  const FIG_DCSS = (r) => r + ".c{fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}" + r + ".c.d{stroke-width:1.8;stroke-dasharray:6 5}" + r + ".c.th,"+ r + ".c.mn{stroke-width:1.4}" + r + ".c.tk{stroke-width:4.4}" +
    r + ".fl{stroke:none;fill-opacity:.18}" + r + ".t{unicode-bidi:plaintext;font-family:Vazirmatn,Tahoma,sans-serif;font-size:16px;font-weight:700;text-anchor:middle;stroke:none}" +
    r + ".t.n{direction:ltr;unicode-bidi:embed}" + r + ".t.ea{text-anchor:end}" + r + ".t.sa{text-anchor:start}" + r + ".t.n.ea{text-anchor:start}" + r + ".t.n.sa{text-anchor:end}" +
    [["w", "#1B2A23"], ["y", "#A85A00"], ["g", "#14684A"], ["p", "#B83A33"], ["b", "#1D62A8"]].map((c) => r + ".c." + c[0] + "{stroke:" + c[1] + "}" + r + ".t." + c[0] + "," + r + ".dt." + c[0] + "," + r + ".fl." + c[0] + "{fill:" + c[1] + "}").join("") +
    r + ".c.w.mn{stroke:#6B7A72}" + r + ".c.gr{stroke-width:1;stroke:#D5DDD8}" + r + ".c.gd{stroke-width:1;stroke:#9AA8A0;stroke-dasharray:3 4}";
const num = (t) => { const s = ttFigNum(String(t == null ? "" : t)).replace(/\$|\\text\{[^}]*\}|°/g, "").replace(/[^\d.\-\/]+/g, " ").trim(); return /^-?\d+(?:\.\d+)?$/.test(s) ? parseFloat(s) : null; };
/* spec as the model wrote it -> { s, svg } or null */
function render(raw) {
  let s = String(raw == null ? "" : raw).replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim().replace(/^\[\[\s*/, "").replace(/\s*\]\]$/, "").replace(/\s*\n\s*/g, " ; ").trim();
  if (!s || s.length > 1400 || /\]\]|\[\[/.test(s)) return null;
  s = s.replace(/^(?:fig|figure|shape)\s*[:：]?\s*(?=(?:draw)\b)/i, "");
  if (!/^draw\b/i.test(s)) {
    s = s.replace(/^(?:fig|figure|shape)\s*[:：]?\s*/i, "");
    s = (/^[A-Za-z_]+\s*\(/.test(s) && ttFigKey(/^[A-Za-z_]+/.exec(s)[0]) ? "fig " : "draw ") + s;
  }
  TT_FIG_LOG.length = 0;
  let h = null;
  try { const p = ttFigParse("[[" + figSpec(s) + "]]"); if (p && !p.bad) { p.cap = ""; h = ttFigHtml(p, true); } } catch (e) { return null; }
  if (!h || TT_FIG_LOG.length || /NaN|Infinity|undefined/.test(h)) return null;
  const m = /<svg[\s\S]*<\/svg>/.exec(h);
  return m && m[0].length <= 300000 ? { s, svg: figTidy(m[0], s) } : null;
}
const PLAIN = /^draw\s+(?:tri|poly|seg|line|ray|circle|arc|sector|angle|rect|square|rhombus|parallelogram|trapezoid|kite|regpoly|box|prism|pyramid|[A-Z]\s*[=(])|^fig\s+(?:tri|square|rect|rhombus|parallel|trapezoid|circle|sector|angle|segment|cube|box|cylinder|cone|sphere)/i;
/* numbers of a triangle must belong to a real triangle (a model can write 1, 1, 9) */
function triOk(s) {
  for (const st of s.split(";")) {
    const m = /^\s*(?:draw\s+)?tri\s+([A-Z])\s*([A-Z])\s*([A-Z])\b(.*)$/i.exec(st);
    if (!m) { const r = /^fig\s+tri_right\s*\((.*)\)/i.exec(st); if (r) { const v = (ttFigNum(r[1]).match(/=\s*\d+(?:\.\d+)?(?=\s*(?:,|$))/g) || []).map((x) => parseFloat(x.slice(1))).sort((a, b) => a - b); if (v.length === 3 && Math.abs(v[0] * v[0] + v[1] * v[1] - v[2] * v[2]) > 0.03 * v[2] * v[2]) return false; } continue; }
    const N = [m[1], m[2], m[3]], K = { s: {}, A: {}, eq: [] }; let n = 0;
    for (const g of ttFigNum(m[4]).matchAll(/(?:^|\s)([A-Z]{1,2})=(\d+(?:\.\d+)?)(?:°|cm|m|mm)?(?=\s|$)/g)) {
      const v = parseFloat(g[2]);
      if (g[1].length === 1) { const i = N.indexOf(g[1]); if (i < 0) return false; if (!(v > 0 && v < 180)) return false; K.A["abc"[i]] = v; n++; }
      else { const i = N.findIndex((x) => g[1].indexOf(x) < 0); if (i < 0 || N.indexOf(g[1][0]) < 0 || N.indexOf(g[1][1]) < 0 || !(v > 0)) return false; K.s["abc"[i]] = v; n++; }
    }
    const A = Object.values(K.A), S = Object.values(K.s), sum = A.reduce((a, b) => a + b, 0);
    if (A.length === 3 ? Math.abs(sum - 180) > 0.6 : sum >= 179.9) return false;
    const iso = /\b(?:iso|isosceles)\b(?:\s+([A-Z])(?![A-Z=]))?/.exec(m[4]), eqt = /\bequilateral\b/.test(m[4]);
    if (iso) { const ap = Math.max(0, N.indexOf(iso[1])), ks = ["a", "b", "c"]; K.eq.push([ks[(ap + 1) % 3], ks[(ap + 2) % 3]]); }
    if (eqt) K.eq.push(["a", "b"], ["b", "c"], ["a", "c"]);
    for (const [x, y] of K.eq) if ((K.s[x] && K.s[y] && Math.abs(K.s[x] / K.s[y] - 1) > 0.02) || (K.A[x] && K.A[y] && Math.abs(K.A[x] - K.A[y]) > 0.6)) return false;
    if (S.length && n + K.eq.length >= 3) {
      const r = dvTriSolve(K);
      if (!r) return false;
      const sA = r.A, sS = r.s, R = Math.PI / 180, k0 = Object.keys(K.s)[0], q = sS[k0] / Math.sin(sA[k0] * R);
      for (const k of ["a", "b", "c"]) { if (!(sA[k] > 0) || Math.abs(sS[k] / (q * Math.sin(sA[k] * R)) - 1) > 0.03) return false; }
      if (Math.abs(sA.a + sA.b + sA.c - 180) > 1) return false;
    }
  }
  return true;
}
/* is the figure usable for this question? Returns { k: "d", s } or null. A figure that already shows the asked number is refused. */
function check(raw, q) {
  const r = render(raw);
  if (!r || !triOk(figSpec(r.s))) return null;
  if (q && q.type === "mcq" && Array.isArray(q.options) && PLAIN.test(r.s) && !/\b(?:axes|numline|fn)\b/i.test(r.s)) {
    const ans = num(q.options[q.correct]);
    if (ans != null) {
      const labs = (r.svg.match(/<text[^>]*>[\s\S]*?<\/text>/g) || []).map((t) => num(t.replace(/<[^>]+>/g, "")));
      const said = ttFigNum(String(q.text || "")).match(/\d+(?:\.\d+)?/g) || [];
      if (labs.indexOf(ans) >= 0 && !said.some((x) => parseFloat(x) === ans)) return null;
    }
  }
  return { k: "d", s: figAsk(r.s, q) };
}
/* does the question's text point at a picture? (then it is useless without one) */
const needs = (t) => /(?:شکل|تصویر|نمودار|عکس|جدول|نقشه|مدار)\s*(?:ِ|‌ی|ی)?\s*(?:زیر|بالا|رو\s*به\s*رو|روبه‌?رو|مقابل|داده‌?\s?شده|نشان\s*داده)|(?:با\s+توجه\s+به|طبق|مطابق(?:\s+با)?|براساس|بر\s*اساس)\s+(?:این\s+)?(?:شکل|تصویر|نمودار|عکس)(?![ء-ی‌])|در\s+این\s+(?:شکل|تصویر|نمودار|عکس)(?![ء-ی‌])|در\s+(?:شکل|تصویر|نمودار|عکس)\s*[،,:؛(۰-۹0-9]|\b(?:figure|diagram|graph|picture|image|chart)\s+(?:above|below|shown)|\bshown\s+(?:above|below|in the)/i.test(String(t || ""));
function svg(s, q) {
  const r = render(typeof s === "string" ? figAsk(s, q) : s);
  return r ? r.svg.replace('class="tt-fg still"', 'class="qf-d"').replace(/ style="--d:[^";]*(;fill-opacity:[^"]*)?"/g, (x, o) => (o ? ' style="' + o.slice(1) + '"' : "")) : "";
}
const GUIDE = [
  'FIGURES. A question may also have "fig": a short drawing command (a JSON string). The site draws it exactly and the student sees the drawing above the question.',
  "Use a figure only when a picture is a natural part of that question: geometry, angles, graphs, coordinates, number line, fractions as shapes, charts, clock, solids, forces, circuits, atom, sets. For such topics give a figure to about half of the questions. For topics that do not need pictures use none at all.",
  'When a question has "fig", its text may say "در شکل زیر" and must be solvable from the text plus the figure. A question without "fig" must never mention a figure.',
  "Every number in the figure must be the true value from the question. NEVER show the asked value in the figure: write it as ? (for example C=?). Use a letter such as x only when the question text itself uses that letter ('find x'). Use only these commands, exactly in this form (one command, or several draw commands joined by ;):",
  "- triangle from its real sizes: draw tri A B C AB=6 AC=? B=90 BC=8 | draw tri A B C A=40 B=75 C=? | isosceles with apex A: draw tri A B C iso A AB=5 BC=6 | equilateral: draw tri A B C equilateral AB=4 | with base and height: draw tri A B C base=10 h=6",
  "- after a triangle you may add: ; alt A H (height) ; median A M ; bis A D (angle bisector) ; mid M A B ; on P A B 0.4 (point on AB) ; seg M N",
  "- quadrilaterals: draw rect A B C D w=8 h=5 | draw square A B C D side=4 | draw rhombus A B C D d1=8 d2=6 | draw parallelogram A B C D base=8 side=5 angle=60 | draw trapezoid A B C D b1=10 b2=6 h=4 ; then optionally ; seg A C",
  "- regular polygon: draw regpoly 6 side=3",
  '- any points: draw A(0,0) B(6,0) C(7,4) ; poly A B C ; angle A B C "?" ; side A B "6"',
  '- circle (numbers after @ are positions in degrees): draw circle O r=5 A@20 B@140 ; radius O A "5" ; radius O B ; angle A O B "120°" | chord A B | sector: fig sector(deg=90,r=4)',
  "- angle: fig angle(deg=65) ; parallel lines and a transversal: fig parallel(d1,d2,t,a1=70°,a2=?,mark=alt) (mark = alt, corr or co)",
  "- coordinates and graphs: draw axes x=-4..4 y=-3..6 ; fn y=x^2-2 | draw axes x=-5..5 y=-5..5 ; fn y=2x+1 | points: draw axes x=-4..4 y=-4..4 ; A(2,3) ; dot A",
  '- number line: draw numline -5..5 ; mark 2 "A" ; jump -3 4 ; range [-2,3)',
  "- fraction as a shape (shaded, total): fig frac(3,8) | fig frac_bar(2,5) (only the shape is shown; the fraction itself is not written)",
  "- charts: fig bars(علی=12,سارا=18,رضا=9) | table with the first row as header: fig table(cols=2,نام,نمره,علی,۱۸,سارا,۱۹)",
  "- clock: fig clock(h=3,m=45)",
  "- solids: fig cube(side=4) | fig box(w=6,h=3,d=2) | fig cylinder(r=3,h=7) | fig cone(r=3,h=4,l=?) | fig sphere(r=5)",
  "- physics and chemistry: fig forces(up=20N,down=20N,right=15N,left=5N) | fig circuit(v=12V,r=4Ω) | fig lever(f1=20N,f2=?,d1=2m,d2=4m) | fig atom(p=11,e=11)",
  "- two sets: fig venn(A,B,ab=3) ; steps or cycles: fig cycle(تبخیر,میعان,بارش) | fig timeline(1357=انقلاب,1359=جنگ)",
].join("\n");
module.exports = { figGeo, figHit, figAsk, dvTriSolve, triOk, shapes: Object.keys(TT_SHAPES), render, check, needs, svg, GUIDE, css: FIG_DCSS(".qf-d ") };
PZEND_FIGS
cat > "$T/img.sql" <<'PZEND_SQL'
-- پازمونک: عکس و شکل در سؤال. چندبار اجرا کردنش بی‌خطر است.
set client_min_messages = warning;
begin;
create table if not exists public.quiz_images(
  id text primary key check (id ~ '^[0-9a-f]{32}$'),
  user_id uuid references public.users(id) on delete set null,
  mime text not null check (mime in ('image/jpeg', 'image/png')),
  w int not null check (w between 1 and 6000),
  h int not null check (h between 1 and 6000),
  bytes int not null,
  sha text not null,
  data bytea not null,
  created_at timestamptz not null default now(),
  touched_at timestamptz not null default now()
);
alter table public.quiz_images alter column data set storage external;
create index if not exists quiz_images_user on public.quiz_images(user_id, sha);
create index if not exists quiz_images_touched on public.quiz_images(touched_at);
create table if not exists public.quiz_image_refs(
  image_id text not null references public.quiz_images(id),
  quiz_id text not null references public.quizzes(id) on delete cascade,
  primary key (image_id, quiz_id)
);
create index if not exists quiz_image_refs_quiz on public.quiz_image_refs(quiz_id);
revoke all on public.quiz_images, public.quiz_image_refs from public, anon;
alter table public.quiz_images enable row level security;
alter table public.quiz_image_refs enable row level security;

-- ذخیره‌ی یک عکس: نوعِ واقعی از روی خود بایت‌ها، سقف حجم هر عکس، سقف هر کاربر و سقف کل سایت
create or replace function public.pz_img_store(p_uid uuid, p_mime text, p_data bytea, p_w int, p_h int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id text; v_sha text; v_mime text; v_w int := p_w; v_h int := p_h; n int := octet_length(p_data); o record;
begin
  if p_data is null or n < 60 or n > 700000 then return jsonb_build_object('ok', false, 'error', 'bad_image'); end if;
  if substring(p_data from 1 for 3) = '\xffd8ff'::bytea then v_mime := 'image/jpeg';
  elsif substring(p_data from 1 for 8) = '\x89504e470d0a1a0a'::bytea then
    v_mime := 'image/png';
    v_w := (get_byte(p_data, 16) << 24) + (get_byte(p_data, 17) << 16) + (get_byte(p_data, 18) << 8) + get_byte(p_data, 19);
    v_h := (get_byte(p_data, 20) << 24) + (get_byte(p_data, 21) << 16) + (get_byte(p_data, 22) << 8) + get_byte(p_data, 23);
  else return jsonb_build_object('ok', false, 'error', 'bad_image'); end if;
  if v_w is null or v_h is null or v_w < 1 or v_h < 1 or v_w > 6000 or v_h > 6000 then return jsonb_build_object('ok', false, 'error', 'bad_image'); end if;
  v_sha := encode(sha256(p_data), 'hex');
  update quiz_images set touched_at = now() where user_id = p_uid and sha = v_sha returning id, w, h into o;
  if found then return jsonb_build_object('ok', true, 'id', o.id, 'w', o.w, 'h', o.h); end if;
  if (select count(*) from quiz_images where user_id = p_uid and created_at > now() - interval '1 day') >= 400
     or (select coalesce(sum(bytes), 0) from quiz_images where user_id = p_uid) > 600 * 1048576::bigint then
    return jsonb_build_object('ok', false, 'error', 'limit');
  end if;
  if (select coalesce(sum(bytes), 0) from quiz_images) > 3000 * 1048576::bigint then return jsonb_build_object('ok', false, 'error', 'full'); end if;
  v_id := replace(gen_random_uuid()::text, '-', '');
  insert into quiz_images(id, user_id, mime, w, h, bytes, sha, data) values (v_id, p_uid, v_mime, v_w, v_h, n, v_sha, p_data);
  if random() < 0.04 then perform public.pz_img_gc(); end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'w', v_w, 'h', v_h);
end $$;

-- عکسی که دو روز است در هیچ آزمونی نیست پاک می‌شود
create or replace function public.pz_img_gc() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from quiz_images where id in (
    select i.id from quiz_images i where i.touched_at < now() - interval '2 days' and not exists (select 1 from quiz_image_refs r where r.image_id = i.id)
    order by i.touched_at limit 300 for update skip locked);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.qi_put(p_token text, p_mime text, p_w int, p_h int, p_data text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := session_uid(p_token); b bytea;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_data is null or char_length(p_data) < 80 or char_length(p_data) > 950000 or p_data !~ '^[A-Za-z0-9+/]+=*$' then return jsonb_build_object('ok', false, 'error', 'bad_image'); end if;
  begin b := decode(p_data, 'base64'); exception when others then return jsonb_build_object('ok', false, 'error', 'bad_image'); end;
  return pz_img_store(uid, p_mime, b, p_w, p_h);
end $$;

-- شکلِ بریده‌شده از فایلِ کاربر (که برای ساخت آزمون فرستاده بود) به عکسِ سؤال تبدیل می‌شود؛ فقط برای سرویس ساخت
create or replace function public.qi_from_job(p_job uuid, p_n int, p_call int, p_idx int, p_w int, p_h int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid; r file_job_images;
begin
  select user_id into uid from file_jobs where id = p_job;
  select * into r from file_job_images where job_id = p_job and n = p_n and call_i = p_call and idx = p_idx;
  if uid is null or r.data is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return pz_img_store(uid, r.mime, decode(r.data, 'base64'), p_w, p_h);
end $$;

-- خودِ عکس، برای نشانی /functions/v1/img/<id>
create or replace function public.pz_img_get(p_id text) returns table(mime text, data bytea)
language sql stable security definer set search_path = public as $$ select i.mime, i.data from quiz_images i where i.id = p_id $$;

-- هر آزمونی (دستی، هوش مصنوعی، ویرایش) که ذخیره می‌شود: شکلِ سؤال‌ها بررسی و یکدست می‌شود
create or replace function public.pz_fig_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare q jsonb; k int; f jsonb; o jsonb := new.questions; im record;
begin
  if jsonb_typeof(new.questions) <> 'array' or position('"fig"' in new.questions::text) = 0 then return new; end if;
  for q, k in select e, (ord - 1)::int from jsonb_array_elements(new.questions) with ordinality t(e, ord) loop
    if jsonb_typeof(q) <> 'object' or not (q ? 'fig') then continue; end if;
    f := q->'fig';
    if jsonb_typeof(f) = 'null' then o := jsonb_set(o, array[k::text], q - 'fig'); continue; end if;
    if jsonb_typeof(f) = 'object' and f->>'k' = 'p' and coalesce(f->>'id', '') ~ '^[0-9a-f]{32}$' then
      update quiz_images set touched_at = now() where id = f->>'id' returning id, w, h into im;
      if not found then raise exception 'عکس یکی از سؤال‌ها روی سرور پیدا نشد؛ دوباره آن را بگذارید.'; end if;
      f := jsonb_build_object('k', 'p', 'id', im.id, 'w', im.w, 'h', im.h);
    elsif jsonb_typeof(f) = 'object' and f->>'k' = 'd' and jsonb_typeof(f->'s') = 'string' and char_length(f->>'s') between 3 and 1500 then
      f := jsonb_build_object('k', 'd', 's', f->>'s');
    else raise exception 'عکس یکی از سؤال‌ها نامعتبر است.'; end if;
    o := jsonb_set(o, array[k::text], q || jsonb_build_object('fig', f));
  end loop;
  new.questions := o;
  return new;
end $$;
create or replace function public.pz_fig_refs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.questions = old.questions then return null; end if;
    delete from quiz_image_refs where quiz_id = new.id;
  end if;
  if jsonb_typeof(new.questions) = 'array' and position('"fig"' in new.questions::text) > 0 then
    insert into quiz_image_refs(image_id, quiz_id)
    select distinct e->'fig'->>'id', new.id from jsonb_array_elements(new.questions) e where jsonb_typeof(e) = 'object' and e->'fig'->>'k' = 'p'
    on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists pz_a_fig_guard on public.quizzes;
create trigger pz_a_fig_guard before insert or update of questions on public.quizzes for each row execute function public.pz_fig_guard();
drop trigger if exists pz_z_fig_refs on public.quizzes;
create trigger pz_z_fig_refs after insert or update of questions on public.quizzes for each row execute function public.pz_fig_refs();

insert into public.quiz_image_refs(image_id, quiz_id)
select distinct i.id, q.id from public.quizzes q cross join lateral jsonb_array_elements(case when jsonb_typeof(q.questions) = 'array' then q.questions else '[]'::jsonb end) e
  join public.quiz_images i on i.id = e->'fig'->>'id'
where position('"fig"' in q.questions::text) > 0 and jsonb_typeof(e) = 'object' on conflict do nothing;

-- تابع‌هایی که سؤال را برای شرکت‌کننده یا سرویس‌ها می‌فرستند، شکل را هم بفرستند (فقط همان یک تکه اضافه می‌شود)
create or replace function public.pz_fig_patch(p_ns text, p_fn text, p_re text, p_new text) returns text
language plpgsql set search_path = public as $$
declare d text; n text; c int;
begin
  select count(*) into c from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = p_ns and p.proname = p_fn;
  if c = 0 then return 'missing'; end if;
  if c > 1 then raise exception 'PZFIG % has % versions', p_fn, c; end if;
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = p_ns and p.proname = p_fn;
  if position('''fig' in d) > 0 then return 'already'; end if;
  n := regexp_replace(d, p_re, p_new);
  if n = d then raise exception 'PZFIG % on this server is different from what is expected', p_fn; end if;
  execute n;
  return 'patched';
end $$;
select 'quiz_payload ' || pz_fig_patch('public', 'quiz_payload', $r$('options',\s*t\.e->'options'\))$r$, $r$\1 || case when t.e ? 'fig' then jsonb_build_object('fig', t.e->'fig') else '{}'::jsonb end$r$);
select 'essay_mine ' || pz_fig_patch('public', 'essay_mine', $r$(else\s+x->'options'\s+end\))(\s*order by o\))$r$, $r$\1 || case when x ? 'fig' then jsonb_build_object('fig', x->'fig') else '{}'::jsonb end\2$r$);
select 'taken_one ' || pz_fig_patch('pz_taken_internal', 'taken_one', $r$(else\s+x->'correct'\s+end\s*\))(\s*order by o\))$r$, $r$\1 || case when x ? 'fig' then jsonb_build_object('fig', x->'fig') else '{}'::jsonb end\2$r$);
select 'essay_ai_claim ' || pz_fig_patch('public', 'essay_ai_claim', $r$('q',\s*q\.questions->i->>'text',)$r$, $r$\1 'fig', q.questions->i->'fig',$r$);
select 'gen_start ' || case when exists (select 1 from pg_proc where proname = 'gen_start_base')
  then pz_fig_patch('public', 'gen_start_base', $r$('group',\s*v_grp)(\),\s*v_cnt)$r$, $r$\1, 'figs', coalesce(p->>'figs', '') = 'true'\2$r$)
  else pz_fig_patch('public', 'gen_start', $r$('group',\s*v_grp)(\),\s*v_cnt)$r$, $r$\1, 'figs', coalesce(p->>'figs', '') = 'true'\2$r$) end;
drop function public.pz_fig_patch(text, text, text, text);

-- شماره‌ی هر تصویرِ فرستاده‌شده هم همراهش برمی‌گردد
create or replace function public.fj_get_images(p_job uuid, p_n int, p_call int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('i', idx, 'm', mime, 'd', data) order by idx), '[]'::jsonb)
  from file_job_images where job_id = p_job and n = p_n and call_i = p_call;
$$;

-- دانه: دو سؤال با متن یکسان و شکل متفاوت، دو سؤال جدا حساب می‌شوند
do $do$ begin
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'pz_dane_qkey') then
    execute $q$create or replace function public.pz_dane_qkey(q jsonb) returns text language sql immutable as $f$
      select md5(coalesce(q->>'type', 'mcq') || '|' || coalesce(q->>'text', '') || '|' || coalesce((q->'options')::text, '') || case when q ? 'fig' then '|' || (q->'fig')::text else '' end);
    $f$ $q$;
  end if;
end $do$;

create or replace function public.qi_cfg() returns jsonb language sql immutable as $$ select jsonb_build_object('ok', true, 'v', 1, 'ai', true) $$;

revoke all on function public.pz_img_store(uuid, text, bytea, int, int), public.pz_img_gc(), public.qi_put(text, text, int, int, text), public.qi_from_job(uuid, int, int, int, int, int), public.qi_cfg(), public.pz_fig_guard(), public.pz_fig_refs() from public;
grant execute on function public.qi_put(text, text, int, int, text), public.qi_cfg() to anon, service_role;
grant execute on function public.qi_from_job(uuid, int, int, int, int, int), public.pz_img_gc() to service_role;
grant execute on function public.pz_img_get(text) to public;
commit;
PZEND_SQL
cat > "$T/patch_srv.py" <<'PZEND_PS'
# Pazmoonak: pictures and figures in questions. Patches copies of the server files; every anchor must be found exactly once.
import sys, os
d = sys.argv[1]
def patch(name, mark, reps):
    p = os.path.join(d, name); s = open(p, encoding="utf-8").read()
    if mark in s: print(name + ": already"); return
    for a, b in reps:
        if s.count(a) != 1: print("ANCHOR NOT FOUND (%d) in %s: %s" % (s.count(a), name, a[:80])); sys.exit(3)
        s = s.replace(a, b)
    open(p, "w", encoding="utf-8").write(s); print(name + ": patched")

# ---------------- server.js: GET /functions/v1/img/<id>
patch("server.js", "PZ-QIMG", [
("// ---- RPC ----\n", """/* PZ-QIMG: pictures of questions. The address never changes its content, so browsers keep it for a year; a small cache in memory protects the database. */
const IMG_CACHE = new Map(); let imgBytes = 0;
const IMG_MAX = Number(process.env.IMG_CACHE_MB || 40) * 1048576, RL_IMG = Number(process.env.RL_IMG || 4000);
const IMG_HEAD = { 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Security-Policy': "default-src 'none'" };
async function sendImage(req, res, id) {
  const tag = '"' + id + '"';
  if (req.headers['if-none-match'] === tag) { res.writeHead(304, Object.assign({ ETag: tag }, CORS, IMG_HEAD)); return res.end(); }
  let e = IMG_CACHE.get(id);
  if (e) { IMG_CACHE.delete(id); IMG_CACHE.set(id, e); }
  else {
    const r = await pool.query('select mime, data from public.pz_img_get($1)', [id]);
    if (!r.rows.length) return send(res, 404, { message: 'پیدا نشد.' }, { 'Cache-Control': 'no-store' });
    e = { m: r.rows[0].mime === 'image/png' ? 'image/png' : 'image/jpeg', d: r.rows[0].data };
    if (!IMG_CACHE.has(id)) { IMG_CACHE.set(id, e); imgBytes += e.d.length; }
    for (const [k, v] of IMG_CACHE) { if (imgBytes <= IMG_MAX) break; IMG_CACHE.delete(k); imgBytes -= v.d.length; }
  }
  res.writeHead(200, Object.assign({ 'Content-Type': e.m, 'Content-Length': e.d.length, ETag: tag }, CORS, IMG_HEAD));
  res.end(req.method === 'HEAD' ? undefined : e.d);
}

// ---- RPC ----
"""),
("    if (/^\\/(rest|functions)\\//.test(p) && !isService(req) &&", """    const im = /^\\/functions\\/v1\\/img\\/([0-9a-f]{32})$/.exec(p);
    if (im) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { message: 'روش نامعتبر.' });
      if (!isService(req) && rateHit('i:' + clientIp(req), RL_IMG)) return send(res, 429, { message: 'تعداد درخواست‌ها زیاد است.' }, { 'Retry-After': '20', 'Cache-Control': 'no-store' });
      return await sendImage(req, res, im[1]);
    }
    if (/^\\/(rest|functions)\\//.test(p) && !isService(req) &&"""),
])

# ---------------- fn/node-api.js: the model may add "fig" (a drawing command) to a question
patch("fn/node-api.js", "PZ-FIGS", [
("const MAX_COUNT = 30;\n", """const MAX_COUNT = 30;
/* PZ-FIGS: figures. The model only writes a short drawing command; figs.js checks it with the same engine that draws it on the site. */
let FIGS = null;
try { FIGS = require("../figs.js"); } catch (e) { console.error("figs.js not loaded", String(e).slice(0, 160)); }
const spare = (n) => Math.min(8, Math.max(2, Math.ceil(n * 0.3)));
/* keeps only good figures; a question that talks about a figure it does not have is left out */
function figPrep(o, want) {
  if (!o || typeof o !== "object" || !Array.isArray(o.questions)) return o;
  const qs = [];
  for (const q of o.questions) {
    if (!q || typeof q !== "object") { qs.push(q); continue; }
    const c = Object.assign({}, q);
    delete c.fig;
    if (want && FIGS) {
      const f = typeof q.fig === "string" && q.fig.trim() ? FIGS.check(q.fig, q) : null;
      if (f) c.fig = f;
      else if (FIGS.needs(q.text)) { if (q.fig) console.log("figure refused:", String(q.fig).slice(0, 200)); continue; }
    }
    qs.push(c);
  }
  return Object.assign({}, o, { questions: qs });
}
const figAdd = (q) => (q && q.fig && q.fig.k ? { fig: q.fig } : {});
"""),
("    if (!text || seen.has(text)) continue;", """    const seenKey = text + (q && q.fig && q.fig.s ? "\\n" + q.fig.s : "");
    if (!text || seen.has(seenKey)) continue;"""),
("""options: ["\\u062F\\u0631\\u0633\\u062A", "\\u0646\\u0627\\u062F\\u0631\\u0633\\u062A"], correct: c });""", """options: ["\\u062F\\u0631\\u0633\\u062A", "\\u0646\\u0627\\u062F\\u0631\\u0633\\u062A"], correct: c, ...figAdd(q) });"""),
("      out.push({ type, text, options: opts, correct: c });", "      out.push({ type, text, options: opts, correct: c, ...figAdd(q) });"),
("    seen.add(text);", "    seen.add(seenKey);"),
('if (isEssay(q)) { const t = textOf(q); if (t) qs.push({ type: "essay", text: t }); }', 'if (isEssay(q)) { const t = textOf(q); if (t) qs.push({ type: "essay", text: t, ...figAdd(q) }); }'),
('keep[lim - 1] = { type: "essay", text: essays[0] };', 'keep[lim - 1] = qs.find((q) => q.type === "essay");'),
('  const topic = String(b?.topic ?? "").trim().slice(0, 300);\n', '''  const topic = String(b?.topic ?? "").trim().slice(0, 300);
  const figs = b?.figs === true && !!FIGS, ask = figs ? count + spare(count) : count;   /* a few spare questions, because one with a wrong figure is left out */
'''),
('    "Write exactly " + count + " questions: " + kind + ".",', '    "Write exactly " + ask + " questions: " + kind + ".",'),
('''  ].join("\\n");
  let raw = "";''', '''  ].concat(figs ? [FIGS.GUIDE, 'Where to put it: {"type": "mcq", "text": "...", "fig": "draw tri A B C AB=6 BC=8 B=90 AC=?", "options": [...], "correct": 0}. Leave "fig" out of questions that need no figure.'] : []).join("\\n");
  const essayText = () => essayPrompt(Object.assign({}, b, { count: Math.min(30, ask) })) + (figs ? "\\n" + FIGS.GUIDE + '\\nWhere to put it: {"type":"essay","text":"...","fig":"draw tri A B C AB=6 BC=8 B=90"} (the same "fig" key for the other types). Leave "fig" out of questions that need no figure.' : "");
  let raw = "";'''),
('''{ role: "user", content: (isEssayMode(b && b.mode) ? essayPrompt(b) : instructions) }],
        response_format: { type: "json_object" },
        max_tokens: 8e3,''', '''{ role: "user", content: (isEssayMode(b && b.mode) ? essayText() : instructions) }],
        response_format: { type: "json_object" },
        max_tokens: 8e3,'''),
('''input: [{ role: "user", content: (isEssayMode(b && b.mode) ? essayPrompt(b) : instructions) }],
        max_output_tokens: 1e4''', '''input: [{ role: "user", content: (isEssayMode(b && b.mode) ? essayText() : instructions) }],
        max_output_tokens: figs ? 14e3 : 1e4'''),
("  const parsed = parseJson(raw);\n", "  const parsed = figPrep(parseJson(raw), figs);\n"),
])

# ---------------- gen-worker.js: hand the switch on and keep the checked figure
patch("gen-worker.js", "PZ-FIGS", [
("function normalize(d, mode) {", """/* PZ-FIGS: a drawn figure, already checked by the AI function (the database checks its shape once more) */
const figAdd = (q) => (q && q.fig && q.fig.k === "d" && typeof q.fig.s === "string" && q.fig.s.length >= 3 && q.fig.s.length <= 1500 ? { fig: { k: "d", s: q.fig.s } } : {});
function normalize(d, mode) {"""),
('if (et) out.push({ type: "essay", text: et });', 'if (et) out.push({ type: "essay", text: et, ...figAdd(q) });'),
('out.push({ type: "tf", text, options: ["درست", "نادرست"], correct: q.correct });', 'out.push({ type: "tf", text, options: ["درست", "نادرست"], correct: q.correct, ...figAdd(q) });'),
('out.push({ type: "mcq", text, options: opts, correct: q.correct });', 'out.push({ type: "mcq", text, options: opts, correct: q.correct, ...figAdd(q) });'),
("ai, token: job.token };", "ai, token: job.token, figs: p.figs === true };"),
])

# ---------------- files-worker.js: a figure cut out of the file can stand beside the question
patch("files-worker.js", "PZ-FIGS", [
("function clean(raw, mode, count) {", """/* PZ-FIGS: does the question talk about a picture? Then it needs one. */
const needsPic = (t) => /(?:شکل|تصویر|نمودار|عکس|جدول|نقشه|مدار)\\s*(?:ِ|‌ی|ی)?\\s*(?:زیر|بالا|رو\\s*به\\s*رو|روبه‌?رو|مقابل|داده‌?\\s?شده|نشان\\s*داده)|(?:با\\s+توجه\\s+به|طبق|مطابق(?:\\s+با)?|براساس|بر\\s*اساس)\\s+(?:این\\s+)?(?:شکل|تصویر|نمودار|عکس)(?![ء-ی‌])|در\\s+این\\s+(?:شکل|تصویر|نمودار|عکس)(?![ء-ی‌])|در\\s+(?:شکل|تصویر|نمودار|عکس)\\s*[،,:؛(۰-۹0-9]|\\b(?:figure|diagram|graph|picture|image|chart)\\s+(?:above|below|shown)|\\bshown\\s+(?:above|below|in the)/i.test(String(t || ""));
/* width and height of a JPEG or PNG, read from its own header */
function picSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}
function clean(raw, mode, count, nimg) {"""),
("    if (!text || seen.has(text)) continue;\n", """    const im = Number(q && q.image), pic = nimg && Number.isInteger(im) && im >= 1 && im <= nimg ? { image: im } : {};
    const key = text + (pic.image ? "\\n#" + pic.image : "");
    if (!text || seen.has(key)) continue;
    if (nimg && !pic.image && needsPic(text)) continue;
"""),
('      out.push({ type, text, options: ["درست", "نادرست"], correct: c });', '      out.push({ type, text, options: ["درست", "نادرست"], correct: c, ...pic });'),
("      out.push({ type, text, options: opts, correct: c });", "      out.push({ type, text, options: opts, correct: c, ...pic });"),
("    seen.add(text);", "    seen.add(key);"),
('    L.push("Write exactly " + count + " questions: " + kind + ".");\n    L.push("Difficulty - " + (DIFF[level] || DIFF.medium) + ".");\n    L.push("Every question must be answerable',
 '    L.push("Write exactly " + (c.nimg ? Math.min(30, count + Math.max(2, Math.ceil(count * 0.25))) : count) + " questions: " + kind + ".");\n    L.push("Difficulty - " + (DIFF[level] || DIFF.medium) + ".");\n    L.push("Every question must be answerable'),
('''      L.push("You can SEE the images: they are pages, figures, charts, tables, formulas or photos of the source. Read them carefully (including handwriting or scanned text in the images) and use their content, together with the text. If the text is empty or garbled but the images contain the material, base the quiz on the images. Ignore decorative images (logos, backgrounds).");
      L.push("Because a student will NOT see the images, a question must never say 'in the image/figure/picture/table above'; write down in the question itself everything needed to answer it (e.g. state the numbers of a chart or the content of a diagram in words).");''',
'''      L.push("IMAGES: the attached images are figures, charts, tables or photos cut out of the source. Look at each one carefully. You may put an image beside a question by adding \\"image\\": n (the number in its [IMAGE n] label); the student then sees exactly that image above the question, and nothing else of the source.");
      L.push("Use an image when it really helps: a geometry figure, a graph, a chart, a labelled diagram, a map, an experiment, a photo the lesson is about. Such a question should need the image to be answered, and its text may say 'در شکل زیر'. Ask about what can clearly be seen in it, and read numbers and labels exactly as they are.");
      L.push("Do not use an image that is decorative (logo, background, page ornament, cartoon), blurred, cut off, unrelated to the question, or that already shows the answer (for example a solved exercise or a caption that names the thing you ask about). Use the same image for at most two questions. If no image is suitable, use none: do not force it.");
      L.push("A question WITHOUT \\"image\\" must never mention a figure, picture, chart or table.");'''),
('''or refer to pages, sections, figures or tables.");''', '''or refer to pages, sections" + (c.nimg ? " or the numbers of figures and tables in the source" : ", figures or tables") + ".");'''),
("  L.push(FORMAT);\n", '''  L.push(FORMAT);
  if (c.nimg) L.push('A question that uses an image has one more key, for example: {"type": "mcq", "text": "در شکل زیر ...؟", "image": 2, "options": ["A", "B", "C", "D"], "correct": 0}. Leave "image" out of all other questions.');
'''),
("clean(parseJson(txt), p.mode, c.count)", "clean(parseJson(txt), p.mode, c.count, c.nimg)"),
("async function runExam(job) {", """/* the pictures the questions chose become permanent pictures of the quiz */
async function attachPics(job, i, list, imgs) {
  const made = new Map(), out = [];
  for (const q of list) {
    const n = q.image; delete q.image;
    if (!n) { out.push(q); continue; }
    if (!made.has(n)) {
      let fig = null;
      try {
        const im = imgs[n - 1], sz = im && /^image\\/(?:jpeg|png)$/.test(im.m) ? picSize(Buffer.from(im.d, "base64")) : null;
        if (sz) for (let a = 0; a < 3 && !fig; a++) {
          if (a) await sleep(1000 * a);
          try {
            const r = await rpc("qi_from_job", { p_job: job.job_id, p_n: job.n, p_call: i, p_idx: im.i == null ? n - 1 : im.i, p_w: sz[0], p_h: sz[1] });
            if (r && r.ok) fig = { k: "p", id: r.id, w: r.w, h: r.h }; else { log("picture not saved:", r && r.error); break; }
          } catch (e) { log("picture failed", String(e).slice(0, 160)); }
        }
      } catch (e) { log("picture failed", String(e).slice(0, 160)); }
      made.set(n, fig);
    }
    if (made.get(n)) { q.fig = made.get(n); out.push(q); }
    /* a question made for a picture that could not be saved is of no use: it is left out (and its pulak goes back) */
  }
  return out;
}
async function runExam(job) {"""),
("    const have = new Set(qs.map((q) => q.text));\n    r.quiz.questions.forEach((q) => { if (!have.has(q.text) && qs.length < job.count) { have.add(q.text); qs.push(q); } });",
 """    const got = imgs.length ? await attachPics(job, i, r.quiz.questions, imgs) : r.quiz.questions;
    const keyOf = (q) => q.text + (q.fig ? "\\n" + q.fig.id : ""), have = new Set(qs.map(keyOf));
    got.forEach((q) => { if (!have.has(keyOf(q)) && qs.length < job.count) { have.add(keyOf(q)); qs.push(q); } });"""),
])

# ---------------- grade-worker.js: the grader sees the picture of the question too
patch("grade-worker.js", "PZ-FIGS", [
('/* one answer -> true | false.', '''/* PZ-FIGS: the picture of a question. Returns { text } for a drawn figure, { url } for a stored picture */
async function figOf(f) {
  if (!f || typeof f !== "object") return null;
  if (f.k === "d" && typeof f.s === "string") return { text: f.s.slice(0, 1500) };
  if (f.k !== "p" || !/^[0-9a-f]{32}$/.test(String(f.id))) return null;
  const r = await fetch(API + "/functions/v1/img/" + f.id, { headers: { apikey: SKEY, Authorization: "Bearer " + SKEY }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("picture HTTP " + r.status);
  return { url: "data:" + (r.headers.get("content-type") || "image/jpeg") + ";base64," + Buffer.from(await r.arrayBuffer()).toString("base64") };
}
/* one answer -> true | false.'''),
("async function judge(question, answer) {", "async function judge(question, answer, figure) {"),
("  const body = {\n    model: DSMODEL,", '''  const fg = await figOf(figure);
  const ask = "<question>\\n" + esc(String(question || "").slice(0, 1500)) + "\\n</question>\\n"
    + (fg && fg.text ? "The question came with this figure, written as drawing commands (data):\\n<figure>\\n" + esc(fg.text) + "\\n</figure>\\n" : "")
    + (fg && fg.url ? "The question came with the attached picture; use it to understand the question.\\n" : "")
    + "<answer>\\n" + esc(String(answer).slice(0, MAXA)) + "\\n</answer>";
  const body = {
    model: DSMODEL,'''),
('''content: "<question>\\n" + esc(String(question || "").slice(0, 1500)) + "\\n</question>\\n<answer>\\n" + esc(String(answer).slice(0, MAXA)) + "\\n</answer>" },''',
 '''content: fg && fg.url ? [{ type: "text", text: ask }, { type: "image_url", image_url: { url: fg.url } }] : ask },'''),
("judge(items[k].q, items[k].a)", "judge(items[k].q, items[k].a, items[k].fig)"),
("const esc = (s) => String(s).replace(/<\\/?(question|answer)\\s*>/gi", "const esc = (s) => String(s).replace(/<\\/?(question|answer|figure)\\s*>/gi"),
])
PZEND_PS
cat > "$T/patch_bank.py" <<'PZEND_PB'
# bank-gen.js (static pages of public quizzes): show the picture or figure of each question too
import sys
p = sys.argv[1]; s = open(p, encoding="utf-8").read()
if "PZ-FIGS" in s:
    if "FG.svg(f.s)" in s: open(p, "w", encoding="utf-8").write(s.replace("FG.svg(f.s)", "FG.svg(f.s, x)"))
    print("bank-gen.js: already"); sys.exit(0)
R = [
("""'text', e->'text', 'options', e->'options')\n""", """'text', e->'text', 'options', e->'options', 'fig', e->'fig')\n"""),
("""const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;\n""", """const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
/* PZ-FIGS: the picture or the drawn figure of a question */
const IMG = (process.env.PZ_IMG || "https://api." + HOST + "/functions/v1/img/").replace(/\\/*$/, "/");
let FG = null;
try { FG = require(process.env.PZ_FIGS || path.join(__dirname, "figs.js")); } catch (e) { /* drawn figures are left out */ }
const figOf = (x, n) => {
  const f = x && x.fig;
  if (!f || typeof f !== "object") return "";
  if (f.k === "p" && /^[0-9a-f]{32}$/.test(String(f.id)) && f.w > 0 && f.h > 0) return `<div class="qz-fig"><img src="${IMG}${f.id}" width="${Math.round(f.w)}" height="${Math.round(f.h)}" alt="شکل سؤال ${fa(n)}" loading="lazy" decoding="async"></div>`;
  const v = f.k === "d" && FG ? FG.svg(f.s, x) : "";
  return v ? `<div class="qz-fig dr">${v}</div>` : "";
};
"""),
("""  const items = q.questions.map((x) => {""", """  const items = q.questions.map((x, xi) => {"""),
("""    return `<li class="card"><p>${txt(x.text)}</p>${opts.length""", """    return `<li class="card"><p>${txt(x.text)}</p>${figOf(x, xi + 1)}${opts.length"""),
("""  return `<li class="card"><p>${txt(x.text)}</p>${opts.length""", """  return `<li class="card"><p>${txt(x.text)}</p>${figOf(x, 1)}${opts.length"""),
(""".qz-kind{font-size:.82rem""", """.qz-fig{margin:0 0 12px}.qz-fig img{display:block;max-width:min(100%,420px);max-height:360px;width:auto;height:auto;border-radius:12px;border:1px solid var(--line);background:#fff}.qz-fig.dr{max-width:340px;box-sizing:border-box;padding:10px 14px;border-radius:12px;border:1px solid var(--line);background:#fff;color:#1B2A23}.qz-fig svg{display:block;width:100%;height:auto;max-height:320px;overflow:visible}${FG ? FG.css : ""}
.qz-kind{font-size:.82rem"""),
]
for a, b in R:
    c = s.count(a)
    if a.startswith("  return `<li"): c = s.count("\n" + a)
    if c != 1: print("ANCHOR NOT FOUND (%d): %s" % (c, a[:70])); sys.exit(3)
    s = s.replace("\n" + a, "\n" + b) if a.startswith("  return `<li") else s.replace(a, b)
open(p, "w", encoding="utf-8").write(s); print("bank-gen.js: patched")
PZEND_PB
for f in $FILES; do cp "$APP/$f" "$T/$f"; done
python3 -I "$T/patch_srv.py" "$T" || { echo "ERR: a file on this server differs from what is expected; nothing was changed. Send me this message."; exit 1; }
for f in $FILES figs.js; do "$NODE" --check "$T/$f" || { echo "ERR: syntax check failed ($f); nothing was changed"; exit 1; }; done
"$NODE" -e 'const F=require(process.argv[1]);if(!F.check("draw tri A B C AB=6 BC=8 B=90 AC=?",null)||F.check("draw banana",null)||!F.svg("draw axes x=-4..4 y=-3..6 ; fn y=x^2-2"))process.exit(1)' "$T/figs.js" || { echo "ERR: the drawing engine does not work on this server; nothing was changed"; exit 1; }
BANK=0
if [ -f "$APP/bank-gen.js" ]; then
  cp "$APP/bank-gen.js" "$T/bank-gen.js"
  if python3 -I "$T/patch_bank.py" "$T/bank-gen.js" && "$NODE" --check "$T/bank-gen.js"; then BANK=1; else echo "NOTE: bank-gen.js was left as it is (pictures will not show on the Google pages only)"; fi
fi
echo "OK"

echo "[2/6] backup"
BK="${PZ_BK:-/root/quiz-img-backup-$(date +%Y%m%d-%H%M%S)}"; mkdir -p "$BK/fn" || { echo "ERR: cannot create $BK"; exit 1; }
for f in $FILES; do cp -p "$APP/$f" "$BK/$f"; done
[ -f "$APP/figs.js" ] && cp -p "$APP/figs.js" "$BK/figs.js"
[ "$BANK" = 1 ] && cp -p "$APP/bank-gen.js" "$BK/bank-gen.js"
{ echo "begin;"
  if [ "$(echo "select count(*) from pg_proc where proname = 'qi_cfg'" | Q)" = 0 ]; then
    echo "drop trigger if exists pz_a_fig_guard on public.quizzes; drop trigger if exists pz_z_fig_refs on public.quizzes;"
    echo "drop function if exists public.qi_cfg(); drop function if exists public.qi_put(text, text, int, int, text); drop function if exists public.qi_from_job(uuid, int, int, int, int, int); drop function if exists public.pz_fig_guard(); drop function if exists public.pz_fig_refs(); drop function if exists public.pz_img_store(uuid, text, bytea, int, int); drop function if exists public.pz_img_gc(); drop function if exists public.pz_img_get(text);"
  fi
  echo "select pg_get_functiondef(p.oid) || ';' from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'public' and p.proname in ('quiz_payload', 'essay_mine', 'essay_ai_claim', 'gen_start', 'gen_start_base', 'pz_dane_qkey', 'fj_get_images')) or (n.nspname = 'pz_taken_internal' and p.proname = 'taken_one')" | Q
  echo "commit;"; } > "$BK/undo.sql"
[ "$(grep -c 'FUNCTION' "$BK/undo.sql")" -ge 5 ] || { echo "ERR: could not save the old database functions; nothing was changed"; exit 1; }
cat > "$BK/undo.sh" <<PZEND_UNDO
#!/bin/bash
# Undo quiz-img-install: old program files and old database functions come back. Pictures stay in the table quiz_images.
cd "$BK" || exit 1
for f in $FILES; do cp -p "$BK/\$f" "$APP/\$f"; done
[ -f "$BK/bank-gen.js" ] && cp -p "$BK/bank-gen.js" "$APP/bank-gen.js"
if [ -f "$BK/figs.js" ]; then cp -p "$BK/figs.js" "$APP/figs.js"; else rm -f "$APP/figs.js"; fi
cat "$BK/undo.sql" | ${PZ_PSQLCMD} || echo "ERR: database part of undo failed"
$RESTART
for s in pazmoonak-gen pazmoonak-files pazmoonak-grade; do systemctl try-restart \$s 2>/dev/null; done
echo "undo done"
PZEND_UNDO
chmod 700 "$BK"; chmod +x "$BK/undo.sh"
echo "OK $BK"

echo "[3/6] database"
OUT=$(Q < "$T/img.sql" 2>&1) || { echo "$OUT" | head -8; echo "ERR: the database step failed and was rolled back; nothing was changed. Send me this message."; exit 1; }
echo "$OUT"
# self-test: everything inside is rolled back
cat > "$T/test.sql" <<'PZEND_TEST'
set client_min_messages = warning;
begin;
do $t$
declare u uuid; qid text := 'pzimgtst'; r jsonb; i text; n int; ok int := 0; png bytea := decode('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGMQyfDCihiGlgQASmUxgX6WeOEAAAAASUVORK5CYII=', 'base64');
begin
  select id into u from users limit 1;
  r := pz_img_store(u, 'image/jpeg', png, 1, 1);
  if r->>'ok' = 'true' and (r->>'w')::int = 8 then ok := ok + 1; end if;
  i := r->>'id';
  if pz_img_store(u, 'image/png', decode(repeat('41', 200), 'hex'), 5, 5)->>'error' = 'bad_image' then ok := ok + 1; end if;
  if qi_put('nobody', 'image/png', 1, 1, 'x')->>'error' = 'no_session' then ok := ok + 1; end if;
  insert into quizzes(id, title, questions, admin_hash) values (qid, 't', jsonb_build_array(jsonb_build_object('type', 'mcq', 'text', 'q', 'options', jsonb_build_array('a', 'b'), 'correct', 0, 'fig', jsonb_build_object('k', 'p', 'id', i, 'w', 1, 'h', 1)), jsonb_build_object('type', 'mcq', 'text', 'q2', 'options', jsonb_build_array('a', 'b'), 'correct', 1)), 'x');
  select count(*) into n from quiz_image_refs where quiz_id = qid and image_id = i;
  if n = 1 and (select (questions->0->'fig'->>'w')::int = 8 and not (questions->1 ? 'fig') from quizzes where id = qid) then ok := ok + 1; end if;
  begin
    update quizzes set questions = jsonb_set(questions, '{1,fig}', jsonb_build_object('k', 'p', 'id', repeat('0', 32))) where id = qid;
  exception when others then if sqlerrm like '%عکس یکی از سؤال‌ها%' then ok := ok + 1; end if; end;
  update quizzes set questions = jsonb_set(questions, '{0}', (questions->0) - 'fig') where id = qid;
  select count(*) into n from quiz_image_refs where quiz_id = qid;
  if n = 0 then ok := ok + 1; end if;
  raise exception 'PZTEST %', ok;
exception when others then
  if sqlerrm = 'PZTEST 6' then perform set_config('pz.t', 'DB 6/6', false); else perform set_config('pz.t', 'DB FAILED: ' || sqlerrm, false); end if;
end $t$;
select current_setting('pz.t');
rollback;
PZEND_TEST
TR=$(Q < "$T/test.sql" 2>&1); echo "$TR"
udb() { Q < "$BK/undo.sql" >/dev/null 2>&1; }
case "$TR" in *"DB 6/6"*) ;; *) udb; echo "ERR: the database self-test failed; the old functions were put back. Send me this message."; exit 1;; esac

echo "[4/6] installing files"
put() { cp "$1" "$2.new" && chmod --reference="$3" "$2.new" && chown --reference="$3" "$2.new" && mv -f "$2.new" "$2"; }
back() { for f in $FILES; do cp -p "$BK/$f" "$APP/$f"; done; if [ -f "$BK/figs.js" ]; then cp -p "$BK/figs.js" "$APP/figs.js"; else rm -f "$APP/figs.js"; fi; [ -f "$BK/bank-gen.js" ] && cp -p "$BK/bank-gen.js" "$APP/bank-gen.js"; udb; $RESTART; workers; }
workers() { [ -n "${PZ_NO_WORKERS:-}" ] && return 0; for s in pazmoonak-gen pazmoonak-files pazmoonak-grade; do systemctl try-restart $s 2>/dev/null; done; return 0; }
put "$T/figs.js" "$APP/figs.js" "$APP/server.js" || { echo "ERR: could not write figs.js"; back; exit 1; }
for f in $FILES; do put "$T/$f" "$APP/$f" "$APP/$f" || { echo "ERR: could not write $f; putting the old files back"; back; exit 1; }; done
if [ "$BANK" = 1 ]; then put "$T/bank-gen.js" "$APP/bank-gen.js" "$APP/bank-gen.js" || echo "NOTE: bank-gen.js not written"; fi
echo "OK"

echo "[5/6] restarting"
$RESTART
up=0; for i in $(seq 1 20); do sleep 1; if curl -fsS "$API/healthz" >/dev/null 2>&1; then up=1; break; fi; done
[ "$up" = 1 ] || { echo "ERR: the service did not come up; putting the old files back"; back; exit 1; }
workers; sleep 3
if [ -z "${PZ_NO_WORKERS:-}" ]; then for s in pazmoonak-gen pazmoonak-files pazmoonak-grade; do
  systemctl is-enabled --quiet $s 2>/dev/null || continue
  systemctl is-active --quiet $s || { echo "ERR: $s did not start; putting the old files back"; back; exit 1; }
done; fi
echo "OK"

echo "[6/6] testing"
P=0; N=0
t() { N=$((N+1)); if [ "$2" = "$3" ]; then P=$((P+1)); echo "  OK   $1"; else echo "  FAIL $1 (got $2, expected $3)"; fi; }
ID=$(echo "select pz_img_store(null, 'image/png', decode('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGMQyfDCihiGlgQASmUxgX6WeOEAAAAASUVORK5CYII=', 'base64'), 8, 8)->>'id'" | Q)
t "picture is served" "$(curl -s -D "$T/h" -o "$T/o.png" -w '%{http_code}' "$API/functions/v1/img/$ID")" 200
t "same bytes come back" "$(base64 -w0 < "$T/o.png")" "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGMQyfDCihiGlgQASmUxgX6WeOEAAAAASUVORK5CYII="
t "browser may keep it" "$(grep -ic 'cache-control: public, max-age=31536000' "$T/h")" 1
echo "delete from quiz_images where id = '$ID'" | Q
t "unknown picture" "$(curl -s -o /dev/null -w '%{http_code}' "$API/functions/v1/img/00000000000000000000000000000000")" 404
t "the site can see the feature" "$(curl -s -X POST -H 'content-type: application/json' -d '{}' "$API/rest/v1/rpc/qi_cfg" | tr -d ' ' | grep -c '"ok":true')" 1
t "upload without sign-in is refused" "$(curl -s -X POST -H 'content-type: application/json' -d '{"p_token":"x","p_mime":"image/png","p_w":1,"p_h":1,"p_data":"x"}' "$API/rest/v1/rpc/qi_put" | grep -c no_session)" 1
PUB="${PZ_PUBLIC:-https://api.pazmoonak.com}"
if [ "$PUB" != "-" ]; then
  c=$(curl -s -m 15 "$PUB/functions/v1/img/00000000000000000000000000000000" | grep -c 'message'); [ "$c" -ge 1 ] && c=1
  t "the address is reachable from outside ($PUB)" "$c" 1
fi
echo "  RESULT $P/$N"
if [ "$P" = "$N" ]; then echo "Done ✅  now run:  pz-front"; else echo "Something is not right; send me this output."; fi
# after a second run the first backup is the one from before this feature
FIRST=$(ls -d /root/quiz-img-backup-* 2>/dev/null | head -1); [ -n "${PZ_BK:-}" ] && FIRST="$BK"
echo "Undo:  bash ${FIRST:-$BK}/undo.sh"
