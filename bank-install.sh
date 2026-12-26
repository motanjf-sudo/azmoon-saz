#!/bin/bash
# Pazmoonak: make public quizzes ("آزمون‌های عمومی") visible to Google.
#   - installs /opt/pazmoonak/bank-gen.js, which writes a static page per public quiz to /bank/<id>,
#     a list page /bank, one page per grade /bank/payeh-N, one page per lesson+grade /bank/riazi-7, and /sitemap-bank.xml (questions and options only, NEVER the answers)
#   - runs it now, and every 10 minutes from cron (so ticking/unticking «عمومی» shows up by itself)
# Run as root:  bash bank-install.sh        Safe to run more than once. It changes nothing in the database or nginx.
set -u
WEB="${PZ_WEB:-/var/www/pazmoonak}"
DB="${PZ_DB:-pazmoonak}"
HOST="${PZ_HOST:-pazmoonak.com}"
GEN="${PZ_BANK_GEN:-/opt/pazmoonak/bank-gen.js}"
CRON="${PZ_BANK_CRON:-/etc/cron.d/pz-bank}"
LOG="${PZ_BANK_LOG:-/var/log/pz-bank.log}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
Q() { eval "$PZ_PSQLCMD"; }
[ -n "${PZ_TEST:-}" ] || [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }

echo "[1/4] checking"
NODE=$(command -v node || true); [ -n "$NODE" ] || { echo "ERR: node is not installed"; exit 1; }
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
[ "$(echo "select count(*) from information_schema.columns where table_schema='public' and table_name='quizzes' and column_name in ('is_public','public_at','group_id','questions','title')" | Q)" = "5" ] \
  || { echo "ERR: quizzes table has no is_public column. Run public-quizzes-install.sh first. Nothing was changed."; exit 1; }
[ -s "$WEB/azmoon-online/index.html" ] || [ -s "$WEB/azmoon-testi/index.html" ] || { echo "ERR: guide pages not found in $WEB (run pz-front first)"; exit 1; }
echo "OK (public quizzes now: $(echo "select count(*) from quizzes where is_public and group_id is null" | Q))"

echo "[2/4] installing the page generator"
mkdir -p "$(dirname "$GEN")"
TMPG="${GEN%.js}.new.js"
cat > "$TMPG" <<'PZBANK_END'
#!/usr/bin/env node
/* Pazmoonak: static pages for public quizzes, so Google can index them.
 *   /bank/<id>        one page per public quiz: title, questions and options (NEVER the answers), "start" button -> /q/<id>
 *   /bank             list of all public quizzes
 *   /bank/payeh-7     one page per grade;  /bank/riazi-7  one page per lesson and grade («نمونه سوال ریاضی هفتم»)
 *   /sitemap-bank.xml sitemap of the above (quizzes with fewer than MIN_Q questions get noindex and are left out)
 * Header and footer are copied from a guide page of the live site, so they stay the same as the rest of the site.
 * Run by cron (see bank-install.sh). Env: PZ_WEB, PZ_DB, PZ_PSQLCMD (tests), PZ_HOST.
 */
"use strict";
const fs = require("fs"), path = require("path"), { execSync } = require("child_process");
const WEB = process.env.PZ_WEB || "/var/www/pazmoonak";
const DB = process.env.PZ_DB || "pazmoonak";
const HOST = process.env.PZ_HOST || "pazmoonak.com";
const SITE = "https://" + HOST;
const MIN_Q = 5;
const PSQL = process.env.PZ_PSQLCMD || `su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d ${DB}"`;
const BANK = path.join(WEB, "bank");
const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

/* ---------- 1. data: only id, title, description, question text and options (no correct answers) ---------- */
const SQL = `select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'title', q.title, 'description', coalesce(to_jsonb(q)->>'description', ''),
    'at', to_char(coalesce(q.public_at, q.created_at), 'YYYY-MM-DD'),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('type', coalesce(e->>'type', 'mcq'), 'text', e->'text', 'options', e->'options')), '[]'::jsonb)
                  from jsonb_array_elements(case when jsonb_typeof(q.questions) = 'array' then q.questions else '[]'::jsonb end) e)
  ) order by q.public_at desc nulls last, q.created_at desc), '[]'::jsonb)
  from quizzes q where q.is_public and q.group_id is null;`;
let quizzes;
try {
  const out = execSync(PSQL, { input: SQL, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).trim();
  quizzes = JSON.parse(out || "[]");
} catch (e) {
  console.error("ERR: could not read public quizzes from the database: " + (e.message || e));
  process.exit(1);
}
quizzes = quizzes.filter((q) => q && ID_RE.test(q.id || "") && !/^[a-z]+-\d{1,2}$/.test(q.id) && Array.isArray(q.questions));

/* ---------- 2. template from a guide page (head boilerplate, header, footer) ---------- */
const guide = ["azmoon-online", "azmoon-testi", "azmoon-hoosh-masnoei"].map((s) => path.join(WEB, s, "index.html")).find((f) => fs.existsSync(f));
if (!guide) { console.error("ERR: no guide page found in " + WEB + " (run pz-front first)"); process.exit(1); }
const G = fs.readFileSync(guide, "utf8");
const pick = (re, name) => { const m = G.match(re); if (!m) { console.error("ERR: " + name + " not found in " + guide); process.exit(1); } return m[0]; };
const HEADER = pick(/<header class="top">[\s\S]*?<\/header>/, "header");
const FOOTER = pick(/<footer class="foot">[\s\S]*?<\/footer>/, "footer").replace(/ aria-current="page"/g, "");
const THEME = (G.match(/<script>try\{var t=localStorage[\s\S]*?<\/script>/) || [""])[0];

/* ---------- helpers ---------- */
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fa = (n) => String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
const plain = (v) => (typeof v === "string" ? v : v == null ? "" : typeof v === "object" ? (v.text || v.value || JSON.stringify(v)) : String(v));
/* same rules as the app (normalizeMath): $...$ becomes \( \) only when it is really math */
const MATH_SHORT = /^(?:(?:(?:\d+(?:[.,]\d+)?)?[A-Za-z\u0370-\u03FF]{1,4}['\u2032]{0,3}!?|[A-Z][A-Za-z]{0,5}\d[A-Za-z0-9]{0,6}|\|[^|]{1,20}\|)(?:\s*[,:]\s*(?:(?:\d+(?:[.,]\d+)?)?[A-Za-z\u0370-\u03FF]{1,4}['\u2032]{0,3}!?|[A-Z][A-Za-z]{0,5}\d[A-Za-z0-9]{0,6}|\|[^|]{1,20}\|))*|\d+(?:[.,]\d+)?(?:[!%\u00B0'\u2032]| [A-Za-z]{1,3})?(?:\s*[,:]\s*\d+(?:[.,]\d+)?(?:[!%\u00B0'\u2032]| [A-Za-z]{1,3})?)*|[[\]][^[\]]{1,30}[[\]])$/;
function math(t) {
  const lat = (a) => a.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0)).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\u066B/g, ".").replace(/\u066C/g, ",");
  const isMath = (a) => !/[\u0600-\u06FF]/.test(a) && a.trim() !== "" && (/[\\^_{}=+\-*/<>()×÷≤≥≠≈√∞±·]/.test(a) || /^\s*([A-Za-z]|-?\d+([.,]\d+)?)\s*$/.test(a) || MATH_SHORT.test(a));
  const clean = (a) => a.replace(/\\[()[\]]/g, "").replace(/(^|[^\\])%/g, "$1\\%").trim();
  return t.replace(/\$\$([\s\S]+?)\$\$/g, (m, a) => { const l = lat(a); return isMath(l) ? "\\[" + clean(l) + "\\]" : m; })
          .replace(/\$([^$\n]+?)\$/g, (m, a) => { const l = lat(a); return isMath(l) ? "\\(" + clean(l) + "\\)" : m; });
}
/* in right-to-left text a sum like «۹ − ۵» is shown turned around (۵ − ۹); an invisible left-to-right isolate keeps it in reading order. Formulas ($...$) are left alone. */
const BIDI_RUN = /[0-9\u06F0-\u06F9][0-9\u06F0-\u06F9\u066B.,]*(?:\s*[-+\u00D7\u00F7=<>\u2212]\s*[0-9\u06F0-\u06F9][0-9\u06F0-\u06F9\u066B.,]*)+/g;
const bidi = (t) => (t.indexOf("\u2066") >= 0 ? t : t.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/).map((x, k) => (k % 2 ? x : x.replace(BIDI_RUN, (m) => "\u2066" + m + "\u2069"))).join(""));
/* an English sentence inside Persian text ("... کامل کنید: Look! The baby ___ .") stays together, left-to-right */
const LAT_RUN = /[A-Za-z][A-Za-z0-9\u2019' ,.!?"()_\-:;\/&]*[A-Za-z0-9.!?)"'_]|[A-Za-z]/g;
const latIso = (t) => (/[A-Za-z]/.test(t) && /[\u0600-\u06FF]/.test(t) ? t.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/).map((x, k) => (k % 2 ? x : x.replace(LAT_RUN, (m) => "\u2066" + m + "\u2069"))).join("") : t);
const txt = (v) => esc(math(latIso(bidi(plain(v))))).replace(/\n/g, "<br>");
const strip = (v) => plain(v).replace(/\$+/g, "").replace(/\s+/g, " ").trim();
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s);
/* same as pz_norm in the database: one spelling for ي/ی، ك/ک، ة/ۀ/ه، أ/إ/آ/ا، اعراب و همزه (پایهٔ = پایه)، نیم‌فاصله، رقم فارسی/لاتین */
const norm = (t) => String(t || "")
  .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[ةۀ]/g, "ه").replace(/[أإآ]/g, "ا").replace(/ؤ/g, "و")
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
  .replace(/‌/g, " ").replace(/[‍ـ‎‏]/g, "").toLowerCase()
  .replace(/[ً-ٰٟ]/g, "").replace(/[\s_\-–—،,.:؛;!?؟()«»"']+/g, " ").trim();
const GRADES = ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم", "یازدهم", "دوازدهم"];
const gradeOf = (q) => {
  const m = (" " + norm(q.title) + " ").match(/ (?:پایه|کلاس) (?:ی )?(اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم|یازدهم|دوازدهم) /);
  return m ? String(GRADES.indexOf(m[1]) + 1) : "0";
};
/* an option that is only English (like "It's blue.") is shown left-to-right, so its full stop stays at the end */
const ltr = (o) => { const t = plain(o).replace(/\$[^$]*\$/g, ""); return /[A-Za-z]/.test(t) && !/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(t); };
const TYPE = { mcq: "چندگزینه‌ای", tf: "درست یا نادرست", essay: "تشریحی", blank: "جای خالی", fill: "جای خالی" };
/* درس از روی عنوان (برای «آزمون‌های مرتبط» و صفحه‌ی هر پایه). fam: درس‌های هم‌خانواده کنار هم می‌آیند */
const SUBJECTS = [["زیست شناسی", "زیست‌شناسی", "sci"], ["فیزیک", "فیزیک", "sci"], ["شیمی", "شیمی", "sci"], ["ریاضی", "ریاضی", "math"], ["علوم", "علوم", "sci"],
  ["زبان انگلیسی", "زبان انگلیسی", "en"], ["مطالعات اجتماعی", "مطالعات اجتماعی", "soc"], ["ادبیات فارسی", "ادبیات فارسی", "fa"], ["فارسی", "فارسی", "fa"],
  ["عربی", "عربی", "ar"], ["هوش", "هوش و استعداد", "iq"], ["اطلاعات عمومی", "اطلاعات عمومی", "gen"], ["جغرافیا", "جغرافیا", "soc"], ["تاریخ", "تاریخ", "soc"], ["دانستنی", "دانستنی‌های علمی", "sci"]];
/* درسی که زودتر در عنوان آمده (در «علوم پایه نهم: پیوند شیمیایی» درس علوم است، نه شیمی) */
const subjectOf = (q) => {
  const t = " " + norm(q.title) + " ";
  let best = null, at = Infinity;
  for (const s of SUBJECTS) { const i = t.indexOf(" " + s[0]); if (i >= 0 && i < at) { at = i; best = s; } }
  return best ? { name: best[1], fam: best[2] } : null;
};
const LEVEL = (g) => (g <= 6 ? "دبستان" : g <= 9 ? "متوسطه‌ی اول" : "متوسطه‌ی دوم");
/* موضوع: بخش بعد از «:» در عنوان */
const topicOf = (q) => { const t = strip(q.title); const i = t.search(/[:：]/); return i > 0 ? t.slice(i + 1).trim() : ""; };
/* نشانی صفحه‌ی «نمونه سوال <درس> <پایه>»: /bank/riazi-7 */
const SUB_SLUG = { "ریاضی": "riazi", "علوم": "olum", "فارسی": "farsi", "ادبیات فارسی": "adabiat", "زبان انگلیسی": "zaban", "مطالعات اجتماعی": "motaleat", "عربی": "arabi", "فیزیک": "fizik", "شیمی": "shimi", "زیست‌شناسی": "zist" };
const HUB_MIN = 2; /* صفحه‌ی «نمونه سوال پایه‌ی …» فقط وقتی دست‌کم این تعداد آزمون داشته باشد */
function head({ title, desc, url, robots, ld, extra }) {
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#FAF7F0" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#05211A" media="(prefers-color-scheme: dark)">
<meta property="og:type" content="website">
<meta property="og:locale" content="fa_IR">
<meta property="og:site_name" content="پازمونک">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/og-image.png">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/vazirmatn.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/lp.css">
${THEME}
<style>
.qz-meta{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 18px;padding:0;list-style:none}
.qz-meta li{padding:6px 14px;border-radius:99px;background:var(--chip);border:1px solid var(--line);font-size:.9rem;font-weight:700;color:var(--accent)}
.qz-list{list-style:none;margin:0;padding:0;display:grid;gap:12px;counter-reset:qz}
.qz-list>li{counter-increment:qz;padding:18px 20px}
.qz-list>li>p{margin:0 0 10px;font-weight:700;line-height:2}
.qz-list>li>p::before{content:counter(qz,persian) ". ";color:var(--accent)}
.qz-opts{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.qz-opts li{padding:8px 14px;border-radius:12px;border:1px solid var(--line);line-height:1.9}
.qz-kind{font-size:.82rem;color:var(--muted);font-weight:600}
.qz-rows{display:grid;gap:10px}
.qz-rows a{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:14px 18px;text-decoration:none;color:var(--text)}
.qz-rows small{color:var(--muted);white-space:nowrap}
.qz-q{width:100%;box-sizing:border-box;padding:12px 16px;border-radius:14px;border:1px solid var(--line);background:var(--card,#fff);color:var(--text);font:inherit;font-size:1rem;margin:0 0 12px}
.qz-q:focus{outline:none;border-color:var(--accent)}
.qz-chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.qz-chip{padding:6px 14px;border-radius:99px;border:1px solid var(--line);background:var(--chip);color:var(--text);font:inherit;font-size:.9rem;font-weight:700;cursor:pointer}
a.qz-chip{text-decoration:none;display:inline-block}
.s .qz-sh{margin:28px 0 10px;font-size:1.3rem}
.qz-hubs{line-height:2.2;margin:10px 0 4px}
.qz-hubs a{white-space:nowrap}
.qz-chip.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.qz-rows a[hidden]{display:none}
.katex{direction:ltr;unicode-bidi:isolate;font-size:1.06em}
.katex-display{overflow-x:auto;overflow-y:hidden;max-width:100%;padding:4px 0}
</style>
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>` : ""}
${extra || ""}
</head>
<body>
<a class="skip" href="#main">پرش به محتوا</a>
${HEADER}
<main id="main">`;
}
const KATEX = `<script>(function(){if(!/\\\\[(\\[]/.test(document.body.textContent))return;var s=document.createElement('script');s.src='/katex-bundle.js';s.onload=function(){try{renderMathInElement(document.getElementById('main'),{delimiters:[{left:'\\\\[',right:'\\\\]',display:true},{left:'\\\\(',right:'\\\\)',display:false}],throwOnError:false})}catch(e){}};document.head.appendChild(s)})();</script>`;
const LIST_JS = `<script>(function(){
var q=document.getElementById('qzQ');if(!q)return;var rows=[].slice.call(document.querySelectorAll('#qzRows a')),none=document.getElementById('qzNone'),g='',chips=[].slice.call(document.querySelectorAll('.qz-chip'));
function n(t){return String(t||'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[ةۀ]/g,'ه').replace(/[أإآ]/g,'ا').replace(/ؤ/g,'و').replace(/[\\u0660-\\u0669]/g,function(d){return String(d.charCodeAt(0)-1632)}).replace(/[\\u06F0-\\u06F9]/g,function(d){return String(d.charCodeAt(0)-1776)}).replace(/\\u200C/g,' ').replace(/[\\u200D\\u0640\\u200E\\u200F]/g,'').toLowerCase().replace(/[\\u064B-\\u065F\\u0670]/g,'').replace(/[\\s_\\-–—،,.:؛;!?؟()«»"']+/g,' ').trim()}
function run(){var w=n(q.value).split(' ').filter(Boolean),k=0;rows.forEach(function(a){var d=a.getAttribute('data-n'),ok=(!g||a.getAttribute('data-g')===g)&&w.every(function(x){return d.indexOf(x)>=0});a.hidden=!ok;if(ok)k++});none.hidden=k>0}
q.addEventListener('input',run);chips.forEach(function(c){c.addEventListener('click',function(){g=c.getAttribute('data-g');chips.forEach(function(o){o.classList.toggle('on',o===c)});run()})});
if(location.hash.length>1){try{q.value=decodeURIComponent(location.hash.slice(1));run()}catch(e){}}
})();</script>`;
const foot = (scripts) => `</main>${FOOTER}
${scripts || ""}
</body>
</html>
`;
function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".new";
  fs.writeFileSync(tmp, data, { mode: 0o644 });
  fs.renameSync(tmp, file);
}

/* ---------- 3. one page per quiz ---------- */
const BC = (items) => ({ "@type": "BreadcrumbList", itemListElement: items.map(([n, u], i) => ({ "@type": "ListItem", position: i + 1, name: n, item: u })) });
const indexable = quizzes.filter((q) => q.questions.length >= MIN_Q);
/* پایه‌هایی که صفحه‌ی جدا می‌گیرند: /bank/payeh-7 = «نمونه سوال پایه‌ی هفتم» */
const hubs = new Map();
for (const q of indexable) { const g = +gradeOf(q); if (g) { if (!hubs.has(g)) hubs.set(g, []); hubs.get(g).push(q); } }
for (const [g, list] of [...hubs]) if (list.length < HUB_MIN) hubs.delete(g);
const hubSlug = (g) => "payeh-" + g;
const hubName = (g) => "پایه‌ی " + GRADES[g - 1];
/* «کلاس هفتم» همان «پایه‌ی هفتم» است و خیلی‌ها با همین عبارت جستجو می‌کنند؛ هر دو در عنوان و متن می‌آیند */
const klass = (g) => "کلاس " + GRADES[g - 1];
/* صفحه‌ی هر درس در هر پایه، فقط وقتی دست‌کم HUB_MIN آزمون داشته باشد */
const subHubs = new Map();
const subKey = (q) => { const s = subjectOf(q), g = +gradeOf(q); return s && g && SUB_SLUG[s.name] && hubs.has(g) ? `${SUB_SLUG[s.name]}-${g}` : ""; };
for (const q of indexable) { const k = subKey(q); if (k) { if (!subHubs.has(k)) subHubs.set(k, { g: +gradeOf(q), sub: subjectOf(q), list: [] }); subHubs.get(k).list.push(q); } }
for (const [k, h] of [...subHubs]) if (h.list.length < HUB_MIN) subHubs.delete(k);
const subName = (h) => `${h.sub.name} ${GRADES[h.g - 1]}`;
const kindList = (kinds) => { const a = Object.entries(kinds).map(([k, c]) => `${fa(c)} سؤال ${k}`); return a.length > 1 ? a.slice(0, -1).join("، ") + " و " + a[a.length - 1] : a[0] || ""; };
/* آزمون‌های مرتبط: اول همان درس در پایه‌های نزدیک، بعد درس‌های همان پایه، بعد بقیه (ترتیب اصلی در امتیاز برابر حفظ می‌شود) */
function related(q, max) {
  const s = subjectOf(q), g = +gradeOf(q);
  return indexable.filter((o) => o.id !== q.id).map((o, i) => {
    const so = subjectOf(o), go = +gradeOf(o);
    let sc = 0;
    if (s && so && s.name === so.name) sc += 20;
    else if (s && so && s.fam === so.fam) sc += 12;
    if (g && go) sc += g === go ? 8 : Math.max(0, 6 - Math.abs(g - go) * 2);
    return [sc, i, o];
  }).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, max).map((x) => x[2]);
}
const row = (o) => `<a class="card" href="/bank/${o.id}"><b>${esc(cut(strip(o.title), 80))}</b><small>${fa(o.questions.length)} سؤال</small></a>`;
const hubLinks = (cur) => hubs.size ? `<nav class="qz-chips" aria-label="نمونه سوال بر اساس پایه">${[...hubs.keys()].sort((a, b) => a - b).map((g) => g === cur ? `<span class="qz-chip on" aria-current="page">${esc(GRADES[g - 1])}</span>` : `<a class="qz-chip" href="/bank/${hubSlug(g)}">${esc(GRADES[g - 1])}</a>`).join("")}</nav>` : "";
for (const q of quizzes) {
  const n = q.questions.length, url = `${SITE}/bank/${q.id}`, ok = n >= MIN_Q;
  const kinds = {};
  q.questions.forEach((x) => { const k = TYPE[x.type] || "سؤال"; kinds[k] = (kinds[k] || 0) + 1; });
  const sub = subjectOf(q), g = +gradeOf(q), topic = topicOf(q), hub = ok && hubs.has(g) ? g : 0, sk = ok ? subKey(q) : "", sh = subHubs.get(sk);
  /* عنوان: عبارت اصلی جستجو اول می‌آید («نمونه سوال ریاضی کلاس هفتم: …»)؛ خودِ «آزمون … پایه …» در h1 می‌ماند */
  const kt = sub && g ? `نمونه سوال ${sub.name} ${klass(g)}${topic ? ": " + cut(topic, 50) : ""}` : "";
  const title = kt ? (kt.length <= 58 ? kt + " | پازمونک" : kt) : `${cut(strip(q.title), 60)}؛ نمونه سوال و آزمون آنلاین | پازمونک`;
  const firstQ = cut(strip((q.questions[0] || {}).text), 70);
  const desc = cut((sub && g ? `نمونه سوال ${sub.name} ${klass(g)} با پاسخ‌نامه‌ی آنلاین؛ ` : "") + (strip(q.description) || `آزمون آنلاین «${strip(q.title)}» با ${fa(n)} سؤال در پازمونک. سؤال‌ها را ببینید، آزمون را آنلاین بدهید و نمره‌تان را همان لحظه بگیرید.${firstQ ? " سؤال اول: " + firstQ : ""}`), 160);
  const crumbs = [["پازمونک", SITE + "/"], ["آزمون‌های عمومی", SITE + "/bank"]].concat(hub ? [["نمونه سوال " + hubName(hub), `${SITE}/bank/${hubSlug(hub)}`]] : []).concat(sh ? [["نمونه سوال " + subName(sh), `${SITE}/bank/${sk}`]] : []).concat([[cut(strip(q.title), 60), url]]);
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "WebPage", "@id": url + "#page", url, name: title, description: desc, inLanguage: "fa", isPartOf: { "@id": SITE + "/#site" }, dateModified: q.at, breadcrumb: { "@id": url + "#bc" } },
    Object.assign({ "@id": url + "#bc" }, BC(crumbs)),
    Object.assign({ "@type": "Quiz", "@id": url + "#quiz", name: strip(q.title), url, inLanguage: "fa", educationalUse: "practice", publisher: { "@id": SITE + "/#org" }, dateModified: q.at },
      sub ? { about: sub.name } : {}, g ? { educationalLevel: `${hubName(g)} (${klass(g)})` } : {},
      sub && g ? { keywords: [`نمونه سوال ${sub.name} ${klass(g)}`, `آزمون ${sub.name} ${hubName(g)}`, `امتحان ${sub.name} ${GRADES[g - 1]}`].join("، ") } : {}),
  ] };
  /* یک پاراگراف معرفی از روی خود آزمون (درس، پایه، نوع و تعداد سؤال‌ها، موضوع) */
  const intro = `این صفحه ${fa(n)} نمونه سوال${sub ? " " + sub.name : ""}${g ? ` ${klass(g)} (${hubName(g)}، ${LEVEL(g)})` : ""} دارد${Object.keys(kinds).length ? "، شامل " + kindList(kinds) : ""}${topic ? (/^از /.test(topic) ? "، " + topic : `، درباره‌ی ${topic}`) : ""}. سؤال‌ها را همین‌جا بخوانید و با «شروع آزمون» آنلاین جواب بدهید؛ بعد از ثبت، نمره و پاسخ‌نامه همان لحظه نشان داده می‌شود. این آزمون برای تمرین و مرور پیش از امتحان مناسب است. برای شرکت در آزمون باید با شماره‌ی موبایل یا ایمیل وارد شوید.`;
  const items = q.questions.map((x) => {
    const opts = Array.isArray(x.options) && x.type !== "essay" ? x.options : [];
    return `<li class="card"><p>${txt(x.text)}</p>${opts.length ? `<ul class="qz-opts">${opts.map((o) => `<li>${ltr(o) ? `<bdi dir="ltr">${txt(o)}</bdi>` : txt(o)}</li>`).join("")}</ul>` : `<span class="qz-kind">${esc(TYPE[x.type] || "")}</span>`}</li>`;
  }).join("\n");
  const others = related(q, 8);
  const start = `<a class="btn btn-p" href="/q/${q.id}">شروع آزمون</a>`;
  const html = head({ title, desc, url, robots: ok ? "index,follow,max-snippet:-1,max-image-preview:large" : "noindex,follow", ld, extra: "" }) + `
<section class="s"><div class="wrap"><div class="prose">
<ol class="crumbs" aria-label="مسیر"><li><a href="/">پازمونک</a></li><li><a href="/bank">آزمون‌های عمومی</a></li>${hub ? `<li><a href="/bank/${hubSlug(hub)}">${esc(hubName(hub))}</a></li>` : ""}${sh ? `<li><a href="/bank/${sk}">${esc(sh.sub.name)}</a></li>` : ""}<li aria-current="page">${esc(cut(strip(q.title), 60))}</li></ol>
<h1>${esc(strip(q.title))}</h1>
${strip(q.description) ? `<p class="lead">${esc(strip(q.description))}</p>` : `<p class="lead">این آزمون را آنلاین بدهید؛ نمره و پاسخ‌های درست بعد از ثبت نشان داده می‌شود.</p>`}
<ul class="qz-meta"><li>${fa(n)} سؤال</li>${Object.entries(kinds).map(([k, c]) => `<li>${fa(c)} ${esc(k)}</li>`).join("")}</ul>
<p>${esc(intro)}</p>
<div class="cta">${start}</div>
<h2>سؤال‌های آزمون${sub && g ? ` ${esc(sub.name)} ${esc(klass(g))}` : ""}</h2>
<p>پاسخ‌های درست اینجا نیامده‌اند؛ آزمون را بدهید تا نمره و پاسخ‌نامه را ببینید.</p>
<ol class="qz-list">
${items}
</ol>
<div class="cta" style="margin-top:18px">${start}</div>
</div></div></section>
${others.length ? `<section class="s"><div class="wrap"><h2>آزمون‌های مرتبط</h2><div class="qz-rows">${others.map(row).join("")}</div><p style="margin-top:12px">${sh ? `<a href="/bank/${sk}">همه‌ی نمونه سوال‌های ${esc(subName(sh))}</a> · ` : ""}${hub ? `<a href="/bank/${hubSlug(hub)}">همه‌ی نمونه سوال‌های ${esc(hubName(hub))}</a> · ` : ""}<a href="/bank">همه‌ی آزمون‌های عمومی</a></p></div></section>` : ""}
` + foot(KATEX);
  writeAtomic(path.join(BANK, q.id, "index.html"), html);
}

/* ---------- 3b. one page per grade: /bank/payeh-<n> ---------- */
for (const [g, list] of hubs) {
  const url = `${SITE}/bank/${hubSlug(g)}`, gn = hubName(g);
  const groups = new Map();
  for (const q of list) { const s = (subjectOf(q) || { name: "سایر" }).name; if (!groups.has(s)) groups.set(s, []); groups.get(s).push(q); }
  const subs = [...groups.keys()];
  const subText = subs.length > 1 ? subs.slice(0, -1).join("، ") + " و " + subs[subs.length - 1] : subs[0];
  const nq = list.reduce((a, q) => a + q.questions.length, 0);
  const title = `نمونه سوال ${klass(g)} (پایه ${GRADES[g - 1]}${g <= 6 ? " دبستان" : ""}) و آزمون آنلاین | پازمونک`;
  const desc = cut(`نمونه سوال و آزمون آنلاین ${klass(g)} (${gn}، ${LEVEL(g)}): ${fa(list.length)} آزمون و ${fa(nq)} سؤال در درس‌های ${subText}.`, 160);
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": url + "#page", url, name: title, description: desc, inLanguage: "fa", isPartOf: { "@id": SITE + "/#site" }, breadcrumb: { "@id": url + "#bc" },
      mainEntity: { "@type": "ItemList", itemListElement: list.map((q, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/bank/${q.id}`, name: strip(q.title) })) } },
    Object.assign({ "@id": url + "#bc" }, BC([["پازمونک", SITE + "/"], ["آزمون‌های عمومی", SITE + "/bank"], ["نمونه سوال " + gn, url]])),
  ] };
  const html = head({ title, desc, url, robots: "index,follow,max-snippet:-1,max-image-preview:large", ld }) + `
<section class="s"><div class="wrap"><div class="prose">
<ol class="crumbs" aria-label="مسیر"><li><a href="/">پازمونک</a></li><li><a href="/bank">آزمون‌های عمومی</a></li><li aria-current="page">${esc(gn)}</li></ol>
<h1>نمونه سوال و آزمون آنلاین ${esc(klass(g))} (${esc(gn)})</h1>
<p class="lead">${esc(`همه‌ی آزمون‌های عمومی ${gn} (${LEVEL(g)}) در پازمونک: ${fa(list.length)} آزمون با ${fa(nq)} سؤال در درس‌های ${subText}.`)}</p>
<p>روی هر آزمون بزنید تا سؤال‌هایش را ببینید، بعد با «شروع آزمون» آنلاین جواب بدهید؛ نمره و پاسخ‌نامه همان لحظه بعد از ثبت نشان داده می‌شود.</p>
${hubLinks(g)}
</div>
<div style="max-width:820px">${[...groups].map(([s, qs]) => `<h2 class="qz-sh">${((t, k) => (subHubs.has(k) ? `<a href="/bank/${k}">${t}</a>` : t))(esc(s === "سایر" ? "آزمون‌های دیگر " + klass(g) : "نمونه سوال " + s + " " + klass(g)), `${SUB_SLUG[s] || ""}-${g}`)}</h2><div class="qz-rows">${qs.map(row).join("")}</div>`).join("\n")}</div>
<p style="margin-top:16px"><a href="/bank">همه‌ی آزمون‌های عمومی</a></p>
<div class="cta" style="margin-top:20px"><a class="btn btn-p" href="/create">آزمون خودت را بساز</a></div>
</div></section>
` + foot("");
  writeAtomic(path.join(BANK, hubSlug(g), "index.html"), html);
}

/* ---------- 3c. one page per lesson and grade: /bank/riazi-7 = «نمونه سوال ریاضی هفتم» ---------- */
const questionLi = (x) => {
  const opts = Array.isArray(x.options) && x.type !== "essay" ? x.options : [];
  return `<li class="card"><p>${txt(x.text)}</p>${opts.length ? `<ul class="qz-opts">${opts.map((o) => `<li>${ltr(o) ? `<bdi dir="ltr">${txt(o)}</bdi>` : txt(o)}</li>`).join("")}</ul>` : `<span class="qz-kind">${esc(TYPE[x.type] || "")}</span>`}</li>`;
};
for (const [k, h] of subHubs) {
  const { g, list } = h, url = `${SITE}/bank/${k}`, name = subName(h), gn = hubName(g);
  const nq = list.reduce((a, q) => a + q.questions.length, 0);
  const topics = [...new Set(list.map(topicOf).filter(Boolean))];
  const kinds = {};
  list.forEach((q) => q.questions.forEach((x) => { const t = TYPE[x.type] || "سؤال"; kinds[t] = (kinds[t] || 0) + 1; }));
  const title = `نمونه سوال ${name} | آزمون آنلاین ${h.sub.name} ${klass(g)} | پازمونک`;
  const desc = cut(`${fa(nq)} نمونه سوال ${name} در ${fa(list.length)} آزمون آنلاین با نمره و پاسخ‌نامه‌ی فوری${topics.length ? "؛ " + topics.join("، ") : ""}.`, 160);
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": url + "#page", url, name: title, description: desc, inLanguage: "fa", isPartOf: { "@id": SITE + "/#site" }, about: h.sub.name, breadcrumb: { "@id": url + "#bc" },
      mainEntity: { "@type": "ItemList", itemListElement: list.map((q, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/bank/${q.id}`, name: strip(q.title) })) } },
    Object.assign({ "@id": url + "#bc" }, BC([["پازمونک", SITE + "/"], ["آزمون‌های عمومی", SITE + "/bank"], ["نمونه سوال " + gn, `${SITE}/bank/${hubSlug(g)}`], ["نمونه سوال " + name, url]])),
  ] };
  const chips = (items) => `<nav class="qz-chips">${items.map(([kk, l]) => `<a class="qz-chip" href="/bank/${kk}">${esc(l)}</a>`).join("")}</nav>`;
  const sameSub = [...subHubs].filter(([kk, o]) => kk !== k && o.sub.name === h.sub.name).sort((a, b) => a[1].g - b[1].g).map(([kk, o]) => [kk, subName(o)]);
  const sameGrade = [...subHubs].filter(([kk, o]) => kk !== k && o.g === g).map(([kk, o]) => [kk, subName(o)]);
  const html = head({ title, desc, url, robots: "index,follow,max-snippet:-1,max-image-preview:large", ld }) + `
<section class="s"><div class="wrap"><div class="prose">
<ol class="crumbs" aria-label="مسیر"><li><a href="/">پازمونک</a></li><li><a href="/bank">آزمون‌های عمومی</a></li><li><a href="/bank/${hubSlug(g)}">${esc(gn)}</a></li><li aria-current="page">${esc(h.sub.name)}</li></ol>
<h1>نمونه سوال ${esc(name)}</h1>
<p class="lead">${esc(`${fa(nq)} نمونه سوال ${h.sub.name} ${klass(g)} (${gn}، ${LEVEL(g)}) در ${fa(list.length)} آزمون آنلاین، شامل ${kindList(kinds)}.`)}</p>
<p>${esc(`سؤال‌ها موضوع‌به‌موضوع جدا شده‌اند. برای مرور پیش از امتحان نوبت اول (دی) یا نوبت دوم (خرداد)، آزمون موضوع‌هایی را که در کلاس خوانده‌اید انتخاب کنید. از هر آزمون دو سؤال را همین‌جا می‌بینید؛ همه‌ی سؤال‌ها در صفحه‌ی خودِ آزمون است و نمره و پاسخ‌نامه بعد از ثبت جواب‌ها نشان داده می‌شود.`)}</p>
${list.map((q) => `<h2>${esc(topicOf(q) || cut(strip(q.title), 80))}</h2>
${strip(q.description) ? `<p>${esc(strip(q.description))}</p>` : ""}
<ol class="qz-list">
${q.questions.slice(0, 2).map(questionLi).join("\n")}
</ol>
<p style="margin-top:12px"><a href="/bank/${q.id}">${esc(`دیدن هر ${fa(q.questions.length)} سؤال و شروع آزمون: ${topicOf(q) || strip(q.title)}`)}</a></p>`).join("\n")}
${sameSub.length ? `<h2>نمونه سوال ${esc(h.sub.name)} پایه‌های دیگر</h2>\n${chips(sameSub)}` : ""}
${sameGrade.length ? `<h2>درس‌های دیگر ${esc(klass(g))}</h2>\n${chips(sameGrade)}` : ""}
<p style="margin-top:12px"><a href="/bank/${hubSlug(g)}">همه‌ی نمونه سوال‌های ${esc(gn)}</a> · <a href="/bank">همه‌ی آزمون‌های عمومی</a></p>
<div class="cta" style="margin-top:20px"><a class="btn btn-p" href="/create">آزمون خودت را بساز</a></div>
</div></div></section>
` + foot(KATEX);
  writeAtomic(path.join(BANK, k, "index.html"), html);
}

/* ---------- 4. list page ---------- */
{
  const url = `${SITE}/bank`;
  const title = "آزمون‌های عمومی پازمونک | نمونه سوال و آزمون آنلاین رایگان";
  const desc = `آزمون‌های آنلاین آماده در پازمونک${indexable.length ? ` (${fa(indexable.length)} آزمون)` : ""}: سؤال‌ها را ببینید، آزمون را آنلاین بدهید و نمره‌تان را همان لحظه بگیرید.`;
  const ld = { "@context": "https://schema.org", "@graph": [
    { "@type": "CollectionPage", "@id": url + "#page", url, name: title, description: desc, inLanguage: "fa", isPartOf: { "@id": SITE + "/#site" }, breadcrumb: { "@id": url + "#bc" } },
    Object.assign({ "@id": url + "#bc" }, BC([["پازمونک", SITE + "/"], ["آزمون‌های عمومی", url]])),
  ] };
  const rows = quizzes.map((q) => `<a class="card" href="/bank/${q.id}" data-n="${esc(norm(q.title + " " + (q.description || "")))}" data-g="${gradeOf(q)}"><b>${esc(cut(strip(q.title), 80))}</b><small>${fa(q.questions.length)} سؤال</small></a>`).join("\n");
  const present = new Set(quizzes.map(gradeOf));
  const chips = [["", "همه"]].concat(GRADES.map((g, i) => [String(i + 1), g]).filter(([g]) => present.has(g))).concat(present.has("0") ? [["0", "عمومی"]] : [])
    .map(([g, l]) => `<button type="button" class="qz-chip${g === "" ? " on" : ""}" data-g="${g}">${esc(l)}</button>`).join("");
  const html = head({ title, desc, url, robots: "index,follow,max-snippet:-1,max-image-preview:large", ld }) + `
<section class="s"><div class="wrap"><div class="prose">
<ol class="crumbs" aria-label="مسیر"><li><a href="/">پازمونک</a></li><li aria-current="page">آزمون‌های عمومی</li></ol>
<h1>آزمون‌های عمومی پازمونک</h1>
<p class="lead">آزمون‌های آماده‌ای که پازمونک برای همه گذاشته است. روی هر آزمون بزنید، سؤال‌ها را ببینید و آزمون را آنلاین بدهید.</p>
${hubs.size ? `<p class="qz-hubs"><b>نمونه سوال بر اساس پایه (کلاس اول تا دوازدهم):</b> ${[...hubs.keys()].sort((a, b) => a - b).map((g) => `<a href="/bank/${hubSlug(g)}">${esc(hubName(g))}</a>`).join(" · ")}</p>` : ""}
</div>
${quizzes.length ? `<div style="max-width:820px">
<input type="search" id="qzQ" class="qz-q" placeholder="جستجو در آزمون‌ها (مثلاً ریاضی پایه هفتم)" aria-label="جستجو در آزمون‌های عمومی" autocomplete="off" maxlength="100">
${present.size > 1 ? `<div class="qz-chips" role="group" aria-label="پایه">${chips}</div>` : ""}
<p class="qz-none" id="qzNone" hidden>آزمونی با این عبارت پیدا نشد. کلمه‌ی دیگری را امتحان کنید.</p>
<div class="qz-rows" id="qzRows">${rows}</div></div>` : `<p>هنوز آزمون عمومی‌ای گذاشته نشده است. به‌زودی اینجا پر می‌شود.</p>`}
<div class="cta" style="margin-top:20px"><a class="btn btn-p" href="/create">آزمون خودت را بساز</a></div>
</div></section>
` + foot(LIST_JS);
  writeAtomic(path.join(BANK, "index.html"), html);
}

/* ---------- 5. sitemap and cleanup ---------- */
{
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Tehran" });
  const urls = [[`${SITE}/bank`, today]]
    .concat([...hubs].sort((a, b) => a[0] - b[0]).map(([g, list]) => [`${SITE}/bank/${hubSlug(g)}`, list.map((q) => q.at || today).sort().pop()]))
    .concat([...subHubs].map(([k, h]) => [`${SITE}/bank/${k}`, h.list.map((q) => q.at || today).sort().pop()]))
    .concat(indexable.map((q) => [`${SITE}/bank/${q.id}`, q.at || today]));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map(([u, d]) => `  <url>\n    <loc>${u}</loc>\n    <lastmod>${d}</lastmod>\n  </url>\n`).join("") + `</urlset>\n`;
  writeAtomic(path.join(WEB, "sitemap-bank.xml"), xml);
  /* quizzes that are no longer public: remove their folder (only folders whose name looks like a quiz id) */
  const keep = new Set(quizzes.map((q) => q.id).concat([...hubs.keys()].map(hubSlug), [...subHubs.keys()]));
  let removed = 0;
  for (const d of fs.readdirSync(BANK)) {
    const p = path.join(BANK, d);
    if (!ID_RE.test(d) || keep.has(d) || !fs.statSync(p).isDirectory()) continue;
    const f = path.join(p, "index.html");
    if (fs.existsSync(f)) fs.unlinkSync(f);
    try { fs.rmdirSync(p); } catch (e) { /* not empty: leave it */ }
    removed++;
  }
  console.log(`bank: ${quizzes.length} public quiz page(s), ${hubs.size} grade page(s), ${subHubs.size} lesson page(s), ${urls.length} in sitemap, ${removed} removed`);
}
PZBANK_END
"$NODE" --check "$TMPG" || { echo "ERR: generator file is damaged"; rm -f "$TMPG"; exit 1; }
mv -f "$TMPG" "$GEN"; chmod 755 "$GEN"
echo "OK ($GEN)"

echo "[3/4] building the pages now"
PZ_WEB="$WEB" PZ_DB="$DB" PZ_HOST="$HOST" PZ_PSQLCMD="$PZ_PSQLCMD" "$NODE" "$GEN" || { echo "ERR: the generator failed (see above). Cron was not installed."; exit 1; }

echo "[4/4] every 10 minutes (cron)"
if [ -z "${PZ_TEST:-}" ] || [ -n "${PZ_BANK_CRON:-}" ]; then
  printf '%s\n' "# Pazmoonak: rebuild public quiz pages (/bank) for Google — installed by bank-install.sh" \
    "*/10 * * * * root PZ_WEB=$WEB PZ_DB=$DB PZ_HOST=$HOST $NODE $GEN > $LOG 2>&1" > "$CRON.new"
  chmod 644 "$CRON.new"; mv -f "$CRON.new" "$CRON"
  echo "OK ($CRON)"
fi

if [ -z "${PZ_TEST:-}" ]; then
  echo "checking the live site:"
  for u in /bank /bank/payeh-7 /bank/riazi-7 /sitemap-bank.xml; do
    c=$(curl --noproxy '*' -sk -o /dev/null -m 10 -w "%{http_code}" --resolve "$HOST:443:127.0.0.1" "https://$HOST$u" 2>/dev/null || true)
    echo "  https://$HOST$u -> ${c:-?}   (200 is right)"
  done
fi
echo
echo "Done ✅  Public quiz pages: https://$HOST/bank"
echo "Undo:  rm -f $CRON $GEN; rm -rf $WEB/bank $WEB/sitemap-bank.xml"
