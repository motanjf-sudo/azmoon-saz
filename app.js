/* پازمونک: منطق برنامه
 * مسیرها:
 *   /                           صفحه‌ی اصلی
 *   /create                     انتخاب مدل آزمون
 *   /create/<tf|mcq|mixed>      ساخت آزمون
 *   /q/<id>                     شرکت در آزمون
 *   /m/<id>                     مدیریت و نتایج (کلید مدیریت از حساب کاربر خوانده می‌شود، نه از آدرس)
 */
(function () {
  "use strict";

  const cfg = window.AZMOON_CONFIG || {};
  const app = document.getElementById("app");
  const BASE_TITLE = "پازمونک";
  const LIMITS = { title: 200, desc: 2000, text: 500, opt: 300, questions: 100, minOpts: 2, maxOpts: 8, essayText: 1500, essayAns: 8000 };

  /* نوع سؤال‌ها (فیلد type هر سؤال که به سرور می‌رود) */
  const QTYPES = {
    mcq: { short: "تستی" },
    tf: { short: "درست/نادرست" },
    essay: { short: "تشریحی" },
  };

  /* مدل‌های آزمون در صفحه‌ی انتخاب. هر مدل فقط نوع سؤال‌های خودش را می‌پذیرد.
     essay آزمون تشریحی است (تصحیح دستی توسط سازنده). */
  const MODES = {
    tf: { label: "درست / نادرست", desc: "یک جمله می‌نویسید و مشخص می‌کنید درست است یا نادرست.", icon: "check", types: ["tf"] },
    mcq: { label: "تستی", desc: "چندگزینه‌ای؛ هر چند گزینه که بخواهید (۲ تا ۸) و یک پاسخ درست.", icon: "list", types: ["mcq"] },
    essay: { label: "تشریحی", desc: "پاسخ‌ها نوشتاری است و خودکار تصحیح نمی‌شود؛ خودتان با ✓ یا ✗ تصحیح می‌کنید.", icon: "pen", types: ["essay"] },
    mixed: { label: "مخلوط", desc: "ترکیبی از سؤال‌های تستی و درست/نادرست در یک آزمون.", icon: "mix", types: ["mcq", "tf"] },
  };
  const ACTIVE_MODES = ["tf", "mcq", "essay", "mixed"];
  /* ساخت با هوش مصنوعی: سه نوع سؤال که مستقل از هم انتخاب می‌شوند؛ ترکیبشان به یک «mode» برای سرور تبدیل می‌شود */
  const AI_TYPES = [["tf", "درست / نادرست", "خودکار تصحیح می‌شود", "check"], ["mcq", "تستی", "چهارگزینه‌ای، خودکار", "list"], ["essay", "تشریحی", "پاسخ نوشتاری", "pen"]];
  const AI_MODE_TYPES = { mcq: ["mcq"], tf: ["tf"], mixed: ["mcq", "tf"], essay: ["essay"], mcq_essay: ["mcq", "essay"], tf_essay: ["tf", "essay"], mixed_essay: ["mcq", "tf", "essay"] };
  const aiModeOf = (set) => {
    const k = (set.has("mcq") ? "m" : "") + (set.has("tf") ? "t" : ""), e = set.has("essay");
    return !k ? (e ? "essay" : "mcq") : (k === "mt" ? "mixed" : k === "m" ? "mcq" : "tf") + (e ? "_essay" : "");
  };
  const hasEssayQ = (qs) => Array.isArray(qs) && qs.some((q) => q && q.type === "essay");
  /* هزینه‌ی ساخت: با تصحیح خودکار تشریحی‌ها ضریب (۱ + سهم تشریحی) دارد؛ k = تعداد نوع سؤال‌های انتخاب‌شده (۱ → ×۲، ۲ → ×۱٫۵، ۳ → ×۴/۳).
     گرد به نزدیک‌ترین عدد صحیح و اگر دقیقاً وسط بود، عدد کمتر. (همان قاعده‌ی سرور) */
  const genCost = (cnt, unit, k) => {
    const base = cnt * unit;
    if (!k) return base;
    const num = base * (k + 1), q = Math.floor(num / k), r = num - q * k;
    return 2 * r > k ? q + 1 : q;
  };
  /* آزمون‌هایی که پاسخ تشریحی‌شان خودکار تصحیح می‌شود (به‌ازای هر شناسه‌ی آزمون؛ فقط برای تنظیم متن صفحه‌ها) */
  const ESAUTO = {};

  /* بزرگ‌شدن خودکار کادرهای چندخطی (متن طولانی و فرمول در موبایل بریده نشود) */
  function grow(t) {
    if (!t || !t.isConnected) return;
    t.style.height = "auto";
    if (t.scrollHeight > 0) t.style.height = t.scrollHeight + 2 + "px";
  }
  function autoGrow(t) {
    t.addEventListener("input", () => grow(t));
    requestAnimationFrame(() => requestAnimationFrame(() => grow(t)));
  }
  /* متن ساده‌ی یک سؤال برای عنوان‌های کوتاه: فرمول‌ها با «(فرمول)» جایگزین می‌شوند */
  const plainQ = (t) => String(t == null ? "" : t).replace(/\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, " (فرمول) ").replace(/\s+/g, " ").trim();

  const ICONS = {
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="7" r="1.6"/><circle cx="5" cy="12" r="1.6"/><circle cx="5" cy="17" r="1.6"/><path d="M10 7h10M10 12h10M10 17h10"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3.2 3.2L12 5.5"/><path d="M13.5 15l5.5 5.5M19 15l-5.5 5.5"/><path d="M20.5 3.5L3.5 20.5" stroke-opacity=".4" stroke-dasharray="1.2 2.4"/></svg>',
    mix: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3.5" width="13" height="9" rx="2.2"/><rect x="8" y="11.5" width="13" height="9" rx="2.2"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M14 7l3 3"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 14l6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 10l6 6 6-6"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    tick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    cross: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  };

  /* ---------- ابزارها ---------- */
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const FA = "۰۱۲۳۴۵۶۷۸۹";
  const faNum = (n) => String(n).replace(/\d/g, (d) => FA[d]);
  /* تاریخ و ساعت فارسی: هر قالب یک بار ساخته می‌شود (ساختنش سنگین است و در فهرست‌های بلند، گوشی ضعیف را گیر می‌انداخت) */
  const FA_DF = new Map();
  const faD = (t, loc, o) => {
    if (isNaN(t)) return String(t);
    const k = loc + (o ? JSON.stringify(o) : "");
    let f = FA_DF.get(k);
    if (!f) { f = new Intl.DateTimeFormat(loc, o); FA_DF.set(k, f); }
    return f.format(t);
  };
  /* هر نوع ناشناخته (مثلاً آزمون‌های قدیمی) چندگزینه‌ای حساب می‌شود */
  const typeOf = (t) => (t === "tf" ? "tf" : t === "essay" ? "essay" : "mcq");

  function randomSecret() {
    const a = new Uint8Array(24);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function baseUrl() {
    return location.origin;
  }

  /* ---------- مسیرها: آدرس‌های تمیز (/q/abc) بدون # ---------- */
  const curPath = () => location.pathname + location.search;
  const isHomePath = () => location.pathname === "/" || location.pathname === "";
  /* کلید مدیریتِ آزمون‌هایی که همین لحظه ساخته یا با لینک قدیمی باز شده‌اند (فقط در حافظه‌ی همین صفحه) */
  const memSecrets = {};
  /* لینک‌های قدیمی (#/q/abc، #/m/abc/کلید) به آدرس تمیز تبدیل می‌شوند */
  function upgradeLegacy() {
    const h = location.hash;
    if (!/^#\//.test(h)) return;
    const hp = h.slice(1).split("?");
    const parts = hp[0].split("/").filter(Boolean);
    if ((parts[0] === "m" || parts[0] === "edit") && parts[1] && /^[A-Za-z0-9]{16,128}$/.test(parts[2] || "")) {
      memSecrets[safeDecode(parts[1])] = parts[2];
      parts.length = 2;
    }
    const q = hp[1] ? "?" + hp[1] : location.search;
    try { history.replaceState(null, "", "/" + parts.join("/") + q); } catch (e) { /* ignore */ }
  }
  /* رفتن به یک مسیر داخلی بدون بارگذاری دوباره‌ی صفحه */
  function go(to, replace) {
    to = String(to || "/");
    if (to.charAt(0) !== "/") to = "/" + to;
    if (genLockHash !== null) return;
    if (to === curPath()) { if (to === "/tutor") window.dispatchEvent(new Event("pz:tutor-again")); window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" }); return; }
    try { history[replace ? "replaceState" : "pushState"](null, "", to); } catch (e) { location.assign(to); return; }
    window.dispatchEvent(new Event("pz:nav"));
    route();
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ساخت سریع عنصر DOM (بدون innerHTML، پس برای متن کاربر امن است) */
  function el(tag, props, kids) {
    const n = document.createElement(tag);
    if (props) {
      for (const k in props) {
        const v = props[k];
        if (v == null || v === false) continue;
        if (k === "class") n.className = v;
        else if (k === "text") n.textContent = v;
        else if (k === "html") n.innerHTML = v; /* فقط برای آیکون‌های ثابت */
        else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v);
        else if (k === "value" || k === "checked" || k === "disabled") n[k] = v;
        else n.setAttribute(k, v === true ? "" : v);
      }
    }
    if (kids) (Array.isArray(kids) ? kids : [kids]).forEach((c) => { if (c != null) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }


  /* ---------- نمایش فرمول‌های ریاضی (LaTeX) با KaTeX؛ فقط وقتی متنی علامت $ دارد بارگذاری می‌شود ---------- */
  let katexP = null;
  function loadKatex() {
    if (window.renderMathInElement) return Promise.resolve(true);
    if (katexP) return katexP;
    const addScript = (src) => new Promise((res, rej) => {
      const n = document.createElement("script");
      n.src = src;
      n.onload = () => res();
      n.onerror = () => { n.remove(); rej(new Error("load")); };
      document.head.appendChild(n);
    });
    /* اول فایل داخل خود سایت (katex-bundle.js، همه‌چیز در یک فایل) که بعد از بار اول در حافظه‌ی مرورگر (Cache Storage) می‌ماند تا دفعه‌های بعد فوری بالا بیاید؛ هیچ کدی از سایت دیگر بارگذاری نمی‌شود */
    const timed = (p, ms) => Promise.race([p, new Promise((res, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
    const bundleCached = async () => {
      const KV = "katex-bundle-0.16.11";
      if (!("caches" in window)) throw new Error("nocache");
      const c = await caches.open("pz-katex");
      let r = await c.match(KV);
      if (!r) {
        const n = await timed(fetch("/katex-bundle.js"), 25000);
        if (!n.ok) throw new Error("http");
        try { await c.put(KV, n.clone()); } catch (e) { /* ignore */ }
        r = n;
      }
      const code = await r.text();
      if (code.length < 100000) { try { await c.delete(KV); } catch (e) { /* ignore */ } throw new Error("bad"); }
      const u = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      try { await addScript(u); } finally { URL.revokeObjectURL(u); }
    };
    katexP = bundleCached()
      .catch(() => addScript("/katex-bundle.js"))
      .then(() => !!window.renderMathInElement)
      .catch(() => false)
      .then((ok) => { if (!ok) katexP = null; return ok; });
    return katexP;
  }
  /* $...$ فقط وقتی فرمول حساب می‌شود که داخلش نشانه‌ی ریاضی باشد (تا «۵ دلار و ۱۰ دلار» خراب نشود) */
  /* فرمول‌های کوتاهِ بی‌علامت: ab، 3x، 5xy، 2π، x'، n!، 50%، 90°، 5 cm H2O و فهرستشان (a, b یا 3:4؛ عدد و حرف قاطی نه). فاصله‌ی اول و آخر یعنی متن معمولی است («۵$ or ۱۰$») */
  const MATH_SHORT = /^(?:(?:(?:\d+(?:[.,]\d+)?)?[A-Za-z\u0370-\u03FF]{1,4}['\u2032]{0,3}!?|[A-Z][A-Za-z]{0,5}\d[A-Za-z0-9]{0,6}|\|[^|]{1,20}\|)(?:\s*[,:]\s*(?:(?:\d+(?:[.,]\d+)?)?[A-Za-z\u0370-\u03FF]{1,4}['\u2032]{0,3}!?|[A-Z][A-Za-z]{0,5}\d[A-Za-z0-9]{0,6}|\|[^|]{1,20}\|))*|\d+(?:[.,]\d+)?(?:[!%\u00B0'\u2032]| [A-Za-z]{1,3})?(?:\s*[,:]\s*\d+(?:[.,]\d+)?(?:[!%\u00B0'\u2032]| [A-Za-z]{1,3})?)*|[[\]][^[\]]{1,30}[[\]])$/;
  function normalizeMath(t) {
    /* آزمون‌های قدیمی: \f و \t و \b داخل فرمول به‌اشتباه کاراکتر کنترلی شده‌اند */
    t = t.replace(/\$[^$\n]*\$/g, (seg) => seg.replace(/\f/g, "\\f").replace(/\t/g, "\\t").replace(/\x08/g, "\\b").replace(/\r/g, "\\r"));
    const clean = (a) => a.replace(/\\[()[\]]/g, "").replace(/(^|[^\\])%/g, "$1\\%").trim();   /* % در KaTeX یعنی توضیح؛ باید \% باشد */
    /* مدل‌ها گاهی عدد را با رقم فارسی/عربی داخل $...$ می‌نویسند ($۳$)؛ KaTeX رقم فارسی نمی‌شناسد، پس قبل از تشخیص به رقم لاتین برگردانده می‌شود */
    const lat = (a) => a.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0)).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\u066B/g, ".").replace(/\u066C/g, ",");
    /* داخل $...$ وقتی فرمول حساب می‌شود که حرف فارسی/عربی نداشته باشد و نشانه‌ی ریاضی (عملگر، پرانتز، توان…) یا فقط یک متغیر/عدد باشد */
    const isMath = (a) =>
      !/[\u0600-\u06FF]/.test(a) && a.trim() !== "" &&
      (/[\\^_{}=+\-*/<>()×÷≤≥≠≈√∞±·]/.test(a) || /^\s*([A-Za-z]|-?\d+([.,]\d+)?)\s*$/.test(a) || MATH_SHORT.test(a));
    return t
      .replace(/\$\$([\s\S]+?)\$\$/g, (m, a) => { const l = lat(a); return isMath(l) ? "\\[" + clean(l) + "\\]" : m; })
      .replace(/\$([^$\n]+?)\$/g, (m, a) => { const l = lat(a); return isMath(l) ? "\\(" + clean(l) + "\\)" : m; });
  }
  /* در متن راست‌به‌چپ، عبارتی مثل «۹ − ۵» برعکس دیده می‌شود (۵ − ۹). هر عبارت عددی را در یک جداکننده‌ی چپ‌به‌راست نامرئی می‌گذاریم تا همان‌طور که نوشته شده خوانده شود. فرمول‌های $…$ دست نمی‌خورند. */
  const BIDI_RUN = /[0-9\u06F0-\u06F9][0-9\u06F0-\u06F9\u066B.,]*(?:\s*[-+\u00D7\u00F7=<>\u2212]\s*[0-9\u06F0-\u06F9][0-9\u06F0-\u06F9\u066B.,]*)+/g;
  const BIDI_MATH = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/;
  const bidiDone = new WeakSet();
  /* گزینه‌ای که فقط انگلیسی است (مثل «It's blue.») چپ‌به‌راست نوشته شود تا نقطه و علامت سؤالش سر جایش بماند */
  const ltrOpt = (o) => { const t = String(o == null ? "" : o).replace(/\$[^$]*\$/g, ""); return /[A-Za-z]/.test(t) && !/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(t) ? ' dir="ltr"' : ""; };
  function fixBidi(root) {
    if (!root || !/[0-9\u06F0-\u06F9]\s*[-+\u00D7\u00F7=<>\u2212]\s*[0-9\u06F0-\u06F9]/.test(root.textContent || "")) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/^(INPUT|TEXTAREA|SCRIPT|STYLE|OPTION)$/.test(n.parentNode.nodeName) || (n.parentNode.closest && n.parentNode.closest(".katex")) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    nodes.forEach((n) => {
      if (bidiDone.has(n)) return;
      bidiDone.add(n);
      if (n.data.indexOf("\u2066") >= 0) return;
      const v = n.data.split(BIDI_MATH).map((part, k) => (k % 2 ? part : part.replace(BIDI_RUN, (m) => "\u2066" + m + "\u2069"))).join("");
      if (v !== n.data) n.data = v;
    });
  }
  /* جمله‌ی انگلیسی وسط متن فارسی سؤال (مثل «جای خالی را کامل کنید: Look! The baby ___ .») یک‌جا و چپ‌به‌راست بماند تا نقطه و جای خالی جابه‌جا نشوند */
  const LAT_RUN = /[A-Za-z][A-Za-z0-9\u2019' ,.!?"()_\-:;\/&]*[A-Za-z0-9.!?)"'_]|[A-Za-z]/g;
  const latDone = new WeakSet();
  function latBidi(root) {
    if (!root || !root.querySelectorAll || !/[A-Za-z]/.test(root.textContent || "")) return;
    root.querySelectorAll(".qcard h2, .rv-top + h2, .dq-t").forEach((h) => {
      const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentNode.closest && n.parentNode.closest(".katex") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const nodes = [];
      while (w.nextNode()) nodes.push(w.currentNode);
      nodes.forEach((n) => {
        if (latDone.has(n)) return;
        latDone.add(n);
        if (!/[A-Za-z]/.test(n.data) || !/[\u0600-\u06FF]/.test(n.data)) return;
        const v = n.data.split(BIDI_MATH).map((part, k) => (k % 2 ? part : part.replace(LAT_RUN, (m) => "\u2066" + m + "\u2069"))).join("");
        if (v !== n.data) n.data = v;
      });
    });
  }
  function renderMath(root) {
    fixBidi(root);
    latBidi(root);
    if (!root || !/[$\\]/.test(root.textContent || "")) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/^(INPUT|TEXTAREA|SCRIPT|STYLE|OPTION)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    let any = false;
    nodes.forEach((n) => {
      if (n.data.indexOf("$") < 0) return;
      const v = normalizeMath(n.data);
      if (v !== n.data) { n.data = v; any = true; }
    });
    if (!any && !/\\[(\[]/.test(root.textContent)) return;
    loadKatex().then((ok) => {
      if (!root.isConnected) return;
      if (!ok || !window.renderMathInElement) {   /* بارگذاری فرمول‌ها نشد (اینترنت ضعیف): چند بار دیگر، با فاصله، دوباره تلاش می‌شود */
        const n = (root._mrt = (root._mrt || 0) + 1);
        if (n <= 4) setTimeout(() => renderMath(root), 3000 * n);
        return;
      }
      try {
        window.renderMathInElement(root, {
          delimiters: [{ left: "\\[", right: "\\]", display: true }, { left: "\\(", right: "\\)", display: false }],
          throwOnError: false,
          ignoredTags: ["script", "style", "textarea", "input", "option", "pre", "code"],
        });
      } catch (e) { /* ignore */ }
      /* فرمول کوتاه وسط سؤال یا گزینه از جای «−» دو خط نشود؛ فقط اگر در عرض کادر جا نشد، شکستنش آزاد است */
      root.querySelectorAll(".qcard .katex").forEach((k) => {
        const b = k.closest("h2,label,li,p,div");
        if (!b || !b.clientWidth || k.closest(".katex-display")) return;
        k.style.whiteSpace = "nowrap";
        if (k.getBoundingClientRect().width > b.clientWidth - 8) k.style.whiteSpace = "";
      });
      if (root.isConnected && ((root.closest && root.closest(".tt-md")) || (root.classList && root.classList.contains("tt-md")))) ttFitSoon(root);   /* معادله‌ی بلند در تخته‌ی معلم کوچک می‌شود */
    });
  }

  const tokenOf = () => { const a = auth.get(); return a ? a.token : null; };

  async function rpc(name, args) {
    let res;
    try {
      res = await fetch(cfg.SUPABASE_URL + "/rest/v1/rpc/" + name, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: cfg.SUPABASE_ANON_KEY,
          Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY,
        },
        body: JSON.stringify(args),
      });
    } catch (e) {
      throw new Error("ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید.");
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* بدنه‌ی خالی */ }
    if (!res.ok) {
      const msg = (data && (data.message || data.hint)) || "خطایی رخ داد (" + res.status + ")";
      if (/دوباره وارد شوید/.test(msg)) auth.clear();   /* نشست منقضی یا نامعتبر است */
      throw new Error(msg);
    }
    return data;
  }

  /* اگر حافظه‌ی مرورگر بسته یا پر باشد (حالت خصوصی/مسدود)، داده‌ها دست‌کم تا بسته شدن همین زبانه در حافظه می‌مانند تا ورود و پیش‌نویس کار کند */
  const memStore = Object.create(null);
  const store = {
    get(k, d) {
      if (k in memStore) return memStore[k];
      try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
    },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); delete memStore[k]; return true; } catch (e) { memStore[k] = v; return false; }
    },
    del(k) {
      delete memStore[k];
      try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
    },
    addQuiz(item) {
      const l = this.get("myQuizzes", []).filter((x) => x && x.id !== item.id);
      l.unshift(item);
      this.set("myQuizzes", l.slice(0, 50));
    },
    removeQuiz(id) {
      this.set("myQuizzes", this.get("myQuizzes", []).filter((x) => x && x.id !== id));
    },
    localQuizzes() {
      return this.get("myQuizzes", []).filter((m) => m && m.id && m.secret);
    },
  };

  /* ذخیره‌ی آزمون: اگر کاربر وارد شده باشد روی حساب (شماره‌اش) ذخیره می‌شود، وگرنه روی همین دستگاه.
     اگر ذخیره روی حساب نشد (مثلاً قطعی اینترنت)، آزمون روی دستگاه نگه داشته می‌شود تا گم نشود. */
  async function keepQuiz(item) {
    const s = auth.get();
    if (s) {
      try {
        const r = await rpc("account_claim", { p_token: s.token, p_id: item.id, p_secret: item.secret });
        if (r && r.ok) { store.removeQuiz(item.id); return; }
        if (r && r.error === "no_session") auth.clear();
      } catch (e) { /* روی دستگاه نگه می‌داریم */ }
    }
    store.addQuiz(item);
  }

  /* انتقال آزمون‌های روی دستگاه به حساب + خواندن فهرست حساب */
  let accountJob = null;
  function loadAccountQuizzes(s) {
    if (accountJob) return accountJob;
    accountJob = (async () => {
      try {
        for (const m of store.localQuizzes()) {
          let r;
          try { r = await rpc("account_claim", { p_token: s.token, p_id: m.id, p_secret: m.secret }); } catch (e) { return { items: [], error: true }; }
          if (r && r.ok) store.removeQuiz(m.id);
          else if (r && r.error === "no_session") { auth.clear(); return { items: [], loggedOut: true }; }
          else if (r && (r.error === "not_found" || r.error === "bad_secret")) store.removeQuiz(m.id);
        }
        let r;
        try { r = await rpc("account_quizzes", { p_token: s.token }); } catch (e) { return { items: [], error: true }; }
        if (r && r.ok && Array.isArray(r.items)) return { items: r.items };
        if (r && r.error === "no_session") { auth.clear(); return { items: [], loggedOut: true }; }
        return { items: [], error: true };
      } finally {
        accountJob = null;
      }
    })();
    return accountJob;
  }

  function setTitle(t) {
    document.title = t ? t + " | " + BASE_TITLE : BASE_TITLE + " | ساخت آزمون آنلاین با هوش مصنوعی";
  }

  function copyHandlers(root) {
    root.querySelectorAll("[data-copy]").forEach((b) => {
      b.addEventListener("click", async () => {
        const input = root.querySelector(b.dataset.copy);
        if (!input) return;
        try { await navigator.clipboard.writeText(input.value); } catch (e) { input.select(); try { document.execCommand("copy"); } catch (e2) { /* ignore */ } }
        const old = b.textContent;
        b.textContent = "کپی شد ✓";
        setTimeout(() => { b.textContent = old; }, 1500);
      });
    });
  }

  /* ---------- نمایش خطا / راه‌اندازی ---------- */
  function showError(text, retry) {
    app.innerHTML =
      '<div class="err" role="alert">' + esc(text) + "</div>" +
      '<div class="actions">' +
      (retry ? '<button class="btn" type="button" id="retry">تلاش دوباره</button>' : "") +
      '<a class="btn ghost" href="/">بازگشت به صفحه‌ی اصلی</a></div>';
    if (retry) document.getElementById("retry").addEventListener("click", retry);
  }

  function showSetup() {
    setTitle();
    app.innerHTML =
      "<h1>راه‌اندازی لازم است</h1>" +
      '<div class="warn">مقدارهای <code>SUPABASE_URL</code> و <code>SUPABASE_ANON_KEY</code> در فایل <code>config.js</code> پر نشده‌اند. مراحل در فایل README.md توضیح داده شده است.</div>';
  }

  /* ---------- صفحه‌ی اصلی ---------- */
  let homeTok = null;
  const isHomeHash = isHomePath;

  /* فهرست آزمون‌های من: ۵ آزمونِ تازه دیده می‌شود و بقیه با اسکرول داخل همان کادر؛ جستجو بر اساس نام */
  const MINE_VIS = 5;
  const CROSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
  const nrm = (v) => String(v == null ? "" : v).toLowerCase()
    .replace(/[\u064A\u0649]/g, "ی").replace(/\u0643/g, "ک").replace(/[\u0622\u0623\u0625]/g, "ا").replace(/\u0629/g, "ه")
    .replace(/[\u200c\u200d\u064B-\u065F\u0640]/g, "")
    .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/\s+/g, " ").trim();
  /* آزمون‌های عمومی: فقط ادمین می‌تواند تیک بزند (سرور هم بررسی می‌کند)؛ pubIds مجموعه‌ی شناسه‌ی آزمون‌های عمومی است */
  let pubIds = null, pubHook = null;
  function pubLoad() {
    return rpc("public_quiz_ids", {}).then((r) => { pubIds = new Set(Array.isArray(r) ? r : []); }).catch(() => { /* تیک‌ها نمایش داده نمی‌شوند */ });
  }
  const mineRow = (m) =>
    '<div class="mine-row"><span class="mine-t">' + esc(m.title) +
    (m.participants != null ? '<small class="mine-n">' + faNum(m.participants) + " شرکت‌کننده</small>" : "") + "</span>" +
    (adminOk && pubIds ? '<label class="mine-pub' + (pubIds.has(m.id) ? " on" : "") + '" title="نمایش در بخش آزمون‌های عمومی"><input type="checkbox" data-pub="' + esc(m.id) + '"' + (pubIds.has(m.id) ? " checked" : "") + "><span>عمومی</span></label>" : "") +
    '<a class="btn small ghost" href="/q/' + encodeURIComponent(m.id) + '">باز کردن</a>' +
    '<a class="btn small" href="/m/' + encodeURIComponent(m.id) + '">مدیریت</a>' +
    '<button class="mine-del" type="button" data-id="' + esc(m.id) + '" aria-label="پاک کردن آزمون «' + esc(m.title) + '»" title="پاک کردن آزمون">' + CROSS + "</button></div>";
  function mineMore(l) { l.classList.toggle("more", l.scrollHeight - l.scrollTop - l.clientHeight > 3 && !!l.style.maxHeight); }
  /* هر کار اسکرول حداکثر یک بار در هر فریم انجام می‌شود (روان ماندن اسکرول در گوشی ضعیف) */
  function perFrame(fn) { let on = false; return () => { if (on) return; on = true; requestAnimationFrame(() => { on = false; fn(); }); }; }
  function mineFit() {
    const l = document.getElementById("mineList");
    if (!l || !l.offsetParent) return;
    l.style.maxHeight = "";
    const r = l.children;
    if (r.length > MINE_VIS) {
      const a = r[0], b = r[MINE_VIS - 1];
      l.style.maxHeight = (b.offsetTop - a.offsetTop + b.offsetHeight + 22) + "px";
    }
    mineMore(l);
  }
  window.addEventListener("resize", mineFit);

  /* ---------- آزمون‌هایی که کاربر داده (صفحه‌ی اصلی: «شرکت‌کرده‌ها» + صفحه‌ی ‎/taken/آزمون‎) ---------- */
  const HOME_TAB = "pz:homeTab";
  const homeTabGet = () => { try { return sessionStorage.getItem(HOME_TAB) || ""; } catch (e) { return ""; } };
  const homeTabSet = (v) => { try { sessionStorage.setItem(HOME_TAB, v); } catch (e) { /* بی‌اهمیت */ } };
  /* فهرست از سرور؛ اگر قابلیت روی سرور نصب نباشد یا خطا بدهد null (آن‌وقت بخش «شرکت‌کرده‌ها» اصلاً نشان داده نمی‌شود) */
  function tdLoad(sess) {
    return rpc("my_taken", { p_token: sess.token }).then((r) => (r && r.ok && Array.isArray(r.items) ? { items: r.items } : null), () => null);
  }
  const tdDay = (v) => {
    const t = new Date(v);
    if (isNaN(t)) return "";
    const o = { day: "numeric", month: "long" };
    try { if (faD(t, "fa-IR-u-ca-persian", { year: "numeric" }) !== faD(new Date(), "fa-IR-u-ca-persian", { year: "numeric" })) o.year = "numeric"; } catch (e) { /* ignore */ }
    return faD(t, "fa-IR", o);
  };
  const tdPctCls = (sc, tot) => { const p = tot ? sc / tot : 0; return p >= 0.8 ? "ok" : p >= 0.5 ? "mid" : "low"; };
  const tdChip = (t) => {
    if (t.essay && !t.graded) return '<span class="tk-sc wait">در انتظار تصحیح</span>';
    const sc = Number(t.score), tot = Number(t.total);
    if (!isFinite(sc) || !isFinite(tot) || tot <= 0) return "";
    return '<span class="tk-sc ' + tdPctCls(sc, tot) + '">' + faNum(sc) + " از " + faNum(tot) + "</span>";
  };
  const tdRow = (t) =>
    '<div class="mine-row tk-row"><span class="mine-t">' + esc(t.title) + '<small class="mine-n">' + esc(tdDay(t.at)) + (tdDay(t.at) ? "، " : "") + faNum(Number(t.n) || 1) + " بار شرکت</small></span>" +
    tdChip(t) + '<a class="btn small ghost" href="/taken/' + encodeURIComponent(t.id) + '">دیدن</a></div>';
  function tdFit() {
    const l = document.getElementById("tkList");
    if (!l || !l.offsetParent) return;
    l.style.maxHeight = "";
    const r = l.children;
    if (r.length > MINE_VIS) {
      const a = r[0], b = r[MINE_VIS - 1];
      l.style.maxHeight = (b.offsetTop - a.offsetTop + b.offsetHeight + 22) + "px";
    }
    mineMore(l);
  }
  window.addEventListener("resize", tdFit);
  function tdCss() {
    if (document.getElementById("tdCss")) return;
    const st = document.createElement("style");
    st.id = "tdCss";
    const dark = ".tk-sc.ok{background:rgba(74,222,128,.16);color:#86efac}.tk-sc.mid{background:rgba(250,204,21,.16);color:#fde047}.tk-sc.low{background:rgba(248,113,113,.16);color:#fca5a5}.tk-sc.wait{background:rgba(251,146,60,.16);color:#fdba74}.tk-wait b{color:#fdba74}";
    st.textContent =
      ".hm-seg{display:flex;padding:4px;border-radius:16px;background:color-mix(in srgb,var(--accent) 8%,transparent);border:1px solid var(--line);margin:10px 0 12px;gap:4px}" +
      ".hm-seg button{flex:1;min-width:0;border:0;background:transparent;font:inherit;font-weight:800;font-size:.92rem;color:var(--muted);padding:10px 6px;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;transition:background .2s,color .2s}" +
      ".hm-seg button i{font-style:normal;font-size:.75rem;min-width:22px;height:22px;line-height:22px;border-radius:11px;padding:0 6px;box-sizing:border-box;background:color-mix(in srgb,var(--accent) 14%,transparent);color:var(--accent);white-space:nowrap}" +
      ".hm-seg button[aria-selected=true]{background:var(--btn-grad);color:var(--on-accent);box-shadow:0 8px 18px -12px rgba(15,81,50,.7)}" +
      ".hm-seg button[aria-selected=true] i{background:rgba(255,255,255,.22);color:var(--on-accent)}" +
      ".hm-seg button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}" +
      ".hm-pane[hidden]{display:none}" +
      ".tk-sc{flex:none;font-size:.8rem;font-weight:800;padding:5px 10px;border-radius:999px;white-space:nowrap}" +
      ".tk-sc.ok{background:#dcfce7;color:#166534}.tk-sc.mid{background:#fef9c3;color:#854d0e}.tk-sc.low{background:#fee2e2;color:#991b1b}.tk-sc.wait{background:#ffedd5;color:#9a3412}" +
      ":root[data-theme=dark] " + dark.replace(/\}(?=.)/g, "}:root[data-theme=dark] ") +
      "@media (prefers-color-scheme:dark){:root:not([data-theme=light]) " + dark.replace(/\}(?=.)/g, "}:root:not([data-theme=light]) ") + "}" +
      ".tk-empty{text-align:center;padding:16px 4px 8px;margin:0}" +
      ".tk-back{display:inline-flex;align-items:center;gap:6px;padding:8px 14px 8px 12px;border-radius:999px;border:1px solid var(--line);background:var(--surface);color:var(--accent);font-weight:700;font-size:.9rem;text-decoration:none}" +
      ".tk-back svg{width:18px;height:18px}" +
      ".tk-page h1{margin-top:14px}" +
      ".tk-meta{display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 12px}.tk-meta span{font-size:.8rem;padding:4px 10px;border-radius:999px;background:var(--surface);border:1px solid var(--line);color:var(--muted)}" +
      ".tk-wait{display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px 0;text-align:center}.tk-wait b{font-size:1.25rem;color:#9a3412}.tk-wait p{margin:0}" +
      ".tk-page .actions{margin:14px 0 6px}" +
      ".tk-page .es-a{margin-top:8px}";
    document.head.appendChild(st);
  }

  function viewHome() {
    setTitle();
    const sess = auth.get();
    homeTok = sess ? sess.token : "";

    const draw = (items, note, tk) => {
      const taken = sess && tk && Array.isArray(tk.items) ? tk.items : null;   /* null: قابلیت روی سرور نیست یا کاربر وارد نشده */
      if (!items.length && !(taken && taken.length)) {
        app.innerHTML =
          (note || "") +
          '<div class="card empty">' + ICONS.doc +
          "<h2>هنوز آزمونی نساخته‌اید</h2>" +
          '<p class="muted">با چند کلیک اولین آزمون خود را بسازید و لینکش را برای دیگران بفرستید.</p>' +
          '<div class="actions" style="justify-content:center"><a class="btn" href="/create">ساخت اولین آزمون</a>' + (sess ? '<a class="btn ghost" href="/groups">گروه‌ها</a>' : "") + "</div></div>";
        return;
      }
      items = items.slice();
      const rowsOf = () => items.map((m) => ({ m: m, n: nrm(m.title) }));
      const hasMine = items.length > 0;
      const mineSearch = items.length > MINE_VIS
        ? '<div class="mine-search"><input type="text" id="mineQ" inputmode="search" enterkeyhint="search" autocomplete="off" spellcheck="false" maxlength="80" placeholder="جستجوی نام آزمون…" aria-label="جستجوی نام آزمون" aria-controls="mineList">' +
          '<button class="mine-clear" id="mineClr" type="button" aria-label="پاک کردن جستجو" hidden>×</button></div>'
        : "";
      const mineBody =
        '<div class="err" id="mineErr" role="alert" hidden></div>' +
        (hasMine
          ? '<div class="mine-list" id="mineList" tabindex="-1">' + items.map(mineRow).join("") + "</div>" +
            '<p class="muted mine-none" id="mineNone" role="status" hidden>آزمونی با این نام پیدا نشد.</p>'
          : '<p class="muted tk-empty">هنوز آزمونی نساخته‌اید. با «ساخت آزمون جدید» اولین آزمونتان را بسازید.</p>') +
        (sess ? "" : '<p class="hint">این آزمون‌ها فقط روی همین دستگاه هستند. برای اینکه روی حسابتان بمانند و از هر دستگاهی ببینیدشان، <a href="/signup">وارد شوید یا ثبت‌نام کنید</a>.</p>');
      const homeActs = '<div class="actions"><a class="btn" href="/create">ساخت آزمون جدید</a>' + (sess ? '<a class="btn ghost" href="/groups">گروه‌ها</a>' : "") + "</div>";
      let tab = "mine";
      if (!taken) {
        app.innerHTML =
          (note || "") +
          '<div class="card"><div class="sec-t"><h2>' + (sess ? "آزمون‌های شما" : "آزمون‌هایی که روی این دستگاه ساخته‌اید") + '</h2><span class="badge" id="mineCnt" aria-live="polite">' + faNum(items.length) + "</span></div>" +
          mineSearch + mineBody + "</div>" + homeActs;
      } else {
        /* دو بخش: «ساخته‌های من» و «شرکت‌کرده‌ها» (انتخاب آخر در همین زبانه یادش می‌ماند) */
        tab = !hasMine ? "taken" : homeTabGet() === "taken" ? "taken" : "mine";
        const seg = (id, k, label, cnt, cntId) => '<button type="button" role="tab" id="' + id + '" aria-controls="' + (k === "mine" ? "paneMine" : "paneTaken") + '" aria-selected="' + String(tab === k) + '" tabindex="' + (tab === k ? "0" : "-1") + '">' + label + ' <i id="' + cntId + '" aria-live="polite">' + faNum(cnt) + "</i></button>";
        const takenBody = taken.length
          ? (taken.length > MINE_VIS
              ? '<div class="mine-search"><input type="text" id="tkQ" inputmode="search" enterkeyhint="search" autocomplete="off" spellcheck="false" maxlength="80" placeholder="جستجوی نام آزمون…" aria-label="جستجوی نام آزمون" aria-controls="tkList">' +
                '<button class="mine-clear" id="tkClr" type="button" aria-label="پاک کردن جستجو" hidden>×</button></div>'
              : "") +
            '<div class="mine-list" id="tkList" tabindex="-1">' + taken.map(tdRow).join("") + "</div>" +
            '<p class="muted mine-none" id="tkNone" role="status" hidden>آزمونی با این نام پیدا نشد.</p>'
          : '<p class="muted tk-empty">هنوز در آزمونی شرکت نکرده‌اید. وقتی آزمونی بدهید، نمره و پاسخ‌هایتان اینجا می‌ماند.</p>';
        app.innerHTML =
          (note || "") +
          '<div class="card"><div class="sec-t"><h2>آزمون‌های من</h2></div>' +
          '<div class="hm-seg" role="tablist" aria-label="آزمون‌های من">' + seg("segMine", "mine", "ساخته‌های من", items.length, "mineCnt") + seg("segTaken", "taken", "شرکت‌کرده‌ها", taken.length, "tkCnt") + "</div>" +
          '<div class="hm-pane" id="paneMine" role="tabpanel" aria-labelledby="segMine"' + (tab === "mine" ? "" : " hidden") + ">" + mineSearch + mineBody + "</div>" +
          '<div class="hm-pane" id="paneTaken" role="tabpanel" aria-labelledby="segTaken"' + (tab === "taken" ? "" : " hidden") + ">" + takenBody + "</div>" +
          "</div>" + homeActs;
        tdCss();
        const segs = [document.getElementById("segMine"), document.getElementById("segTaken")];
        const paneM = document.getElementById("paneMine"), paneT = document.getElementById("paneTaken");
        const pick = (k, focus) => {
          segs.forEach((b) => { const on = (b.id === "segTaken") === (k === "taken"); b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); });
          paneM.hidden = k !== "mine";
          paneT.hidden = k !== "taken";
          homeTabSet(k);
          if (k === "mine") mineFit(); else tdFit();
        };
        segs.forEach((b) => {
          b.addEventListener("click", () => pick(b.id === "segTaken" ? "taken" : "mine"));
          b.addEventListener("keydown", (e) => {
            if (["ArrowLeft", "ArrowRight", "Home", "End"].indexOf(e.key) < 0) return;
            e.preventDefault();
            pick(e.key === "Home" ? "mine" : e.key === "End" ? "taken" : b.id === "segTaken" ? "mine" : "taken", true);
          });
        });
        const tl = document.getElementById("tkList");
        if (tl) {
          tl.addEventListener("scroll", perFrame(() => mineMore(tl)), { passive: true });
          tl.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest('a[href^="/taken/"]')) homeTabSet("taken"); });
          const tq = document.getElementById("tkQ"), tc = document.getElementById("tkClr"), tn = document.getElementById("tkNone"), tcnt = document.getElementById("tkCnt");
          const tRows = taken.map((t) => ({ t: t, n: nrm(t.title) }));
          const tApply = () => {
            const words = tq ? nrm(tq.value).split(" ").filter(Boolean) : [];
            const vis = words.length ? tRows.filter((r) => words.every((w) => r.n.indexOf(w) >= 0)) : tRows;
            tl.innerHTML = vis.map((r) => tdRow(r.t)).join("");
            tl.scrollTop = 0;
            tl.hidden = !vis.length;
            tn.hidden = vis.length > 0;
            tcnt.textContent = words.length ? faNum(vis.length) + " از " + faNum(taken.length) : faNum(taken.length);
            if (tc) tc.hidden = !tq.value;
            tdFit();
          };
          if (tq) {
            tq.addEventListener("input", tApply);
            tq.addEventListener("keydown", (e) => { if (e.key === "Escape" && tq.value) { e.preventDefault(); tq.value = ""; tApply(); } });
            tc.addEventListener("click", () => { tq.value = ""; tApply(); tq.focus(); });
          }
          tdFit();
          if (document.fonts && document.fonts.ready) document.fonts.ready.then(tdFit).catch(() => {});
        }
      }
      if (!hasMine) return;
      const list = document.getElementById("mineList"), inp = document.getElementById("mineQ"), clr = document.getElementById("mineClr");
      const none = document.getElementById("mineNone"), cnt = document.getElementById("mineCnt");
      list.addEventListener("scroll", perFrame(() => mineMore(list)), { passive: true });
      let apply = null;
      pubHook = () => { if (apply && list.isConnected) apply(true); };
      apply = (keepScroll) => {
        const all = rowsOf();
        const words = inp ? nrm(inp.value).split(" ").filter(Boolean) : [];
        const vis = words.length ? all.filter((r) => words.every((w) => r.n.indexOf(w) >= 0)) : all;
        const top = list.scrollTop;
        list.innerHTML = vis.map((r) => mineRow(r.m)).join("");
        list.scrollTop = keepScroll === true ? top : 0;
        list.hidden = !vis.length;
        none.hidden = vis.length > 0;
        cnt.textContent = words.length ? faNum(vis.length) + " از " + faNum(items.length) : faNum(items.length);
        if (clr) clr.hidden = !inp.value;
        mineFit();
      };
      if (inp) {
        inp.addEventListener("input", () => apply());
        inp.addEventListener("keydown", (e) => { if (e.key === "Escape" && inp.value) { e.preventDefault(); inp.value = ""; apply(); } });
        clr.addEventListener("click", () => { inp.value = ""; apply(); inp.focus(); });
      }
      /* پاک کردن آزمون: اول تأیید می‌گیرد، بعد از سرور و از فهرست پاکش می‌کند */
      const errBox = document.getElementById("mineErr");
      const deleting = new Set();
      list.addEventListener("change", async (e) => {
        const cb = e.target && e.target.closest ? e.target.closest("input[data-pub]") : null;
        if (!cb || !list.contains(cb) || !pubIds) return;
        const id = cb.getAttribute("data-pub"), want = cb.checked, lab = cb.closest(".mine-pub");
        cb.disabled = true; errBox.hidden = true;
        try {
          const r = await rpc("quiz_set_public", { p_token: (auth.get() || {}).token || "", p_id: id, p_public: want });
          if (!r || !r.ok) throw new Error(r && r.error === "group_quiz" ? "آزمون گروهی را نمی‌شود عمومی کرد." : r && r.error === "not_found" ? "این آزمون پیدا نشد." : "تغییر انجام نشد. دوباره تلاش کنید.");
          if (want) pubIds.add(id); else pubIds.delete(id);
          if (lab) lab.classList.toggle("on", want);
        } catch (er) {
          cb.checked = !want;
          errBox.textContent = /forbidden/.test(er.message) ? "فقط مدیر سایت می‌تواند آزمون را عمومی کند." : (er.message || "تغییر انجام نشد.");
          errBox.hidden = false;
        }
        cb.disabled = false;
      });
      list.addEventListener("click", async (e) => {
        const btn = e.target.closest && e.target.closest(".mine-del");
        if (!btn || !list.contains(btn)) return;
        const id = btn.getAttribute("data-id");
        const m = items.find((x) => x.id === id);
        if (!m || deleting.has(id)) return;
        errBox.hidden = true;
        const nm = cleanName(m.title) || "بدون عنوان";
        const yes = await askConfirm({
          title: "مطمئنید که می‌خواهید آزمون «" + nm + "» پاک شود؟",
          text: "این آزمون با همه‌ی نتایج و پاسخ‌های شرکت‌کنندگانش برای همیشه پاک می‌شود و لینکش دیگر کار نمی‌کند. این کار برگشت ندارد.",
          yes: "بله، پاک شود", danger: true,
        });
        if (!yes || !list.isConnected) return;
        deleting.add(id);
        const cur = list.querySelector('.mine-del[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
        if (cur) { cur.disabled = true; cur.classList.add("loading"); }
        try {
          await rpc("quiz_delete", { p_id: m.id, p_secret: m.secret });
        } catch (er) {
          deleting.delete(id);
          if (!list.isConnected) return;
          if (cur && cur.isConnected) { cur.disabled = false; cur.classList.remove("loading"); }
          errBox.textContent = /دسترسی نامعتبر/.test(er.message) ? "اجازه‌ی پاک کردن این آزمون را ندارید." : (er.message || "پاک کردن انجام نشد. دوباره تلاش کنید.");
          errBox.hidden = false;
          return;
        }
        deleting.delete(id);
        store.removeQuiz(id);
        if (!list.isConnected) return;
        items = items.filter((x) => x.id !== id);
        if (!items.length) { draw([], note, tk); return; }
        apply(true);
        try { (inp && inp.value ? inp : list).focus({ preventScroll: true }); } catch (e2) { /* ignore */ }
      });
      mineFit();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(mineFit).catch(() => {});
    };

    if (!sess) { draw(store.localQuizzes(), ""); return; }

    const my = routeToken;
    app.innerHTML = '<div class="card"><p class="muted">در حال بارگذاری آزمون‌های شما…</p></div>';
    const tkP = tdLoad(sess);
    loadAccountQuizzes(sess).then(async (res) => {
      if (adminOk) await pubLoad();
      const tk = await tkP;
      /* اگر در این فاصله صفحه عوض شد یا کاربر خارج/وارد حساب دیگری شد، فهرست قبلی نشان داده نشود */
      if (my !== routeToken || (auth.get() || {}).token !== sess.token) return;
      const left = store.localQuizzes().filter((m) => !res.items.some((x) => x.id === m.id));
      let note = "";
      if (res.error) note = '<div class="card warn-card"><strong>فهرست حساب‌تان الان بارگذاری نشد.</strong><div class="hint">اتصال اینترنت را بررسی کنید و صفحه را دوباره باز کنید. آزمون‌هایتان گم نشده‌اند.</div></div>';
      else if (left.length) note = '<div class="hint">بعضی آزمون‌ها هنوز فقط روی این دستگاه هستند و بعداً به حساب منتقل می‌شوند.</div>';
      draw(left.concat(res.items), note, tk);
    });
  }

  /* با ورود یا خروج کاربر، فهرست صفحه‌ی اصلی دوباره ساخته می‌شود */
  window.addEventListener("authchange", () => {
    const cur = (auth.get() || {}).token || "";
    if (isHomeHash() && cur !== homeTok && cfg.SUPABASE_URL) viewHome();
    else if (!cur && /^\/(create|q\/|groups|g\/|taken\/)/.test(location.pathname) && !gateOn && genLockHash === null && cfg.SUPABASE_URL) route();
  });

  /* ---------- دکمه‌های Word و PDF + تعداد دفعات شرکت: استایل‌ها (یک‌بار به صفحه اضافه می‌شود) ---------- */
  const EXP_IC_W = '<span class="exp-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" focusable="false"><rect width="24" height="24" rx="6" fill="#fff"/><path d="M5.2 7.6l2.7 9 4.1-7.4 4.1 7.4 2.7-9" fill="none" stroke="#185ABD" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  const EXP_IC_P = '<span class="exp-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" focusable="false"><rect width="24" height="24" rx="6" fill="#fff"/><path d="M15 2.5h3.5A3.5 3.5 0 0 1 22 6v3.5z" fill="#F7B3A4"/><text x="12" y="16.2" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="8.6" font-weight="900" fill="#E1301F" letter-spacing="-.2">PDF</text></svg></span>';
  let attCssOn = false;
  let attNote = false;   /* ساخت آزمون انجام شد ولی ثبت سقف دفعات شکست خورد؛ یک‌بار در صفحه‌ی مدیریت نشان داده می‌شود */
  function attCss() {
    if (attCssOn || document.getElementById("pzAttCss")) { attCssOn = true; return; }
    attCssOn = true;
    const st = document.createElement("style");
    st.id = "pzAttCss";
    st.textContent =
      ".btn.exp{color:#fff;border:0;gap:.55em;padding-inline-start:.4rem}" +
      ".btn.exp .exp-ic{display:inline-flex;flex:none;line-height:0}" +
      ".btn.exp-w{background:linear-gradient(135deg,#2B6FD6 0%,#185ABD 55%,#103F91 100%);box-shadow:0 12px 24px -12px rgba(24,90,189,.75),inset 0 1px 0 rgba(255,255,255,.28)}" +
      ".btn.exp-p{background:linear-gradient(135deg,#F6652F 0%,#E8452A 52%,#D4261C 100%);box-shadow:0 12px 24px -12px rgba(224,64,38,.75),inset 0 1px 0 rgba(255,255,255,.28)}" +
      ".btn.exp-w:hover{box-shadow:0 16px 30px -12px rgba(24,90,189,.85),inset 0 1px 0 rgba(255,255,255,.3)}" +
      ".btn.exp-p:hover{box-shadow:0 16px 30px -12px rgba(224,64,38,.85),inset 0 1px 0 rgba(255,255,255,.3)}" +
      ".mt-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}" +
      ".mt-chip{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:18px 6px 12px;border:1.5px solid var(--line);border-radius:18px;background:var(--field);color:var(--text);font:inherit;cursor:pointer;text-align:center;transition:transform .22s,border-color .25s,background .25s,box-shadow .25s}" +
      ".mt-chip:hover{transform:translateY(-2px);border-color:var(--line-2)}.mt-chip:active{transform:scale(.97)}" +
      ".mt-chip:focus-visible{outline:3px solid var(--accent);outline-offset:2px}" +
      ".mt-chip[aria-pressed=true]{border-color:var(--accent);background:linear-gradient(165deg,var(--ok-bg,rgba(20,104,74,.12)),transparent 75%),var(--field);box-shadow:0 14px 26px -16px var(--accent)}" +
      ".mt-ic{width:46px;height:46px;border-radius:15px;display:grid;place-items:center;background:var(--chip,rgba(0,0,0,.05));color:var(--muted);transition:background .25s,color .25s,transform .25s}" +
      ".mt-chip[aria-pressed=true] .mt-ic{background:var(--btn-grad);color:var(--on-accent);transform:scale(1.06)}" +
      ".mt-ic svg{width:23px;height:23px}" +
      ".mt-t{font-weight:800;font-size:.95rem;line-height:1.5}.mt-s{font-size:.75rem;color:var(--muted);line-height:1.6}" +
      ".mt-ck{position:absolute;top:8px;inset-inline-start:8px;width:20px;height:20px;border-radius:50%;border:1.5px solid var(--line-2);display:grid;place-items:center;color:transparent;transition:background .25s,border-color .25s,color .25s,transform .25s;transform:scale(.9)}" +
      ".mt-chip[aria-pressed=true] .mt-ck{background:var(--accent);border-color:var(--accent);color:var(--on-accent);transform:scale(1)}" +
      ".mt-ck svg{width:12px;height:12px}" +
      ".mt-hint{margin:10px 2px 0;font-size:.86rem;color:var(--muted);min-height:1.6em;transition:color .2s}.mt-hint.bad{color:var(--bad);font-weight:700}" +
      ".mt-chip.shake{animation:mtShake .4s}@keyframes mtShake{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(3px)}}" +
      "@media (prefers-reduced-motion:reduce){.mt-chip,.mt-ic,.mt-ck{transition:none}.mt-chip.shake{animation:none}}" +
      "@media (max-width:380px){.mt-chip{flex-direction:row;justify-content:flex-start;text-align:start;padding:12px 14px 12px 44px;gap:12px}.mt-grid{grid-template-columns:1fr}.mt-t{flex:none}.mt-s{flex:1}.mt-ck{top:50%;margin-top:-10px;inset-inline-start:auto;inset-inline-end:12px}}" +
      ".es-auto .es-a{opacity:.92}.es-autolbl{font-size:.82rem;font-weight:700;color:var(--muted);margin-top:6px}.es-autolbl.r-ok{color:var(--ok)}.es-autolbl.r-bad{color:var(--bad)}" +
      ".es-q.es-auto.r-ok{border-inline-start:3px solid var(--ok)}.es-q.es-auto.r-bad{border-inline-start:3px solid var(--bad)}" +
      ".es-note[hidden]{display:none}.es-note{margin:12px 0;border-inline-start:5px solid var(--accent);padding:12px 16px;line-height:2}" +
      ".esAuto{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;margin:14px 0 2px;padding:14px 16px;border:1.5px solid var(--line);border-radius:18px;background:var(--field);color:var(--text);font:inherit;font-weight:800;text-align:start;cursor:pointer;transition:border-color .25s,background .25s}" +
      ".esAuto[hidden]{display:none}.esAuto:hover{border-color:var(--line-2)}.esAuto:focus-visible{outline:3px solid var(--accent);outline-offset:2px}" +
      ".esAuto[aria-checked=true]{border-color:var(--accent)}" +
      ".esAuto .sw{position:relative;flex:none;width:52px;height:30px;border-radius:99px;background:var(--line-2);transition:background .2s}" +
      ".esAuto .sw::after{content:\"\";position:absolute;top:3px;inset-inline-start:3px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.3);transition:transform .2s}" +
      ".esAuto[aria-checked=true] .sw{background:var(--accent)}.esAuto[aria-checked=true] .sw::after{transform:translateX(-22px)}" +
      "@media (prefers-reduced-motion:reduce){.esAuto,.esAuto .sw,.esAuto .sw::after{transition:none}}" +
      "#esList .es-sub-b{padding:6px 14px 16px}" +
      "#esList .es-q{background:var(--field);border:1px solid var(--line-2);border-radius:16px;padding:14px 14px 12px;margin-top:12px}" +
      "#esList .es-qt{font-size:.97rem}" +
      "#esList .es-qt b{display:inline-grid;place-items:center;min-width:26px;height:26px;padding:0 4px;border-radius:9px;background:var(--btn-grad);color:var(--on-accent);margin-inline-end:6px;font-size:.85rem}" +
      "#esList .es-a{background:var(--surface-solid,#fff);border:1px dashed var(--line-2);border-radius:12px}" +
      "#esList .es-mk{gap:10px}" +
      "#esList .es-m{width:auto;flex:1;height:46px;border-radius:14px;display:inline-flex;align-items:center;justify-content:center;gap:8px;font:inherit;font-weight:800;font-size:.95rem}" +
      "#esList .es-m.ok::after{content:\"درست\"}#esList .es-m.no::after{content:\"نادرست\"}" +
      ".es-ans{display:block;width:100%;min-height:124px;margin-top:10px;overflow:hidden;resize:none;line-height:2}" +
      ".es-st-h{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px}" +
      ".es-chip{display:inline-flex;align-items:center;gap:6px;flex:none;padding:3px 12px;border-radius:999px;font-size:.82rem;font-weight:800;white-space:nowrap}" +
      ".es-chip svg{width:14px;height:14px}" +
      ".es-chip.pend{background:var(--field);color:var(--muted);border:1px solid var(--line-2)}" +
      ".es-chip.done{background:var(--ok-bg,#dcfce7);color:var(--ok,#15803d);border:1px solid var(--ok,#15803d)}" +
      ".es-sum{font-weight:700;margin:6px 0 12px}" +
      ".es-st .dq{margin-top:10px}" +
      ".es-a{white-space:pre-wrap;line-height:2;padding:8px 12px;border-radius:10px;background:var(--field);margin-top:6px;overflow-wrap:anywhere}" +
      ".es-empty{color:var(--muted);font-style:italic}" +
      ".es-sub{border:1px solid var(--line-2);border-radius:14px;margin:10px 0;overflow:hidden}" +
      ".es-sub-h{display:flex;align-items:center;gap:10px;width:100%;padding:12px 14px;background:transparent;border:0;color:inherit;font:inherit;cursor:pointer;text-align:start}" +
      ".es-nm{font-weight:800;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".es-tm{color:var(--muted);font-size:.82rem;white-space:nowrap}" +
      ".es-chev{display:inline-flex;flex:none;transition:transform .2s}.es-chev svg{width:18px;height:18px}" +
      "@media(max-width:560px){.es-sub-h{flex-wrap:wrap;row-gap:8px}.es-nm{flex:1 1 calc(100% - 60px);white-space:normal;overflow-wrap:anywhere}.es-chev{order:1}.es-tm,.es-chip{order:2}.es-chip{margin-inline-start:auto}}" +
      ".es-sub-h[aria-expanded=true] .es-chev{transform:rotate(180deg)}" +
      ".es-sub-b{padding:2px 14px 14px;border-top:1px solid var(--line-2)}.es-sub-b[hidden]{display:none}" +
      ".es-q{margin-top:14px}.es-qt{font-weight:700;line-height:1.9}" +
      ".es-mk{display:flex;gap:12px;margin-top:10px}" +
      ".es-m{width:48px;height:48px;border-radius:50%;border:2px solid var(--line-2);background:var(--field);color:var(--muted);display:grid;place-items:center;cursor:pointer;padding:0;transition:background .15s,border-color .15s,color .15s,transform .15s}" +
      ".es-m svg{width:22px;height:22px}.es-m:active{transform:scale(.92)}" +
      ".es-m.ok:hover,.es-m.ok[aria-pressed=true]{border-color:var(--ok,#15803d);color:var(--ok,#15803d)}" +
      ".es-m.no:hover,.es-m.no[aria-pressed=true]{border-color:var(--bad,#b91c1c);color:var(--bad,#b91c1c)}" +
      ".es-m.ok[aria-pressed=true]{background:var(--ok-bg,#dcfce7)}.es-m.no[aria-pressed=true]{background:var(--bad-bg,#fee2e2)}" +
      ".es-foot{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:18px}" +
      ".es-cnt{color:var(--muted);font-size:.9rem}.es-msg{flex:1;min-width:0;font-size:.88rem;font-weight:700;color:var(--accent)}.es-msg.bad{color:var(--bad)}" +
      ".es-foot .btn{margin-inline-start:auto}" +
      ".att-card{padding-top:16px}.att-plain{padding:0;margin-top:14px}.att-plain .att-head{margin-top:2px}" +
      ".att-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}" +
      ".att-head label{margin:0}" +
      ".att-saved{font-size:.85rem;font-weight:700;color:var(--accent);opacity:0;transition:opacity .3s}" +
      ".att-saved.on{opacity:1}.att-saved.bad{color:var(--bad)}" +
      ".att-card .seg{width:100%;margin-top:10px}.att-card .seg button{flex:1 1 0;text-align:center}" +
      ".att-set{display:flex;align-items:center;gap:10px;margin-top:12px}.att-set[hidden]{display:none}" +
      ".att-set .stepper button:disabled{opacity:.4;cursor:not-allowed}" +
      ".att-n{min-width:54px;text-align:center;font-size:1.35rem;font-weight:800;color:var(--text)}" +
      ".att-unit{color:var(--muted);font-weight:700}" +
      ".nomore{position:relative;text-align:center;padding:34px 22px 30px;overflow:hidden;animation:nmIn .7s cubic-bezier(.2,.8,.2,1) both}" +
      ".nomore::before{content:\"\";position:absolute;inset:-40% -20% auto;height:70%;background:radial-gradient(closest-side,var(--ring,rgba(42,132,97,.22)),transparent);pointer-events:none}" +
      ".nm-seal{position:relative;width:96px;height:96px;margin:0 auto 18px;border-radius:50%;display:grid;place-items:center;background:var(--btn-grad);color:var(--on-accent);box-shadow:0 18px 34px -16px var(--accent),inset 0 0 0 3px rgba(255,255,255,.25),0 0 0 8px var(--field);animation:nmFloat 5s ease-in-out infinite}" +
      ".nm-seal svg{width:48px;height:48px}" +
      ".nm-h{position:relative;margin:0 0 6px;font-size:1.55rem;font-weight:900;line-height:1.7;color:var(--text)}" +
      ".nm-orn{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;margin:8px auto 14px;color:var(--accent)}" +
      ".nm-orn i{display:block;width:56px;height:1.5px;background:linear-gradient(90deg,transparent,var(--line-2))}.nm-orn i:last-child{transform:scaleX(-1)}" +
      ".nm-orn b{width:7px;height:7px;transform:rotate(45deg);background:currentColor;border-radius:2px}" +
      ".nm-p{position:relative;margin:0 auto 10px;max-width:30em;color:var(--muted);font-size:1.02rem;line-height:2.15}" +
      ".nm-p.q{color:var(--text);font-weight:700}" +
      ".nm-chip{position:relative;display:inline-block;margin:10px 0 4px;padding:8px 26px;border-radius:999px;border:1.5px solid var(--line-2);background:var(--field);color:var(--accent);font-size:1.2rem;font-weight:900}" +
      ".nomore .actions{position:relative;justify-content:center;margin-top:20px}" +
      "@keyframes nmIn{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}" +
      "@keyframes nmFloat{50%{transform:translateY(-5px)}}" +
      "@media (prefers-reduced-motion:reduce){.nomore,.nm-seal{animation:none}}";
    document.head.appendChild(st);
  }

  /* ---------- تعداد دفعات شرکت برای هر نفر (خالی = نامحدود؛ وگرنه ۱ تا ۱۰) ---------- */
  const ATT_MAX = 10;
  const okAtt = (v) => (Number.isInteger(v) && v >= 1 && v <= ATT_MAX ? v : null);
  function attHtml(max, plain) {
    const v = okAtt(max);
    return '<div class="' + (plain ? "att-card att-plain" : "card att-card") + '"><div class="att-head"><label id="attLbl">تعداد دفعات شرکت برای هر نفر</label><span class="att-saved" role="status" aria-live="polite"></span></div>' +
      '<div class="seg" role="group" aria-labelledby="attLbl">' +
      '<button type="button" data-v="no" aria-pressed="' + String(!v) + '">نامحدود</button>' +
      '<button type="button" data-v="yes" aria-pressed="' + String(!!v) + '">محدود</button></div>' +
      '<div class="att-set"' + (v ? "" : " hidden") + '><div class="stepper"><button type="button" data-d="-1" aria-label="کمتر">−</button>' +
      '<span class="att-n" aria-live="polite">' + faNum(v || 1) + '</span><button type="button" data-d="1" aria-label="بیشتر">+</button></div><span class="att-unit">بار</span></div></div>';
  }
  /* onChange(مقدار) با هر تغییر صدا زده می‌شود؛ مقدار null یعنی نامحدود */
  function attBind(root, max, onChange) {
    const card = root.querySelector(".att-card");
    const st = { on: !!okAtt(max), n: okAtt(max) || 1 };
    const seg = card.querySelector(".seg"), set = card.querySelector(".att-set"), num = card.querySelector(".att-n");
    const minus = card.querySelector('[data-d="-1"]'), plus = card.querySelector('[data-d="1"]'), saved = card.querySelector(".att-saved");
    const val = () => (st.on ? st.n : null);
    const paint = () => {
      seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.v === "yes") === st.on)));
      set.hidden = !st.on;
      num.textContent = faNum(st.n);
      minus.disabled = st.n <= 1;
      plus.disabled = st.n >= ATT_MAX;
    };
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || !seg.contains(b)) return;
      const on = b.dataset.v === "yes";
      if (on === st.on) return;
      st.on = on; paint(); if (onChange) onChange(val());
    });
    card.querySelector(".stepper").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-d]");
      if (!b || b.disabled) return;
      st.n = Math.min(ATT_MAX, Math.max(1, st.n + Number(b.dataset.d)));
      paint(); if (onChange) onChange(val());
    });
    paint();
    return {
      value: val,
      flash: (ok) => {
        saved.textContent = ok ? "ذخیره شد ✓" : "ذخیره نشد؛ دوباره تلاش کنید";
        saved.className = "att-saved on" + (ok ? "" : " bad");
        clearTimeout(saved._t);
        saved._t = setTimeout(() => { saved.className = "att-saved"; }, ok ? 1800 : 4000);
      },
    };
  }

  /* ---------- ظاهر آزمون: رنگ پس‌زمینه، متن سؤال، متن گزینه‌ها و دکمه‌ها (سازنده انتخاب می‌کند؛ حالت شیشه‌ای سایت همان می‌ماند) ---------- */
  const QT_DEF = { b: "#FAF7F0", b2: "#F1EBDA", k: ["rgba(30,138,99,.30)", "rgba(15,81,50,.20)", "rgba(214,196,140,.55)"] };
  const QT_BG = {
    sky: { n: "آسمانی", sw: "#3B82F6", b: "#EEF4FF", b2: "#DCE6FA", k: ["rgba(59,130,246,.34)", "rgba(37,99,235,.22)", "rgba(165,180,252,.5)"] },
    lilac: { n: "یاسی", sw: "#8B5CF6", b: "#F6F1FF", b2: "#E8DDFB", k: ["rgba(139,92,246,.34)", "rgba(109,40,217,.2)", "rgba(244,171,220,.5)"] },
    peach: { n: "هلویی", sw: "#FB7185", b: "#FFF4EE", b2: "#FBE3D6", k: ["rgba(251,113,133,.3)", "rgba(234,88,12,.18)", "rgba(253,186,116,.5)"] },
    mint: { n: "نعنایی", sw: "#14B8A6", b: "#EEFBF8", b2: "#D6F2EC", k: ["rgba(20,184,166,.32)", "rgba(13,148,136,.2)", "rgba(153,246,228,.5)"] },
    night: { n: "شب سرمه‌ای", sw: "#4F46E5", dark: true, b: "#0E1630", b2: "#17224A", k: ["rgba(99,102,241,.42)", "rgba(30,64,175,.65)", "rgba(56,189,248,.16)"] },
  };
  const QT_BG_IDS = ["sky", "lilac", "peach", "mint", "night"];
  const QT_Q = ["#0C2A20", "#1E3A8A", "#5B21B6", "#9F1239", "#0F766E", "#B45309", "#FDE68A", "#FFFFFF"];
  const QT_A = ["#0C2A20", "#1E293B", "#2E1065", "#431407", "#134E4A", "#E0E7FF", "#FFFFFF"];
  const QT_BTN = ["#2563EB", "#7C3AED", "#E2553D", "#F59E0B", "#0F766E", "#DB2777", "#334155"];
  const QT_TXT_L = "#0C2A20", QT_TXT_D = "#F5F0E4";
  const qtHex = (v) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null);
  /* فقط کلیدها و مقدارهای مجاز می‌مانند (هر چیز دیگری دور ریخته می‌شود)؛ خالی = ظاهر پیش‌فرض */
  const qtClean = (t) => {
    if (!t || typeof t !== "object" || Array.isArray(t)) return null;
    const o = {};
    if (typeof t.bg === "string") { if (QT_BG_IDS.indexOf(t.bg) >= 0) o.bg = t.bg; else if (qtHex(t.bg)) o.bg = qtHex(t.bg); }
    ["q", "a", "btn"].forEach((k) => { const h = qtHex(t[k]); if (h) o[k] = h; });
    return Object.keys(o).length ? o : null;
  };
  const qtRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const qtOut = (c) => "#" + c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");
  const qtMix = (h, w, t) => { const a = qtRgb(h), b = qtRgb(w); return qtOut(a.map((x, i) => x + (b[i] - x) * t)); };
  const qtA = (h, al) => "rgba(" + qtRgb(h).join(",") + "," + al + ")";
  const qtLum = (h) => { const c = qtRgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const qtCr = (x, y) => { const a = qtLum(x), b = qtLum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  /* رنگ را آن‌قدر تیره/روشن می‌کند که روی زمینه خوانا شود */
  const qtFit = (c, bgc, min, dark) => { let x = c; for (let i = 0; i < 14 && qtCr(x, bgc) < min; i++) x = qtMix(x, dark ? "#ffffff" : "#000000", 0.14); return x; };
  /* ظاهر ذخیره‌شده ← رنگ‌های واقعی صفحه (همه از رنگ‌های بررسی‌شده ساخته می‌شوند؛ هیچ متن آزادی وارد CSS نمی‌شود) */
  function qtSpec(raw) {
    const t = qtClean(raw);
    if (!t) return null;
    let dark = false, p = null;
    if (t.bg && QT_BG[t.bg]) { p = QT_BG[t.bg]; dark = !!p.dark; }
    else if (t.bg) {
      const h = t.bg;
      dark = qtLum(h) < 0.18;
      p = dark
        ? { b: qtMix(h, "#000000", 0.55), b2: qtMix(h, "#000000", 0.3), k: [qtA(qtMix(h, "#ffffff", 0.2), 0.42), qtA(h, 0.6), qtA(qtMix(h, "#ffffff", 0.6), 0.16)] }
        : { b: qtMix(h, "#ffffff", 0.9), b2: qtMix(h, "#ffffff", 0.78), k: [qtA(h, 0.34), qtA(qtMix(h, "#000000", 0.25), 0.22), qtA(qtMix(h, "#ffffff", 0.5), 0.5)] };
    }
    const base = p ? p.b : QT_DEF.b;
    const card = dark ? qtMix(base, "#ffffff", 0.1) : qtMix(base, "#ffffff", 0.62);
    const fits = (c) => qtCr(c, card) >= 3 && qtCr(c, base) >= 3;
    const sp = { mode: dark ? "dark" : "light", dark: dark, bgv: p || QT_DEF, root: null, app: null, q: null, a: null, qBad: false, aBad: false, base: base, card: card, t: t };
    if (p) sp.root = { "--bg": p.b, "--bg-2": p.b2, "--blob-1": p.k[0], "--blob-2": p.k[1], "--blob-3": p.k[2] };
    if (p && dark) sp.root["--field"] = qtA(p.b, 0.6);   /* دایره‌ی گزینه‌ها و کادرهای نوشتن هم‌رنگ پس‌زمینه‌ی آزمون می‌شوند، نه سبز سایت */
    if (t.q) { if (fits(t.q)) sp.q = t.q; else sp.qBad = true; }
    if (t.a) { if (fits(t.a)) sp.a = t.a; else sp.aBad = true; }
    if (t.btn) {
      const b = t.btn;
      const ac = qtFit(dark ? qtMix(b, "#ffffff", 0.1) : b, card, 3, dark);
      const ac2 = qtFit(dark ? qtMix(b, "#ffffff", 0.45) : qtMix(b, "#000000", 0.2), card, 4.5, dark);
      const g1 = dark ? qtMix(b, "#ffffff", 0.15) : b, g2 = dark ? b : qtMix(b, "#000000", 0.25);
      const mid = qtMix(g1, g2, 0.5);
      const on = qtCr("#ffffff", mid) >= qtCr("#1a1405", mid) ? "#ffffff" : "#1a1405";
      sp.app = { "--accent": ac, "--accent-2": ac2, "--btn-grad": "linear-gradient(135deg," + g1 + " 0%," + g2 + " 100%)", "--on-accent": on,
        "--chip": qtA(b, 0.12), "--ring": qtA(b, 0.25), "--glow": qtA(b, 0.16),
        "--h-grad": dark ? "linear-gradient(120deg," + QT_TXT_D + " 10%," + ac + " 95%)" : "linear-gradient(120deg," + ac2 + " 10%," + ac + " 90%)" };
      sp.btnG = [g1, g2]; sp.on = on; sp.ac = ac; sp.ac2 = ac2;
    }
    return sp;
  }
  let qtState = null;
  function qtOff() {
    const s = qtState;
    if (!s) return;
    qtState = null;
    try { if (s.mo) s.mo.disconnect(); } catch (e) { /* ignore */ }
    if (s.el && s.el.parentNode) s.el.parentNode.removeChild(s.el);
    const de = document.documentElement;
    de.removeAttribute("data-pzqt");
    if (de.getAttribute("data-theme") === s.forced) { if (s.prev == null) de.removeAttribute("data-theme"); else de.setAttribute("data-theme", s.prev); }
  }
  /* روی صفحه‌ی آزمون اعمال می‌شود و با رفتن به هر صفحه‌ی دیگر (یا عوض کردن حالت روشن/تیره توسط کاربر) برداشته می‌شود */
  function qtOn(raw) {
    qtOff();
    const sp = qtSpec(raw);
    if (!sp || (!sp.root && !sp.app && !sp.q && !sp.a)) return;
    const decl = (o) => Object.keys(o).map((k) => k + ":" + o[k] + " !important").join(";");
    let css = "";
    if (sp.root) css += ":root[data-pzqt]{" + decl(sp.root) + "}";
    if (sp.app) css += ":root[data-pzqt] #app{" + decl(sp.app) + "}";
    if (sp.q) css += ":root[data-pzqt] #app .qcard h2{color:" + sp.q + " !important}";
    if (sp.a) css += ":root[data-pzqt] #app .qcard .opt span{color:" + sp.a + " !important}";
    const de = document.documentElement;
    const el = document.createElement("style");
    el.id = "pzQTheme";
    el.textContent = css;
    document.head.appendChild(el);
    const st = { el: el, prev: de.getAttribute("data-theme"), forced: sp.mode, mo: null };
    qtState = st;
    de.setAttribute("data-pzqt", "1");
    de.setAttribute("data-theme", sp.mode);
    if (typeof MutationObserver === "function") {
      st.mo = new MutationObserver(() => { if (qtState === st && de.getAttribute("data-theme") !== st.forced) { st.forced = null; qtOff(); } });
      st.mo.observe(de, { attributes: true, attributeFilter: ["data-theme"] });
    }
  }
  let qtCssOn = false;
  function qtCss() {
    if (qtCssOn || document.getElementById("pzQtCss")) { qtCssOn = true; return; }
    qtCssOn = true;
    const st = document.createElement("style");
    st.id = "pzQtCss";
    st.textContent =
      ".qt-card .hint{margin:4px 0 12px}" +
      ".qt-prev{position:relative;overflow:hidden;border-radius:20px;padding:14px;background:linear-gradient(180deg,var(--pb),var(--pb2));border:1px solid var(--line);isolation:isolate}" +
      ".qt-prev .qp-k1,.qt-prev .qp-k2{position:absolute;border-radius:50%;pointer-events:none;z-index:-1}" +
      ".qt-prev .qp-k1{width:300px;height:300px;top:-150px;inset-inline-start:-90px;background:radial-gradient(circle,var(--pk1),transparent 66%)}" +
      ".qt-prev .qp-k2{width:260px;height:260px;bottom:-150px;inset-inline-end:-90px;background:radial-gradient(circle,var(--pk3),transparent 66%)}" +
      ".qp-card{border-radius:16px;padding:12px 12px 10px;background:var(--pcard);border:1px solid var(--pcb);box-shadow:inset 0 1px 0 var(--pcb),0 14px 30px -20px rgba(0,0,0,.45)}" +
      ".qp-bd{display:inline-block;font-size:.72rem;font-weight:800;color:var(--pac2);border:1px solid var(--pcb);background:var(--pchip);border-radius:99px;padding:1px 10px}" +
      ".qp-q{margin:8px 0 8px;font-size:.98rem;font-weight:900;line-height:1.7;color:var(--pq)}" +
      ".qp-o{display:flex;align-items:center;gap:8px;padding:7px 10px;margin:6px 0;border-radius:11px;font-size:.88rem;font-weight:700;color:var(--pa);background:var(--popt);border:1px solid var(--pcb)}" +
      ".qp-o i{width:14px;height:14px;border-radius:50%;border:1.5px solid var(--pcb);background:transparent;flex:none}" +
      ".qp-o.on{border-color:var(--pac);background:var(--pchip)}.qp-o.on i{border-color:var(--pac);background:radial-gradient(circle,var(--pac) 42%,transparent 48%)}" +
      ".qp-btn{display:inline-flex;margin-top:4px;padding:6px 16px;border-radius:11px;font-size:.84rem;font-weight:800;background:var(--pbtn);color:var(--pon)}" +
      ".qt-warn{margin-top:10px;font-size:.86rem;font-weight:700;color:var(--bad);background:var(--bad-bg);border-radius:12px;padding:8px 12px}.qt-warn[hidden]{display:none}" +
      ".qt-row{margin-top:14px}.qt-lbl{font-weight:800;font-size:.95rem;margin-bottom:8px;color:var(--text)}" +
      ".qt-sw{display:flex;flex-wrap:wrap;gap:8px;align-items:center}" +
      ".qt-s{position:relative;width:38px;height:38px;border-radius:50%;padding:0;border:0;cursor:pointer;background:var(--c);box-shadow:inset 0 0 0 1px rgba(0,0,0,.14);transition:transform .15s;flex:none}" +
      ".qt-s:active{transform:scale(.92)}.qt-s:focus-visible,.qt-cu:focus-within{outline:3px solid var(--ring);outline-offset:2px}" +
      ".qt-s[aria-pressed=true]{box-shadow:0 0 0 3px var(--bg),0 0 0 5.5px var(--accent)}" +
      ".qt-bg .qt-s{width:38px;height:38px;border-radius:12px}" +
      ".qt-s.qt-def{background:var(--field);box-shadow:inset 0 0 0 1.5px var(--line-2)}" +
      ".qt-s.qt-def::after{content:\"\";position:absolute;left:8px;right:8px;top:50%;height:2px;margin-top:-1px;background:var(--muted);transform:rotate(-45deg);border-radius:2px}" +
      ".qt-bg .qt-s.qt-def::after{display:none}" +
      ".qt-cu{display:inline-grid;place-items:center;overflow:hidden;color:var(--muted);font-weight:900;font-size:1.2rem;background:conic-gradient(rgba(239,68,68,.3),rgba(234,179,8,.3),rgba(34,197,94,.3),rgba(59,130,246,.3),rgba(168,85,247,.3),rgba(239,68,68,.3));box-shadow:inset 0 0 0 1.5px var(--line-2)}" +
      ".qt-cu.set{background:var(--c);color:transparent}" +
      ".qt-cu input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;border:0;padding:0}" +
      ".qt-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:16px}.qt-foot .btn{width:auto}" +
      ".qt-dirty{font-size:.85rem;color:var(--muted);font-weight:700}.qt-dirty[hidden]{display:none}" +
      "@media (prefers-reduced-motion:reduce){.qt-s{transition:none}}";
    document.head.appendChild(st);
  }
  function qtHtml() {
    const row = (k, lbl, list, withDef) => {
      const named = k === "bg";
      let s = '<div class="qt-row"><div class="qt-lbl" id="qtL-' + k + '">' + lbl + '</div><div class="qt-sw' + (named ? " qt-bg" : "") + '" role="group" aria-labelledby="qtL-' + k + '" data-k="' + k + '">';
      if (withDef) s += '<button type="button" class="qt-s qt-def" data-v="" aria-pressed="false" aria-label="پیش‌فرض سایت" title="پیش‌فرض سایت"' + (named ? ' style="background:radial-gradient(circle at 75% 20%,' + QT_DEF.k[0] + ',transparent 60%),linear-gradient(' + QT_DEF.b + "," + QT_DEF.b2 + ')"' : "") + "></button>";
      list.forEach((v) => {
        const p = named ? QT_BG[v] : null;
        const bgc = named ? "radial-gradient(circle at 75% 20%," + p.k[0] + ",transparent 60%),linear-gradient(" + p.b + "," + p.b2 + ")" : v;
        s += '<button type="button" class="qt-s" data-v="' + v + '" aria-pressed="false" aria-label="' + (named ? p.n : "رنگ " + v) + '"' + (named ? ' title="' + p.n + '"' : "") + ' style="--c:' + bgc + '"></button>';
      });
      s += '<label class="qt-s qt-cu" title="رنگ دلخواه"><span aria-hidden="true">+</span><input type="color" value="#7c3aed" aria-label="' + lbl + ': رنگ دلخواه"></label></div></div>';
      return s;
    };
    return '<div class="card qt-card"><div class="att-head"><h2 style="margin:0">ظاهر آزمون</h2><span class="att-saved" role="status" aria-live="polite"></span></div>' +
      '<p class="hint">شرکت‌کننده‌ها آزمون را با همین رنگ‌ها می‌بینند. حالت شیشه‌ای سایت عوض نمی‌شود.</p>' +
      '<div class="qt-prev" aria-hidden="true"><i class="qp-k1"></i><i class="qp-k2"></i><div class="qp-card"><span class="qp-bd">سؤال ۱ از ۱۰</span>' +
      '<div class="qp-q">حاصل ۳ × ۴ چند است؟</div><div class="qp-o on"><i></i><span>۱۲</span></div><div class="qp-o"><i></i><span>۷</span></div><span class="qp-btn">بعدی</span></div></div>' +
      '<div class="qt-warn" role="alert" hidden></div>' +
      row("bg", "رنگ پس‌زمینه", QT_BG_IDS, true) + row("q", "رنگ متن سؤال", QT_Q, true) + row("a", "رنگ متن گزینه‌ها", QT_A, true) + row("btn", "رنگ دکمه‌ها", QT_BTN, true) +
      '<div class="qt-foot"><button class="btn small" type="button" id="qtSave" disabled>ذخیره‌ی ظاهر</button><button class="btn ghost small" type="button" id="qtReset">برگشت به پیش‌فرض</button><span class="qt-dirty" hidden>تغییرات هنوز ذخیره نشده</span></div></div>';
  }
  /* save(ظاهر) باید Promise برگرداند؛ ظاهر null یعنی پیش‌فرض */
  function qtBind(root, cur, save) {
    const card = root.querySelector(".qt-card");
    if (!card) return;
    let saved = qtClean(cur) || {};
    let st = Object.assign({}, saved);
    const prev = card.querySelector(".qt-prev"), warn = card.querySelector(".qt-warn"), saveBtn = card.querySelector("#qtSave");
    const resetBtn = card.querySelector("#qtReset"), dirtyEl = card.querySelector(".qt-dirty"), flashEl = card.querySelector(".att-saved");
    const same = (x, y) => JSON.stringify(qtClean(x) || {}) === JSON.stringify(qtClean(y) || {});
    let busy = false;
    const paint = () => {
      const sp = qtSpec(st);
      const dark = !!(sp && sp.dark), bv = sp ? sp.bgv : QT_DEF;
      const txt = dark ? QT_TXT_D : QT_TXT_L;
      const ac = sp && sp.ac ? sp.ac : dark ? "#7FDDB4" : "#14684A", ac2 = sp && sp.ac2 ? sp.ac2 : dark ? "#B9F0D6" : "#0F5132";
      const set = (k, v) => prev.style.setProperty(k, v);
      set("--pb", bv.b); set("--pb2", bv.b2); set("--pk1", bv.k[0]); set("--pk3", bv.k[2]);
      set("--pcard", dark ? "linear-gradient(150deg,rgba(255,255,255,.14),rgba(255,255,255,.05))" : "linear-gradient(150deg,rgba(255,255,255,.66),rgba(255,255,255,.34))");
      set("--pcb", dark ? "rgba(255,255,255,.2)" : "rgba(255,255,255,.8)");
      set("--popt", dark ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.55)");
      set("--pq", sp && sp.q ? sp.q : txt); set("--pa", sp && sp.a ? sp.a : txt);
      set("--pac", ac); set("--pac2", ac2); set("--pchip", qtA(qtHex(st.btn) || (dark ? "#7FDDB4" : "#14684A"), 0.14));
      set("--pbtn", sp && sp.btnG ? "linear-gradient(135deg," + sp.btnG[0] + "," + sp.btnG[1] + ")" : dark ? "linear-gradient(135deg,#8CE6BF,#3FB584)" : "linear-gradient(135deg,#1C8059,#0F5132)");
      set("--pon", sp && sp.on ? sp.on : dark ? "#04241A" : "#FAF7F0");
      card.querySelectorAll(".qt-sw").forEach((g) => {
        const k = g.dataset.k, v = st[k] || "";
        let hit = false;
        g.querySelectorAll("button.qt-s").forEach((b) => { const on = b.dataset.v.toLowerCase() === v; if (on) hit = true; b.setAttribute("aria-pressed", String(on)); });
        const cu = g.querySelector(".qt-cu"), inp = cu.querySelector("input");
        const custom = !hit && !!qtHex(v);
        cu.classList.toggle("set", custom);
        if (custom) { cu.style.setProperty("--c", v); if (inp.value.toLowerCase() !== v) inp.value = v; } else cu.style.removeProperty("--c");
      });
      const bad = [];
      if (sp && sp.qBad) bad.push("رنگ متن سؤال");
      if (sp && sp.aBad) bad.push("رنگ متن گزینه‌ها");
      warn.hidden = !bad.length;
      warn.textContent = bad.length ? bad.join(" و ") + " روی این پس‌زمینه خوانا نیست؛ رنگ دیگری انتخاب کنید." : "";
      const dirty = !same(st, saved);
      dirtyEl.hidden = !dirty;
      saveBtn.disabled = busy || !dirty || bad.length > 0;
    };
    card.addEventListener("click", (e) => {
      const b = e.target.closest("button.qt-s");
      if (!b || !card.contains(b)) return;
      const k = b.closest(".qt-sw").dataset.k;
      if (b.dataset.v) st[k] = qtHex(b.dataset.v) || b.dataset.v; else delete st[k];
      paint();
    });
    card.querySelectorAll(".qt-cu input").forEach((inp) => {
      inp.addEventListener("input", () => {
        const k = inp.closest(".qt-sw").dataset.k, h = qtHex(inp.value);
        if (!h) return;
        st[k] = h;
        paint();
      });
    });
    resetBtn.addEventListener("click", () => { st = {}; paint(); });
    const flash = (ok) => {
      flashEl.textContent = ok ? "ذخیره شد ✓" : "ذخیره نشد؛ دوباره تلاش کنید";
      flashEl.className = "att-saved on" + (ok ? "" : " bad");
      clearTimeout(flashEl._t);
      flashEl._t = setTimeout(() => { flashEl.className = "att-saved"; }, ok ? 1800 : 4000);
    };
    saveBtn.addEventListener("click", async () => {
      if (saveBtn.disabled || busy) return;
      const want = qtClean(st);
      busy = true; saveBtn.classList.add("loading"); paint();
      let ok = false;
      try { const r = await save(want); if (r && typeof r === "object" && "theme" in r) { saved = qtClean(r.theme) || {}; ok = true; } } catch (e) { ok = false; }
      busy = false; saveBtn.classList.remove("loading");
      if (!card.isConnected) return;
      if (ok) st = Object.assign({}, saved);
      paint(); flash(ok);
    });
    paint();
  }

  /* سقف دفعات برای آزمون‌هایی که در پس‌زمینه ساخته می‌شوند (هوش مصنوعی و فایل): بعد از آماده‌شدن آزمون روی آن گذاشته می‌شود */
  const attPend = {
    all() { const o = store.get("attPend", {}); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; },
    set(k, n) { const o = this.all(); o[k] = { n: n, t: Date.now() }; store.set("attPend", o); },
    del(k) { const o = this.all(); if (k in o) { delete o[k]; store.set("attPend", o); } },
  };
  const attBusy = new Set();
  async function attApply(key, ids) {
    const o = attPend.all()[key];
    if (!o) return;
    if (!okAtt(o.n) || Date.now() - Number(o.t) > 3 * 86400000) { attPend.del(key); return; }
    if (!ids.length) { attPend.del(key); return; }
    if (attBusy.has(key) || !tokenOf()) return;
    attBusy.add(key);
    try {
      let allOk = true;
      for (const id of ids) {
        try {
          let sec = memSecrets[id];
          if (!sec) { const r = await rpc("quiz_secret", { p_token: tokenOf(), p_id: id }); sec = r && r.ok ? r.secret : ""; }
          if (!sec) { allOk = false; continue; }
          await rpc("set_quiz_attempts", { p_id: id, p_secret: sec, p_max: o.n });
        } catch (e) { allOk = false; }
      }
      if (allOk) attPend.del(key);
    } finally { attBusy.delete(key); }
  }
  async function attGenFlush(jobs) {
    try {
      const all = attPend.all();
      for (const j of jobs || []) {
        if (j && j.id && all["g:" + j.id] && !genActive(j) && !j.stub) await attApply("g:" + j.id, j.quiz ? [j.quiz] : []);
      }
    } catch (e) { /* بی‌اهمیت؛ در نوبت بعدی دوباره تلاش می‌شود */ }
  }
  async function attFileFlush(d) {
    try {
      const j = d && d.job;
      if (!j || !j.id || fjActive(j) || !attPend.all()["f:" + j.id]) return;
      await attApply("f:" + j.id, (d.exams || []).filter((e) => e && e.status === "ok" && e.id).map((e) => e.id));
    } catch (e) { /* بی‌اهمیت؛ در نوبت بعدی دوباره تلاش می‌شود */ }
  }

  /* ---------- انتخاب مدل آزمون ---------- */
  /* ---------- زمان آزمون (به دقیقه؛ خالی یعنی بدون زمان) ---------- */
  const DUR_MAX = 600;
  const durNum = (t) => {
    const x = String(t == null ? "" : t).replace(/[۰-۹]/g, (d) => String(FA.indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
    return x ? Math.min(DUR_MAX, parseInt(x, 10)) : 0;
  };
  const okDur = (v) => (Number.isInteger(v) && v >= 1 && v <= DUR_MAX ? v : null);
  const durUp = (v) => (v < 10 ? v + 1 : (Math.floor(v / 5) + 1) * 5);
  const durDown = (v) => (v <= 10 ? v - 1 : (Math.ceil(v / 5) - 1) * 5);
  const DUR_HINT = {
    none: "بدون محدودیت زمان؛ هر کس هر وقت بخواهد پاسخ می‌دهد.",
    set: "با زدن «شروع آزمون» تایمر شروع می‌شود و با تمام‌شدن زمان، پاسخ‌ها خودکار ثبت می‌شود.",
    auto: "هوش مصنوعی بر اساس تعداد و سختی سؤال‌ها زمان مناسب را انتخاب می‌کند؛ بعداً می‌توانید تغییرش دهید.",
  };
  /* پیشنهاد زمان از روی خود سؤال‌ها (اگر هوش مصنوعی زمانی نداده بود) */
  function estimateMinutes(qs, level) {
    const per = { tf: [20, 30, 40], mcq: [40, 60, 90] }, li = level === "easy" ? 0 : level === "hard" ? 2 : 1;
    let sec = 0;
    qs.forEach((q) => { sec += per[q.type === "tf" ? "tf" : "mcq"][li] + (String(q.text).indexOf("$") >= 0 ? 30 : 0); });
    let d = Math.max(1, Math.ceil(sec / 60));
    if (d > 30) d = Math.ceil(d / 5) * 5;
    return Math.min(DUR_MAX, d);
  }
  function durHtml(modes, mode, minutes) {
    const L = { none: "بدون زمان", set: modes.indexOf("auto") >= 0 ? "دلخواه" : "زمان‌دار", auto: "خودکار" };
    return '<div class="dur"><label id="durLbl">زمان آزمون</label>' +
      '<div class="seg" role="group" aria-labelledby="durLbl" id="durSeg">' +
      modes.map((m) => '<button type="button" data-v="' + m + '" aria-pressed="' + String(m === mode) + '">' + L[m] + "</button>").join("") + "</div>" +
      '<div class="dur-set" id="durSet"' + (mode === "set" ? "" : " hidden") + '><div class="stepper"><button type="button" id="durM" aria-label="کمتر">−</button>' +
      '<input id="durIn" type="text" inputmode="numeric" autocomplete="off" value="' + faNum(minutes) + '" aria-label="زمان آزمون به دقیقه"><button type="button" id="durP" aria-label="بیشتر">+</button></div>' +
      '<span class="dur-unit">دقیقه</span></div><p class="hint dur-hint" id="durHint" aria-live="polite">' + DUR_HINT[mode] + "</p></div>";
  }
  function durBind(root, mode, minutes, onChange) {
    const st = { mode: mode, min: minutes };
    const q = (id) => root.querySelector("#" + id);
    const seg = q("durSeg"), set = q("durSet"), inp = q("durIn"), hint = q("durHint");
    const cur = () => Math.min(DUR_MAX, Math.max(1, durNum(inp.value) || st.min));
    const fire = () => { if (onChange) onChange(); };
    const setMin = (v) => { st.min = Math.min(DUR_MAX, Math.max(1, v)); inp.value = faNum(st.min); fire(); };
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || !seg.contains(b)) return;
      st.mode = b.dataset.v;
      seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      set.hidden = st.mode !== "set";
      hint.textContent = DUR_HINT[st.mode];
      fire();
    });
    q("durM").addEventListener("click", () => setMin(durDown(cur())));
    q("durP").addEventListener("click", () => setMin(durUp(cur())));
    inp.addEventListener("blur", () => setMin(cur()));
    inp.addEventListener("input", () => { const v = durNum(inp.value); if (v) { st.min = v; fire(); } });
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } });
    return { mode: () => st.mode, min: cur };
  }

  function draftInfo() {
    const d = store.get("quizDraft", null);
    if (!d || !Array.isArray(d.questions) || ACTIVE_MODES.indexOf(d.type) < 0) return null;
    const meaningful = (d.title && String(d.title).trim()) || d.questions.some((q) => q && q.text && String(q.text).trim());
    return meaningful ? d : null;
  }

  function viewChoose() {
    setTitle("ساخت آزمون");
    const draft = draftInfo();
    const demo = {
      tf: '<div class="demo two"><span class="on">درست</span><span>نادرست</span></div>',
      mcq: '<div class="demo"><span>تهران</span><span class="on">اصفهان</span><span>شیراز</span><span>تبریز</span></div>',
      essay: '<div class="demo"><span class="lines"></span></div>',
      mixed: '<div class="demo two"><span class="on">تستی</span><span class="on">درست / نادرست</span></div>',
    };
    const card = (m) => {
      const M = MODES[m];
      const inner = '<span class="ti">' + ICONS[M.icon] + "</span><h3>" + esc(M.label) + (M.soon ? ' <span class="soon-badge">به‌زودی</span>' : "") + "</h3><p>" + esc(M.desc) + "</p>" + demo[m];
      return M.soon
        ? '<div class="card type-card soon" aria-disabled="true">' + inner + "</div>"
        : '<a class="card type-card" href="' + withG("/create/" + m) + '" data-base="/create/' + m + '">' + inner + "</a>";
    };
    app.innerHTML =
      '<a class="back" href="/">' + ICONS.back + " بازگشت به صفحه‌ی اصلی</a>" +
      "<h1>چه مدل آزمونی می‌خواهید؟</h1>" +
      '<p class="muted">یکی از مدل‌ها را انتخاب کنید. در مرحله‌ی بعد سؤال‌ها را می‌نویسید.</p>' +
      (draft
        ? '<div class="card draft"><div><strong>پیش‌نویس ذخیره‌شده دارید</strong><div class="hint">' + (draft.title ? esc(draft.title) + " — " : "") + faNum(draft.questions.length) + ' سؤال</div></div>' +
          '<div class="draft-actions"><a class="btn small" href="' + withG("/create/" + draft.type + "?draft=1") + '" data-base="/create/' + draft.type + '?draft=1">ادامه‌ی پیش‌نویس</a>' +
          '<button class="btn small danger" type="button" id="dropDraft">حذف</button></div></div>'
        : "") +
      '<div class="card aud"><strong>این آزمون برای چه کسانی است؟</strong>' +
      '<div class="seg" role="group" aria-label="مخاطب آزمون"><button type="button" data-aud="pub" aria-pressed="' + (!createGroup) + '">همه (عمومی)</button><button type="button" data-aud="grp" aria-pressed="' + (!!createGroup) + '">فقط یک گروه</button></div>' +
      '<p class="hint" id="audHint" style="margin:6px 0 0"></p><div id="audSel" hidden></div></div>' +
      '<div class="types" id="typesBox"><a class="card type-card ai-card" href="' + withG("/create/ai") + '" data-base="/create/ai"><span class="ti">' + ICONS.spark + '</span><h3>ساخت با هوش مصنوعی <span class="soon-badge ai-badge">جدید</span></h3>' +
      "<p>موضوع را بنویسید یا فایل جزوه‌تان را بدهید؛ آزمون خودکار ساخته می‌شود و لینکش را همان‌جا می‌گیرید. هر سؤال ۱ پولک است.</p></a>" +
      ["tf", "mcq", "essay", "mixed"].map(card).join("") + "</div>";
    const dropBtn = document.getElementById("dropDraft");
    if (dropBtn) dropBtn.addEventListener("click", () => { store.del("quizDraft"); viewChoose(); });

    /* انتخاب مخاطب: عمومی یا یکی از گروه‌هایی که مالک یا مدیرش هستید */
    const myTok = routeToken;
    const typesBox = document.getElementById("typesBox"), hint = document.getElementById("audHint"), selBox = document.getElementById("audSel");
    let owned = null;           /* null = هنوز بارگذاری نشده */
    let loadFailed = false;
    let grpMode = !!createGroup;
    const applyLinks = () => {
      app.querySelectorAll("a[data-base]").forEach((a) => a.setAttribute("href", withG(a.dataset.base)));
      const locked = grpMode && !createGroup;
      if (locked) typesBox.setAttribute("inert", ""); else typesBox.removeAttribute("inert");
    };
    const renderAud = () => {
      app.querySelectorAll("button[data-aud]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.aud === "grp") === grpMode)));
      if (!grpMode) { hint.textContent = "هر کسی که لینک آزمون را داشته باشد و ثبت‌نام کرده باشد می‌تواند شرکت کند."; selBox.hidden = true; applyLinks(); return; }
      hint.textContent = "فقط اعضای گروه می‌توانند آزمون را ببینند و بدهند.";
      selBox.hidden = false;
      if (loadFailed) {
        selBox.innerHTML = '<div class="err" role="alert">فهرست گروه‌ها بارگذاری نشد.</div><button class="btn small ghost" type="button" id="audRetry">تلاش دوباره</button>';
        document.getElementById("audRetry").addEventListener("click", loadOwned);
      } else if (owned === null) {
        selBox.innerHTML = '<p class="hint">در حال بارگذاری گروه‌ها…</p>';
      } else if (!owned.length) {
        selBox.innerHTML = '<p class="hint">شما هنوز گروهی نساخته‌اید.</p><a class="btn small" href="/groups">ساخت گروه</a>';
      } else {
        selBox.innerHTML = '<label for="audGroup" class="hint">گروه:</label><select id="audGroup">' + owned.map((g) => '<option value="' + esc(g.id) + '"' + (g.id === createGroup ? " selected" : "") + ">" + esc(g.name) + "</option>").join("") + "</select>";
        const sel = document.getElementById("audGroup");
        if (!createGroup) createGroup = sel.value;
        sel.addEventListener("change", () => { createGroup = sel.value; applyLinks(); });
      }
      applyLinks();
    };
    const loadOwned = async () => {
      loadFailed = false;
      try {
        const gs = await ensureGroups(true);
        if (myTok !== routeToken) return;
        owned = gs.filter((g) => g.role === "owner" || g.role === "manager");
        if (createGroup && !owned.some((g) => g.id === createGroup)) { createGroup = ""; if (grpMode && owned.length) createGroup = owned[0].id; }
      } catch (e) { if (myTok !== routeToken) return; loadFailed = true; }
      renderAud();
    };
    app.querySelectorAll("button[data-aud]").forEach((b) => b.addEventListener("click", () => {
      grpMode = b.dataset.aud === "grp";
      if (!grpMode) createGroup = "";
      else if (owned && owned.length && !createGroup) createGroup = owned[0].id;
      renderAud();
    }));
    renderAud();
    loadOwned();
  }

  /* ---------- سازنده‌ی آزمون ---------- */
  function viewBuild(mode, wantDraft, edit) {
    attCss();
    const M = MODES[mode];
    const allowed = M.types;
    const mixed = allowed.length > 1;
    setTitle(edit ? "ویرایش آزمون" : "ساخت آزمون " + M.label);
    if (!edit) setTimeout(fillGroupChip, 0);
    const backHref = edit ? "/m/" + encodeURIComponent(edit.id) : withG("/create");
    let nSubs = edit ? edit.submissions : 0;

    let uid = 0;
    const questions = [];
    const newQ = (t) => ({ id: ++uid, type: t, text: "", options: ["", "", "", ""], correct: null, tf: null });
    let titleVal = "";
    let descVal = "";
    let restored = false;
    let durInit = null;      /* زمان آزمون در لحظه‌ی باز شدن صفحه (دقیقه یا null) */
    let durCtl = null;

    if (edit) {
      titleVal = String(edit.title || "").slice(0, LIMITS.title);
      descVal = String(edit.description || "").slice(0, LIMITS.desc);
      durInit = okDur(edit.duration);
      edit.questions.slice(0, LIMITS.questions).forEach((s) => {
        if (!s) return;
        const qt0 = s.type === "essay" ? "essay" : s.type === "tf" ? "tf" : "mcq";
        const q = newQ(qt0);
        q.text = String(s.text || "").slice(0, qt0 === "essay" ? LIMITS.essayText : LIMITS.text);
        const c = Number.isInteger(s.correct) ? s.correct : null;
        if (q.type === "tf") q.tf = c === 0 || c === 1 ? c : null;
        else {
          if (Array.isArray(s.options) && s.options.length >= LIMITS.minOpts) q.options = s.options.slice(0, LIMITS.maxOpts).map((o) => String(o).slice(0, LIMITS.opt));
          q.correct = c != null && c >= 0 && c < q.options.length ? c : null;
        }
        questions.push(q);
      });
    } else if (wantDraft) {
      const d = draftInfo();
      if (d && d.type === mode) {
        restored = true;
        titleVal = String(d.title || "").slice(0, LIMITS.title);
        descVal = String(d.description || "").slice(0, LIMITS.desc);
        durInit = okDur(d.duration);
        d.questions.slice(0, LIMITS.questions).forEach((s) => {
          if (!s) return;
          const t = allowed.indexOf(s.type) >= 0 ? s.type : allowed[0];
          const q = newQ(t);
          q.text = String(s.text || "").slice(0, t === "essay" ? LIMITS.essayText : LIMITS.text);
          if (Array.isArray(s.options) && s.options.length >= LIMITS.minOpts) q.options = s.options.slice(0, LIMITS.maxOpts).map((o) => String(o).slice(0, LIMITS.opt));
          q.correct = Number.isInteger(s.correct) && s.correct >= 0 && s.correct < q.options.length ? s.correct : null;
          q.tf = s.tf === 0 || s.tf === 1 ? s.tf : null;
          questions.push(q);
        });
      }
    }
    if (!questions.length) questions.push(newQ(allowed[0]));

    app.innerHTML =
      '<a class="back" href="' + backHref + '">' + ICONS.back + (edit ? " بازگشت به مدیریت آزمون" : " بازگشت به انتخاب مدل") + "</a>" +
      (edit ? "<h1>ویرایش آزمون</h1>" : "<h1>ساخت آزمون</h1>" + (createGroup ? '<div id="grpChipBox">' + groupChip(groupName(createGroup)) + "</div>" : "")) +
      (edit
        ? '<p class="muted">' + (mode === "essay" ? "متن سؤال‌ها را تغییر دهید. لینک آزمون همان می‌ماند." : "سؤال‌ها، گزینه‌ها و پاسخ درست را تغییر دهید. لینک آزمون همان می‌ماند.") + "</p>"
        : mode === "essay"
          ? '<p class="muted">مدل انتخابی: <span class="badge">' + esc(M.label) + "</span> — فقط متن سؤال‌ها را بنویسید؛ پاسخ درست را مشخص نمی‌کنید. پیش‌نویس شما خودکار ذخیره می‌شود.</p>" +
            '<div class="card es-note" role="note"><b>این آزمون خودکار تصحیح نمی‌شود.</b> وقتی کسی در آزمون شرکت کند، پاسخ‌هایش را در بخش «تصحیح تشریحی» صفحه‌ی مدیریت آزمون می‌بینید و خودتان با ✓ یا ✗ تصحیح می‌کنید؛ بعد از تصحیح برای شرکت‌کننده اعلان می‌آید.</div>'
          : '<p class="muted">مدل انتخابی: <span class="badge">' + esc(M.label) + "</span> — سؤال‌ها را بنویسید و پاسخ درست را مشخص کنید. پیش‌نویس شما خودکار ذخیره می‌شود.</p>") +
      (edit && nSubs > 0
        ? '<div class="card warn-card" role="alert"><strong>⚠️ این آزمون تا الان ' + faNum(nSubs) + " شرکت‌کننده داشته است.</strong>" +
          "<p>با ذخیره‌ی تغییرات، <b>همه‌ی نتایج قبلی برای همیشه پاک می‌شوند</b>، چون با سؤال‌های جدید قابل مقایسه نیستند. اگر نمی‌خواهید نتایج از بین برود، ویرایش نکنید.</p>" +
          '<label class="chk"><input type="checkbox" id="confirmClear"><span>متوجه‌ام و می‌خواهم نتایج قبلی پاک شوند</span></label></div>'
        : "") +
      (restored ? '<div class="card draft" id="restoredNote"><div><strong>پیش‌نویس قبلی بازیابی شد</strong></div><div class="draft-actions"><button class="btn small danger" type="button" id="freshBtn">شروع تازه</button></div></div>' : "") +
      '<div class="card" id="meta">' +
      '<label for="title">عنوان آزمون</label><input id="title" type="text" maxlength="' + LIMITS.title + '" autocomplete="off">' +
      '<label for="desc">توضیح (اختیاری)</label><textarea id="desc" maxlength="' + LIMITS.desc + '"></textarea></div>' +
      '<div class="card dur-card">' + durHtml(["none", "set"], durInit ? "set" : "none", durInit || 20) + "</div>" +
      (edit ? "" : attHtml(null)) +
      '<div id="qs"></div>' +
      '<div class="card add-card"><span class="add-lbl">افزودن سؤال:</span><div class="add-btns" id="addBtns"></div></div>' +
      '<div id="msg"></div>' +
      '<div class="actions"><a class="btn ghost" href="' + backHref + '">' + ICONS.back + ' بازگشت</a><button class="btn" id="save" type="button">' + (edit ? "ذخیره‌ی تغییرات" : "ساخت آزمون و دریافت لینک") + "</button></div>";

    const qsBox = document.getElementById("qs");
    const titleEl = document.getElementById("title");
    const descEl = document.getElementById("desc");
    autoGrow(descEl);
    const msg = document.getElementById("msg");
    titleEl.value = titleVal;
    descEl.value = descVal;

    /* پیش‌نویس خودکار */
    let draftTimer = 0;
    let finished = false;
    const durValue = () => (durCtl && durCtl.mode() === "set" ? durCtl.min() : null);
    const draftPayload = () => ({
      type: mode,
      title: titleEl.value,
      description: descEl.value,
      duration: durValue(),
      questions: questions.map((q) => ({ type: q.type, text: q.text, options: q.options, correct: q.correct, tf: q.tf })),
    });
    const hasContent = () => titleEl.value.trim() || questions.some((q) => q.text.trim() || q.options.some((o) => o.trim()));
    const saveDraft = () => {
      draftTimer = 0;
      if (finished || edit) return;
      if (hasContent()) store.set("quizDraft", draftPayload());
    };
    const touch = () => { if (finished || edit) return; clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 400); };
    titleEl.addEventListener("input", () => { titleEl.classList.remove("bad"); msg.innerHTML = ""; touch(); });
    descEl.addEventListener("input", touch);
    durCtl = durBind(app, durInit ? "set" : "none", durInit || 20, touch);
    const attCtl = edit ? null : attBind(app, null, null);

    const fresh = document.getElementById("freshBtn");
    if (fresh) fresh.addEventListener("click", () => { finished = true; clearTimeout(draftTimer); store.del("quizDraft"); const t = withG("/create/" + mode); if (t === curPath()) route(); else go(t); });

    /* شماره‌گذاری و وضعیت دکمه‌ها */
    function refreshChrome() {
      const cards = Array.from(qsBox.querySelectorAll(":scope > .q:not(.leaving)"));
      cards.forEach((c, i) => {
        c.querySelector(".qnum").textContent = "سؤال " + faNum(i + 1);
        c.querySelector(".mv-up").disabled = i === 0;
        c.querySelector(".mv-down").disabled = i === cards.length - 1;
        c.querySelector(".rm-q").disabled = cards.length === 1;
      });
    }

    const findQ = (card) => questions.find((q) => q.id === Number(card.dataset.id));

    function clearInvalid(card) {
      card.classList.remove("invalid");
      const e = card.querySelector(".q-err");
      if (e) e.textContent = "";
    }

    function buildAnswers(card, q) {
      const box = card.querySelector(".q-answers");
      box.innerHTML = "";
      if (q.type === "essay") {
        box.appendChild(el("div", { class: "hint", text: "پاسخ را شرکت‌کننده می‌نویسد و شما بعداً تصحیح می‌کنید؛ اینجا پاسخی وارد نمی‌شود." }));
        return;
      }
      if (q.type === "tf") {
        const grp = el("div", { class: "tf", role: "radiogroup", "aria-label": "پاسخ درست را انتخاب کنید" });
        [["0", "درست", "tick", "tf-true"], ["1", "نادرست", "cross", "tf-false"]].forEach((o) => {
          const input = el("input", { type: "radio", name: "c" + q.id, value: o[0] });
          input.checked = q.tf === Number(o[0]);
          input.addEventListener("change", () => { q.tf = Number(o[0]); clearInvalid(card); touch(); });
          grp.appendChild(el("label", { class: "tf-opt " + o[3] }, [input, el("span", { class: "ic", html: ICONS[o[2]] }), el("span", { text: o[1] })]));
        });
        box.appendChild(el("div", { class: "hint", text: "پاسخ درست این جمله را انتخاب کنید." }));
        box.appendChild(grp);
        return;
      }
      box.appendChild(el("div", { class: "hint", text: "دایره‌ی کنار گزینه‌ی درست را انتخاب کنید." }));
      const opts = el("div", { class: "opts", role: "radiogroup", "aria-label": "گزینه‌ها" });
      q.options.forEach((val, i) => {
        const radio = el("input", { type: "radio", name: "c" + q.id, "aria-label": "گزینه‌ی " + faNum(i + 1) + " پاسخ درست است" });
        radio.checked = q.correct === i;
        radio.addEventListener("change", () => { q.correct = i; clearInvalid(card); touch(); });
        const text = el("textarea", { class: "optx", rows: "1", maxlength: String(LIMITS.opt), placeholder: "گزینه‌ی " + faNum(i + 1), "aria-label": "متن گزینه‌ی " + faNum(i + 1) });
        text.value = val;
        text.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
        autoGrow(text);
        text.addEventListener("input", () => { q.options[i] = text.value; text.classList.remove("bad"); clearInvalid(card); touch(); });
        const rm = el("button", { class: "btn small danger", type: "button", "aria-label": "حذف گزینه‌ی " + faNum(i + 1), html: "×" });
        rm.disabled = q.options.length <= LIMITS.minOpts;
        rm.addEventListener("click", () => {
          if (q.options.length <= LIMITS.minOpts) return;
          q.options.splice(i, 1);
          if (q.correct === i) q.correct = null; else if (q.correct != null && q.correct > i) q.correct -= 1;
          buildAnswers(card, q);
          const ins = card.querySelectorAll(".opts .optx");
          if (ins.length) ins[Math.min(i, ins.length - 1)].focus();
          touch();
        });
        opts.appendChild(el("div", { class: "row" }, [radio, text, rm]));
      });
      box.appendChild(opts);
      const add = el("button", { class: "btn small ghost addopt", type: "button", text: "+ گزینه" });
      add.disabled = q.options.length >= LIMITS.maxOpts;
      add.addEventListener("click", () => {
        if (q.options.length >= LIMITS.maxOpts) return;
        q.options.push("");
        buildAnswers(card, q);
        const ins = card.querySelectorAll(".opts .optx");
        ins[ins.length - 1].focus();
        touch();
      });
      box.appendChild(add);
    }

    /* فقط در مدل «مخلوط» نوع هر سؤال قابل تغییر است */
    function setType(card, q, t) {
      if (q.type === t || allowed.indexOf(t) < 0) return;
      q.type = t;
      card.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.t === t)));
      clearInvalid(card);
      buildAnswers(card, q);
      touch();
    }

    function buildCard(q, enter) {
      const card = el("div", { class: "card q" + (enter ? " enter" : ""), "data-id": String(q.id), role: "group" });
      const mvUp = el("button", { class: "icon-btn mv-up", type: "button", "aria-label": "انتقال سؤال به بالا", html: ICONS.up });
      const mvDown = el("button", { class: "icon-btn mv-down", type: "button", "aria-label": "انتقال سؤال به پایین", html: ICONS.down });
      const rm = el("button", { class: "icon-btn rm-q", type: "button", "aria-label": "حذف سؤال", html: ICONS.trash });
      mvUp.addEventListener("click", () => {
        const prev = card.previousElementSibling;
        if (!prev) return;
        const i = questions.indexOf(q);
        questions.splice(i, 1); questions.splice(i - 1, 0, q);
        qsBox.insertBefore(card, prev);
        refreshChrome(); touch();
        (mvUp.disabled ? mvDown : mvUp).focus();
      });
      mvDown.addEventListener("click", () => {
        const next = card.nextElementSibling;
        if (!next) return;
        const i = questions.indexOf(q);
        questions.splice(i, 1); questions.splice(i + 1, 0, q);
        qsBox.insertBefore(next, card);
        refreshChrome(); touch();
        (mvDown.disabled ? mvUp : mvDown).focus();
      });
      rm.addEventListener("click", () => {
        if (questions.length <= 1) return;
        const i = questions.indexOf(q);
        questions.splice(i, 1);
        card.classList.add("leaving");
        const sib = card.nextElementSibling || card.previousElementSibling;
        setTimeout(() => { card.remove(); refreshChrome(); }, 230);
        refreshChrome();
        const f = sib && sib.querySelector(".qtext");
        if (f) f.focus({ preventScroll: true });
        touch();
      });
      const head = [el("h2", { class: "qnum" })];
      if (mixed) {
        head.push(el("div", { class: "seg", role: "group", "aria-label": "نوع سؤال" },
          allowed.map((t) => {
            const b = el("button", { type: "button", "data-t": t, "aria-pressed": String(q.type === t), text: QTYPES[t].short });
            b.addEventListener("click", () => setType(card, q, t));
            return b;
          })));
      } else {
        head.push(el("span", { class: "badge", text: QTYPES[q.type].short }));
      }
      head.push(el("div", { class: "q-tools" }, [mvUp, mvDown, rm]));
      card.appendChild(el("div", { class: "q-head" }, head));
      const ta = el("textarea", { class: "qtext", id: "qt" + q.id, maxlength: String(q.type === "essay" ? LIMITS.essayText : LIMITS.text), "aria-label": "متن سؤال" });
      ta.value = q.text;
      autoGrow(ta);
      ta.addEventListener("input", () => { q.text = ta.value; ta.classList.remove("bad"); clearInvalid(card); touch(); });
      card.appendChild(el("label", { for: "qt" + q.id, text: "متن سؤال" }));
      card.appendChild(ta);
      card.appendChild(el("div", { class: "q-answers" }));
      card.appendChild(el("div", { class: "q-err", role: "alert" }));
      buildAnswers(card, q);
      return card;
    }

    function addQuestion(t, focus) {
      if (questions.length >= LIMITS.questions) {
        msg.innerHTML = '<div class="err" role="alert">حداکثر ' + faNum(LIMITS.questions) + " سؤال مجاز است.</div>";
        return;
      }
      msg.innerHTML = "";
      const q = newQ(t);
      questions.push(q);
      const card = buildCard(q, true);
      qsBox.appendChild(card);
      refreshChrome();
      if (focus) {
        card.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
        card.querySelector(".qtext").focus({ preventScroll: true });
      }
      touch();
    }

    questions.forEach((q) => qsBox.appendChild(buildCard(q, false)));
    refreshChrome();

    /* دکمه‌های افزودن: هر مدل فقط نوع سؤال خودش را اضافه می‌کند */
    const addBtns = document.getElementById("addBtns");
    allowed.forEach((t, i) => {
      const label = mixed ? QTYPES[t].short : "سؤال جدید";
      const b = el("button", { class: "btn small" + (mixed && i > 0 ? " ghost" : ""), type: "button", html: ICONS.plus + " " + esc(label) });
      b.addEventListener("click", () => addQuestion(t, true));
      addBtns.appendChild(b);
    });

    /* اعتبارسنجی؛ اولین خطا را برمی‌گرداند */
    function validate() {
      if (!titleEl.value.trim()) return { el: titleEl, msg: "عنوان آزمون را وارد کنید.", global: true };
      const cards = Array.from(qsBox.querySelectorAll(":scope > .q:not(.leaving)"));
      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        const q = findQ(card);
        const n = faNum(i + 1);
        const fail = (field, m) => ({ card: card, el: field, msg: m });
        if (!q.text.trim()) return fail(card.querySelector(".qtext"), "متن سؤال " + n + " را بنویسید.");
        if (q.type === "essay") continue;
        if (q.type === "tf") {
          if (q.tf == null) return fail(card.querySelector(".tf input"), "پاسخ درست سؤال " + n + " را مشخص کنید.");
          continue;
        }
        const inputs = Array.from(card.querySelectorAll(".opts .optx"));
        const emptyIdx = q.options.findIndex((o) => !o.trim());
        if (emptyIdx >= 0) return fail(inputs[emptyIdx], "همه‌ی گزینه‌های سؤال " + n + " را پر کنید.");
        const seen = {};
        for (let j = 0; j < q.options.length; j++) {
          const k = q.options[j].trim().toLowerCase();
          if (seen[k] != null) return fail(inputs[j], "در سؤال " + n + " دو گزینه یکسان‌اند.");
          seen[k] = j;
        }
        if (q.correct == null) return fail(card.querySelector(".opts input[type=radio]"), "گزینه‌ی درست سؤال " + n + " را مشخص کنید.");
      }
      return null;
    }

    function serialize() {
      return questions.map((q) => {
        const text = q.text.trim();
        if (q.type === "essay") return { type: "essay", text: text };
        if (q.type === "tf") return { type: "tf", text: text, options: ["درست", "نادرست"], correct: q.tf };
        return { type: "mcq", text: text, options: q.options.map((o) => o.trim()), correct: q.correct };
      });
    }

    const saveBtn = document.getElementById("save");
    saveBtn.addEventListener("click", async () => {
      msg.innerHTML = "";
      qsBox.querySelectorAll(".q.invalid").forEach((c) => clearInvalid(c));
      const v = validate();
      if (v) {
        if (v.global) {
          msg.innerHTML = '<div class="err" role="alert">' + esc(v.msg) + "</div>";
        } else {
          v.card.classList.add("invalid");
          v.card.querySelector(".q-err").textContent = v.msg;
        }
        if (v.el) {
          v.el.classList.add("bad");
          (v.card || v.el).scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
          v.el.focus({ preventScroll: true });
        }
        return;
      }
      if (edit && nSubs > 0 && !document.getElementById("confirmClear").checked) {
        const cb = document.getElementById("confirmClear");
        msg.innerHTML = '<div class="err" role="alert">برای ذخیره، باید تیک تأیید پاک شدن نتایج قبلی را بزنید.</div>';
        cb.closest(".warn-card").scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
        cb.focus({ preventScroll: true });
        return;
      }
      const secret = edit ? edit.secret : randomSecret();
      saveBtn.disabled = true;
      saveBtn.classList.add("loading");
      try {
        if (edit) {
          const r = await rpc("update_quiz", Object.assign({
            p_id: edit.id,
            p_secret: edit.secret,
            p_title: titleEl.value.trim(),
            p_description: descEl.value.trim(),
            p_questions: serialize(),
            p_confirm_clear: nSubs > 0,
          }, durValue() !== durInit ? { p_duration: durValue(), p_set_duration: true } : {}));
          finished = true;
          await keepQuiz({ id: edit.id, secret: edit.secret, title: titleEl.value.trim() });
          memSecrets[edit.id] = edit.secret;
          go("/m/" + encodeURIComponent(edit.id) + "?updated=1" + (r && r.cleared ? "&cleared=" + r.cleared : ""));
          return;
        }
        const id = await rpc("create_quiz", Object.assign({
          p_title: titleEl.value.trim(),
          p_description: descEl.value.trim(),
          p_questions: serialize(),
          p_secret: secret,
          p_token: tokenOf(),
          p_group: createGroup || null,
        }, durValue() ? { p_duration: durValue() } : {}));
        finished = true;
        clearTimeout(draftTimer);
        store.del("quizDraft");
        await keepQuiz({ id: id, secret: secret, title: titleEl.value.trim() });
        memSecrets[id] = secret;
        const wantAtt = attCtl ? attCtl.value() : null;
        if (wantAtt) { try { await rpc("set_quiz_attempts", { p_id: id, p_secret: secret, p_max: wantAtt }); } catch (e) { attNote = true; } }
        go("/m/" + encodeURIComponent(id) + "?new=1");
      } catch (e) {
        saveBtn.disabled = false;
        saveBtn.classList.remove("loading");
        /* اگر در همین فاصله کسی در آزمون شرکت کرده باشد، تأیید پاک شدن نتایج همین‌جا پرسیده می‌شود (تغییرات از دست نمی‌رود) */
        if (edit && !document.getElementById("confirmClear") && /پاک شدن نتایج/.test(String(e.message))) {
          nSubs = 1;
          msg.insertAdjacentHTML("beforebegin", '<div class="card warn-card" role="alert"><strong>⚠️ در همین فاصله کسی در این آزمون شرکت کرده است.</strong>' +
            "<p>با ذخیره‌ی تغییرات، <b>همه‌ی نتایج قبلی برای همیشه پاک می‌شوند</b>.</p>" +
            '<label class="chk"><input type="checkbox" id="confirmClear"><span>متوجه‌ام و می‌خواهم نتایج قبلی پاک شوند</span></label></div>');
          msg.innerHTML = '<div class="err" role="alert">برای ذخیره، تیک بالا را بزنید و دوباره «ذخیره» را بزنید.</div>';
          return;
        }
        msg.innerHTML = '<div class="err" role="alert">' + esc(e.message) + "</div>";
      }
    });

    return function cleanup() {
      clearTimeout(draftTimer);
      if (!finished && !edit && hasContent()) store.set("quizDraft", draftPayload());
    };
  }


  /* ---------- ویرایش آزمون ---------- */
  async function viewEdit(id, secret, token) {
    setTitle("ویرایش آزمون");
    app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
    let d;
    try { d = await rpc("get_results", { p_id: id, p_secret: secret }); } catch (e) { if (token !== routeToken) return; return showError(e.message, () => viewEdit(id, secret, token)); }
    if (token !== routeToken) return;
    const essayQ = Array.isArray(d.questions) && d.questions.length > 0 && d.questions.every((x) => x && x.type === "essay");
    const c = viewBuild(essayQ ? "essay" : "mixed", false, {
      id: id,
      secret: secret,
      title: d.title,
      description: d.description,
      questions: Array.isArray(d.questions) ? d.questions : [],
      submissions: Array.isArray(d.submissions) ? d.submissions.length : 0,
      duration: d.duration,
    });
    if (token === routeToken) cleanup = c; else if (c) c();
  }

  /* ---------- ساخت آزمون با هوش مصنوعی ---------- */
  /* اسم نشانی تابع روی Supabase (در لیست Edge Functions ستون URL را ببینید) */
  const AI_FN = "node-api";

  /* خروجی سرور را قبل از ساخت آزمون دوباره بررسی می‌کنیم */
  function normalizeAI(d) {
    const out = [];
    (d && Array.isArray(d.questions) ? d.questions : []).forEach((q) => {
      const text = String((q && q.text) || "").trim().slice(0, LIMITS.text);
      if (!text || !q) return;
      if (q.type === "tf") {
        if (q.correct === 0 || q.correct === 1) out.push({ type: "tf", text: text, options: ["درست", "نادرست"], correct: q.correct });
        return;
      }
      const opts = (Array.isArray(q.options) ? q.options : []).map((o) => String(o == null ? "" : o).trim().slice(0, LIMITS.opt));
      if (opts.length < LIMITS.minOpts || opts.length > LIMITS.maxOpts || opts.some((o) => !o)) return;
      if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) return;
      if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= opts.length) return;
      out.push({ type: "mcq", text: text, options: opts, correct: q.correct });
    });
    return out.slice(0, LIMITS.questions);
  }

  /* مدل معلم هوشمند (مدل ساخت آزمون جدا، در صفحه‌ی ساخت آزمون انتخاب می‌شود) */
  const AI_MODELS = [
    { id: "ds-vision", label: "DeepSeek Flash", provider: "deepseek", model: "deepseek-flash", vision: true },
  ];
  const aiModel = (id) => AI_MODELS.find((m) => m.id === id) || AI_MODELS[0];
  /* انتخابِ مدلِ معلم: فقط برای یک شماره‌ی مشخص (نمایشی؛ مدل‌ها همان‌هایی‌اند که تابع tutor روی سرور می‌پذیرد) */
  const ttAdmin = () => { const s = auth.get(); const p = s && typeof s.phone === "string" ? s.phone.replace(/\D/g, "") : ""; return /^(?:0098|98|0)?9129331866$/.test(p); };
  const TT_MODELS = AI_MODELS.concat([
    { id: "ds-chat", label: "DeepSeek Chat", provider: "deepseek", model: "deepseek-chat", vision: false },
    { id: "ds-pro", label: "DeepSeek V4 Pro", provider: "deepseek", model: "deepseek-v4-pro", vision: false },
    { id: "gpt-astra", label: "GPT-6.3 Astra", provider: "openai", model: "gpt-6.3-astra", vision: false },
    { id: "gpt-sol", label: "GPT-6.2 Sol", provider: "openai", model: "gpt-6.2-sol", vision: false },
    { id: "gpt-terra", label: "GPT-6.1 Terra", provider: "openai", model: "gpt-6.1-terra", vision: false },
    { id: "gpt-luna", label: "GPT-6 Luna", provider: "openai", model: "gpt-6-luna", vision: false },
  ]);
  const ttModel = (id) => (ttAdmin() ? TT_MODELS.find((m) => m.id === id) : null) || AI_MODELS[0];

  /* ---------- پولک: اعتبار ساخت آزمون با هوش مصنوعی (هر پولک = یک سؤال) ---------- */
  const TK_FREE = 20;          /* هدیه‌ی ثبت‌نام؛ فقط برای متن نمایشی (مقدار واقعی را دیتابیس می‌دهد) */
  const TK_MAX_BUY = 10000;
  const TK_MIN_BUY = 1;
  /* قیمت پلکانی (تومان): تعداد خریداری‌شده در هر بازه باشد، همه‌ی پولک‌ها با نرخ همان بازه حساب می‌شوند */
  const TK_TIERS = [[50, 1000], [100, 950], [250, 900], [500, 850], [1000, 800], [Infinity, 750]];
  const TK_TIER_LBL = ["۱ تا ۵۰ پولک", "۵۱ تا ۱۰۰ پولک", "۱۰۱ تا ۲۵۰ پولک", "۲۵۱ تا ۵۰۰ پولک", "۵۰۱ تا ۱٬۰۰۰ پولک", "بیشتر از ۱٬۰۰۰ پولک"];
  const tkTier = (n) => { for (let i = 0; i < TK_TIERS.length; i++) if (n <= TK_TIERS[i][0]) return i; return TK_TIERS.length - 1; };
  const tkRate = (n) => TK_TIERS[tkTier(n)][1];
  const tkPrice = (n) => n * tkRate(n);
  const tkOffPct = (n) => Math.round((1000 - tkRate(n)) / 10);
  const fmtN = (n) => faNum(String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "٬"));
  const COIN = '<span class="coin" aria-hidden="true"><svg viewBox="0 0 100 100"><use href="#pz-p"/></svg></span>';

  const tk = { bal: null, at: 0, tok: "" };
  let tkBusy = null, tkAnim = 0;
  let tkLast = null;           /* مصرف آخرین ساخت آزمون (برای یادداشت روی صفحه‌ی آزمونِ تازه‌ساخته) */
  const tkTxt = () => (tk.bal == null ? "…" : fmtN(tk.bal));
  /* نشان پولک در هدر؛ کلاس has-tk فقط برای جمع‌کردن هدر در گوشی‌های خیلی کوچک است */
  function tkChip(show) {
    const chip = document.getElementById("tkBtn");
    if (chip) chip.hidden = !show;
    document.documentElement.classList.toggle("has-tk", !!show);
    return chip;
  }

  /* موجودی را همه‌جا (نشان هدر، منوی پروفایل، صفحه‌ها) یک‌جا به‌روز می‌کند */
  function tkSet(n) {
    if (typeof n !== "number" || !isFinite(n) || n < 0) return;
    n = Math.floor(n);
    const prev = tk.bal;
    tk.bal = n;
    tk.at = Date.now();
    const nodes = Array.prototype.slice.call(document.querySelectorAll("[data-tk]"));
    const chip = tkChip(!!auth.get());
    if (chip) {
      chip.classList.toggle("zero", n === 0);
      chip.setAttribute("aria-label", "موجودی پولک: " + faNum(n) + " پولک");
    }
    cancelAnimationFrame(tkAnim);
    const paint = (v) => { nodes.forEach((e) => { e.textContent = fmtN(v); }); };
    if (prev == null || prev === n || reduceMotion() || !nodes.length) {
      paint(n);
    } else {
      const t0 = performance.now(), D = 700;
      const step = (t) => {
        const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
        paint(prev + (n - prev) * e);
        if (k < 1) tkAnim = requestAnimationFrame(step); else paint(n);
      };
      tkAnim = requestAnimationFrame(step);
      if (chip) { chip.classList.remove("bump"); void chip.offsetWidth; chip.classList.add("bump"); }
    }
    window.dispatchEvent(new Event("tkchange"));
  }
  function tkSync(force) {
    const s = auth.get();
    if (!s) { tk.bal = null; tk.tok = ""; tkChip(false); return Promise.resolve(null); }
    if (tk.tok !== s.token) { tk.tok = s.token; tk.bal = null; force = true; tkChip(false); }
    if (!force && tk.bal != null && Date.now() - tk.at < 15000) return Promise.resolve(tk.bal);
    if (tkBusy) return tkBusy;
    const mine = s.token;
    tkBusy = rpc("my_tokens", { p_token: mine }).then((n) => {
      const cur = auth.get();
      if (cur && cur.token === mine && typeof n === "number") tkSet(n);
      return tk.bal;
    }).catch(() => tk.bal).then((v) => { tkBusy = null; return v; });
    return tkBusy;
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tkSync(); });
  window.addEventListener("focus", () => tkSync());

  /* قفل کامل برنامه هنگام ساخت آزمون با هوش مصنوعی */
  let genLockHash = null;
  const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ""; return ""; };
  function setGenLock(on) {
    const els = document.querySelectorAll("header.top, #app");
    els.forEach((el) => { if (on) el.setAttribute("inert", ""); else el.removeAttribute("inert"); });
    document.documentElement.classList.toggle("gen-lock", on);
    if (on) { genLockHash = curPath(); window.addEventListener("beforeunload", onBeforeUnload); }
    else { genLockHash = null; window.removeEventListener("beforeunload", onBeforeUnload); }
  }


  /* ---------- ساخت پایدار آزمون با هوش مصنوعی ----------
     با زدن دکمه، پولک همان لحظه کم می‌شود و ساخت روی سرور (دیتابیس + سرویس پس‌زمینه) انجام می‌شود؛
     مرورگر فقط می‌پرسد و نشان می‌دهد. بستن سایت یا خاموش‌شدن گوشی چیزی را عوض نمی‌کند. */
  const GEN = { jobs: [], busy: null, timer: 0, fails: 0, dock: null, hide: new Set(), marked: new Set(), prefill: null };
  const genActive = (j) => !!j && (j.status === "queued" || j.status === "running");
  const genHere = () => /^\/gen(\/|$)/.test(location.pathname);
  const genKey = () => {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* ignore */ }
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 8);
  };
  function genMerge(j) {
    if (!j || !j.id) return;
    const i = GEN.jobs.findIndex((x) => x.id === j.id);
    if (i >= 0) GEN.jobs[i] = j; else GEN.jobs.unshift(j);
  }
  function genAdopt(id, topic, count) {
    genMerge({ id: id, status: "queued", topic: topic, count: count, seen: false, created: new Date().toISOString(), stub: true });
    genSchedule();
  }
  function genMarkSeen(j) {
    if (!j || genActive(j) || j.seen || GEN.marked.has(j.id) || !tokenOf()) return;
    GEN.marked.add(j.id);
    rpc("gen_seen", { p_token: tokenOf(), p_job: j.id }).then(() => { j.seen = true; genDockPaint(); }).catch(() => GEN.marked.delete(j.id));
  }
  async function genPoll() {
    const t = tokenOf();
    if (!t) { if (GEN.jobs.length) { GEN.jobs = []; genDockPaint(); } return null; }
    if (GEN.busy) return GEN.busy;
    GEN.busy = rpc("gen_status", { p_token: t }).then(async (r) => {
      if (tokenOf() !== t || !r || !r.ok) return GEN.jobs;
      GEN.fails = 0;
      const mine = GEN.jobs.filter((x) => x.stub && Date.now() - Date.parse(x.created) < 30000 && !(Array.isArray(r.jobs) && r.jobs.some((y) => y.id === x.id)));
      await attGenFlush(r.jobs);
      if (tokenOf() !== t) return GEN.jobs;
      GEN.jobs = (Array.isArray(r.jobs) ? r.jobs : []).concat(mine);
      if (typeof r.tokens === "number") tkSet(r.tokens);
      genDockPaint();
      return GEN.jobs;
    }).catch(() => { GEN.fails++; return GEN.jobs; }).then((v) => { GEN.busy = null; return v; });
    return GEN.busy;
  }
  function genSchedule() {
    clearTimeout(GEN.timer);
    GEN.timer = 0;
    if (!tokenOf()) return;
    const act = GEN.jobs.some(genActive);
    const ms = GEN.fails > 2 ? 300000 : genHere() ? 20000 : act ? 5000 : (document.hidden ? 180000 : 60000);
    GEN.timer = setTimeout(async () => { await genPoll(); genSchedule(); }, ms);
  }
  async function genSync() {
    clearTimeout(GEN.timer);
    GEN.timer = 0;
    if (!tokenOf()) { if (GEN.jobs.length) { GEN.jobs = []; genDockPaint(); } return; }
    await genPoll();
    genSchedule();
  }

  /* ---- نوار کوچک روی صفحه‌های دیگر: در حال ساخت / آماده شد ---- */
  function genCss() {
    if (document.getElementById("pzGenCss")) return;
    const st = document.createElement("style");
    st.id = "pzGenCss";
    st.textContent =
      ".gv{position:relative;text-align:center;height:calc(var(--gv-h,520) * 1px);min-height:340px;overflow-x:clip}" +
      ".gv-stage{position:absolute;inset-inline-start:50%;transform:translateX(50%);width:420px;aspect-ratio:280/260;top:calc((var(--gv-c,260) - 195) * 1px);pointer-events:none}[dir=ltr] .gv-stage{transform:translateX(-50%)}" +
      ".gv-cv{position:absolute;inset:0;width:100%;height:100%;display:block}" +
      ".gv-body{position:absolute;inset-inline-start:50%;transform:translateX(50%);top:calc((var(--gv-c,260) + 112) * 1px);display:flex;flex-direction:column;align-items:center;width:100%;max-width:340px}[dir=ltr] .gv-body{transform:translateX(-50%)}" +
      ".gv-h{margin:0;font-size:22px;font-weight:800;line-height:1.6;color:var(--text)}" +
      ".gv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.gv-msg{position:relative;height:24px;margin-top:0;width:100%;font-size:13.5px;color:var(--muted)}" +
      ".gv-msg span{position:absolute;inset:0;opacity:0;animation:gvMsg 9s infinite}" +
      ".gv-msg span:nth-child(2){animation-delay:3s}.gv-msg span:nth-child(3){animation-delay:6s}" +
      "@keyframes gvMsg{0%{opacity:0;transform:translateY(5px)}5%,30%{opacity:1;transform:none}36%,100%{opacity:0;transform:translateY(-5px)}}" +
      ".gv-sub{margin:8px 0 0;font-size:13px;color:var(--muted);line-height:1.9;max-width:320px;overflow-wrap:anywhere}" +
      ".gv-fade{animation:gvFade .5s .55s both}.gv-fade.f2{animation-delay:.7s}.gv-fade.f3{animation-delay:.85s}" +
      "@keyframes gvFade{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}" +
      ".gv-btn{margin-top:22px;width:min(300px,100%);height:50px;padding:0 18px;border-radius:16px;font-size:15px;font-weight:800}" +
      ".gv-btn+.gv-btn{margin-top:10px}" +
      ".gv-more{margin-top:14px;font-size:13px;color:var(--accent);font-weight:700;text-decoration:none}.gv-more:hover{text-decoration:underline}" +
      ".gd{position:fixed;z-index:91;inset-inline-start:16px;bottom:16px;max-width:calc(100vw - 32px);display:flex;align-items:center;gap:10px;padding:9px 14px 9px 12px;border:1px solid var(--line-2);border-radius:999px;background:color-mix(in srgb,var(--surface-solid) 90%,transparent);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:var(--shadow);font-size:.88rem;font-weight:700;animation:gvFade .35s both}" +
      ".gd.up{bottom:70px}" +
      ".gd-t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".gd a{color:var(--accent);text-decoration:none;font-weight:800;white-space:nowrap}.gd button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:1.1rem;line-height:1;cursor:pointer;padding:0 2px}" +
      ".gd-o{position:relative;flex:none;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;color:#fff;font-size:.72rem;font-weight:800;overflow:hidden;background:radial-gradient(circle at 35% 30%,#2fb585,#0a3b2b);box-shadow:0 0 0 3px color-mix(in srgb,#2a9a73 22%,transparent)}" +
      ".gd-o.run::before{content:\"\";position:absolute;inset:-30%;background:conic-gradient(from 0deg,transparent 0 55%,rgba(255,255,255,.55) 78%,transparent);animation:gdSp 1.6s linear infinite}" +
      ".gd-o.run::after{content:\"\";position:absolute;inset:3px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#2fb585,#0c4a37)}" +
      ".gd-o.bad{background:radial-gradient(circle at 35% 30%,#e0a24a,#7a4a0a)}" +
      "@keyframes gdSp{to{transform:rotate(360deg)}}" +
      "@media (prefers-reduced-motion:reduce){.gv-msg span{animation:none}.gv-msg span:first-child{opacity:1}.gd-o.run::before{animation:none}.gv-fade,.gd{animation:none}}";
    document.head.appendChild(st);
  }
  function genDockPick() {
    const act = GEN.jobs.filter(genActive);
    if (act.length) return { kind: "run", job: act[0], n: act.length };
    const done = GEN.jobs.filter((j) => !j.seen && !GEN.hide.has(j.id) && (j.status === "done" || j.status === "failed"));
    if (done.length) return { kind: done[0].status === "done" ? "ok" : "bad", job: done[0], n: done.length };
    return null;
  }
  function genDockPaint() {
    const pick = tokenOf() && !genHere() && !/^\/q\//.test(location.pathname) ? genDockPick() : null;   /* وسط آزمون دادن مزاحم نمی‌شود */
    let el = GEN.dock;
    if (!pick) { if (el) { el.remove(); GEN.dock = null; } return; }
    genCss();
    if (!el) {
      el = document.createElement("div");
      el.className = "gd";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
      GEN.dock = el;
      el.addEventListener("click", (e) => {
        const cur = el._job;
        if (!cur) return;
        if (e.target.closest("[data-x]")) {
          GEN.hide.add(cur.id);
          genMarkSeen(cur);
          genDockPaint();
        } else if (e.target.closest("a[data-r]")) {
          GEN.prefill = { topic: cur.topic || "", count: cur.count, mode: cur.mode, level: cur.level };
          GEN.hide.add(cur.id);
          genMarkSeen(cur);
        } else if (e.target.closest("a[data-q]")) {
          tkLast = { used: cur.spent || 0, bal: tk.bal };
          GEN.hide.add(cur.id);
          genMarkSeen(cur);
        }
      });
    }
    const j = pick.job;
    el._job = j;
    el.classList.toggle("up", !!FJ.pill);
    const orb = '<span class="gd-o ' + (pick.kind === "run" ? "run" : pick.kind === "bad" ? "bad" : "") + '" aria-hidden="true">' + (pick.kind === "ok" ? "✓" : pick.kind === "bad" ? "!" : "") + "</span>";
    const text = pick.kind === "run" ? (pick.n > 1 ? "در حال ساخت " + faNum(pick.n) + " آزمون…" : "در حال ساخت آزمون…") : pick.kind === "ok" ? "آزمونت آماده شد" : "ساخت آزمون انجام نشد";
    const link = pick.kind === "ok" && j.quiz ? '<a href="/q/' + encodeURIComponent(j.quiz) + '" data-q>مشاهده‌ی آزمون</a>' : pick.kind === "bad" ? '<a href="/create/ai" data-r>تلاش دوباره</a>' : "";   /* صفحه‌ی /gen دیگر از اینجا باز نمی‌شود */
    el.innerHTML = orb + '<span class="gd-t">' + esc(text) + "</span>" + link + (pick.kind === "run" ? "" : '<button type="button" data-x aria-label="بستن">×</button>');
  }
  window.addEventListener("pz:nav", () => setTimeout(() => { genDockPaint(); genSchedule(); }, 0));
  window.addEventListener("authchange", () => { GEN.hide.clear(); GEN.marked.clear(); GEN.jobs = []; GEN.fails = 0; genDockPaint(); genSync(); });
  window.addEventListener("online", () => { GEN.fails = 0; if (tokenOf()) genSync(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && tokenOf()) genSync(); });

  /* ---- گوی «در حال فکر» (بوم دوبعدی، بدون هیچ کتابخانه‌ای) ---- */
  const GEN_PAL = {
    ok: { base: ["#1f8f66", "#0a3b2b"], glow: "42,154,115", blobs: [[.9, 0, "#2fb585", .34], [-.7, 2.1, "#14a37a", .36], [1.3, 4.0, "#e0b866", .3], [-1.1, 5.2, "#5fcfa8", .26], [.6, 3.1, "#0f7a58", .42]] },
    bad: { base: ["#c98a2b", "#4f3008"], glow: "201,138,43", blobs: [[.9, 0, "#e0a24a", .34], [-.7, 2.1, "#c98a2b", .36], [1.3, 4.0, "#f0cf8a", .3], [-1.1, 5.2, "#e8b66a", .26], [.6, 3.1, "#a8701d", .42]] },
  };
  function GenOrb(cv) {
    const W = 280, H = 260, CX = 140, CY = 130, OR = 56, S = 1.5, TAU = Math.PI * 2;   /* S: بزرگ‌نمایی گوی نسبت به طرح اولیه */
    const clamp = (x) => Math.max(0, Math.min(1, x));
    const sm = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
    const ctx = cv.getContext("2d");
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    cv.width = Math.round(W * dpr * S);
    cv.height = Math.round(H * dpr * S);
    let mode = "busy", t = 0, t0 = 0, last = 0, raf = 0, dead = false, pal = GEN_PAL.ok;
    const still = reduceMotion();
    function orb(c, tt, calm, scale) {
      c.save(); c.translate(CX, CY); c.scale(scale, scale);
      let g = c.createRadialGradient(0, 0, OR * .7, 0, 0, OR * 2);
      g.addColorStop(0, "rgba(" + pal.glow + ",.30)"); g.addColorStop(1, "rgba(" + pal.glow + ",0)");
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, OR * 2, 0, TAU); c.fill();
      c.save(); c.beginPath(); c.arc(0, 0, OR, 0, TAU); c.clip();
      g = c.createRadialGradient(-OR * .3, -OR * .4, 4, 0, 0, OR * 1.05);
      g.addColorStop(0, pal.base[0]); g.addColorStop(1, pal.base[1]);
      c.fillStyle = g; c.fillRect(-OR, -OR, OR * 2, OR * 2);
      c.globalCompositeOperation = "lighter";
      pal.blobs.forEach((b) => {
        const w = b[0], ph = b[1], col = b[2], al = b[3];
        const sp = 1 - .8 * calm, ang = tt * w * .9 * sp + ph, d = OR * (.42 + .12 * Math.sin(tt * .8 * w + ph));
        const x = Math.cos(ang) * d, y = Math.sin(ang) * d, rr = OR * (.85 + .15 * Math.sin(tt * 1.1 + ph));
        const bg = c.createRadialGradient(x, y, 0, x, y, rr);
        bg.addColorStop(0, col + "ff"); bg.addColorStop(1, col + "00");
        c.globalAlpha = al * (1 - .5 * calm); c.fillStyle = bg; c.beginPath(); c.arc(x, y, rr, 0, TAU); c.fill();
      });
      c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
      c.restore();
      c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 1.2; c.beginPath(); c.arc(0, 0, OR - .6, 0, TAU); c.stroke();
      c.restore();
    }
    function drawBusy(tt) {
      ctx.setTransform(dpr * S, 0, 0, dpr * S, 0, 0); ctx.clearRect(0, 0, W, H);
      orb(ctx, tt, 0, 1 + .035 * Math.sin(tt * 2.2));
    }
    function drawEnd(tt, bad) {
      ctx.setTransform(dpr * S, 0, 0, dpr * S, 0, 0); ctx.clearRect(0, 0, W, H);
      const k = sm(tt / .7), pop = 1 + .1 * Math.sin(clamp(tt / .7) * Math.PI);
      orb(ctx, 10.5 + tt * .3, k, pop);
      const bp = clamp(tt / 1);
      if (bp < 1) { ctx.strokeStyle = "rgba(" + pal.glow + "," + (.55 * (1 - bp)) + ")"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(CX, CY, OR + bp * 70, 0, TAU); ctx.stroke(); }
      const tp = sm((tt - .4) / .5);
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 6;
      ctx.beginPath();
      if (!bad) {
        const A = [CX - 19, CY + 1], B = [CX - 6, CY + 14], C = [CX + 21, CY - 14];
        const l1 = Math.hypot(B[0] - A[0], B[1] - A[1]), l2 = Math.hypot(C[0] - B[0], C[1] - B[1]), d = tp * (l1 + l2);
        ctx.moveTo(A[0], A[1]);
        if (d <= l1) ctx.lineTo(A[0] + (B[0] - A[0]) * d / l1, A[1] + (B[1] - A[1]) * d / l1);
        else { ctx.lineTo(B[0], B[1]); const e = (d - l1) / l2; ctx.lineTo(B[0] + (C[0] - B[0]) * e, B[1] + (C[1] - B[1]) * e); }
        ctx.stroke();
      } else {
        const y1 = CY - 20, y2 = CY + 3;
        ctx.moveTo(CX, y1); ctx.lineTo(CX, y1 + (y2 - y1) * tp); ctx.stroke();
        ctx.beginPath(); ctx.fillStyle = "#fff"; ctx.globalAlpha = clamp((tt - .7) / .3); ctx.arc(CX, CY + 15, 3.6, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      }
      ctx.shadowBlur = 0;
    }
    function frame(now) {
      raf = 0;
      if (dead) return;
      const dt = last ? Math.min(.1, (now - last) / 1000) : 0;
      last = now;
      t += dt;
      if (mode === "busy") { drawBusy(t); raf = requestAnimationFrame(frame); return; }
      const tt = t - t0;
      drawEnd(tt, mode === "bad");
      if (tt < 2.4) raf = requestAnimationFrame(frame);
    }
    function kick() { if (!raf && !dead && !still) { last = 0; raf = requestAnimationFrame(frame); } }
    drawBusy(0);
    kick();
    return {
      finish(ok) {
        if (mode !== "busy") return;
        mode = ok ? "ok" : "bad"; pal = ok ? GEN_PAL.ok : GEN_PAL.bad; t0 = t;
        if (still) drawEnd(3, !ok); else kick();
      },
      destroy() { dead = true; if (raf) cancelAnimationFrame(raf); raf = 0; },
    };
  }

  /* ---- صفحه‌ی «در حال ساخت آزمون» ---- */
  function viewGen(id, token, onRetry) {
    genCss();
    setTitle("در حال ساخت آزمون…");
    app.innerHTML =
      '<section class="gv"><div class="gv-stage"><canvas class="gv-cv" aria-hidden="true"></canvas></div><div class="gv-body" id="gvBody" role="status" aria-live="polite"></div></section>';
    const body = document.getElementById("gvBody");
    const orb = GenOrb(app.querySelector(".gv-cv"));
    /* گوی دقیقاً وسط صفحه (بالا/پایین و چپ/راست) می‌نشیند و متن زیر آن است؛ فاصله‌ها از روی اندازه‌ی واقعی صفحه حساب می‌شود */
    const gvBox = app.querySelector(".gv");
    const fit = () => {
      let top = 0, n = gvBox;
      while (n) { top += n.offsetTop || 0; n = n.offsetParent; }
      const vh = window.innerHeight || document.documentElement.clientHeight;
      gvBox.style.setProperty("--gv-h", String(Math.max(340, Math.round(vh - top))));
      gvBox.style.setProperty("--gv-c", String(Math.round(vh / 2 - top)));
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    const fitT = setTimeout(fit, 400);
    let gone = false, timer = 0, job = null, shown = "", fails = 0;
    const known = GEN.jobs.filter((x) => x.id === id)[0];
    if (known) job = known;

    const short = (s, n) => { s = String(s || "").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
    function paint() {
      const st = !job ? "load" : genActive(job) ? "busy" : job.status === "done" ? "done" : "fail";
      if (st === shown) return;
      shown = st;
      if (st === "load" || st === "busy") {
        body.innerHTML = '<span class="gv-sr">در حال ساخت آزمون</span>' +
          '<div class="gv-msg" aria-hidden="true"><span>موضوع را تحلیل می‌کنم</span><span>سؤال‌ها را طراحی می‌کنم</span><span>گزینه‌ها را می‌سنجم</span></div>';
        return;
      }
      setTitle(st === "done" ? "آزمونت آماده شد" : "ساخت آزمون انجام نشد");
      orb.finish(st === "done");
      if (st === "done") {
        const n = job.got || job.count || 0;
        body.innerHTML = '<h1 class="gv-h gv-fade">آزمونت آماده شد</h1>' +
          '<p class="gv-sub gv-fade f2">' + faNum(n) + " سؤال · " + esc(short(job.title || job.topic, 40)) + "</p>" +
          '<a class="btn gv-btn gv-fade f3" id="gvOpen" href="/q/' + encodeURIComponent(job.quiz) + '">مشاهده‌ی آزمون</a>' +
          '<a class="btn ghost gv-btn gv-fade f3" id="gvInfo" href="/m/' + encodeURIComponent(job.quiz) + '?new=1">اطلاعات آزمون</a>';
        document.getElementById("gvInfo").addEventListener("click", () => { tkLast = { used: job.spent || 0, bal: tk.bal }; });
        genMarkSeen(job);
      } else {
        body.innerHTML = '<h1 class="gv-h gv-fade">ساخت آزمون انجام نشد</h1>' +
          '<p class="gv-sub gv-fade f2">' + esc(job.err || "مشکلی پیش آمد.") + "<br>پولک شما کامل برگشت داده شد.</p>" +
          '<button class="btn gv-btn gv-fade f3" type="button" id="gvRetry">تلاش دوباره</button>' +
          '<a class="gv-more gv-fade f3" href="/create">بازگشت</a>';
        document.getElementById("gvRetry").addEventListener("click", () => {
          GEN.prefill = { topic: job.topic || "", count: job.count, mode: job.mode, level: job.level };
          if (onRetry) onRetry(); else go("/create/ai");
        });
        genMarkSeen(job);
      }
    }
    function missing() {
      shown = "none";
      orb.finish(false);
      setTitle("ساخت آزمون");
      body.innerHTML = '<h1 class="gv-h gv-fade">این ساخت پیدا نشد</h1><a class="btn gv-btn gv-fade f3" href="/create/ai">ساخت آزمون جدید</a>';
    }
    async function tick() {
      timer = 0;
      let r = null;
      try { r = await rpc("gen_status", { p_token: tokenOf(), p_job: id }); fails = 0; } catch (e) { fails++; }
      if (gone || token !== routeToken) return;
      if (r && r.ok) {
        if (typeof r.tokens === "number") tkSet(r.tokens);
        job = (r.jobs && r.jobs[0]) || null;
        if (!job) return missing();
        await attGenFlush([job]);
        if (gone || token !== routeToken) return;
        genMerge(job);
        paint();
        if (!genActive(job)) return;
      } else if (r && r.error === "no_session") { auth.clear(); return; }
      timer = setTimeout(tick, fails ? Math.min(15000, 3000 + fails * 2000) : 2500);
    }
    paint();
    tick();
    return function cleanup() {
      gone = true;
      clearTimeout(timer);
      clearTimeout(fitT);
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      orb.destroy();
      setTimeout(genDockPaint, 0);
    };
  }

  /* گوی «در حال تصحیح»: همان گوی ساخت آزمون؛ وقتی تصحیح تمام شد، نتیجه‌ی شرکت‌کننده نشان داده می‌شود */
  async function gradesSeen() {
    try {
      const list = await rpc("essay_notices", { p_token: tokenOf() });
      const cur = auth.get() || {};
      const key = "seenGrade_" + (cur.phone || cur.email);
      if (!gr.seen) gr.seen = new Set(store.get(key, []));
      (Array.isArray(list) ? list : []).forEach((x) => { if (x && x.sid) gr.seen.add(x.sid + "|" + x.graded_at); });
      store.set(key, Array.from(gr.seen).slice(-100));
    } catch (e) { /* بی‌اهمیت */ }
  }
  function viewGrading(quiz, id, token, note) {
    genCss();
    setTitle("در حال تصحیح…");
    window.scrollTo(0, 0);
    app.innerHTML =
      '<section class="gv"><div class="gv-stage"><canvas class="gv-cv" aria-hidden="true"></canvas></div><div class="gv-body" id="gvBody" role="status" aria-live="polite"></div></section>';
    const body = document.getElementById("gvBody");
    body.innerHTML = '<span class="gv-sr">در حال تصحیح پاسخ‌ها</span>' +
      '<div class="gv-msg" aria-hidden="true"><span>پاسخ‌ها را می‌خوانم</span><span>هر پاسخ را با سؤالش می‌سنجم</span><span>نمره‌ها را ثبت می‌کنم</span></div>';
    const orb = GenOrb(app.querySelector(".gv-cv"));
    const gvBox = app.querySelector(".gv");
    const fit = () => {
      let top = 0, n = gvBox;
      while (n) { top += n.offsetTop || 0; n = n.offsetParent; }
      const vh = window.innerHeight || document.documentElement.clientHeight;
      gvBox.style.setProperty("--gv-h", String(Math.max(340, Math.round(vh - top))));
      gvBox.style.setProperty("--gv-c", String(Math.round(vh / 2 - top)));
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    const fitT = setTimeout(fit, 400);
    let gone = false, timer = 0, fin = 0, fails = 0;
    const t0 = Date.now();
    function leave() {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      clearTimeout(fitT);
      clearTimeout(fin);
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      orb.destroy();
    }
    const sent = () => { leave(); cleanup = null; showEssaySent(quiz, token, note, id); };
    async function tick() {
      timer = 0;
      let r = null;
      try { r = await rpc("essay_ai_state", { p_id: id, p_token: tokenOf() }); fails = 0; } catch (e) { fails++; }
      if (gone || token !== routeToken) return;
      const st = r && r.status;
      if (r && st === "done") {
        orb.finish(true);
        setTitle("تصحیح شد");
        body.innerHTML = '<h1 class="gv-h gv-fade">تصحیح شد</h1>';
        await gradesSeen();
        fin = setTimeout(() => { if (gone || token !== routeToken) return; leave(); cleanup = null; viewTake(id, token); }, 1100);
        return;
      }
      if (r && st === "failed") { ESAUTO[id] = false; return sent(); }
      if ((r && !st) || fails >= 5 || Date.now() - t0 > 150000) return sent();
      timer = setTimeout(tick, fails ? 3000 : 2000);
    }
    timer = setTimeout(tick, 1500);
    return leave;
  }

  function viewAI() {
    setTitle("ساخت آزمون با هوش مصنوعی");
    fzCss();
    attCss();
    setTimeout(fillGroupChip, 0);
    tkSync(true);
    const pf = GEN.prefill;
    GEN.prefill = null;
    const st = { types: new Set(["mcq"]), level: "medium", count: 10, auto: true };
    if (pf) {
      if (AI_MODE_TYPES[pf.mode]) st.types = new Set(AI_MODE_TYPES[pf.mode]);
      if (pf.level === "easy" || pf.level === "medium" || pf.level === "hard") st.level = pf.level;
      if (pf.count >= 1 && pf.count <= 30) st.count = Math.floor(pf.count);
    }
    const pick = exPick({ files: false, total: () => st.count, onChange: () => { if (!gone) paintCost(); } });
    let busy = false;
    let gone = false;
    let genStop = null;
    let idem = null;        /* کلید یکتای همین درخواست: اگر پاسخ سرور گم شد و دوباره دکمه را زد، ساخت دوباره و پولک دوباره‌ای در کار نیست */

    const seg = (name, items) =>
      '<div class="seg" role="group" data-seg="' + name + '">' +
      items.map((i) => '<button type="button" data-v="' + i[0] + '" aria-pressed="' + String(st[name] === i[0]) + '">' + i[1] + "</button>").join("") + "</div>";

    app.innerHTML =
      '<a class="back" href="' + withG("/create") + '">' + ICONS.back + " بازگشت به انتخاب مدل</a>" +
      "<h1>ساخت آزمون با هوش مصنوعی</h1>" + (createGroup ? '<div id="grpChipBox">' + groupChip(groupName(createGroup)) + "</div>" : "") +
      (typeof fzSwitch === "function" ? fzSwitch("ai") : "") +
      '<p class="muted">موضوع را بنویسید و تنظیمات را انتخاب کنید. آزمون ساخته می‌شود و مثل بقیه‌ی آزمون‌ها لینک شرکت و لینک نتایج را می‌گیرید.</p>' +
      '<div class="card ai-form">' +
      '<div class="tk-strip">' + COIN + '<span class="tk-strip-t">موجودی شما: <b data-tk>' + tkTxt() + '</b> پولک</span><a class="tk-strip-a" href="/tokens">خرید پولک</a></div>' +
      '<label for="topic">موضوع آزمون</label><input id="topic" type="text" maxlength="300" placeholder="مثلاً: تاریخ ایران در دوره‌ی صفوی" autocomplete="off">' +
      pick.html() +
      '<label id="mtL">نوع سؤال‌ها</label>' +
      '<div class="mt-grid" id="mtGrid" role="group" aria-labelledby="mtL">' +
      AI_TYPES.map((t) => '<button type="button" class="mt-chip" data-v="' + t[0] + '" aria-pressed="' + String(st.types.has(t[0])) + '"><span class="mt-ck" aria-hidden="true">' + ICONS.tick + '</span><span class="mt-ic" aria-hidden="true">' + ICONS[t[3]] + '</span><span class="mt-t">' + t[1] + '</span><span class="mt-s">' + t[2] + "</span></button>").join("") + "</div>" +
      '<button type="button" class="esAuto" id="esAuto" role="switch" aria-checked="' + String(st.auto) + '"' + (st.types.has("essay") ? "" : " hidden") + '><span class="esAuto-t">تصحیح خودکار پاسخ‌های تشریحی</span><span class="sw" aria-hidden="true"></span></button>' +
      '<p class="mt-hint" id="mtHint" role="status" aria-live="polite"></p>' +
      '<div class="card es-note" id="esAiNote" role="note"' + (st.types.has("essay") && !st.auto ? "" : " hidden") + '><b>تشریحی‌ها خودکار تصحیح نمی‌شوند.</b> خودتان با ✓ و ✗ تصحیح می‌کنید و شرکت‌کننده با اعلان باخبر می‌شود.<span id="esAiMore"></span></div>' +
      '<label>درجه‌ی سختی</label>' + seg("level", [["easy", "آسان"], ["medium", "متوسط"], ["hard", "سخت"]]) +
      '<label for="count">تعداد سؤال</label><div class="stepper"><button type="button" id="cm" aria-label="کمتر">−</button><input id="count" type="text" inputmode="numeric" value="' + faNum(st.count) + '" aria-label="تعداد سؤال"><button type="button" id="cp" aria-label="بیشتر">+</button><span class="hint">از ۱ تا ۳۰</span></div>' +
      durHtml(["none", "auto", "set"], "none", 15) +
      attHtml(null, true) +
      '<p class="tk-cost" id="tkCost" aria-live="polite"></p>' +
      "</div>" +
      '<div id="msg"></div>' +
      '<div class="actions"><a class="btn ghost" href="' + withG("/create") + '">' + ICONS.back + ' بازگشت</a><button class="btn" id="go" type="button">' + ICONS.spark + ' <span id="goT">ساخت آزمون و دریافت لینک</span><span class="go-cost" id="goCost"></span></button></div>';

    const $ = (id) => document.getElementById(id);
    const msg = $("msg");
    pick.bind(app);
    if (pf && pf.topic) $("topic").value = String(pf.topic).slice(0, 300);
    const fail = (t, extraHtml) => { msg.innerHTML = '<div class="err" role="alert">' + esc(t) + (extraHtml || "") + "</div>"; };
    const buyLink = ' <a class="err-a" href="/tokens">خرید پولک</a>';

    const durCtl = durBind(app, "none", 15, null);
    const attCtl = attBind(app, null, null);
    app.querySelectorAll(".seg[data-seg]").forEach((g) => {
      g.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b || busy) return;
        st[g.dataset.seg] = b.dataset.v;
        g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      });
    });
    /* سه نوع سؤال: هر کدام جدا روشن/خاموش می‌شود؛ دست‌کم یکی باید روشن بماند */
    const mtSync = (warn) => {
      const grid = document.getElementById("mtGrid");
      if (!grid) return;
      grid.querySelectorAll(".mt-chip").forEach((b) => b.setAttribute("aria-pressed", String(st.types.has(b.dataset.v))));
      const names = AI_TYPES.filter((t) => st.types.has(t[0])).map((t) => t[1]);
      const hint = document.getElementById("mtHint");
      hint.classList.toggle("bad", !!warn);
      hint.textContent = warn ? "دست‌کم یک نوع سؤال باید انتخاب شود." : names.length > 1 ? "آزمون ترکیبی: " + names.join(" + ") : "برای ساخت آزمون ترکیبی، چند نوع را با هم انتخاب کنید.";
      const sw = document.getElementById("esAuto");
      if (sw) { sw.hidden = !st.types.has("essay"); sw.setAttribute("aria-checked", String(st.auto)); }
      const note = document.getElementById("esAiNote");
      if (note) {
        note.hidden = !st.types.has("essay") || st.auto;
        const more = document.getElementById("esAiMore");
        if (more) more.textContent = st.types.size > 1 ? " بقیه‌ی سؤال‌ها همان لحظه تصحیح می‌شود." : "";
      }
    };
    $("mtGrid").addEventListener("click", (e) => {
      const b = e.target.closest(".mt-chip");
      if (!b || busy) return;
      const v = b.dataset.v;
      if (st.types.has(v)) {
        if (st.types.size === 1) {
          b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake");
          mtSync(true);
          return;
        }
        st.types.delete(v);
      } else st.types.add(v);
      mtSync(false);
      paintCost();
    });
    $("esAuto").addEventListener("click", () => { if (busy) return; st.auto = !st.auto; mtSync(false); paintCost(); });
    mtSync(false);

    /* هزینه‌ی همین آزمون به پولک: همیشه روی صفحه و روی دکمه دیده می‌شود */
    const cost = $("tkCost"), goCost = $("goCost");
    const essayK = () => (st.auto && st.types.has("essay") ? st.types.size : 0);
    const paintCost = () => {
      const c = st.count, p = pick.price(), k = essayK(), t = genCost(c, p, k), b = tk.bal;
      const low = b != null && b < t;
      cost.className = "tk-cost" + (low ? " low" : "");
      cost.innerHTML = low
        ? "برای " + faNum(c) + " سؤال با «" + "<bdi>" + esc(pick.name()) + "</bdi>" + "»، " + faNum(t) + " پولک لازم است و موجودی شما " + faNum(b) + " پولک است. تعداد سؤال را کمتر کنید، مدل ارزان‌تر بردارید یا " + '<a href="/tokens">پولک بخرید</a>.'
        : (k ? "" : "هر سؤال با «" + "<bdi>" + esc(pick.name()) + "</bdi>" + "» " + faNum(p) + " پولک است؛ ") + "این آزمون <b>" + faNum(t) + " پولک</b> مصرف می‌کند.";
      goCost.textContent = " · " + faNum(t) + " پولک";
    };
    const setCount = (n) => { st.count = Math.min(30, Math.max(1, n)); $("count").value = faNum(st.count); paintCost(); };
    const parseCount = () => {
      const t = $("count").value.replace(/[۰-۹]/g, (d) => String(FA.indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
      return t ? parseInt(t, 10) : st.count;
    };
    $("cm").addEventListener("click", () => { if (!busy) setCount(parseCount() - 1); });
    $("cp").addEventListener("click", () => { if (!busy) setCount(parseCount() + 1); });
    $("count").addEventListener("blur", () => setCount(parseCount()));
    const onTk = () => paintCost();
    window.addEventListener("tkchange", onTk);
    paintCost();

    const goBtn = $("go");
    const lockUi = (on) => {
      busy = on;
      goBtn.disabled = on;
      goBtn.classList.toggle("loading", on);
    };

    /* دکمه: پولک همین‌جا کم می‌شود و ساخت روی سرور شروع می‌شود؛ بعد صفحه‌ی «در حال ساخت» باز می‌شود و هیچ چیز قفل نمی‌شود */
    goBtn.addEventListener("click", async () => {
      if (busy) return;
      msg.innerHTML = "";
      setCount(parseCount());
      const t = $("topic").value.trim();
      if (!t) { $("topic").classList.add("bad"); $("topic").focus(); return fail("موضوع آزمون را بنویسید."); }
      const need = genCost(st.count, pick.price(), essayK());
      if (tk.bal != null && tk.bal < need) return fail("پولک شما کافی نیست؛ موجودی شما " + faNum(tk.bal) + " پولک است و این آزمون " + faNum(need) + " پولک می‌خواهد. تعداد سؤال را کمتر کنید، مدل ارزان‌تر بردارید یا پولک بخرید.", buyLink);
      const wantDur = durCtl.mode();
      const params = { mode: aiModeOf(st.types), level: st.level, count: st.count, topic: t, ai: pick.id(), dur_mode: wantDur, dur_min: wantDur === "set" ? okDur(durCtl.min()) : null, group: createGroup || null };
      if (essayK()) params.essay_auto = true;
      const sig = JSON.stringify(params);
      if (!idem || idem.sig !== sig) idem = { sig: sig, key: genKey() };
      lockUi(true);
      let r = null, err = null;
      try { r = await rpc("gen_start", { p_token: tokenOf(), p_params: params, p_idem: idem.key }); } catch (e) { err = e; }
      if (r && r.ok) {
        idem = null;
        if (typeof r.tokens === "number") tkSet(r.tokens);
        if (attCtl.value() && r.id) attPend.set("g:" + r.id, attCtl.value());
        genAdopt(r.id, t, st.count);
        if (gone) { genSync(); return; }
        /* گوی «در حال ساخت» همین‌جا و با همان آدرس نشان داده می‌شود (آدرس جدید باز نمی‌شود)؛ ساخت روی سرور ثبت شده و اعلان پایین هم می‌آید */
        lockUi(false);
        gone = true;
        window.removeEventListener("tkchange", onTk);
        window.scrollTo(0, 0);
        genStop = viewGen(String(r.id).toLowerCase(), routeToken, () => route());
        genDockPaint();
        return;
      }
      if (gone) return;
      lockUi(false);
      if (err) return fail(err.message || "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.");
      idem = null;
      const e = r && r.error;
      if (e === "insufficient") {
        if (typeof r.tokens === "number") tkSet(r.tokens);
        return fail("پولک شما کافی نیست؛ موجودی شما " + faNum(r.tokens || 0) + " پولک است و این آزمون " + faNum(r.need || need) + " پولک می‌خواهد. تعداد سؤال را کمتر کنید یا پولک بخرید.", buyLink);
      }
      if (e === "no_session") { auth.clear(); return fail("نشست شما تمام شده؛ دوباره وارد شوید."); }
      if (e === "busy") return fail("همین حالا دو آزمون در حال ساخت دارید؛ بعد از آماده‌شدن یکی از آن‌ها می‌توانید آزمون جدید بسازید.");
      if (e === "model") return fail("این مدل هوش مصنوعی فعلاً در دسترس نیست؛ مدل دیگری را انتخاب کنید.");
      if (e === "group") return fail("گروه پیدا نشد یا شما مالک یا مدیر آن نیستید.");
      if (e === "topic") { $("topic").classList.add("bad"); $("topic").focus(); return fail("موضوع آزمون را بنویسید."); }
      fail("ساخت آزمون شروع نشد؛ دوباره تلاش کنید.");
    });

    return function cleanup() {
      gone = true;
      busy = false;
      if (genStop) { try { genStop(); } catch (e) { /* ignore */ } genStop = null; }
      pick.destroy();
      window.removeEventListener("tkchange", onTk);
    };
  }

  /* ---------- ساخت آزمون از روی فایل ---------- */
  /* متن فایل‌ها داخل مرورگر استخراج می‌شود و برای ساخت به دیتابیس می‌رود؛ ساخت روی سرور انجام می‌شود (fj_* و سرویس pazmoonak-files). */
  const FZ = {
    maxFiles: 15,
    maxBytes: 100 * 1024 * 1024,
    maxChars: 3000000,      /* سقف کل متن همه‌ی فایل‌ها */
    maxExams: 15,
    maxQ: 50,               /* سؤال در هر آزمون */
    perCall: 25,            /* سؤال در هر درخواست به سرور */
    chunk: 24000,           /* اندازه‌ی هر تکه‌ی ارسالی به سرور */
    cap: 48000,             /* سقف کاراکتر متن در هر درخواست */
    minChars: 300,          /* کمترین متن برای ساختن آزمون */
    secPerCall: 35,         /* فقط برای تخمین زمان */
  };
  const FZ_EXT = { pdf: "PDF", docx: "DOCX", txt: "TXT", md: "TXT", text: "TXT" };
  const fzExt = (n) => { const m = /\.([a-z0-9]+)$/i.exec(String(n || "")); return m ? m[1].toLowerCase() : ""; };
  const fzBase = (n) => String(n || "").replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ").trim();
  const fzSleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fzSize = (b) => (b < 1048576 ? faNum(Math.max(1, Math.round(b / 1024))) + " کیلوبایت" : faNum((b / 1048576).toFixed(1)).replace(".", "٫") + " مگابایت");

  /* ---- هزینه‌ی پردازش فایل: هر ۲ مگابایتِ کامل = ۱ پولک (برای هر فایل جدا؛ اعشار حساب نمی‌شود: ۵۷٫۹۹ مگابایت = ۲۸ پولک) ---- */
  const FZ_MB2 = 2 * 1048576;
  const fzFee = (f) => Math.floor(((f && f.file && f.file.size) || 0) / FZ_MB2);
  const fzFeeSum = (list) => list.reduce((sum, f) => sum + fzFee(f), 0);
  /* پنجره‌ی تأیید قیمت، پیش از ارسال فایل‌ها و شروع ساخت */
  function fzConfirm(o) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const ov = document.createElement("div");
      ov.className = "modal confirm";
      const row = (a, b, strong, wrap) => '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:7px 0' + (strong ? ";font-weight:800;font-size:1.05em" : "") + '"><span style="min-width:0;flex:1;' + (wrap ? "overflow-wrap:anywhere" : "overflow:hidden;text-overflow:ellipsis;white-space:nowrap") + '">' + a + '</span><span style="white-space:nowrap">' + b + "</span></div>";
      const head = (t) => '<div style="font-weight:800;margin:14px 0 2px">' + t + "</div>";
      const left = o.bal == null ? null : o.bal - o.total;
      ov.innerHTML =
        '<div class="modal-box confirm-box" role="dialog" aria-modal="true" aria-labelledby="fcT" style="text-align:right;max-width:460px;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box">' +
        '<h2 id="fcT">تأیید هزینه‌ی ساخت</h2>' +
        '<p style="margin:0 0 4px;opacity:.8">هزینه‌ی این ساخت را ببینید؛ بعد از تأیید شما، ساخت شروع می‌شود.</p>' +
        (o.part ? head("سؤال‌ها فقط از این بخش") + '<div style="margin:6px 0 4px;line-height:1.9;overflow-wrap:anywhere">' + o.part.map((x) => "<div><b>" + esc(x.t) + "</b>" + (x.s ? '<br><small style="opacity:.75">شروع: «<bdi>' + esc(x.s) + "</bdi>»</small>" : "") + "</div>").join("") + "</div>" : "") +
        head("۱) پردازش فایل‌ها") +
        '<div style="font-size:.85em;opacity:.7;margin-bottom:4px">هر ۲ مگابایت = ۱ پولک (بخش اعشاری حساب نمی‌شود)</div>' +
        o.files.map((f) => row("<bdi>" + esc(f.name) + '</bdi> <small style="opacity:.7">(' + fzSize(f.size) + ")</small>", f.fee ? faNum(f.fee) + " پولک" : "رایگان")).join("") +
        row("جمع پردازش فایل‌ها", faNum(o.fee) + " پولک", true) +
        head("۲) ساخت سؤال‌ها") +
        row((o.exams > 1 ? faNum(o.exams) + " آزمون × " : "") + faNum(o.count) + " سؤال × " + faNum(o.unit) + " پولک (<bdi>" + esc(o.model) + "</bdi>)", faNum(o.qcost) + " پولک", false, true) +
        '<div style="border-top:1px solid var(--line,rgba(128,128,128,.35));margin:12px 0 4px"></div>' +
        row("جمع کل", faNum(o.total) + " پولک", true) +
        (o.bal != null ? row("موجودی شما", faNum(o.bal) + " پولک") + row("موجودی بعد از ساخت", faNum(Math.max(0, left)) + " پولک") : "") +
        '<p style="font-size:.82em;opacity:.7;margin:10px 0 0">اگر ساخت یک آزمون انجام نشود، پولک سؤال‌های همان آزمون برمی‌گردد. هزینه‌ی پردازش فایل‌ها فقط وقتی برمی‌گردد که هیچ آزمونی ساخته نشود.</p>' +
        '<div class="actions" style="margin-top:16px"><button class="btn ghost" type="button" id="fcNo">برگشت</button><button class="btn" type="button" id="fcYes">تأیید و ساخت</button></div></div>';
      document.body.appendChild(ov);
      const prevOv = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("pz:nav", onNav);
        document.body.style.overflow = prevOv;
        ov.remove();
        if (prev && prev.isConnected && v !== "nav") { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
        resolve(v === true);
      };
      const onNav = () => finish("nav");
      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
        else if (e.key === "Tab") {
          const b = [ov.querySelector("#fcNo"), ov.querySelector("#fcYes")];
          const i = b.indexOf(document.activeElement);
          e.preventDefault();
          b[(i + (e.shiftKey ? -1 : 1) + 2) % 2].focus();
        }
      };
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("pz:nav", onNav);
      ov.addEventListener("click", (e) => { if (e.target === ov) finish(false); });
      ov.querySelector("#fcNo").addEventListener("click", () => finish(false));
      ov.querySelector("#fcYes").addEventListener("click", () => finish(true));
      ov.querySelector("#fcNo").focus();
    });
  }

  /* ---- استایل (فقط یک بار به صفحه اضافه می‌شود) ---- */
  /* ---------- انتخاب مدل هوش مصنوعی در ساخت آزمون ----------
     قیمت‌ها و فهرست مدل‌های قابل‌استفاده را سرور (تابع ex_models) می‌دهد؛ تا وقتی سرور آماده نیست فقط DeepSeek انتخاب‌پذیر است.
     قیمت واقعی را همیشه سرور حساب می‌کند؛ این‌جا فقط برای نمایش است. */
  const EX_MODELS = [
    { id: "ds", name: "DeepSeek 4.1 Flash", by: "DeepSeek", price: 1, pf: 2, tag: "سریع و اقتصادی · پیش‌فرض" },
    { id: "luna", name: "GPT-6 Luna", by: "OpenAI", price: 1, pf: 2, tag: "سبک و سریع" },
    { id: "terra", name: "GPT-6.1 Terra", by: "OpenAI", price: 2, pf: 4, tag: "سریع و کارآمد" },
    { id: "haiku", name: "Haiku 5.5", by: "Anthropic", price: 1, pf: 2, tag: "بسیار سریع" },
    { id: "hyd", name: "Gemini Hydrogen", by: "Google", price: 2, pf: 4, tag: "متعادل" },
    { id: "sonnet", name: "Sonnet 5.5", by: "Anthropic", price: 2, pf: 4, tag: "دقیق و روان" },
    { id: "sol", name: "GPT Sol 6.2", by: "OpenAI", price: 3, pf: 6, tag: "استدلال قوی" },
    { id: "neon", name: "Gemini Neon", by: "Google", price: 4, pf: 8, tag: "" },
    { id: "carbon", name: "Gemini Carbon", by: "Google", price: 3, pf: 6, tag: "دقت بالا" },
    { id: "argon", name: "Gemini Argon", by: "Google", price: 3, pf: 6, tag: "دقت بالا" },
    { id: "opus", name: "Opus 5.5", by: "Anthropic", price: 3, pf: 10, tag: "تحلیل عمیق" },
    { id: "astra", name: "Astra 6.3", by: "OpenAI", price: 8, pf: 15, tag: "جدید · قوی‌ترین مدل OpenAI" },
    { id: "fable", name: "Fable 5.2", by: "Anthropic", price: 6, pf: 15, tag: "برترین مدل Anthropic" },
  ];
  const EX_TIER = { 1: ["اقتصادی", "سریع و کم‌هزینه"], 2: ["متعادل", "کیفیت خوب با قیمت مناسب"], 3: ["پیشرفته", "دقت بالاتر برای موضوع‌های سخت"], 4: ["ویژه", "کیفیت بالاتر برای موضوع‌های دشوار"], 6: ["حرفه‌ای", "برترین مدل‌ها برای بهترین نتیجه"] };
  const EX_TIER_F = { 2: ["اقتصادی", "سریع و کم‌هزینه برای فایل‌های ساده"], 4: ["متعادل", "کیفیت خوب با قیمت مناسب"], 6: ["پیشرفته", "دقت بالاتر برای فایل‌های سنگین و موضوع‌های سخت"], 10: ["حرفه‌ای", "تحلیل عمیق فایل و تصویرها"], 15: ["ویژه", "برترین مدل‌ها برای بهترین نتیجه"] };
  /* مدل‌هایی که پشت سرویس‌های خارجی‌اند فعلاً بسته‌اند (فقط DeepSeek کار می‌کند). برای باز کردن دوباره، این متن را خالی کنید */
  const EX_PAUSED = "به دلیل مشکلات اینترنتی فعلاً بسته است.";
  /* مدل‌های باز (به ترتیب نمایش، بالای فهرست). بقیه تا وقتی EX_PAUSED پر است بسته می‌مانند */
  const EX_OPEN = ["ds", "luna", "terra", "sol", "astra"];
  const EX_BY = { DeepSeek: "deepseek", OpenAI: "openai", Anthropic: "claude", Google: "gemini" };
  const EX_LOGO = {
    claude: "data:image/webp;base64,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",
    gemini: "data:image/webp;base64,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",
    openai: "data:image/webp;base64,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",
    deepseek: "data:image/webp;base64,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",
  };
  const EX_CHEV = '<svg class="xm-ch" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const EX_TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const EX_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const exLoad = (k) => { try { return localStorage.getItem(k || "pz:xm") || ""; } catch (e) { return ""; } };
  const exSave = (id, k) => { try { localStorage.setItem(k || "pz:xm", id); } catch (e) { /* ignore */ } };
  let EX_CAP = null;
  function exCaps() {
    if (!EX_CAP || Date.now() - EX_CAP.at > 300000) {
      EX_CAP = {
        at: Date.now(),
        p: rpc("ex_models", {}).then((d) => {
          const arr = d && Array.isArray(d.models) ? d.models : null;
          if (!arr) return null;
          const m = {};
          arr.forEach((x) => { if (x && x.id) m[String(x.id)] = { price: Math.max(1, Math.floor(Number(x.price) || 0)), pf: Math.max(1, Math.floor(Number(x.pf) || Number(x.price) || 0)), on: x.on !== false }; });
          return { m: m, files: d.files === true };
        }).catch(() => null),
      };
    }
    return EX_CAP.p;
  }
  function exCss() {
    if (document.getElementById("pzXmCss")) return;
    const s = document.createElement("style");
    s.id = "pzXmCss";
    s.textContent =
      ".xm-l{display:block;margin-top:18px}" +
      ".xm{display:flex;align-items:center;gap:12px;width:100%;padding:11px 14px;margin-top:6px;border:1.5px solid var(--line-2);border-radius:18px;background:var(--field);color:var(--text);font:inherit;text-align:start;cursor:pointer;transition:border-color .2s,box-shadow .25s,transform .15s}" +
      ".xm:hover{border-color:var(--accent)}.xm:active{transform:scale(.992)}.xm:disabled{opacity:.6;cursor:default;transform:none}" +
      ".xm:focus-visible,.xm-row:focus-visible,.xm-x:focus-visible{outline:3px solid var(--accent);outline-offset:2px}" +
      ".xm-mk{flex:none;width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:#fff;border:1px solid rgba(0,0,0,.08);box-shadow:0 2px 8px rgba(0,0,0,.10)}.xm-mk img{width:30px;height:30px;object-fit:contain;display:block;-webkit-user-drag:none;user-select:none}" +
      ".xm-t{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}" +
      ".xm-n{font-weight:800;font-size:1rem;line-height:1.55;overflow-wrap:break-word}" +
      "@media (max-width:520px){.xm{gap:10px;padding:10px 12px}.xm-p small{display:none}.xm-p{padding:5px 11px}}" +
      ".xm-s{font-size:.8rem;color:var(--muted);line-height:1.6}" +
      ".xm-p{flex:none;display:inline-flex;align-items:baseline;gap:4px;padding:5px 12px;border-radius:999px;background:var(--chip);color:var(--accent-2);font-weight:800;font-size:.86rem;white-space:nowrap}.xm-p small{font-size:.7rem;font-weight:700;opacity:.8}" +
      ".xm-ch{flex:none;width:18px;height:18px;color:var(--muted)}" +
      "html.xm-open{overflow:hidden}" +
      ".xm-ov{position:fixed;inset:0;z-index:400;display:flex;align-items:flex-end;justify-content:center;background:rgba(5,25,19,.55);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);opacity:0;transition:opacity .22s}" +
      ".xm-ov.on{opacity:1}" +
      ".xm-sh{width:100%;max-width:640px;max-height:min(88dvh,780px);display:flex;flex-direction:column;background:var(--surface-solid);color:var(--text);border:1px solid var(--line);border-radius:26px 26px 0 0;box-shadow:var(--shadow);transform:translateY(32px);transition:transform .32s var(--ease)}" +
      ".xm-ov.on .xm-sh{transform:none}" +
      "@media (min-width:700px){.xm-ov{align-items:center;padding:20px}.xm-sh{border-radius:26px;max-height:min(84vh,800px)}}" +
      ".xm-hd{display:flex;align-items:flex-start;gap:10px;padding:18px 18px 8px}" +
      ".xm-hd h2{margin:0;font-size:1.12rem}.xm-hd p{margin:3px 0 0;color:var(--muted);font-size:.84rem;line-height:1.7}" +
      ".xm-hd>div{flex:1 1 auto;min-width:0}" +
      ".xm-x{flex:none;width:40px;height:40px;border-radius:50%;border:1px solid var(--line);background:var(--field);color:var(--text);display:grid;place-items:center;cursor:pointer;padding:0}.xm-x svg{width:16px;height:16px}" +
      ".xm-bd{overflow:auto;padding:0 14px 8px;overscroll-behavior:contain}" +
      ".xm-tier{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:16px 4px 8px}" +
      ".xm-tp{display:inline-flex;align-items:center;gap:5px;padding:3px 11px;border-radius:999px;background:var(--btn-grad);color:var(--on-accent);font-weight:800;font-size:.8rem}" +
      ".xm-tier b{font-size:.92rem;color:var(--accent-2)}.xm-tier small{color:var(--muted);font-size:.78rem}" +
      ".xm-row{display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px;margin:0 0 8px;border:1.5px solid var(--line);border-radius:16px;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer;transition:border-color .2s,background .2s,transform .15s}" +
      ".xm-row:hover{border-color:var(--line-2);background:var(--chip)}.xm-row:active{transform:scale(.99)}" +
      ".xm-row[aria-checked=true]{border-color:var(--accent);background:var(--chip);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 22%,transparent)}" +
      ".xm-row[aria-disabled=true]{opacity:.55;cursor:not-allowed}.xm-row[aria-disabled=true]:hover{background:transparent;border-color:var(--line)}.xm-row[aria-disabled=true] .xm-mk img{filter:grayscale(1)}" +
      ".xm-row .xm-mk{width:40px;height:40px;border-radius:12px}.xm-row .xm-mk img{width:27px;height:27px}" +
      ".xm-ck{flex:none;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;border:1.5px solid var(--line-2);color:transparent;transition:background .2s,border-color .2s,color .2s}.xm-ck svg{width:13px;height:13px}" +
      ".xm-row[aria-checked=true] .xm-ck{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}" +
      ".xm-soon{flex:none;padding:3px 10px;border-radius:999px;border:1px dashed var(--line-2);color:var(--muted);font-size:.74rem;font-weight:800;white-space:nowrap}" +
      ".xm-ft{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 18px calc(12px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line);font-size:.82rem;color:var(--muted)}" +
      ".xm-ft span{flex:1 1 auto;min-width:0;line-height:1.8}.xm-ft b{color:var(--text)}" +
      ".xm-ft a{flex:none;font-weight:800;text-decoration:none;padding:5px 14px;border-radius:999px;border:1.5px solid var(--line-2);color:var(--accent)}.xm-ft a:hover{border-color:var(--accent)}" +
      "@media (prefers-reduced-motion:reduce){.xm-ov,.xm-sh,.xm,.xm-row{transition:none}}";
    document.head.appendChild(s);
  }
  /* o = { files: بخش «از روی فایل» است؟, total: () => تعداد کل سؤال‌های آزمون(ها), onChange: () => هزینه دوباره نمایش داده شود } */
  function exPick(o) {
    exCss();
    const isF = () => (typeof o.files === "function" ? !!o.files() : !!o.files);
    /* بخش «از روی فایل»: DeepSeek در فهرست نیست و پیش‌فرض GPT-6.1 Terra است (انتخاب این بخش جدا ذخیره می‌شود) */
    const xmKey = () => (isF() ? "pz:xmf" : "pz:xm");
    const hid = (m) => isF() && m.id === "ds";
    const def = () => EX_MODELS.find((m) => m.id === (isF() ? "terra" : "ds")) || EX_MODELS[0];
    let sel = exLoad(xmKey()) || def().id, caps = null, ov = null, opener = null, gone = false, locked = false, box = null, closeT = 0;
    const mdl = (id) => EX_MODELS.find((m) => m.id === id && !hid(m)) || def();
    const priceOf = (m) => (caps && caps.m[m.id] && caps.m[m.id].price) || m.price;
    const paused = (m) => !!EX_PAUSED && EX_OPEN.indexOf(m.id) < 0;
    const avail = (m) => !hid(m) && !m.soon && !paused(m) && (m.id === "ds" || !!(caps && caps.m[m.id] && caps.m[m.id].on && (!isF() || caps.files)));
    const tagOf = (m) => (isF() && m.id === "terra" ? (m.tag ? m.tag + " · " : "") + "پیش‌فرض" : m.tag);
    const cur = () => {
      const m = mdl(sel);
      if (avail(m)) return m;
      if (!isF()) return EX_MODELS[0];
      const d = def();
      if (!caps || avail(d)) return d;
      return EX_OPEN.map((id) => EX_MODELS.find((x) => x.id === id)).filter(Boolean).find(avail) || EX_MODELS.find(avail) || d;
    };
    const mark = (m) => '<span class="xm-mk" aria-hidden="true"><img src="' + EX_LOGO[EX_BY[m.by]] + '" alt="" width="120" height="120" draggable="false"></span>';
    const paintBtn = () => {
      if (!box) return;
      const m = cur();
      box.innerHTML = '<label id="xmL" class="xm-l">مدل هوش مصنوعی</label>' +
        '<button type="button" class="xm" id="xmBtn" aria-haspopup="dialog" aria-labelledby="xmL xmN"' + (locked ? " disabled" : "") + ">" + mark(m) +
        '<span class="xm-t"><span class="xm-n" id="xmN"><bdi>' + esc(m.name) + '</bdi></span><span class="xm-s">' + esc(m.by) + (tagOf(m) ? " · " + esc(tagOf(m)) : "") + "</span></span>" +
        '<span class="xm-p">' + faNum(priceOf(m)) + " پولک <small>برای هر سؤال</small></span>" + EX_CHEV + "</button>";
    };
    const rows = () => {
      const c = cur(), n = Math.max(0, Math.floor(Number(o.total && o.total()) || 0));
      const one = (m, pin) => {
        const ok = avail(m);
        const pz = paused(m);
        const pr = pin && ok ? '<span style="white-space:nowrap">' + faNum(priceOf(m)) + " پولک برای هر سؤال</span>" : "";
        const money = [pr, ok && n ? '<span style="white-space:nowrap">آزمون شما: ' + faNum(n * priceOf(m)) + " پولک</span>" : ""].filter(Boolean).join("");
        const sub = m.soon ? "" : pz ? esc(EX_PAUSED) : tagOf(m) ? esc(tagOf(m)) : "";
        return '<button type="button" class="xm-row" role="radio" data-id="' + m.id + '" aria-checked="' + String(m.id === c.id) + '"' + (ok ? "" : ' aria-disabled="true"') + ' tabindex="' + (m.id === c.id ? "0" : "-1") + '">' + mark(m) +
          '<span class="xm-t"><span class="xm-n"><bdi>' + esc(m.name) + '</bdi></span><span class="xm-s">' + esc(m.by) + (sub ? " · " + sub : "") + (!m.soon && !pz && money ? '<span style="display:flex;flex-wrap:wrap;gap:0 14px">' + money + "</span>" : "") + "</span></span>" +
          (ok ? '<span class="xm-ck" aria-hidden="true">' + EX_TICK + "</span>" : '<span class="xm-soon">' + (pz ? "بسته" : "به‌زودی") + "</span>") + "</button>";
      };
      const pinned = EX_PAUSED ? EX_OPEN.map((id) => EX_MODELS.find((m) => m.id === id)).filter((m) => m && !hid(m)) : [];
      const rest = EX_MODELS.filter((m) => pinned.indexOf(m) < 0 && !hid(m));
      const prices = Array.from(new Set(rest.map(priceOf))).sort((a, b) => a - b);
      const top = pinned.length ? '<div class="xm-tier"><b>مدل‌های فعال</b><small>همین حالا قابل‌استفاده‌اند</small></div>' + pinned.map((m) => one(m, true)).join("") : "";
      const gap = pinned.length && rest.length ? '<div class="xm-tier"><b>فعلاً بسته</b></div>' : "";
      return top + gap + prices.map((p) => {
        const t = EX_TIER[p] || ["", ""];
        return '<div class="xm-tier"><span class="xm-tp">' + faNum(p) + " پولک</span>" + (t[0] ? "<b>" + t[0] + "</b><small>" + t[1] + "</small>" : "") + "</div>" +
          rest.filter((m) => priceOf(m) === p).map((m) => one(m, false)).join("");
      }).join("");
    };
    const paintRows = () => { if (!ov) return; const g = ov.querySelector(".xm-bd"); const st = g.scrollTop; g.querySelector("[role=radiogroup]").innerHTML = rows(); g.scrollTop = st; };
    const close = (instant) => {
      if (!ov) return;
      const el = ov; ov = null;
      document.removeEventListener("keydown", onKey, true);
      document.documentElement.classList.remove("xm-open");
      el.classList.remove("on");
      const done = () => { if (el.parentNode) el.parentNode.removeChild(el); };
      if (instant) done(); else setTimeout(done, 240);
      try { if (opener && opener.focus && !gone) opener.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    };
    function onKey(e) {
      if (!ov) return;
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === "Tab") {
        const f = Array.prototype.slice.call(ov.querySelectorAll("button:not([disabled]):not([tabindex='-1']),a[href]"));
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        else if (!ov.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const list = Array.prototype.slice.call(ov.querySelectorAll(".xm-row"));
        const i = list.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        const nx = list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length];
        list.forEach((x) => x.setAttribute("tabindex", x === nx ? "0" : "-1"));
        nx.focus();
      }
    }
    const choose = (id) => {
      const m = mdl(id);
      if (!avail(m)) return;
      sel = m.id; exSave(sel, xmKey());
      paintBtn(); paintRows();
      if (o.onChange) o.onChange();
      setTimeout(() => { if (ov) close(); }, 170);
    };
    const open = () => {
      if (ov || locked || gone) return;
      opener = document.activeElement;
      ov = document.createElement("div");
      ov.className = "xm-ov";
      ov.innerHTML = '<div class="xm-sh" role="dialog" aria-modal="true" aria-labelledby="xmT">' +
        '<div class="xm-hd"><div><h2 id="xmT">انتخاب مدل هوش مصنوعی</h2><p>هر مدل در هر سؤال تعداد مشخصی پولک مصرف می‌کند. مدل‌های بالاتر معمولاً دقیق‌ترند.</p></div><button type="button" class="xm-x" aria-label="بستن">' + EX_X + "</button></div>" +
        '<div class="xm-bd"><div role="radiogroup" aria-label="مدل هوش مصنوعی">' + rows() + "</div></div>" +
        '<div class="xm-ft"><span>موجودی شما: <b data-tk>' + tkTxt() + '</b> پولک</span><a href="/tokens">خرید پولک</a></div></div>';
      document.body.appendChild(ov);
      document.documentElement.classList.add("xm-open");
      document.addEventListener("keydown", onKey, true);
      ov.addEventListener("click", (e) => {
        if (e.target === ov || e.target.closest(".xm-x")) { close(); return; }
        const r = e.target.closest(".xm-row");
        if (r) choose(r.dataset.id);
      });
      requestAnimationFrame(() => { if (ov) ov.classList.add("on"); });
      setTimeout(() => { const c = ov && ov.querySelector(".xm-row[aria-checked=true]"); if (c) { try { c.focus({ preventScroll: true }); c.scrollIntoView({ block: "center" }); } catch (e) { /* ignore */ } } }, 60);
    };
    exCaps().then((c) => { if (gone) return; caps = c; paintBtn(); paintRows(); if (o.onChange) { try { o.onChange(); } catch (e) { /* صفحه هنوز کامل ساخته نشده */ } } });
    return {
      html: () => '<div class="xm-box" id="xmBox"></div>',
      bind: (root) => {
        box = root.querySelector("#xmBox");
        paintBtn();
        box.addEventListener("click", (e) => { if (e.target.closest("#xmBtn")) open(); });
      },
      id: () => cur().id,
      price: () => priceOf(cur()),
      name: () => cur().name,
      lock: (on) => { locked = !!on; if (on) close(true); paintBtn(); },
      refresh: () => { paintBtn(); paintRows(); },
      destroy: () => { gone = true; if (closeT) clearTimeout(closeT); close(true); },
    };
  }

  function fzCss() {
    if (document.getElementById("pzFzCss")) return;
    const st = document.createElement("style");
    st.id = "pzFzCss";
    st.textContent =
      ".fz-sw{display:flex;gap:4px;padding:4px;margin:14px 0 6px;border:1px solid var(--line);border-radius:16px;background:var(--field)}" +
      ".fz-sw a{flex:1 1 0;display:flex;align-items:center;justify-content:center;gap:8px;padding:10px 12px;border-radius:12px;font-weight:700;font-size:.95rem;color:var(--muted);text-decoration:none;text-align:center;transition:background .25s,color .25s,transform .2s}" +
      ".fz-sw a:hover{color:var(--text)}.fz-sw a:active{transform:scale(.97)}" +
      ".fz-sw a[aria-current=page]{background:var(--btn-grad);color:var(--on-accent);box-shadow:0 8px 16px -10px var(--accent)}" +
      ".fz-sw .soon-badge{font-size:.68rem;padding:0 8px}" +
      ".fz-drop{display:flex;flex-direction:column;align-items:center;gap:6px;padding:26px 16px;border:2px dashed var(--line-2);border-radius:18px;background:var(--field);text-align:center;cursor:pointer;color:var(--muted);transition:border-color .25s,background .25s,transform .25s}" +
      ".fz-drop svg{width:38px;height:38px;color:var(--accent);transition:transform .3s var(--spring)}" +
      ".fz-drop strong{color:var(--text);font-size:1rem}.fz-drop small{font-size:.8rem;color:var(--muted);line-height:1.8}" +
      ".fz-drop:hover,.fz-drop.over,.fz-drop:focus-visible{border-color:var(--accent);background:var(--chip)}" +
      ".fz-drop.over{transform:scale(1.01)}.fz-drop.over svg,.fz-drop:hover svg{transform:translateY(-3px)}" +
      ".fz-drop:focus-visible{outline:2px solid var(--accent);outline-offset:3px}" +
      ".fz-drop.off{opacity:.55;pointer-events:none}" +
      ".fz-list{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}" +
      ".fz-list:empty{display:none}" +
      ".fz-it{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--line);border-radius:14px;background:var(--field);animation:fzIn .35s var(--ease) both}" +
      "@keyframes fzIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}" +
      ".fz-ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:.66rem;font-weight:800;letter-spacing:.4px;direction:ltr;color:#fff;background:var(--accent)}" +
      ".fz-ic.pdf{background:linear-gradient(135deg,#C8553D,#A23B2F)}.fz-ic.docx{background:linear-gradient(135deg,#3C78C9,#2B5FA8)}.fz-ic.txt{background:linear-gradient(135deg,#1C8059,#0F5132)}.fz-ic.er{background:linear-gradient(135deg,#8D9A93,#6B7973)}" +
      ".fz-n{display:block;font-weight:700;font-size:.93rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;unicode-bidi:plaintext}" +
      ".fz-m{display:block;font-size:.8rem;color:var(--muted);line-height:1.7}.fz-m.er{color:var(--bad);font-weight:600}" +
      ".fz-pg{height:4px;margin-top:6px;border-radius:9px;background:var(--line);overflow:hidden}.fz-pg i{display:block;height:100%;width:100%;border-radius:9px;background:var(--btn-grad);transform-origin:right center;transform:scaleX(var(--v,.05));transition:transform .25s}" +
      ".fz-x{width:34px;height:34px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--muted);font:inherit;font-size:1.15rem;line-height:1;cursor:pointer;transition:color .2s,border-color .2s,background .2s}" +
      ".fz-x:hover{color:var(--bad);border-color:var(--bad);background:var(--bad-bg)}" +
      ".fz-sum{margin:10px 2px 0;font-size:.88rem;color:var(--muted)}.fz-sum b{color:var(--accent-2)}" +
      ".fz-multi{margin-top:18px;border:1px solid var(--line);border-radius:14px;background:var(--field);overflow:hidden}" +
      ".fz-multi>summary{cursor:pointer;padding:12px 14px;font-weight:700;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:10px}" +
      ".fz-multi>summary::-webkit-details-marker{display:none}" +
      ".fz-multi>summary::after{content:\"\";width:9px;height:9px;border-inline-end:2.4px solid var(--muted);border-bottom:2.4px solid var(--muted);transform:rotate(45deg);transition:transform .25s;margin-top:-4px;flex:none}" +
      ".fz-multi[open]>summary::after{transform:rotate(-135deg);margin-top:4px}" +
      ".fz-multi-b{padding:2px 14px 14px;border-top:1px solid var(--line)}" +
      ".fz-multi-b label{margin-top:14px !important}" +
      ".fz-chk{display:flex !important;align-items:center;gap:10px;font-weight:600 !important;cursor:pointer}" +
      ".fz-multi+.dur{margin-top:18px}" +
      ".fz-chk input{width:20px;height:20px;accent-color:var(--accent);flex:none}" +
      ".fz-warn{margin:10px 0 0;padding:10px 14px;border-radius:14px;background:var(--warn-bg);color:var(--warn-text);font-size:.88rem;line-height:1.9;font-weight:600}" +
      ".fz-run{padding:20px}.fz-run h2{margin:0 0 4px;font-size:1.15rem}" +
      ".fz-bar{height:10px;margin:14px 0 8px;border-radius:99px;background:var(--line);overflow:hidden}" +
      ".fz-bar i{display:block;height:100%;width:100%;border-radius:99px;background:var(--btn-grad);transform-origin:right center;transform:scaleX(var(--v,0));transition:transform .6s var(--ease)}" +
      ".fz-stat{margin:0;color:var(--muted);font-size:.9rem;line-height:1.9}.fz-stat b{color:var(--text)}" +
      ".fz-ex{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:8px;max-height:min(52vh,460px);overflow:auto}" +
      ".fz-e{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;padding:9px 12px;border:1px solid var(--line);border-radius:12px;background:var(--field);font-size:.9rem}" +
      ".fz-e.run{border-color:var(--accent);background:var(--chip)}" +
      ".fz-e .t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;unicode-bidi:plaintext}.fz-e .t small{display:block;font-weight:400;color:var(--muted);font-size:.78rem}.fz-e .t small.er{color:var(--bad)}" +
      ".fz-e a.btn{padding:4px 12px;min-height:0;font-size:.8rem}" +
      ".fz-st{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;flex:none;border:2px solid var(--line-2);color:#fff;font-size:.8rem;font-weight:800}" +
      ".fz-st.ok{background:var(--ok);border-color:var(--ok)}.fz-st.fail{background:var(--bad);border-color:var(--bad)}" +
      ".fz-st.run{border-color:var(--line);border-top-color:var(--accent);animation:fzSp .8s linear infinite}" +
      "@keyframes fzSp{to{transform:rotate(360deg)}}" +
      ".fz-pill{position:fixed;z-index:90;inset-inline-start:16px;bottom:16px;max-width:calc(100vw - 32px);display:flex;align-items:center;gap:10px;padding:10px 14px;border:1px solid var(--line-2);border-radius:999px;background:color-mix(in srgb,var(--surface-solid) 90%,transparent);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:var(--shadow);font-size:.88rem;font-weight:700;animation:fzIn .35s var(--ease) both}" +
      ".fz-pill a{color:var(--accent);text-decoration:none;font-weight:800;white-space:nowrap}.fz-pill button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:1.1rem;line-height:1;cursor:pointer;padding:0 2px}" +
      ".fz-pill .fz-st{width:20px;height:20px;font-size:.7rem}" +
      "@media (prefers-reduced-motion:reduce){.fz-it,.fz-pill{animation:none}.fz-st.run{animation-duration:2s}.fz-bar i,.fz-pg i{transition:none}}";
    document.head.appendChild(st);
  }

  /* ---- پاک‌سازی و خواندن متن فایل‌ها ---- */
  const fzClean = (s) => String(s || "")
    .normalize("NFKC")
    .replace(/ك/g, "ک").replace(/[يى]/g, "ی")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F​‎‏‪-‮⁦-⁩﻿­]/g, "")
    .replace(/\r\n?/g, "\n").replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();

  function fzDecodeText(buf) {
    const u = new Uint8Array(buf);
    if (u.length >= 2 && u[0] === 0xFF && u[1] === 0xFE) return new TextDecoder("utf-16le").decode(u.subarray(2));
    if (u.length >= 2 && u[0] === 0xFE && u[1] === 0xFF) return new TextDecoder("utf-16be").decode(u.subarray(2));
    try { return new TextDecoder("utf-8", { fatal: true }).decode(u); } catch (e) { /* قدیمی: ویندوز-۱۲۵۶ */ }
    try { return new TextDecoder("windows-1256").decode(u); } catch (e) { return new TextDecoder("utf-8").decode(u); }
  }

  /* بازکردن یک فایلِ داخل zip (برای docx) */
  async function fzUnzip(buf, want) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; } }
    if (e < 0) throw new Error("zip");
    const n = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    for (let k = 0; k < n; k++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      if (name === want) {
        const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
        const data = u8.subarray(start, start + csize);
        if (method === 0) return data;
        if (method === 8) {
          if (typeof DecompressionStream !== "function") throw new Error("old");
          const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
          return new Uint8Array(await new Response(stream).arrayBuffer());
        }
        throw new Error("zip");
      }
      p += 46 + nl + xl + cl;
    }
    return null;
  }

  async function fzReadDocx(buf) {
    const xml = await fzUnzip(buf, "word/document.xml");
    if (!xml) throw new Error("docx");
    const doc = new DOMParser().parseFromString(new TextDecoder("utf-8").decode(xml), "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("docx");
    const out = [];
    const paras = doc.getElementsByTagName("w:p");
    for (let i = 0; i < paras.length; i++) {
      let line = "";
      const walk = (node) => {
        for (let c = node.firstChild; c; c = c.nextSibling) {
          if (c.nodeType !== 1) continue;
          const t = c.nodeName;
          if (t === "w:t") line += c.textContent;
          else if (t === "w:tab") line += " ";
          else if (t === "w:br" || t === "w:cr") line += "\n";
          else if (t === "w:p") continue;
          else walk(c);
        }
      };
      walk(paras[i]);
      out.push(line);
    }
    return { text: out.join("\n"), pages: 0 };
  }

  let fzPdfP = null;
  function fzLoadPdf() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (fzPdfP) return fzPdfP;
    fzPdfP = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "/logo/pdf.min.js?v=1";
      s.async = true;
      s.onload = () => {
        if (window.pdfjsLib) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "/logo/pdf.worker.min.js?v=1"; res(window.pdfjsLib); } else { fzPdfP = null; rej(new Error("pdf")); }
      };
      s.onerror = () => { fzPdfP = null; s.remove(); rej(new Error("pdf")); };
      document.head.appendChild(s);
    });
    return fzPdfP;
  }
  const FZ_RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g;
  const FZ_LTR = /^[0-9\u06F0-\u06F9\u0660-\u0669A-Za-z.,:\/%+\-\u066B\u066C]+$/;
  /* متن یک صفحه‌ی PDF: آیتم‌ها را به خط‌ها گروه می‌کند. در PDFهای فارسی ترتیب آیتم‌ها «بصری» (چپ به راست) است؛ پس خط راست‌به‌چپ از راست خوانده می‌شود، ولی عددها و متن لاتین سر جای خود (چپ به راست) می‌مانند. */
  function fzPageText(items, meta) {
    const its = items.filter((it) => it && typeof it.str === "string" && it.str !== "" && it.transform);
    if (!its.length) return "";
    const rows = [];
    its.slice().sort((a, b) => b.transform[5] - a.transform[5]).forEach((it) => {
      const h = Math.max(it.height || 0, Math.abs(it.transform[3]) || 0, 6);
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.y - it.transform[5]) <= Math.max(2, Math.min(last.h, h) * 0.5)) { last.items.push(it); last.h = Math.max(last.h, h); }
      else rows.push({ y: it.transform[5], h: h, items: [it] });
    });
    const raw = rows.map((r) => {
      const all = r.items.map((i) => i.str).join("");
      const rtl = (all.match(FZ_RTL) || []).length * 2 >= all.replace(/\s/g, "").length;
      let arr = r.items.slice().sort((a, b) => a.transform[4] - b.transform[4]);
      if (rtl) {
        arr.reverse();
        /* عددها و لاتین: دوباره چپ به راست */
        const f = arr.map((it) => FZ_LTR.test(it.str.trim()) && it.str.trim() !== "");
        for (let i = 1; i < arr.length - 1; i++) if (!f[i] && arr[i].str.trim() === "" && f[i - 1] && f[i + 1]) f[i] = "sp";
        const out = [];
        for (let i = 0; i < arr.length;) {
          if (!f[i]) { out.push(arr[i]); i++; continue; }
          let j = i;
          while (j < arr.length && f[j]) j++;
          for (let k = j - 1; k >= i; k--) out.push(arr[k]);
          i = j;
        }
        arr = out;
      }
      let s = "";
      let prev = null;
      arr.forEach((it) => {
        if (prev) {
          const a = prev.transform[4], b = it.transform[4];
          const gap = b >= a ? b - (a + (prev.width || 0)) : a - (b + (it.width || 0));
          if (gap > r.h * 0.18 && !/\s$/.test(s) && !/^\s/.test(it.str)) s += " ";
        }
        s += it.str;
        prev = it;
      });
      return s.trim();
    }).filter(Boolean);
    const isNum = (l) => !!l && l.length <= 5 && /^[\d\u06F0-\u06F9\u0660-\u0669\s\-\u2013]+$/.test(l);
    /* شماره‌ی چاپ‌شده‌ی صفحه (خط اول یا آخر) */
    if (meta) { const c = [raw[raw.length - 1], raw[0]].find((l) => isNum(l) && /^\d{1,4}$/.test(ffNorm(l))); meta.num = c ? parseInt(ffNorm(c), 10) : 0; }
    /* «فصل» و شماره‌اش گاهی دو خط جدا هستند */
    const lines = [];
    raw.forEach((l, i) => {
      if (isNum(l)) return;
      if (l.length <= 8 && FF_KINDS[ffNorm(l)]) { const m = [raw[i + 1], raw[i - 1]].find((x) => isNum(x) && /^\d{1,3}$/.test(ffNorm(x))); if (m) { lines.push(l + " " + m); return; } }
      lines.push(l);
    });
    return lines.join("\n");
  }
  async function fzReadPdf(buf, onProg) {
    const lib = await fzLoadPdf();
    const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
    const n = doc.numPages, out = [], nums = [];
    let chars = 0;
    try {
      for (let p = 1; p <= n; p++) {
        const page = await doc.getPage(p);
        const tc = await page.getTextContent();
        const meta = {}, t = fzPageText(tc.items, meta);
        out.push(t);
        nums.push(meta.num || 0);
        chars += t.length;
        try { page.cleanup(); } catch (e) { /* ignore */ }
        if (onProg) onProg(p / n);
        if (chars > FZ.maxChars) break;
      }
    } finally { try { doc.destroy(); } catch (e) { /* ignore */ } }
    return { list: out, nums: nums, pages: n };
  }
  /* متن صفحه‌ها را به هم می‌چسباند و جای شروع هر صفحه را نگه می‌دارد؛ diff = اختلاف شماره‌ی چاپ‌شده با شماره‌ی صفحه‌ی فایل */
  function fzJoinPages(list, nums) {
    let text = "";
    const off = [], cnt = new Map();
    list.forEach((p) => { const t = fzClean(p); if (t && text) text += "\n\n"; off.push(text.length); text += t; });
    nums.forEach((v, i) => { if (v) cnt.set(v - i - 1, (cnt.get(v - i - 1) || 0) + 1); });
    let diff = 0, best = 0, tot = 0;
    cnt.forEach((c, d) => { tot += c; if (c > best) { best = c; diff = d; } });
    if (best < 3 || best < tot * 0.6 || best < list.length * 0.25) diff = 0;
    return { text: text, pageOff: off, pageDiff: diff };
  }

  /* یک فایل را می‌خواند و { text, pages } برمی‌گرداند؛ در خطا Error با پیام فارسی می‌اندازد */
  async function fzReadFile(file, onProg) {
    const ext = fzExt(file.name);
    if (ext === "doc") throw new Error("فایل doc قدیمی پشتیبانی نمی‌شود؛ آن را به صورت docx یا PDF ذخیره کنید.");
    if (!FZ_EXT[ext]) throw new Error("این نوع فایل پشتیبانی نمی‌شود؛ PDF، docx یا متن بدهید.");
    if (file.size > FZ.maxBytes) throw new Error("حجم فایل بیشتر از " + faNum(Math.round(FZ.maxBytes / 1048576)) + " مگابایت است.");
    if (!file.size) throw new Error("فایل خالی است.");
    let buf;
    try { buf = await file.arrayBuffer(); } catch (e) { throw new Error("خواندن فایل ممکن نشد."); }
    let r;
    try {
      if (ext === "pdf") r = await fzReadPdf(buf, onProg);
      else if (ext === "docx") r = await fzReadDocx(buf);
      else r = { text: fzDecodeText(buf), pages: 0 };
    } catch (e) {
      const m = String((e && e.message) || "");
      if (ext === "pdf" && /password/i.test(String(e && e.name) + m)) throw new Error("این PDF رمز دارد.");
      if (ext === "pdf" && m === "pdf") throw new Error("بخش خواندن PDF بارگذاری نشد. اینترنت را بررسی کنید و دوباره تلاش کنید.");
      if (ext === "docx" && m === "old") throw new Error("مرورگر شما قدیمی است و docx را نمی‌خواند؛ از PDF یا متن استفاده کنید.");
      if (ext === "docx") throw new Error("این فایل docx خوانده نشد. شاید خراب باشد.");
      if (ext === "pdf") throw new Error("این PDF خوانده نشد. شاید خراب باشد.");
      throw new Error("خواندن فایل ممکن نشد.");
    }
    const jp = r.list ? fzJoinPages(r.list, r.nums) : null;
    const text = jp ? jp.text : fzClean(r.text);
    const letters = (text.match(/[؀-ۿA-Za-z]/g) || []).length;
    const body = text.replace(/\s/g, "").length;
    if (text.length < FZ.minChars || letters < body * 0.35) {
      throw new Error(ext === "pdf" ? "متنی در این PDF پیدا نشد. اگر اسکن (عکسِ صفحه) است، فعلاً پشتیبانی نمی‌شود." : "متن کافی در این فایل نیست.");
    }
    return { text: text, pages: r.pages || Math.max(1, Math.round(text.length / 1800)), pageOff: jp ? jp.pageOff : null, pageDiff: jp ? jp.pageDiff : 0 };
  }

  /* ---- پیدا کردن بخش خواسته‌شده («روی کدام بخش تمرکز کنیم؟») ----
     اول توضیح کاربر خوانده می‌شود، بعد جای همان بخش در متن فایل پیدا می‌شود و فقط همان متن برای ساخت سؤال می‌رود.
     توضیح روشن («فصل ۹»، «درس ۲ تا ۴»، «صفحه ۴۰ تا ۶۰») همین‌جا پیدا می‌شود؛ توضیح‌های دیگر را هوش مصنوعی از روی فهرست فایل پیدا می‌کند (تابع filefocus). */
  const FF_KINDS = { "فصل": "ch", "بخش": "sc", "پودمان": "pd", "واحد": "un", "درس": "ls", "گفتار": "gf", "مبحث": "mb", "جلسه": "jl", chapter: "ch", section: "sc", unit: "un", lesson: "ls" };
  const FF_BIG = ["ch", "sc", "pd", "un"];
  const FF_NUM = (() => {
    const m = new Map();
    const put = (n, s) => s.split(" ").forEach((w) => m.set(w.replace(/_/g, " "), n));
    put(1, "یک اول یکم نخست one first"); put(2, "دو دوم two second"); put(3, "سه سوم three third"); put(4, "چهار چهارم four fourth"); put(5, "پنج پنجم five fifth");
    put(6, "شش ششم شیش شیشم six sixth"); put(7, "هفت هفتم seven seventh"); put(8, "هشت هشتم eight eighth"); put(9, "نه نهم nine ninth"); put(10, "ده دهم ten tenth");
    put(11, "یازده یازدهم"); put(12, "دوازده دوازدهم"); put(13, "سیزده سیزدهم"); put(14, "چهارده چهاردهم"); put(15, "پانزده پانزدهم پونزده پونزدهم"); put(16, "شانزده شانزدهم شونزده شونزدهم");
    put(17, "هفده هفدهم هیفده هیفدهم"); put(18, "هجده هجدهم هیجده هیجدهم هژده هژدهم"); put(19, "نوزده نوزدهم"); put(20, "بیست بیستم"); put(30, "سی سی_ام سیم");
    ["یکم", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم"].forEach((w, i) => { m.set("بیست و " + w, 21 + i); m.set("بیست و " + ["یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"][i], 21 + i); });
    return m;
  })();
  const ffNorm = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[ۀة]/g, "ه").replace(/[أإٱ]/g, "ا").replace(/ؤ/g, "و")
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0)).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u200C\u00A0\t]/g, " ").replace(/ {2,}/g, " ").trim();
  /* عددی که از خانه‌ی i شروع می‌شود: [عدد، تعداد کلمه‌ها] یا null */
  function ffNumAt(w, i) {
    if (i >= w.length) return null;
    if (w[i] === "بیست" && w[i + 1] === "و" && FF_NUM.has("بیست و " + w[i + 2])) return [FF_NUM.get("بیست و " + w[i + 2]), 3];
    if (w[i] === "سی" && w[i + 1] === "ام") return [30, 2];
    if (/^\d{1,4}$/.test(w[i])) return [parseInt(w[i], 10), 1];
    const o = /^(\d{1,4})(?:م|ام|ا?مین)$/.exec(w[i]);
    if (o) return [parseInt(o[1], 10), 1];
    return FF_NUM.has(w[i]) ? [FF_NUM.get(w[i]), 1] : null;
  }

  /* توضیح کاربر را می‌خواند: { groups: [{ kind, nums: [[a, b]] }], place } ؛ اگر روشن نبود null */
  function ffParse(note) {
    const s = ffNorm(note).replace(/([\u0600-\u06FFa-z])(\d)/g, "$1 $2").replace(/(\d)(?!م\b|ام\b)([\u0600-\u06FFa-z])/g, "$1 $2")
      .replace(/[\-–—−]/g, " تا ").replace(/[،,؛;\/&+]/g, " , ").replace(/[.!؟?:()«»"'\[\]*]/g, " ").replace(/\s+/g, " ").trim();
    if (!s) return null;
    const w = s.split(" ").map((x) => (/^(فصل|درس|بخش|گفتار|مبحث|پودمان|واحد|جلسه|صفحه)(ها|های|هاي|هایی|ی|ه|و|رو)$/.test(x) && x !== "درسی" ? x.replace(/(ها|های|هاي|هایی|ی|ه|و|رو)$/, "") : x));
    if (/(^| )(جز|غیر|بجز|بدون|حذف|منهای|نباشد|نباشه|نیاد|نیاید|نده|ندهید|نزن|نپرس|except|not|without)( |$)/.test(" " + w.join(" ") + " ")) return null;
    const kindOf = (x) => (x === "صفحه" || x === "صفحات" || x === "ص" || x === "page" || x === "pages" ? "pg" : FF_KINDS[x] || FF_KINDS[String(x).replace(/s$/, "")] || "");
    const groups = [];
    let place = false, pre = "", joined = false;
    for (let i = 0; i < w.length;) {
      const k = kindOf(w[i]);
      if (!k) {
        if (/^\d+$/.test(w[i]) || (FF_NUM.has(w[i]) && !/^(اول|یک|one|first)$/.test(w[i])) || /^(قبل|بعد|پیش|پس|نیمه|نصف|نصفه|آخر|اخر|وسط|ثلث)$/.test(w[i])) return null;
        joined = w[i] === "و" || w[i] === ",";
        if (w[i] !== "و" && w[i] !== ",") pre = w[i];
        i++;
        continue;
      }
      let j = i + 1;
      while (w[j] === "های" || w[j] === "ها" || w[j] === "ی" || w[j] === "شماره") j++;
      let n = ffNumAt(w, j);
      if (!n && w[j] === "از") { n = ffNumAt(w, j + 1); if (n) j++; }
      if (!n) { if (k === "pg" || /^(آخر|اخر|بعد|قبل|بعدی|قبلی)$/.test(w[j] || "")) return null; pre = w[i]; joined = false; i++; continue; }
      const nums = [];
      j += n[1];
      nums.push([n[0], n[0]]);
      if (pre === "تا") nums[0][0] = 1;
      for (;;) {
        const sep = w[j];
        if (sep !== "و" && sep !== "," && sep !== "تا" && sep !== "الی" && sep !== "to" && sep !== "and") break;
        let q = j + 1;
        if (w[q] === "و" && sep === ",") q++;
        if (kindOf(w[q]) === k) q++;
        const m = ffNumAt(w, q);
        if (!m) break;
        if (sep === "تا" || sep === "الی" || sep === "to") nums[nums.length - 1][1] = m[0]; else nums.push([m[0], m[0]]);
        j = q + m[1];
      }
      if (w[j] === "به" && w[j + 1] === "بعد") { nums[nums.length - 1][1] = 9999; j += 2; }
      if (nums.some((r) => r[1] < r[0] || r[0] < 1)) return null;
      const same = groups.find((g) => g.kind === k);
      if (same) same.nums = same.nums.concat(nums);
      else { if (groups.length && joined) return null; groups.push({ kind: k, nums: nums }); }
      place = true; pre = ""; joined = false; i = j;
    }
    if (!place || groups.length > 2) return null;
    if (groups.length === 2) {
      const pg = groups.find((g) => g.kind === "pg");
      if (pg) return { groups: [pg] };
      const big = groups.filter((g) => FF_BIG.indexOf(g.kind) >= 0);
      if (big.length !== 1 || big[0].nums.length !== 1 || big[0].nums[0][0] !== big[0].nums[0][1]) return null;
      return { groups: [big[0], groups.find((g) => g !== big[0])] };
    }
    return { groups: groups };
  }

  /* تیترهای یک متن («فصل ۹: …»، «درس سوم») با جای هرکدام؛ فهرست مطالب و جمله‌های وسط متن کنار گذاشته می‌شوند */
  const FF_VERB = /(^| )(است|هستند|بود|بودند|شد|شده|شود|می|نمی|خواهیم|خواهد|خواندیم|خواندید|دیدیم|دیدید|گفتیم|گفته|آموختیم|اموختید|آموختید|یاد|کنید|کنیم|کرد|کردیم|داد|دارد|دارند|مراجعه|همین|این|آن|را|were|was|is|are|we|you|see)( |$)/;
  function ffHeads(text) {
    const out = [];
    let a = 0;
    while (a <= text.length) {
      let b = text.indexOf("\n", a);
      if (b < 0) b = text.length;
      if (b - a >= 3 && b - a <= 160) {
        const raw = text.slice(a, b);
        if (/فصل|ﻓﺼﻞ|بخش|درس|گفتار|مبحث|پودمان|واحد|جلسه|[\uFB50-\uFDFF\uFE70-\uFEFF\u0640]|chapter|section|unit|lesson/i.test(raw)) {
          const s = ffNorm(raw).replace(/^[^\u0600-\u06FFa-z0-9]+/, "").replace(/([\u0600-\u06FFa-z])(\d)/g, "$1 $2").replace(/(\d)([:.\-–—)|])/g, "$1 $2").replace(/([\u0600-\u06FF])([:.\-–—)|،,])/g, "$1 $2");
          const w = s.split(" ");
          let i = 0;
          if (/^\d{1,3}$/.test(w[0]) && FF_KINDS[w[1]] && !ffNumAt(w, 2)) { w.splice(0, 2, w[1], w[0]); }       /* «۹ فصل» (ترتیب بصری) */
          else if (/^\d{1,4}$/.test(w[0]) && FF_KINDS[w[1]] && ffNumAt(w, 2)) i = 1;                              /* شماره‌ی صفحه پیش از سربرگ */
          const k = FF_KINDS[w[i]];
          if (k) {
            const q = w[i + 1] === "شماره" ? i + 2 : i + 1, n = ffNumAt(w, q);
            if (n && n[0] >= 1 && n[0] <= 200) {
              const rest = w.slice(q + n[1]).join(" ").trim();
              const sep = !rest || /^[:.\-–—)|]/.test(rest);
              const bad = /^(و|تا|از|که|هم|نیز|ام|,|،)( |$)/.test(rest) || (FF_VERB.test(rest) && !sep) || (rest.length > 60 && !sep) || rest.length > 110;
              if (!bad) out.push({ kind: k, num: n[0], at: a, len: b - a });
            }
          }
        }
      }
      a = b + 1;
    }
    return out;
  }
  /* تیترهای یک نوع را مرتب می‌کند: فهرست مطالب حذف می‌شود، تیترهای پرت حذف می‌شوند و جای هر شماره برمی‌گردد */
  function ffRuns(all, kind, text) {
    let hs = all.filter((h) => h.kind === kind);
    if (!hs.length) return [];
    /* فهرست مطالب: چند شماره‌ی پشت سر هم با فاصله‌ی کم */
    const toc = new Set();
    for (let i = 0; i < hs.length;) {
      let j = i;
      while (j + 1 < hs.length && hs[j + 1].num > hs[j].num && hs[j + 1].at - hs[j].at < 900) j++;
      const n = j - i + 1;
      if (n >= 3 || (n === 2 && hs[j].at - hs[i].at < 300)) for (let k = i; k <= j; k++) toc.add(hs[k]);
      i = j + 1;
    }
    const body = hs.filter((h) => !toc.has(h));
    if (body.length) hs = body; else if (text.length > 30000) return [];
    for (let ch = true; ch;) {
      ch = false;
      for (let i = 1; i < hs.length - 1; i++) {
        const p = hs[i - 1].num, x = hs[i].num, n = hs[i + 1].num;
        if (p <= n && (x < p || x > n)) { hs.splice(i, 1); ch = true; break; }
      }
    }
    /* برگشت به عقب فقط وقتی واقعی است که شماره‌ها از ۱ شروع شوند (جلد دوم، پاسخ‌ها)؛ وگرنه یک اشاره‌ی گذراست */
    for (let i = 1; i < hs.length;) { if (hs[i].num < hs[i - 1].num && hs[i].num !== 1 && !(hs[i + 1] && hs[i + 1].num === hs[i].num + 1)) hs.splice(i, 1); else i++; }
    const runs = [];
    hs.forEach((h) => { const l = runs[runs.length - 1]; if (l && l.num === h.num) return; if (l) l.to = h.at; runs.push({ num: h.num, at: h.at, to: text.length }); });
    const last = runs[runs.length - 1];
    /* پیوست‌ها و پاسخ‌نامه‌ی آخر کتاب جزو فصل آخر نیستند */
    const tail = /\n[ \u200c]*(منابع|منابع و مآخذ|فهرست منابع|کتاب ?نامه|واژه[ \u200c]?نامه|پاسخ[ \u200c]?نامه|پیوست‌?ها|نمایه|references|bibliography|index)[ \u200c:]*(?=\n)/ig;
    tail.lastIndex = last.at + 300;
    const m = tail.exec(text);
    if (m) last.to = m.index;
    /* درس‌ها با شروع فصلِ بعد تمام می‌شوند */
    if (FF_BIG.indexOf(kind) < 0) {
      FF_BIG.forEach((bk) => { if (all.some((h) => h.kind === bk)) ffRuns(all, bk, text).forEach((r) => { const x = runs.filter((q) => q.at < r.at && q.to > r.at).pop(); if (x) x.to = r.at; }); });
    }
    return runs;
  }
  const ffMerge = (rs) => { const o = []; rs.slice().sort((a, b) => a[0] - b[0]).forEach((r) => { const l = o[o.length - 1]; if (l && r[0] <= l[1] + 2) l[1] = Math.max(l[1], r[1]); else o.push(r.slice()); }); return o; };
  /* بازه‌های یک گروه در یک فایل: بازه‌ها، یا "none" (در این فایل نیست) یا "ask" (روشن نیست) */
  function ffFind(f, g, from, to) {
    if (g.kind === "pg") {
      if (!f.pageOff || !f.pageOff.length) return "ask";
      const N = f.pageOff.length, d = f.pageDiff || 0, out = [];
      g.nums.forEach((r) => { const a = Math.max(1, r[0] - d), b = Math.min(N, r[1] - d); if (a <= b) out.push([f.pageOff[a - 1], b < N ? f.pageOff[b] : f.text.length]); });
      return out.length ? ffMerge(out) : "none";
    }
    const text = f.text.slice(from, to), runs = ffRuns(ffHeads(text), g.kind, text);
    if (!runs.length) return "ask";
    const known = runs.map((r) => r.num), max = Math.max.apply(null, known), out = [];
    let miss = 0, unclear = false;
    g.nums.forEach((r) => {
      for (let n = r[0]; n <= Math.min(r[1], r[1] === 9999 ? max : r[1]) && n <= 250; n++) {
        const c = runs.filter((x) => x.num === n && x.to - x.at >= 200).sort((a, b) => (b.to - b.at) - (a.to - a.at));
        if (!c.length) { miss++; continue; }
        if (c.length > 1 && c[1].to - c[1].at > (c[0].to - c[0].at) / 3) { unclear = true; continue; }
        out.push([from + c[0].at, from + c[0].to]);
      }
    });
    if (unclear) return "ask";
    if (!out.length) return "none";
    return miss ? "ask" : ffMerge(out);
  }
  /* همه‌ی فایل‌ها: { ranges: [[…] برای هر فایل], found } یا null وقتی باید از هوش مصنوعی پرسید */
  function ffLocal(note, files) {
    const p = ffParse(note);
    if (!p) return null;
    const res = files.map((f) => {
      let r = ffFind(f, p.groups[0], 0, f.text.length);
      if (p.groups.length > 1 && Array.isArray(r)) r = r.length === 1 ? ffFind(f, p.groups[1], r[0][0], r[0][1]) : "ask";
      return r;
    });
    /* شماره‌ی صفحه‌ای که در هیچ فایلی نیست: قطعی است و پرسیدن لازم ندارد */
    if (p.groups[0].kind === "pg" && res.every((r) => r === "none")) return { none: true };
    if (!res.some(Array.isArray)) return null;
    return { ranges: res.map((r) => (Array.isArray(r) ? r : [])), by: "local" };
  }

  /* فهرست فایل برای هوش مصنوعی: متن به تکه‌ها تقسیم می‌شود و از هر تکه فقط شروع و تیترهایش می‌رود */
  function ffOutline(files) {
    const total = files.reduce((s, f) => s + f.text.length, 0), size = Math.max(1200, Math.ceil(total / 420)), blocks = [];
    files.forEach((f, fi) => {
      const heads = ffHeads(f.text).filter((h, i, l) => !i || h.kind !== l[i - 1].kind || h.num !== l[i - 1].num);   /* سربرگ‌های تکراری نه */
      let a = 0, pi = 0;
      while (a < f.text.length) {
        let b = Math.min(f.text.length, a + size);
        const h = heads.find((x) => x.at > a + 200 && x.at < b);
        if (h) b = h.at; else if (b < f.text.length) { const nl = f.text.lastIndexOf("\n", b); if (nl > a + size / 2) b = nl + 1; }
        if (f.text.length - b < 120) b = f.text.length;
        while (f.pageOff && pi + 1 < f.pageOff.length && f.pageOff[pi + 1] <= a + 5) pi++;
        const t = f.text.slice(a, b);
        /* خط‌های کوتاهِ شبیه تیتر داخل تکه */
        const mini = t.slice(90).split("\n").map((x) => x.trim()).filter((x) => x.length >= 4 && x.length <= 60 && !/[.؟?!:،]$/.test(x) && /[\u0600-\u06FFa-z]{3}/i.test(x)).slice(0, 3);
        blocks.push({ f: fi, a: a, b: b, s: (f.pageOff ? "p" + (pi + 1 + (f.pageDiff || 0)) + " " : "") + t.slice(0, 100).replace(/\s+/g, " ").trim() + (mini.length ? " | " + mini.join(" | ") : "") });
        a = b;
        if (blocks.length >= 900) { blocks[blocks.length - 1].b = f.text.length; break; }
      }
    });
    return blocks;
  }
  function ffFromBlocks(files, blocks, pairs) {
    const ranges = files.map(() => []);
    (Array.isArray(pairs) ? pairs : []).forEach((p) => {
      const a = Math.floor(Number(p && p[0])), b = Math.floor(Number(p && p[1]));
      if (!(a >= 0 && b >= a && b < blocks.length)) return;
      for (let i = a; i <= b; i++) ranges[blocks[i].f].push([blocks[i].a, blocks[i].b]);
    });
    return ranges.map(ffMerge);
  }
  const ffCut = (f, rs) => rs.map((r) => f.text.slice(r[0], r[1]).trim()).filter(Boolean).join("\n\n");
  const ffPages = (f, rs) => (f.pageOff && f.pageOff.length ? rs.map((r) => {
    let a = 1, b = 1;
    f.pageOff.forEach((o, i) => { if (o <= r[0] + 3) a = i + 1; if (o < r[1] - 3) b = i + 1; });
    return [a + (f.pageDiff || 0), b + (f.pageDiff || 0)];
  }) : []);
  /* توضیحی که جای سؤال‌ها را می‌گوید: خانه‌ی «تمرکز»؛ اگر خالی بود، «توضیحات بیشتر» وقتی فصل یا صفحه‌ی مشخصی در آن باشد */
  const ffNote = (focus, notes) => { const f = String(focus || "").trim(); if (f) return f; const n = String(notes || "").trim(); return n.length <= 200 && ffParse(n) ? n : ""; };
  const ffNums = (r) => (r[0] === r[1] ? faNum(r[0]) : faNum(r[0]) + " تا " + faNum(r[1]));
  /* نتیجه: { st: "ok", ranges, by } | { st: "all" } (توضیح درباره‌ی جا نیست) | { st: "none" } (نیست) | { st: "err", msg } */
  async function ffLocate(note, files) {
    const loc = ffLocal(note, files);
    if (loc && loc.none) return { st: "none" };
    if (loc) return { st: "ok", ranges: loc.ranges, by: "local" };
    const blocks = ffOutline(files), ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 100000);
    let d = null, st = 0;
    try {
      const res = await fetch(cfg.SUPABASE_URL + "/functions/v1/filefocus", {
        method: "POST", signal: ctl.signal,
        headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
        body: JSON.stringify({ token: tokenOf(), note: note.slice(0, 300), files: files.map((f) => String(f.name || "").slice(0, 80)), blocks: blocks.map((b) => [b.f, b.s.slice(0, 300)]) }),
      });
      st = res.status;
      d = await res.json().catch(() => null);
    } catch (e) { d = null; } finally { clearTimeout(tm); }
    if (st === 401) return { st: "err", msg: "نشست شما تمام شده است؛ دوباره وارد حساب شوید." };
    if (st === 429) return { st: "err", msg: "چند بار پشت سر هم امتحان کردید؛ چند دقیقه‌ی دیگر دوباره تلاش کنید." };
    if (st === 200 && d && d.type === "all") return { st: "all" };
    if (st === 200 && d && d.type === "none") return { st: "none" };
    if (st === 200 && d && d.type === "part") {
      const ranges = ffFromBlocks(files, blocks, d.ranges);
      if (ranges.some((r) => r.length)) return { st: "ok", ranges: ranges, by: "ai" };
    }
    /* هوش مصنوعی در دسترس نبود */
    const small = files.reduce((s, f) => s + f.text.length, 0) <= FZ.cap;
    if (small && !ffParse(note)) return { st: "all" };
    return { st: "err", msg: "الان نشد «" + note.slice(0, 60) + "» را در فایل پیدا کنیم؛ چند لحظه‌ی دیگر دوباره تلاش کنید، یا شماره‌ی صفحه‌ها را بنویسید (مثلاً: صفحه ۴۰ تا ۶۰)." };
  }

  /* ---- تقسیم متن بین آزمون‌ها و درخواست‌ها ---- */
  function fzSnap(text, i, dir) {
    /* نزدیک‌ترین مرز بند یا فاصله به i (در بازه‌ی کوچک) */
    const lim = Math.min(400, Math.floor(text.length / 20));
    for (let d = 0; d <= lim; d++) {
      const a = i + (dir > 0 ? d : -d);
      if (a > 0 && a < text.length && (text[a] === "\n" || (d > 0 && text[a] === " "))) return a;
    }
    return i;
  }
  function fzSplit(text, n) {
    if (n <= 1) return [text];
    const out = [];
    let a = 0;
    for (let k = 1; k <= n; k++) {
      const b = k === n ? text.length : fzSnap(text, Math.round((text.length * k) / n), 1);
      out.push(text.slice(a, Math.max(a, b)).trim());
      a = Math.max(a, b);
    }
    return out;
  }
  function fzSample(text, cap) {
    if (text.length <= cap) return text;
    const k = 6, w = Math.floor(cap / k) - 8, parts = [];
    for (let i = 0; i < k; i++) {
      const s0 = Math.floor((i * (text.length - w)) / (k - 1));
      const s = i === 0 ? 0 : fzSnap(text, s0, 1);
      parts.push(text.slice(s, s + w).trim());
    }
    return parts.join("\n…\n");
  }
  /* سؤال‌های یک آزمون به چند درخواست تقسیم می‌شود (هر درخواست حداکثر ۲۵ سؤال) */
  function fzCalls(slice, count) {
    const n = Math.max(1, Math.ceil(count / FZ.perCall));
    const base = Math.floor(count / n), extra = count % n;
    const parts = fzSplit(slice, n);
    const calls = [];
    for (let i = 0; i < n; i++) calls.push({ count: base + (i < extra ? 1 : 0), text: fzSample((parts[i] && parts[i].length >= 200) ? parts[i] : slice, FZ.cap) });
    return calls;
  }
  function fzPlan(files, nExams, byFile, count, cut) {
    const all = files.map((f) => f.text).filter(Boolean).join("\n\n");
    /* بخش کوتاه بین چند آزمون خرد نمی‌شود؛ هر آزمون همه‌ی همان بخش را می‌گیرد */
    const slices = byFile ? files.map((f) => f.text) : cut && all.length / nExams < 1500 ? Array.from({ length: nExams }, () => all) : fzSplit(all, nExams);
    return slices.map((s, i) => ({ n: i + 1, count: count, fileName: byFile ? fzBase(files[i].name) : "", calls: fzCalls(s, count) }));
  }

  /* ---- وضعیت ساخت: همه‌چیز روی سرور (دیتابیس) است. مرورگر فقط می‌پرسد و نشان می‌دهد و چیزی در حافظه‌ی مرورگر نگه نمی‌دارد. ---- */
  const FJ = { data: null, subs: new Set(), pill: null, timer: 0, busy: null, hide: new Set(), marked: new Set(), up: false };
  const fjActive = (j) => !!j && (j.status === "queued" || j.status === "running");
  const fzStats = (d) => {
    const ex = (d && d.exams) || [];
    const ok = ex.filter((e) => e.status === "ok").length;
    const fail = ex.filter((e) => e.status === "fail" || e.status === "cancelled").length;
    return { ok: ok, fail: fail, total: ex.length, left: ex.filter((e) => e.status === "wait" || e.status === "run").length };
  };
  const fzOnLeave = (e) => { e.preventDefault(); e.returnValue = ""; return ""; };
  const fzHere = () => /^\/create\/files(\/|$)/.test(curPath().split("?")[0]);

  function fzEmit(prev) {
    FJ.subs.forEach((f) => { try { f(FJ.data, prev); } catch (e) { console.error("fz sub", e); } });
    fzPillPaint();
  }
  async function fzPoll() {
    const t = tokenOf();
    if (!t) { const had = FJ.data; FJ.data = null; if (had) fzEmit(had); return null; }
    if (FJ.busy) return FJ.busy;
    FJ.busy = rpc("fj_status", { p_token: t }).then(async (r) => {
      if (tokenOf() !== t || !r || !r.ok) return FJ.data;
      await attFileFlush(r);
      if (tokenOf() !== t) return FJ.data;
      const prev = FJ.data;
      FJ.data = r;
      if (typeof r.tokens === "number") tkSet(r.tokens);
      fzEmit(prev);
      return FJ.data;
    }).catch(() => FJ.data).then((v) => { FJ.busy = null; return v; });
    return FJ.busy;
  }
  function fzSchedule() {
    clearTimeout(FJ.timer);
    FJ.timer = 0;
    if (!tokenOf()) return;
    const act = fjActive(FJ.data && FJ.data.job);
    const ms = act ? (fzHere() ? 3000 : 6000) : (document.hidden ? 90000 : 30000);
    FJ.timer = setTimeout(async () => { await fzPoll(); fzSchedule(); }, ms);
  }
  async function fzSync() {
    clearTimeout(FJ.timer);
    FJ.timer = 0;
    if (!tokenOf()) { FJ.data = null; fzPillPaint(); return; }
    await fzPoll();
    fzSchedule();
  }
  function fzMarkSeen(d) {
    const j = d && d.job;
    if (!j || fjActive(j) || j.seen || FJ.marked.has(j.id) || !tokenOf()) return;
    FJ.marked.add(j.id);
    rpc("fj_seen", { p_token: tokenOf(), p_job: j.id }).then(() => { if (FJ.data && FJ.data.job && FJ.data.job.id === j.id) FJ.data.job.seen = true; fzPillPaint(); }).catch(() => FJ.marked.delete(j.id));
  }

  /* ---- نوار کوچک پیشرفت روی صفحه‌های دیگر ---- */
  function fzPillPaint() {
    const d = FJ.data, j = d && d.job;
    let el = FJ.pill;
    const show = j && !fzHere() && (fjActive(j) || (!j.seen && !FJ.hide.has(j.id)));
    if (!show) { if (el) { el.remove(); FJ.pill = null; } return; }
    fzCss();
    if (!el) {
      el = document.createElement("div");
      el.className = "fz-pill";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
      FJ.pill = el;
      el.addEventListener("click", (e) => {
        if (!e.target.closest("[data-x]")) return;
        const cur = FJ.data && FJ.data.job;
        if (!cur) return;
        FJ.hide.add(cur.id);
        rpc("fj_seen", { p_token: tokenOf(), p_job: cur.id }).catch(() => {});
        fzPillPaint();
      });
    }
    const s = fzStats(d);
    const running = fjActive(j);
    const bad = !running && s.fail > 0;
    el.innerHTML = (running ? '<span class="fz-st run" aria-hidden="true"></span>' : '<span class="fz-st ' + (bad ? "fail" : "ok") + '" aria-hidden="true">' + (bad ? "!" : "✓") + "</span>") +
      "<span>" + (running ? "در حال ساخت آزمون‌ها: " + faNum(s.ok) + " از " + faNum(s.total) : faNum(s.ok) + " از " + faNum(s.total) + " آزمون ساخته شد") + "</span>" +
      '<a href="/create/files">' + (running ? "مشاهده" : "نتیجه") + "</a>" + (running ? "" : '<button type="button" data-x aria-label="بستن">×</button>');
  }
  window.addEventListener("pz:nav", () => setTimeout(() => { fzPillPaint(); fzSchedule(); }, 0));
  window.addEventListener("authchange", () => { FJ.hide.clear(); FJ.marked.clear(); fzSync(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && tokenOf()) fzSync(); });

  /* ---- نمایش پیوند «از روی موضوع / از روی فایل» بالای هر دو صفحه ---- */
  function fzSwitch(cur) {
    const a = (id, t, extra) => '<a href="' + withG("/create/" + id) + '" data-base="/create/' + id + '"' + (cur === id ? ' aria-current="page"' : "") + ">" + t + (extra || "") + "</a>";
    return '<nav class="fz-sw" aria-label="روش ساخت">' + a("ai", "از روی موضوع") + a("files", "از روی فایل", ' <span class="soon-badge ai-badge">جدید</span>') + "</nav>";
  }

  const FZ_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 7.97"/><path d="M12 20v-8m0 0-3 3m3-3 3 3"/></svg>';

  function viewFiles() {
    attCss();
    setTitle("ساخت آزمون از روی فایل");
    setTimeout(fillGroupChip, 0);
    tkSync(true);
    fzCss();
    const st = { mode: "mixed", level: "medium", count: 20, exams: 1, byFile: false };
    const pick = exPick({ files: true, total: () => exCount() * st.count, onChange: () => { if (!gone) paint(); } });
    const files = [];
    let gone = false, sending = false, uid = 0, qChain = Promise.resolve();
    const $ = (id) => document.getElementById(id);

    const seg = (name, items) =>
      '<div class="seg" role="group" data-seg="' + name + '">' +
      items.map((i) => '<button type="button" data-v="' + i[0] + '" aria-pressed="' + String(st[name] === i[0]) + '">' + i[1] + "</button>").join("") + "</div>";

    app.innerHTML =
      '<a class="back" href="' + withG("/create") + '">' + ICONS.back + " بازگشت به انتخاب مدل</a>" +
      "<h1>ساخت آزمون با هوش مصنوعی</h1>" + (createGroup ? '<div id="grpChipBox">' + groupChip(groupName(createGroup)) + "</div>" : "") +
      fzSwitch("files") +
      '<p class="muted">جزوه یا کتابتان را بدهید؛ سؤال‌ها فقط از روی همان ساخته می‌شود و مثل بقیه‌ی آزمون‌ها لینک شرکت و لینک نتایج می‌گیرید.</p>' +
      '<div id="fzRun" hidden></div>' +
      '<div id="fzFormBox">' +
      '<div class="card ai-form fz-form">' +
      '<div class="tk-strip">' + COIN + '<span class="tk-strip-t">موجودی شما: <b data-tk>' + tkTxt() + '</b> پولک</span><a class="tk-strip-a" href="/tokens">خرید پولک</a></div>' +
      '<label id="fzFl">فایل‌ها</label>' +
      '<div class="fz-drop" id="fzDrop" tabindex="0" role="button" aria-labelledby="fzFl fzDt">' + FZ_UP +
      '<strong id="fzDt">فایل‌ها را اینجا رها کنید یا برای انتخاب بزنید</strong>' +
      "<small>PDF، Word (docx) یا متن · تا " + faNum(FZ.maxFiles) + " فایل · هر فایل تا " + faNum(Math.round(FZ.maxBytes / 1048576)) + " مگابایت</small></div>" +
      '<input type="file" id="fzIn" multiple accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden>' +
      '<ul class="fz-list" id="fzList" aria-live="polite"></ul>' +
      '<p class="fz-sum" id="fzSum" hidden></p>' +
      '<label for="fzName">نام آزمون <small class="hint">(اختیاری)</small></label><input id="fzName" type="text" maxlength="120" autocomplete="off" placeholder="اگر خالی بماند، هوش مصنوعی نام می‌گذارد">' +
      '<label for="fzFocus">روی کدام بخش تمرکز کنیم؟ <small class="hint">(اختیاری)</small></label><input id="fzFocus" type="text" maxlength="200" autocomplete="off" placeholder="مثلاً: فقط فصل ۲ و ۳">' +
      '<label for="fzNotes">توضیحات بیشتر <small class="hint">(اختیاری)</small></label><textarea id="fzNotes" rows="2" maxlength="2000" style="min-height:84px;line-height:1.8" placeholder="مثلاً: سؤال‌ها مفهومی باشند و از مسئله‌ها بیشتر بپرس"></textarea>' +
      pick.html() +
      '<label>مدل سؤال‌ها</label>' + seg("mode", [["tf", "درست / نادرست"], ["mcq", "تستی"], ["mixed", "مخلوط"]]) +
      '<label>درجه‌ی سختی</label>' + seg("level", [["easy", "آسان"], ["medium", "متوسط"], ["hard", "سخت"]]) +
      '<label for="fzCount">تعداد سؤال در هر آزمون</label><div class="stepper"><button type="button" id="fzCm" aria-label="کمتر">−</button><input id="fzCount" type="text" inputmode="numeric" value="' + faNum(st.count) + '" aria-label="تعداد سؤال"><button type="button" id="fzCp" aria-label="بیشتر">+</button></div>' +
      '<details class="fz-multi" id="fzMulti"><summary>ساخت چند آزمون از این فایل‌ها</summary><div class="fz-multi-b">' +
      '<label for="fzEx">تعداد آزمون</label><div class="stepper"><button type="button" id="fzEm" aria-label="کمتر">−</button><input id="fzEx" type="text" inputmode="numeric" value="' + faNum(st.exams) + '" aria-label="تعداد آزمون"><button type="button" id="fzEp" aria-label="بیشتر">+</button></div>' +
      '<label class="fz-chk" id="fzByW" hidden><input type="checkbox" id="fzBy"><span id="fzByT">هر فایل یک آزمون جدا</span></label>' +
      '<p class="hint" style="margin:10px 0 0">متن به بخش‌های مساوی تقسیم می‌شود و هر آزمون از بخش خودش ساخته می‌شود تا سؤال‌ها تکراری نباشند. ساخت چند آزمون چند دقیقه طول می‌کشد.</p>' +
      "</div></details>" +
      durHtml(["none", "auto", "set"], "none", 15) +
      attHtml(null, true) +
      '<p class="tk-cost" id="fzCost" aria-live="polite"></p><p class="fz-warn" id="fzWarn" hidden></p>' +
      "</div>" +
      '<div id="fzMsg"></div>' +
      '<div class="actions"><a class="btn ghost" href="' + withG("/create") + '">' + ICONS.back + ' بازگشت</a><button class="btn" id="fzGo" type="button" disabled>' + ICONS.spark + ' <span id="fzGoT">ساخت آزمون و دریافت لینک</span><span class="go-cost" id="fzGoCost"></span></button></div>' +
      "</div>";

    const msg = $("fzMsg");
    pick.bind(app);
    const fail = (t, extra) => { msg.innerHTML = '<div class="err" role="alert">' + esc(t) + (extra || "") + "</div>"; };
    const durCtl = durBind(app, "none", 15, null);
    const attCtl = attBind(app, null, null);
    app.querySelectorAll(".seg[data-seg]").forEach((g) => {
      g.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        st[g.dataset.seg] = b.dataset.v;
        g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      });
    });

    /* ---- فایل‌ها ---- */
    const okFiles = () => files.filter((f) => f.status === "ok");
    const numOf = (el, dflt) => {
      const t = el.value.replace(/[۰-۹]/g, (d) => String(FA.indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "");
      return t ? parseInt(t, 10) : dflt;
    };
    const listEl = $("fzList"), sumEl = $("fzSum"), drop = $("fzDrop"), fin = $("fzIn");

    const rowHtml = (f) => {
      const ext = FZ_EXT[fzExt(f.name)] || "؟";
      const cls = f.status === "err" ? "er" : ext === "PDF" ? "pdf" : ext === "DOCX" ? "docx" : "txt";
      const meta = f.status === "read" ? "در حال خواندن…" : f.status === "err" ? esc(f.err) : fzSize(f.size) + " · " + fmtN(f.text.length) + " کاراکتر · حدود " + faNum(f.pages) + " صفحه";
      return '<li class="fz-it" data-id="' + f.id + '"><span class="fz-ic ' + cls + '" aria-hidden="true">' + (f.status === "err" ? "!" : ext) + "</span>" +
        '<span><span class="fz-n" dir="auto">' + esc(f.name) + '</span><span class="fz-m' + (f.status === "err" ? " er" : "") + '">' + meta + "</span>" +
        (f.status === "read" ? '<span class="fz-pg"><i style="--v:' + (f.prog || 0.05) + '"></i></span>' : "") + "</span>" +
        '<button type="button" class="fz-x" data-rm="' + f.id + '" aria-label="حذف ' + esc(f.name) + '">×</button></li>';
    };
    const paintList = () => {
      listEl.innerHTML = files.map(rowHtml).join("");
      drop.classList.toggle("off", files.length >= FZ.maxFiles);
      paint();
    };
    const paintProg = (f) => {
      const li = listEl.querySelector('[data-id="' + f.id + '"] .fz-pg i');
      if (li) li.style.setProperty("--v", String(Math.max(0.05, f.prog || 0)));
    };

    const addFiles = (list) => {
      msg.innerHTML = "";
      const arr = Array.prototype.slice.call(list || []);
      let skipped = 0, dup = 0;
      arr.forEach((file) => {
        if (files.length >= FZ.maxFiles) { skipped++; return; }
        if (files.some((f) => f.name === file.name && f.size === file.size)) { dup++; return; }
        const f = { id: "f" + (++uid), name: file.name, size: file.size, status: "read", text: "", pages: 0, err: "", prog: 0.05, file: file };
        files.push(f);
        qChain = qChain.then(async () => {
          if (gone || files.indexOf(f) < 0) return;
          try {
            const r = await fzReadFile(file, (p) => { f.prog = p; paintProg(f); });
            if (gone || files.indexOf(f) < 0) return;
            const total = okFiles().reduce((s, x) => s + x.text.length, 0) + r.text.length;
            if (total > FZ.maxChars) throw new Error("حجم کل متن فایل‌ها بیش از حد است؛ فایل کمتری بدهید.");
            f.text = r.text; f.pages = r.pages; f.pageOff = r.pageOff; f.pageDiff = r.pageDiff; f.status = "ok";
          } catch (e) {
            f.status = "err"; f.err = (e && e.message) || "خواندن فایل ممکن نشد.";
          }
          if (!gone) paintList();
        });
      });
      if (skipped) fail("حداکثر " + faNum(FZ.maxFiles) + " فایل می‌شود داد.");
      else if (dup) fail("این فایل قبلاً اضافه شده است.");
      paintList();
    };
    drop.addEventListener("click", () => { if (files.length < FZ.maxFiles) fin.click(); });
    drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); drop.click(); } });
    fin.addEventListener("change", () => { addFiles(fin.files); fin.value = ""; });
    ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", (e) => { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
    const onWinDrop = (e) => { if (e.target && e.target.closest && !e.target.closest("#fzDrop") && document.getElementById("fzDrop")) e.preventDefault(); };
    window.addEventListener("dragover", onWinDrop);
    window.addEventListener("drop", onWinDrop);
    listEl.addEventListener("click", (e) => {
      const b = e.target.closest("[data-rm]");
      if (!b) return;
      const i = files.findIndex((f) => f.id === b.dataset.rm);
      if (i >= 0) { files.splice(i, 1); msg.innerHTML = ""; paintList(); }
    });

    /* ---- هزینه و آماده‌بودن ---- */
    const exCount = () => (st.byFile ? okFiles().length : Math.min(FZ.maxExams, Math.max(1, st.exams)));
    let canGo = false;
    function paint() {
      const ok = okFiles(), reading = files.some((f) => f.status === "read");
      const chars = ok.reduce((s, f) => s + f.text.length, 0);
      sumEl.hidden = !ok.length;
      if (ok.length) sumEl.innerHTML = "مجموع متن: <b>" + fmtN(chars) + " کاراکتر</b> (حدود " + faNum(Math.max(1, Math.round(chars / 1800))) + " صفحه) از " + faNum(ok.length) + " فایل";
      /* گزینه‌ی «هر فایل یک آزمون» فقط وقتی دو فایل یا بیشتر هست */
      const byW = $("fzByW");
      byW.hidden = ok.length < 2;
      if (ok.length < 2 && st.byFile) { st.byFile = false; $("fzBy").checked = false; }
      $("fzByT").textContent = "هر فایل یک آزمون جدا (" + faNum(ok.length) + " آزمون)";
      $("fzEx").disabled = st.byFile; $("fzEm").disabled = st.byFile; $("fzEp").disabled = st.byFile;
      $("fzEx").value = faNum(exCount());
      const n = exCount(), c = st.count, p = pick.price(), qcost = n * c * p, fee = fzFeeSum(ok), total = qcost + fee, b = tk.bal;
      const calls = n * Math.ceil(c / FZ.perCall);
      const mins = Math.max(1, Math.ceil((calls * FZ.secPerCall) / 60));
      const low = b != null && b < total;
      const cost = $("fzCost");
      cost.className = "tk-cost" + (low ? " low" : "");
      cost.innerHTML = low
        ? "برای " + (fee ? "پردازش فایل (" + faNum(fee) + " پولک) و " : "") + faNum(n * c) + " سؤال با «" + "<bdi>" + esc(pick.name()) + "</bdi>" + "»، " + faNum(total) + " پولک لازم است و موجودی شما " + faNum(b) + " پولک است. تعداد سؤال یا آزمون را کمتر کنید، مدل ارزان‌تر بردارید یا " + '<a href="/tokens">پولک بخرید</a>.'
        : (fee ? "پردازش فایل‌ها: " + faNum(fee) + " پولک (هر ۲ مگابایت ۱ پولک) + ساخت " + faNum(n * c) + " سؤال: " + faNum(qcost) + " پولک = <b>" + faNum(total) + " پولک</b>"
          : n > 1 ? faNum(n) + " آزمون × " + faNum(c) + " سؤال × " + faNum(p) + " پولک = <b>" + faNum(total) + " پولک</b>" : "هر سؤال با «" + "<bdi>" + esc(pick.name()) + "</bdi>" + "» " + faNum(p) + " پولک است؛ این آزمون <b>" + faNum(c * p) + " پولک</b> مصرف می‌کند.") +
          (ok.length ? " زمان ساخت: حدود " + faNum(mins) + " دقیقه (تخمینی)." : "");
      /* هشدار اگر متن برای این تعداد سؤال کم است */
      const warn = $("fzWarn");
      let w = "";
      if (ok.length) {
        const per = st.byFile ? Math.min.apply(null, ok.map((f) => f.text.length)) : chars / n;
        if (per < FZ.minChars) w = "متنِ هر آزمون خیلی کم است؛ تعداد آزمون‌ها را کمتر کنید یا فایل بیشتری بدهید.";
        else if (per < c * 150) w = "متن برای " + faNum(c) + " سؤال در هر آزمون کم است (حدود " + fmtN(Math.round(per)) + " کاراکتر)؛ ممکن است سؤال‌ها تکراری یا ضعیف شوند. تعداد سؤال یا آزمون را کمتر کنید.";
        if (!w && chars > FZ.cap * 1.2 * n && !ffNote($("fzFocus").value, $("fzNotes").value)) w = "متن شما از حدی که در هر آزمون استفاده می‌شود بلندتر است؛ از سراسر متن نمونه‌هایی برداشته می‌شود. برای پوشش کامل‌تر، چند آزمون بسازید.";
      }
      warn.hidden = !w; warn.textContent = w;
      const blocked = !ok.length || reading || (ok.length && (st.byFile ? Math.min.apply(null, ok.map((f) => f.text.length)) : chars / n) < FZ.minChars);
      canGo = !blocked;
      const go = $("fzGo");
      go.disabled = blocked || sending;
      if (!sending) {
        $("fzGoCost").textContent = " · " + faNum(total) + " پولک";
        $("fzGoT").textContent = n > 1 ? "ساخت " + faNum(n) + " آزمون" : "ساخت آزمون و دریافت لینک";
      }
    }
    const setCount = (v) => { st.count = Math.min(FZ.maxQ, Math.max(1, v)); $("fzCount").value = faNum(st.count); paint(); };
    const setEx = (v) => { st.exams = Math.min(FZ.maxExams, Math.max(1, v)); $("fzEx").value = faNum(st.exams); paint(); };
    $("fzCm").addEventListener("click", () => setCount(numOf($("fzCount"), st.count) - 1));
    $("fzCp").addEventListener("click", () => setCount(numOf($("fzCount"), st.count) + 1));
    $("fzCount").addEventListener("blur", () => setCount(numOf($("fzCount"), st.count)));
    $("fzCount").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } });
    $("fzEm").addEventListener("click", () => setEx(numOf($("fzEx"), st.exams) - 1));
    $("fzEp").addEventListener("click", () => setEx(numOf($("fzEx"), st.exams) + 1));
    $("fzEx").addEventListener("blur", () => setEx(numOf($("fzEx"), st.exams)));
    $("fzEx").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } });
    $("fzBy").addEventListener("change", (e) => { st.byFile = e.target.checked; paint(); });
    const onTk = () => paint();
    window.addEventListener("tkchange", onTk);

    /* ---- نمایش پیشرفت/نتیجه (از روی وضعیتی که سرور می‌دهد) ---- */
    const runBox = $("fzRun"), formBox = $("fzFormBox");
    const view = { showId: "", decided: false, dismissed: "", sig: "" };
    const retryable = (d) => {
      const j = d && d.job;
      if (!j || fjActive(j) || !fzStats(d).fail) return false;
      return j.finished && Date.now() - new Date(j.finished).getTime() < 86400000;
    };
    const exRow = (ex, d) => {
      const multi = d.exams.length > 1;
      const label = ex.status === "ok" && ex.title ? esc(ex.title) : (multi ? "آزمون " + faNum(ex.n) + (ex.file ? " — " + esc(ex.file) : "") : "آزمون");
      let sub = "";
      if (ex.status === "run") sub = "در حال ساخت… (بخش " + faNum(Math.min(ex.done + 1, ex.calls)) + " از " + faNum(ex.calls) + ")";
      else if (ex.status === "ok") sub = faNum(ex.got) + " سؤال" + (ex.partial ? " (از " + faNum(ex.count) + " خواسته‌شده؛ پولک مابقی برگشت)" : "");
      else if (ex.status === "wait") sub = "در صف";
      else if (ex.status === "cancelled") sub = "لغو شد؛ پولکش برگشت";
      const mk = ex.status === "ok" ? '<span class="fz-st ok" aria-hidden="true">✓</span>' : (ex.status === "fail" || ex.status === "cancelled") ? '<span class="fz-st fail" aria-hidden="true">!</span>' : ex.status === "run" ? '<span class="fz-st run" aria-hidden="true"></span>' : '<span class="fz-st" aria-hidden="true"></span>';
      const right = ex.status === "ok" && ex.id ? '<a class="btn small ghost" href="/m/' + encodeURIComponent(ex.id) + '">مدیریت آزمون</a>' : "";
      const subHtml = ex.status === "fail" ? '<small class="er">' + esc(ex.err || "ساخته نشد") + " (پولکش برگشت)</small>" : "<small>" + sub + "</small>";
      return '<li class="fz-e ' + ex.status + '">' + mk + '<span class="t">' + label + subHtml + "</span>" + right + "</li>";
    };
    const hold = (t) => { runBox.hidden = false; formBox.hidden = true; runBox.innerHTML = '<div class="card fz-run"><p class="muted" style="margin:0">' + t + "</p></div>"; };
    function paintRun(d, note) {
      if (gone) return;
      const j = d && d.job;
      if (!j || view.showId !== j.id) { view.sig = ""; runBox.hidden = true; formBox.hidden = false; return; }
      runBox.hidden = false; formBox.hidden = true;
      const sig = JSON.stringify([view.showId, d.job, d.exams]);
      if (!note && view.sig === sig && $("fzNote")) return;
      view.sig = sig;
      const s = fzStats(d);
      const running = fjActive(j);
      const pct = s.total ? s.ok / s.total : 0;
      let title;
      if (running) title = j.cancel ? "در حال توقف…" : "در حال ساخت آزمون" + (s.total > 1 ? "‌ها" : "") + "…";
      else if (j.status === "cancelled" || (j.cancel && s.fail)) title = "ساخت متوقف شد";
      else if (s.fail && !s.ok) title = "ساخت آزمون ناموفق بود";
      else if (s.fail) title = faNum(s.ok) + " آزمون ساخته شد و " + faNum(s.fail) + " ناموفق بود";
      else title = s.total > 1 ? "همه‌ی " + faNum(s.total) + " آزمون آماده شد" : "آزمون آماده شد";
      const keepOpen = runBox.querySelector("#fzNote");
      runBox.innerHTML =
        '<div class="card fz-run"><h2>' + title + "</h2>" +
        '<div class="fz-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(pct * 100) + '"><i style="--v:' + pct + '"></i></div>' +
        '<p class="fz-stat"><b>' + faNum(s.ok) + "</b> از " + faNum(s.total) + " آزمون آماده است · " + faNum(j.spent) + " پولک مصرف شد</p>" +
        '<div id="fzNote">' + (note || (keepOpen ? keepOpen.innerHTML : "")) + "</div>" +
        '<ul class="fz-ex">' + d.exams.map((ex) => exRow(ex, d)).join("") + "</ul>" +
        (running ? '<p class="hint" style="margin:12px 0 0">ساخت روی سرور انجام می‌شود. می‌توانید به بخش‌های دیگر بروید یا مرورگر را ببندید و بعداً برگردید؛ هیچ چیزی از بین نمی‌رود.</p>' : "") +
        '<div class="actions" style="margin-top:14px">' +
        (running ? '<button class="btn ghost danger" id="fzStop" type="button"' + (j.cancel ? " disabled" : "") + ">توقف ساخت</button>"
          : (s.fail && retryable(d) ? '<button class="btn" id="fzRetry" type="button">تلاش دوباره برای ' + faNum(s.fail) + " آزمون</button>" : "") +
            '<a class="btn ghost" href="/">آزمون‌های من</a><button class="btn ghost" id="fzNew" type="button">ساخت آزمون تازه</button>') +
        "</div></div>";
      const noteBox = $("fzNote");
      const say = (t, extra) => { noteBox.innerHTML = '<div class="err" role="alert" style="margin:12px 0 0">' + esc(t) + (extra || "") + "</div>"; };
      const stop = $("fzStop");
      if (stop) stop.addEventListener("click", async () => {
        stop.disabled = true;
        try { await rpc("fj_cancel", { p_token: tokenOf(), p_job: j.id }); } catch (e) { say((e && e.message) || "توقف انجام نشد."); stop.disabled = false; return; }
        fzPoll();
      });
      const retry = $("fzRetry");
      if (retry) retry.addEventListener("click", async () => {
        retry.disabled = true;
        let r;
        try { r = await rpc("fj_retry", { p_token: tokenOf(), p_job: j.id }); } catch (e) { say((e && e.message) || "خطا در ارتباط با سرور."); retry.disabled = false; return; }
        if (r && r.ok) { if (typeof r.tokens === "number") tkSet(r.tokens); fzSync(); return; }
        retry.disabled = false;
        const er = r && r.error;
        if (er === "insufficient") { if (typeof r.tokens === "number") tkSet(r.tokens); say("پولک شما کافی نیست؛ این کار " + faNum(r.need) + " پولک می‌خواهد و موجودی شما " + faNum(r.tokens) + " است.", ' <a class="err-a" href="/tokens">خرید پولک</a>'); }
        else if (er === "expired") say("متن فایل‌ها از سرور پاک شده است؛ لطفاً فایل‌ها را دوباره بدهید و از اول بسازید.");
        else if (er === "busy") say("یک ساخت دیگر در جریان است.");
        else if (er === "no_session") say("نشست شما تمام شده است؛ دوباره وارد حساب شوید.");
        else say("تلاش دوباره ممکن نشد.");
      });
      const nw = $("fzNew");
      if (nw) nw.addEventListener("click", () => { view.dismissed = j.id; view.showId = ""; paintRun(FJ.data); window.scrollTo({ top: 0 }); });
    }
    const sub = (d, prev) => {
      if (gone) return;
      const j = d && d.job;
      if (!view.decided) {
        view.decided = true;
        if (j && (fjActive(j) || !j.seen || retryable(d)) && view.dismissed !== j.id) view.showId = j.id;
      }
      if (j && view.showId === j.id && !fjActive(j)) {
        /* اگر فقط یک آزمون بود و جلوی چشم ما تمام شد، مثل ساخت عادی مستقیم به صفحه‌ی آزمون می‌رویم */
        const was = prev && prev.job && prev.job.id === j.id && fjActive(prev.job);
        if (was && d.exams.length === 1 && d.exams[0].status === "ok" && d.exams[0].id) {
          tkLast = { used: j.spent, bal: tk.bal };
          fzMarkSeen(d);
          go("/m/" + encodeURIComponent(d.exams[0].id) + "?new=1");
          return;
        }
        fzMarkSeen(d);
      }
      paintRun(d);
    };
    FJ.subs.add(sub);

    /* ---- شروع: ارسال متن به دیتابیس و سپردن کار به سرور ---- */
    const goBtn = $("fzGo");
    let fzAsk = false;
    const exSig = () => JSON.stringify([okFiles().map((f) => f.id), files.length, $("fzFocus").value, $("fzNotes").value, exCount(), st.count, st.byFile, pick.id()]);
    async function startJob() {
      msg.innerHTML = "";
      if (sending || FJ.up || !canGo || fzAsk) return;
      const ok = okFiles();
      if (!ok.length) return fail("اول یک فایل بدهید.");
      st.count = Math.min(FZ.maxQ, Math.max(1, numOf($("fzCount"), st.count)));
      const n = exCount(), qcost = n * st.count * pick.price(), fee = fzFeeSum(ok), total = qcost + fee;
      if (tk.bal != null && tk.bal < total) return fail("پولک شما کافی نیست؛ موجودی شما " + faNum(tk.bal) + " پولک است و این کار " + faNum(total) + " پولک می‌خواهد.", ' <a class="err-a" href="/tokens">خرید پولک</a>');
      if (fjActive(FJ.data && FJ.data.job)) { view.showId = FJ.data.job.id; paintRun(FJ.data); return; }
      fzAsk = true;
      let agreed = false, src = ok, part = null;
      try {
        /* اول توضیح کاربر خوانده و جای همان بخش در فایل پیدا می‌شود؛ پیش از تأیید و کم شدن پولک */
        const note = ffNote($("fzFocus").value, $("fzNotes").value);
        if (note) {
          const t1 = $("fzGoT").textContent, c1 = $("fzGoCost").textContent, n1 = exSig();
          $("fzGoT").textContent = "در حال پیدا کردن بخش…"; $("fzGoCost").textContent = ""; goBtn.disabled = true;
          let r;
          try { r = await ffLocate(note, ok); } catch (e) { console.error("focus", e); r = { st: "err", msg: "پیدا کردن این بخش ممکن نشد؛ دوباره تلاش کنید." }; }
          if (gone) return;
          $("fzGoT").textContent = t1; $("fzGoCost").textContent = c1; goBtn.disabled = false;
          if (n1 !== exSig()) { paint(); return fail("فایل‌ها یا تنظیمات وسط کار عوض شد؛ دوباره دکمه‌ی ساخت را بزنید."); }
          if (r.st === "err") return fail(r.msg);
          if (r.st === "none") return fail("«" + note.slice(0, 60) + "» را در " + (ok.length > 1 ? "این فایل‌ها" : "این فایل") + " پیدا نکردیم، پولکی کم نشد. لطفاً اطلاعات را بررسی کنید.");
          if (r.st === "ok") {
            const cuts = ok.map((f, i) => Object.assign({}, f, { text: ffCut(f, r.ranges[i]) }));
            const lack = st.byFile ? ok.filter((f, i) => cuts[i].text.length < FZ.minChars) : [];
            if (lack.length) return fail("«" + note.slice(0, 60) + "» را در فایل «" + lack[0].name + "» پیدا نکردیم، پولکی کم نشد. لطفاً اطلاعات را بررسی کنید.");
            if (cuts.reduce((s, f) => s + f.text.length, 0) < FZ.minChars) return fail("متن «" + note.slice(0, 60) + "» برای ساخت آزمون خیلی کوتاه است؛ بخش بزرگ‌تری بنویسید.");
            src = cuts;
            part = [];
            ok.forEach((f, i) => {
              if (!cuts[i].text) return;
              const pg = ffPages(f, r.ranges[i]);
              part.push({ t: note.slice(0, 80) + (ok.length > 1 ? "؛ " + f.name : "") + (pg.length ? "؛ صفحه‌ی " + pg.slice(0, 4).map(ffNums).join(" و ") + (pg.length > 4 ? " و …" : "") : ""), s: cuts[i].text.slice(0, 90).replace(/\s+/g, " ").trim().replace(/ [^ ]*$/, "") + "…" });
            });
          }
        }
        agreed = await fzConfirm({
          part: part,
          files: ok.map((f) => ({ name: f.name, size: f.file ? f.file.size : 0, fee: fzFee(f) })), fee: fee,
          exams: n, count: st.count, unit: pick.price(), model: pick.name(), qcost: qcost, total: total, bal: tk.bal,
        });
      } finally { fzAsk = false; }
      if (!agreed) return;
      const dm = durCtl.mode();
      const plan = fzPlan(src, n, st.byFile, st.count, !!part);
      const params = {
        mode: st.mode, level: st.level, focus: ffNote($("fzFocus").value, $("fzNotes").value).slice(0, 200), notes: $("fzNotes").value.trim().slice(0, 2000), name: $("fzName").value.trim().slice(0, 120),
        fallback: ok.length === 1 ? fzBase(ok[0].name) || "آزمون" : "آزمون از روی فایل‌ها",
        by_file: st.byFile, ai: pick.id(), group: createGroup || "", dur_mode: dm, dur_min: dm === "set" ? durCtl.min() : 0,
      };
      const exams = plan.map((ex) => ({
        count: ex.count, file_name: ex.fileName || "",
        calls: ex.calls.map((c) => ({ count: c.count, parts: Math.max(1, Math.ceil(c.text.length / FZ.chunk)) })),
      }));
      const tasks = [];
      plan.forEach((ex) => ex.calls.forEach((c, ci) => {
        const np = Math.max(1, Math.ceil(c.text.length / FZ.chunk));
        for (let p = 0; p < np; p++) tasks.push({ n: ex.n, call: ci, part: p, text: c.text.slice(p * FZ.chunk, (p + 1) * FZ.chunk) });
      }));
      const explain = (er, r) => {
        if (er === "no_session") return "نشست شما تمام شده است؛ دوباره وارد حساب شوید.";
        if (er === "busy") return "یک ساخت دیگر در جریان است.";
        if (er === "group") return "گروه پیدا نشد یا شما مالک یا مدیر آن نیستید.";
        if (er === "model") return "این مدل هوش مصنوعی الان در دسترس نیست؛ مدل دیگری انتخاب کنید.";
        if (er === "incomplete" || er === "no_files") return "ارسال کامل نشد؛ دوباره تلاش کنید.";
        if (er === "bad_text" || er === "bad_request") return "درخواست نامعتبر بود؛ فایل‌ها یا تنظیمات را بررسی کنید.";
        return "ساخت شروع نشد. دوباره تلاش کنید.";
      };
      sending = true; FJ.up = true;
      window.addEventListener("beforeunload", fzOnLeave);
      goBtn.disabled = true; pick.lock(true);
      const setGo = (t) => { $("fzGoT").textContent = t; $("fzGoCost").textContent = ""; };
      setGo("در حال ارسال فایل‌ها…");
      const dis = [drop, listEl];
      dis.forEach((e) => e.style.pointerEvents = "none");
      try {
        const t0 = tokenOf();
        if (!t0) throw { soft: "نشست شما تمام شده است؛ دوباره وارد حساب شوید." };
        /* فایل‌های اصلی در دیتابیس ذخیره می‌شود (هم برای محاسبه‌ی هزینه‌ی پردازش و هم برای صفحه‌ی نتایج)؛ اگر ذخیره نشد، ساخت شروع نمی‌شود */
        const stored = new Map();
        const sfChunk = 300 * 1024;
        const b64Of = (blob) => new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result).split(",")[1] || "");
          fr.onerror = () => rej(new Error("read"));
          fr.readAsDataURL(blob);
        });
        const sfCall = async (name, args) => {
          let lastE = null;
          for (let a = 0; a < 3; a++) {
            try { return await rpc(name, args); } catch (e) { lastE = e; await fzSleep(800 * (a + 1)); }
          }
          throw lastE;
        };
        const upTotal = ok.reduce((sum, f) => sum + (f.file ? f.file.size : 0), 0) || 1;
        let upDone = 0;
        for (const f of ok) {
          if (!f.file) continue;
          try {
            const parts = Math.max(1, Math.ceil(f.file.size / sfChunk));
            const b = await sfCall("sf_begin", { p_token: tokenOf(), p_name: f.name, p_mime: f.file.type || "application/octet-stream", p_size: f.file.size, p_parts: parts });
            if (!b || !b.ok) { if (b && b.error === "no_session") throw { soft: explain("no_session") }; continue; }
            let good = true;
            for (let p = 0; p < parts && good; p++) {
              const blob = f.file.slice(p * sfChunk, Math.min(f.file.size, (p + 1) * sfChunk));
              const r = await sfCall("sf_put", { p_token: tokenOf(), p_file: b.id, p_part: p, p_data: await b64Of(blob) });
              if (!r || !r.ok) { good = false; break; }
              upDone += blob.size;
              setGo("در حال ارسال فایل‌ها… " + faNum(Math.min(99, Math.round((upDone / upTotal) * 100))) + "٪");
            }
            if (good) stored.set(f, b.id);
          } catch (e) { if (e && e.soft) throw e; }
        }
        const miss = ok.find((f) => f.file && !stored.has(f));
        if (miss) throw { soft: "ارسال فایل «" + miss.name + "» کامل نشد؛ اتصال اینترنت را بررسی و دوباره تلاش کنید." };
        exams.forEach((ex, i) => {
          const list = st.byFile ? [ok[i]] : ok;
          const ids = list.map((f) => stored.get(f)).filter(Boolean);
          if (ids.length) ex.files = ids;
        });
        const cr = await rpc("fj_create", { p_token: t0, p_params: params, p_exams: exams });
        if (!cr || !cr.ok) {
          if (cr && cr.error === "busy") fzPoll();
          throw { soft: explain(cr && cr.error, cr) };
        }
        if (attCtl.value() && cr.id) attPend.set("f:" + cr.id, attCtl.value());
        let next = 0, done = 0, bad = null;
        const put = async (t) => {
          let last = "";
          for (let a = 0; a < 4; a++) {
            if (bad) return;
            try {
              const r = await rpc("fj_put", { p_token: tokenOf(), p_job: cr.id, p_n: t.n, p_call: t.call, p_part: t.part, p_text: t.text });
              if (r && r.ok) return;
              last = (r && r.error) || "";
              if (last === "no_session" || last === "not_found" || last === "bad_request" || last === "bad_text") break;
            } catch (e) { last = "net"; }
            await fzSleep(900 * (a + 1));
          }
          bad = bad || (last === "net" ? "ارتباط با سرور قطع شد؛ اتصال اینترنت را بررسی و دوباره تلاش کنید." : explain(last));
        };
        const worker = async () => {
          while (!bad && next < tasks.length) {
            const t = tasks[next++];
            await put(t);
            done++;
            setGo("در حال ارسال فایل‌ها… " + faNum(Math.round((done / tasks.length) * 100)) + "٪");
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        if (bad) throw { soft: bad };
        setGo("در حال شروع ساخت…");
        let sr = null;
        for (let a = 0; a < 3 && !sr; a++) {
          try { sr = await rpc("fj_start", { p_token: tokenOf(), p_job: cr.id }); } catch (e) { if (a === 2) throw { soft: "ارتباط با سرور قطع شد؛ دوباره تلاش کنید." }; await fzSleep(1000 * (a + 1)); }
        }
        if (!sr || !sr.ok) {
          if (sr && sr.error === "insufficient") {
            if (typeof sr.tokens === "number") tkSet(sr.tokens);
            throw { soft: "پولک شما کافی نیست؛ این کار " + faNum(sr.need) + " پولک می‌خواهد و موجودی شما " + faNum(sr.tokens) + " است.", extra: ' <a class="err-a" href="/tokens">خرید پولک</a>' };
          }
          if (sr && sr.error === "busy") fzPoll();
          throw { soft: explain(sr && sr.error, sr) };
        }
        if (typeof sr.tokens === "number") tkSet(sr.tokens);
        view.decided = true;
        view.showId = sr.id;
        await fzSync();
        paintRun(FJ.data);
        window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
      } catch (e) {
        if (e && e.soft) fail(e.soft, e.extra);
        else fail((e && e.message) || "خطایی رخ داد؛ دوباره تلاش کنید.");
      } finally {
        sending = false; FJ.up = false; pick.lock(false);
        window.removeEventListener("beforeunload", fzOnLeave);
        dis.forEach((e) => e.style.pointerEvents = "");
        if (!gone) paint();
      }
    }
    goBtn.addEventListener("click", startJob);
    ["fzFocus", "fzNotes"].forEach((k) => $(k).addEventListener("input", () => { if (!sending && !fzAsk) paint(); }));   /* هنگام نوشتن، نه موقع کلیک بعدی: وگرنه صفحه زیر انگشت جابه‌جا می‌شود */

    /* ---- شروع نمایش: اول از سرور می‌پرسیم کار نیمه‌تمام یا نتیجه‌ی ندیده‌ای هست یا نه ---- */
    paintList();
    hold("در حال بررسی ساخت‌های قبلی…");
    let first = true;
    Promise.race([fzPoll(), fzSleep(6000)]).then(() => {
      if (gone || !first) return;
      first = false;
      if (!view.decided) { view.decided = true; const d = FJ.data, j = d && d.job; if (j && (fjActive(j) || !j.seen || retryable(d))) view.showId = j.id; }
      paintRun(FJ.data);
      if (FJ.data && FJ.data.job && view.showId === FJ.data.job.id && !fjActive(FJ.data.job)) fzMarkSeen(FJ.data);
      fzSchedule();
    });
    fzPillPaint();

    return function cleanup() {
      gone = true;
      FJ.subs.delete(sub);
      pick.destroy();
      window.removeEventListener("tkchange", onTk);
      window.removeEventListener("dragover", onWinDrop);
      window.removeEventListener("drop", onWinDrop);
      setTimeout(fzPillPaint, 0);
    };
  }

  /* ---------- پرداخت پولک (درگاه زیبال) ---------- */
  /* درگاه موقتاً خاموش است: برای روشن‌کردن دوباره فقط همین را false کنید */
  const PAY_OFF = false;
  const payFlag = {
    get() { try { return localStorage.getItem("pz.pay") || ""; } catch (e) { return ""; } },
    set(v) { try { localStorage.setItem("pz.pay", v); } catch (e) { /* ignore */ } },
    clear() { try { localStorage.removeItem("pz.pay"); } catch (e) { /* ignore */ } },
  };
  async function payCall(body) {
    const res = await fetch(cfg.SUPABASE_URL + "/functions/v1/pay", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
      body: JSON.stringify(Object.assign({ token: tokenOf() }, body)),
    });
    let d = null;
    try { d = await res.json(); } catch (e) { /* ignore */ }
    return { ok: res.ok, status: res.status, d: d };
  }
  const WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.4v.1"/></svg>';

  /* ---------- صفحه‌ی خرید پولک ---------- */
  function viewTokens(token) {
    setTitle("خرید پولک");
    tkSync(true);
    let n = 100;
    const quizzes = (v) => Math.floor(v / 10);
    const quizTxt = (v) => (quizzes(v) >= 1 ? "حدود " + faNum(quizzes(v)) + " آزمون ۱۰ سؤاله" : "کمتر از یک آزمون ۱۰ سؤاله");

    app.innerHTML =
      '<a class="back" href="/">' + ICONS.back + " بازگشت به صفحه‌ی اصلی</a>" +
      '<div class="page-head"><h1>خرید پولک</h1><a class="btn small ghost" href="/wallet">' + MENU_IC.wallet + " بخش مالی</a></div>" +
      '<p class="tkp-lead"><b>هر پولک = یک سؤال در هر آزمون</b><br>یعنی ۱۰ پولک = یک آزمون ۱۰ سؤاله، یا ۱۰ تا آزمون ۱ سؤاله.<small> (این برای مدل پایه است؛ مدل‌های قوی‌تر برای هر سؤال ۲ تا ۸ پولک می‌گیرند.)</small></p>' +
      '<p class="tkp-notes">پولک‌ها تاریخ انقضا ندارند. اگر آزمون را از روی فایل بسازید، پردازش فایل هزینه‌ی جداگانه دارد.</p>' +
      '<div class="card tkp-res" id="tkRes" role="status" aria-live="polite" hidden></div>' +
      '<div class="card tkp-buy"><h2 class="tkp-h">چند پولک می‌خواهید؟</h2>' +
      '<div class="tkp-step"><button type="button" class="tkp-sb" id="tkM" aria-label="یک پولک کمتر">−</button>' +
      '<label class="tkp-num"><input id="tkN" type="text" inputmode="numeric" autocomplete="off" aria-label="تعداد پولک"><span>پولک</span></label>' +
      '<button type="button" class="tkp-sb" id="tkP" aria-label="یک پولک بیشتر">+</button></div>' +

      '<div class="tkp-sum">' +
      '<div class="tkp-line"><span>قیمت هر پولک</span><span class="tkp-v"><b id="tkRate"></b><em class="tkp-badge" id="tkOff"></em></span></div>' +
      '<div class="tkp-line"><span>معادل</span><b id="tkEq" class="tkp-v"></b></div>' +
      '<div class="tkp-line tot"><span>مبلغ قابل پرداخت</span><span class="tkp-tot"><b id="tkTot"></b> <small>تومان</small></span></div></div>' +
      '<div class="sr-only" id="tkSr" role="status" aria-live="polite"></div>' +
      '<div class="err tkp-err" id="tkErr" role="alert" hidden></div>' +
      '<button class="btn wide tkp-pay" id="tkPay" type="button"></button></div>' +

      '<details class="card tkp-tbl"><summary>جدول قیمت <small>(هر چه بیشتر بخرید، ارزان‌تر)</small></summary><div class="tkp-rows">' +
      TK_TIERS.map((t, i) => '<div class="tkp-row" data-i="' + i + '"><span>' + TK_TIER_LBL[i] + "</span><b>" + fmtN(t[1]) + " <small>تومان برای هر پولک</small></b></div>").join("") + "</div></details>";

    const $ = (id) => document.getElementById(id);
    let paying = false, alive = true;
    const inp = $("tkN"), mBtn = $("tkM"), pBtn = $("tkP"), payB = $("tkPay");
    const el = { rate: $("tkRate"), off: $("tkOff"), eq: $("tkEq"), tot: $("tkTot"), sr: $("tkSr") };
    const rows = Array.prototype.slice.call(app.querySelectorAll(".tkp-row"));
    const en = (v) => String(v).replace(/[۰-۹]/g, (d) => String(FA.indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
    const timers = [];
    let raf = 0, srT = 0, shown = {}, lockInp = false;

    /* هر بار فقط چیزی که واقعاً عوض شده نوشته می‌شود، آن هم حداکثر یک بار در هر فریم؛ ارتفاع هیچ بخشی عوض نمی‌شود */
    const put = (key, node, val, prop) => { if (shown[key] !== val) { shown[key] = val; node[prop || "textContent"] = val; } };
    const flag = (key, node, cls, on) => { if (shown[key] !== on) { shown[key] = on; node.classList.toggle(cls, on); } };
    const lim = (key, btn, on) => { if (shown[key] !== on) { shown[key] = on; btn.setAttribute("aria-disabled", on ? "true" : "false"); btn.classList.toggle("off", on); } };
    const paint = () => {
      raf = 0;
      const ok = n >= TK_MIN_BUY;
      const rate = tkRate(Math.max(n, 1)), off = tkOffPct(Math.max(n, 1));
      if (!lockInp) put("inp", inp, n ? faNum(n) : "", "value");
      put("rate", el.rate, fmtN(rate) + " تومان");
      put("off", el.off, off > 0 ? faNum(off) + "٪ تخفیف" : "");
      flag("offOn", el.off, "on", off > 0);
      put("eq", el.eq, ok ? quizTxt(n) : "—");
      put("tot", el.tot, fmtN(ok ? tkPrice(n) : 0));
      /* با اینکه دکمه‌ها در حد مجاز غیرفعال می‌شوند، فوکوس و لمس فعلی از دست نمی‌رود (aria-disabled) */
      lim("m", mBtn, n <= TK_MIN_BUY);
      lim("p", pBtn, n >= TK_MAX_BUY);
      if (!paying) {
        payB.disabled = PAY_OFF || !ok;
        put("pay", payB, PAY_OFF ? "درگاه پرداخت به‌زودی درست می‌شود" : ok ? ICONS.spark + " پرداخت " + fmtN(tkPrice(n)) + " تومان" : "تعداد پولک را وارد کنید", "innerHTML");
      }
      const ti = tkTier(Math.max(n, 1));
      rows.forEach((r, i) => flag("row" + i, r, "on", i === ti));
    };
    const sched = () => { if (!raf) raf = requestAnimationFrame(paint); };
    /* خواننده‌ی صفحه فقط بعد از توقف عدد، یک بار مبلغ را می‌شنود (نه با هر قدم) */
    const speak = () => {
      clearTimeout(srT);
      srT = setTimeout(() => { if (alive && n >= TK_MIN_BUY) el.sr.textContent = faNum(n) + " پولک، " + fmtN(tkPrice(n)) + " تومان"; }, 700);
    };
    const setN = (v, typing) => {
      v = Math.floor(+v);
      if (!isFinite(v) || v < 0) v = 0;
      if (v > TK_MAX_BUY) v = TK_MAX_BUY;
      if (!typing && v < TK_MIN_BUY) v = TK_MIN_BUY;
      n = v;
      sched();
      speak();
    };
    const stepBy = (dir, k) => {
      const t = dir > 0 ? (Math.floor(n / k) + 1) * k : (Math.ceil(n / k) - 1) * k;
      setN(Math.max(TK_MIN_BUY, t));
    };

    inp.addEventListener("input", () => {
      const t = en(inp.value).replace(/\D/g, "").slice(0, 6);
      const p = t ? parseInt(t, 10) : 0;
      lockInp = true;                       /* وسط تایپ، متن خود کاربر دست‌نخورده می‌ماند */
      setN(p, true);
      lockInp = false;
      if (p > TK_MAX_BUY) { shown.inp = null; sched(); }
    });
    inp.addEventListener("blur", () => { setN(n); shown.inp = null; sched(); });
    inp.addEventListener("focus", () => { try { inp.select(); } catch (e) { /* ignore */ } });

    /* نگه‌داشتن + و − پشت‌سرهم و هرچه طولانی‌تر، تندتر عوض می‌کند.
       دکمه فوکوس نمی‌گیرد و حرکت لمس را نمی‌گیرد: نه صفحه بالا و پایین می‌شود، نه کیبورد باز و بسته می‌شود */
    const hold = (btn, dir) => {
      let t0 = 0, t1 = 0, since = 0, lastDown = 0, pid = null;
      const stop = () => {
        clearTimeout(t0); clearTimeout(t1); t0 = t1 = 0;
        if (pid != null) { try { btn.releasePointerCapture(pid); } catch (e) { /* ignore */ } pid = null; }
      };
      const tick = () => {
        const dt = Date.now() - since;
        stepBy(dir, dt < 1200 ? 1 : dt < 2400 ? 5 : dt < 3800 ? 10 : 50);
        if ((dir < 0 && n <= TK_MIN_BUY) || (dir > 0 && n >= TK_MAX_BUY)) { stop(); return; }
        t1 = setTimeout(tick, dt < 1200 ? 85 : 70);
      };
      btn.addEventListener("pointerdown", (e) => {
        if (e.button != null && e.button > 0) return;
        if (btn.getAttribute("aria-disabled") === "true" || paying) return;
        e.preventDefault();                 /* فوکوس و انتخاب متن نگیرد */
        lastDown = Date.now(); since = lastDown; stop();
        try { btn.setPointerCapture(e.pointerId); pid = e.pointerId; } catch (er) { pid = null; }
        stepBy(dir, 1);
        if (!((dir < 0 && n <= TK_MIN_BUY) || (dir > 0 && n >= TK_MAX_BUY))) t0 = setTimeout(tick, 420);
      });
      ["pointerup", "pointercancel", "lostpointercapture", "blur"].forEach((ev) => btn.addEventListener(ev, stop));
      btn.addEventListener("contextmenu", (e) => e.preventDefault());
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      /* کلیک با صفحه‌کلید (Enter/Space): با ماوس و لمس در pointerdown انجام شده است */
      btn.addEventListener("click", (e) => { if (e.detail === 0 && Date.now() - lastDown > 600 && !paying && btn.getAttribute("aria-disabled") !== "true") stepBy(dir, 1); });
    };
    hold(mBtn, -1);
    hold(pBtn, 1);

    /* ---- پرداخت ---- */
    const showErr = (m) => { const e = $("tkErr"); if (!e) return; e.hidden = !m; e.textContent = m || ""; };
    const busy = (on) => {
      app.querySelector(".tkp-buy").classList.toggle("busy", on);
      inp.disabled = on;
    };
    const idle = () => {
      paying = false;
      busy(false);
      payB.removeAttribute("aria-busy");
      shown.pay = null;
      sched();
    };
    let goTimer = 0;
    $("tkPay").addEventListener("click", async () => {
      if (PAY_OFF || paying || n < TK_MIN_BUY) return;
      const count = n, total = tkPrice(n);
      paying = true;
      showErr("");
      busy(true);
      const pb = payB;
      pb.disabled = true;
      pb.setAttribute("aria-busy", "true");
      shown.pay = null;
      pb.innerHTML = '<span class="spin-s" aria-hidden="true"></span> در حال انتقال به درگاه…';
      const fail = (m) => { if (!alive) return; idle(); showErr(m); };
      let r = null;
      try { r = await payCall({ action: "start", tokens: count, expect: total }); } catch (e) { r = null; }
      if (!alive) return;
      if (!r) return fail("ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.");
      const d = r.d || {};
      if (r.ok && d.ok && /^https?:\/\//i.test(String(d.url || ""))) {
        payFlag.set(String(d.order || ""));
        goTimer = setTimeout(() => { if (alive) { idle(); showErr("انتقال به درگاه انجام نشد. دوباره دکمه‌ی پرداخت را بزنید."); } }, 20000);
        location.assign(d.url);
        return;
      }
      if (r.status === 503 && d.error === "not_configured") { idle(); payInfo(count, total); return; }
      if (r.status === 409 && d.error === "price_changed") return fail("قیمت‌ها به‌روز شده است. صفحه را دوباره باز کنید و خرید را تکرار کنید.");
      if (r.status === 401) return fail("نشست شما تمام شده است. دوباره وارد حساب شوید.");
      fail(d.error || "خطایی رخ داد. دوباره تلاش کنید.");
    });
    /* برگشت با دکمه‌ی «بازگشت» مرورگر از صفحه‌ی بانک: دکمه دوباره فعال شود */
    const onShow = (e) => { if (e.persisted && paying) { clearTimeout(goTimer); idle(); } };
    window.addEventListener("pageshow", onShow);

    /* ---- نتیجه‌ی پرداخت (بعد از برگشت از بانک) ---- */
    const res = $("tkRes");
    const SPIN = '<span class="spin-s" aria-hidden="true"></span>';
    const showRes = (kind, icon, title, body, extra) => {
      res.hidden = false;
      res.className = "card tkp-res " + kind;
      res.innerHTML = '<div class="tkp-res-i" aria-hidden="true">' + icon + '</div><div class="tkp-res-t"><b>' + title + "</b>" + (body ? "<p>" + body + "</p>" : "") + (extra || "") + "</div>";
    };
    const TEL = '<a class="pay-tel sm" href="tel:+982126378190">۰۲۱-۲۶۳۷۸۱۹۰</a>';
    const sleep = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); timers.push(t); });
    const resolveOrder = async (order, fromBank) => {
      if (fromBank) showRes("wait", SPIN, "در حال تأیید پرداخت…");
      for (let i = 0; i < 4 && alive; i++) {
        let r = null;
        try { r = await payCall({ action: "status", order: order }); } catch (e) { r = null; }
        if (!alive) return;
        if (!r || !r.ok) {
          if (r && r.status === 404) { payFlag.clear(); if (fromBank) showRes("bad", WARN, "سفارش پیدا نشد", "اگر پرداخت کرده‌اید، تماس بگیرید:", TEL); return; }
        } else {
          const d = r.d || {};
          if (d.status === "paid") {
            payFlag.clear();
            if (typeof d.balance === "number") tkSet(d.balance);
            showRes("ok", ICONS.tick, "پرداخت موفق بود", faNum(d.tokens) + " پولک به حساب شما اضافه شد." + (d.ref ? '<span class="tkp-ref">کد پیگیری: <bdi dir="ltr">' + esc(d.ref) + "</bdi></span>" : ""));
            return;
          }
          if (d.status === "failed") {
            payFlag.clear();
            if (fromBank) showRes("bad", WARN, "پرداخت انجام نشد", "اگر پولی کم شده، بانک تا ۷۲ ساعت آن را برمی‌گرداند.");
            return;
          }
          if (d.status === "review") { showRes("warn", WARN, "پرداخت در حال بررسی است", "برای اضافه شدن پولک تماس بگیرید:", TEL); return; }
        }
        if (!fromBank) return;
        await sleep(2500);
      }
      if (alive && fromBank) {
        showRes("wait", WARN, "پرداخت هنوز تأیید نشده است", "اگر پول کم شده، پولک‌ها تا چند دقیقه‌ی دیگر خودکار اضافه می‌شود.", '<button class="btn small ghost tkp-go" type="button" id="tkAgain">بررسی دوباره</button>');
        const again = $("tkAgain");
        if (again) again.addEventListener("click", () => resolveOrder(order, true));
      }
    };
    if (PAY_OFF) showRes("warn", WARN, "درگاه پرداخت به‌زودی درست می‌شود", "فعلاً خرید پولک ممکن نیست. به‌زودی دوباره فعال می‌شود.");
    const qs = new URLSearchParams(location.search);
    const pm = qs.get("pay");
    if (pm !== null) {
      try { history.replaceState(null, "", location.pathname); } catch (e) { /* ignore */ }
      const o = String(qs.get("o") || "").toLowerCase();
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(o)) resolveOrder(o, true);
      else showRes("bad", WARN, "پرداخت انجام نشد", "اگر پولی کم شده، بانک تا ۷۲ ساعت آن را برمی‌گرداند.");
    } else {
      /* کاربر بعد از پرداخت از راه دیگری برگشته (مثلاً صفحه‌ی بانک را بسته) */
      const f = payFlag.get();
      if (f) resolveOrder(f, false);
    }

    setN(n);
    cancelAnimationFrame(raf); paint();          /* اولین نمایش بدون تأخیر */
    return function cleanup() {
      alive = false;
      clearTimeout(goTimer);
      timers.forEach(clearTimeout);
      window.removeEventListener("pageshow", onShow);
      cancelAnimationFrame(raf);
      clearTimeout(srT);
    };
  }

  /* پنجره‌ی پرداخت: تا وصل شدن درگاه، فقط توضیح می‌دهد (جای وصل‌کردن درگاه همین‌جاست) */
  function payInfo(count, total) {
    const prev = document.activeElement;
    const ov = document.createElement("div");
    ov.className = "modal confirm";
    ov.innerHTML =
      '<div class="modal-box confirm-box pay-box" role="dialog" aria-modal="true" aria-labelledby="pyT" aria-describedby="pyD">' +
      '<div class="pay-ic">' + COIN + "</div>" +
      '<h2 id="pyT">پرداخت آنلاین به‌زودی فعال می‌شود</h2>' +
      '<p id="pyD">درگاه پرداخت هنوز راه‌اندازی نشده است. برای خرید <b>' + fmtN(count) + " پولک (" + fmtN(total) + ' تومان)</b> می‌توانید همین حالا با ما تماس بگیرید.</p>' +
      '<a class="pay-tel" href="tel:+982126378190">۰۲۱-۲۶۳۷۸۱۹۰</a>' +
      '<div class="actions"><button class="btn" type="button" id="pyOk">باشه</button></div></div>';
    document.body.appendChild(ov);
    const prevOv = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pz:nav", close);
      document.body.style.overflow = prevOv;
      ov.remove();
      if (prev && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") {
        const f = Array.prototype.slice.call(ov.querySelectorAll("a[href],button"));
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("pz:nav", close);
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
    ov.querySelector("#pyOk").addEventListener("click", close);
    ov.querySelector("#pyOk").focus();
  }

  /* ---------- شرکت در آزمون ---------- */
  const fmtDur = (m) => {
    m = Number(m);
    if (m < 60) return faNum(m) + " دقیقه";
    const h = Math.floor(m / 60), r = m % 60;
    return faNum(h) + " ساعت" + (r ? " و " + faNum(r) + " دقیقه" : "");
  };
  const clockTxt = (sec) => {
    sec = Math.max(0, sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
    const p = (v) => (v < 10 ? "0" : "") + v;
    return faNum((h ? h + ":" + p(m) : p(m)) + ":" + p(x));
  };

  async function viewTake(id, token, again) {
    attCss();
    setTitle();
    app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
    let quiz;
    /* ظاهر آزمون هم‌زمان با خود آزمون گرفته می‌شود (نبودِ قابلیت یا خطا = ظاهر پیش‌فرض) */
    const thP = rpc("quiz_theme", { p_id: id }).then((r) => (r && typeof r === "object" ? r.theme : null), () => null);
    try { quiz = await rpc("get_quiz", { p_id: id, p_token: tokenOf() }); } catch (e) { if (token !== routeToken) return; return showError(e.message, () => viewTake(id, token)); }
    if (token !== routeToken) return;
    if (!quiz || !Array.isArray(quiz.questions)) { openDrop(id); return showError("این آزمون پیدا نشد."); }
    setTitle(quiz.title);
    const qth = await Promise.race([thP, new Promise((r) => setTimeout(() => r(null), 2500))]);
    if (token !== routeToken) return;
    qtOn(qth);
    /* آزمونی که پاسخ‌های تشریحی‌اش خودکار تصحیح می‌شود (اگر قابلیتش روی سرور نیست، همان حالت قبل می‌ماند) */
    ESAUTO[id] = false;
    if (!quiz.questions.length || hasEssayQ(quiz.questions)) {
      let ai = null;
      try { ai = await rpc("essay_ai_state", { p_id: id, p_token: tokenOf() }); } catch (e) { ai = null; }
      if (token !== routeToken) return;
      ESAUTO[id] = !!(ai && ai.auto);
    }
    /* سقف دفعات شرکت: اگر تمام شده باشد، به‌جای آزمون صفحه‌ی پایان فرصت نشان داده می‌شود (اگر قابلیتش نصب نیست، نادیده گرفته می‌شود) */
    let att = null;
    try { att = await rpc("quiz_attempts", { p_id: id, p_token: tokenOf() }); } catch (e) { att = null; }
    if (token !== routeToken) return;
    /* آزمون تشریحی: اگر قبلاً پاسخ فرستاده‌اید، وضعیت و نتیجه‌ی تصحیح نشان داده می‌شود (آزمونِ زمان‌دار تا شروع نشده سؤالی نمی‌فرستد، پس نوعش از سرور پرسیده می‌شود) */
    if (!again) {
      const known = quiz.questions.length > 0;
      const resume = known && quiz.remaining != null;
      if (!resume && (!known || quiz.questions.some((q) => q && q.type === "essay"))) {
        let mine = null;
        try { mine = await rpc("essay_mine", { p_id: id, p_token: tokenOf() }); } catch (e) { mine = null; }
        if (token !== routeToken) return;
        if (mine && mine.essay && Array.isArray(mine.submissions) && mine.submissions.length) {
          return essayStatus(quiz, mine, !(att && okAtt(att.max) && Number(att.used) >= att.max), id, token);
        }
      }
    }
    if (att && okAtt(att.max) && Number(att.used) >= att.max) { openDrop(id); return takeExhausted(quiz, att); }
    const dur = okDur(quiz.duration);
    /* آزمون زمان‌دار تا وقتی شروع نشده، سؤالی نمی‌فرستد؛ بعد از بارگذاری دوباره‌ی صفحه، همان آزمونِ در حال انجام ادامه پیدا می‌کند */
    if (dur && !(quiz.questions.length && quiz.remaining != null)) return takeIntro(quiz, id, token, dur);
    return takeRun(quiz, id, token, dur);
  }


  /* ---------- آزمونی که کاربر داده: نمره (یا وضعیت تصحیح)، مرور پاسخ‌ها، باز کردن / شرکت دوباره ---------- */
  async function viewTaken(id, token) {
    attCss();
    tdCss();
    setTitle("آزمون‌هایی که دادم");
    app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
    let d;
    try { d = await rpc("my_taken_one", { p_id: id, p_token: tokenOf() }); }
    catch (e) { if (token !== routeToken) return; return showError(e.message || "بارگذاری انجام نشد.", () => viewTaken(id, token)); }
    if (token !== routeToken) return;
    const BK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>';
    const backHtml = '<a class="tk-back" id="tdBack" href="/">' + BK + "آزمون‌های من</a>";
    const bindBack = () => {
      const b = document.getElementById("tdBack");
      if (b) b.addEventListener("click", (e) => {
        homeTabSet("taken");
        if (routePrev === "/" && history.length > 1) { e.preventDefault(); history.back(); }
      });
    };
    if (!d || !d.ok) {
      if (d && d.error === "no_session") { auth.clear(); if (token === routeToken) go("/", true); return; }
      const msg = d && d.error === "not_found" ? "این آزمون دیگر وجود ندارد؛ سازنده‌اش آن را پاک کرده است." : d && d.error === "none" ? "شما در این آزمون شرکت نکرده‌اید." : "بارگذاری انجام نشد. دوباره تلاش کنید.";
      app.innerHTML = '<div class="tk-page">' + backHtml + '<div class="card" style="margin-top:14px"><p class="muted" style="margin:0">' + esc(msg) + "</p></div></div>";
      bindBack();
      return;
    }
    setTitle(d.title || "آزمون");
    const qs = Array.isArray(d.questions) ? d.questions : [];
    const ans = Array.isArray(d.answers) ? d.answers : [];
    const mk = Array.isArray(d.marks) ? d.marks : [];
    const au = Array.isArray(d.auto) ? d.auto : [];
    const essay = !!d.essay;
    const isE = (q) => !!q && q.type === "essay";
    const done = !essay || !!d.graded;
    const n = Math.max(1, Number(d.n) || 1);
    const at = new Date(d.at);
    const when = isNaN(at) ? "" : tdDay(d.at) + "، ساعت " + faD(at, "fa-IR", { hour: "2-digit", minute: "2-digit" });
    let sc = 0, tot = 0;
    if (!essay) { sc = Number(d.score) || 0; tot = Number(d.total) || qs.length; }
    else { tot = qs.length; sc = qs.reduce((a, q, i) => a + ((isE(q) ? mk[i] : au[i]) === true ? 1 : 0), 0); }
    const autoTot = qs.filter((q) => !isE(q)).length;
    const autoOk = qs.reduce((a, q, i) => a + (!isE(q) && au[i] === true ? 1 : 0), 0);
    const pct = tot ? Math.round((sc / tot) * 100) : 0;
    const tierMsg = pct === 100 ? "بی‌نقص بود! نمره‌ی کامل" : pct >= 80 ? "عالی بود!" : pct >= 60 ? "خوب بود، کمی تا اوج مانده" : pct >= 40 ? "قابل قبول؛ با مرور بهتر می‌شود" : "بیشتر تمرین کنید، می‌توانید!";
    /* حلقه‌ی نمره بدون کاغذرنگی (این صفحه مرور است، نه لحظه‌ی ثبت) */
    const scoreCard = done
      ? '<div class="card"><p class="muted center">نمره‌ی شما</p><div class="ring-wrap"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop class="s1" offset="0"/><stop class="s2" offset="1"/></linearGradient></defs>' +
        '<circle class="ring-bg" cx="60" cy="60" r="52"/><circle class="ring-fg" id="tdRing" cx="60" cy="60" r="52" pathLength="100"/></svg>' +
        '<div class="score" data-e="1">' + faNum(sc) + " از " + faNum(tot) + '</div></div><p class="muted center">' + faNum(pct) + '٪</p><p class="tier">' + tierMsg + "</p></div>"
      : '<div class="card tk-wait"><b>در انتظار تصحیح</b><p class="muted">پاسخ‌های تشریحی شما هنوز تصحیح نشده است. وقتی تصحیح شد، نمره همین‌جا می‌آید.</p>' +
        (autoTot ? '<p class="hint">سؤال‌های تستی و درست/نادرست: ' + faNum(autoOk) + " از " + faNum(autoTot) + "</p>" : "") + "</div>";
    const qid = encodeURIComponent(d.id || id);
    const acts = d.access === false
      ? '<p class="hint">دیگر به این آزمون دسترسی ندارید؛ این آزمون مخصوص اعضای یک گروه است.</p>'
      : '<div class="actions">' +
        (d.can_again ? '<a class="btn" href="/q/' + qid + '?again=1">شرکت دوباره</a>' : "") +
        (essay || !d.can_again ? '<a class="btn' + (d.can_again ? " ghost" : "") + '" href="/q/' + qid + '">باز کردن آزمون</a>' : "") + "</div>";
    /* مرور: آزمون تستی مثل صفحه‌ی بعد از ثبت (با پاسخ درست)؛ آزمونی که سؤال تشریحی دارد مثل صفحه‌ی وضعیت تصحیح */
    const review = (q, i) => {
      if (!q) return "";
      const text = String(q.text == null ? "" : q.text);
      if (!essay) {
        const opts = Array.isArray(q.options) ? q.options : [];
        const right = Number.isInteger(q.correct) ? q.correct : -1;
        const mine = Number.isInteger(ans[i]) && ans[i] >= 0 && ans[i] < opts.length ? ans[i] : null;
        const state = mine == null ? '<span class="badge skipb">بدون پاسخ</span>' : mine === right ? '<span class="badge okb">درست</span>' : '<span class="badge badb">نادرست</span>';
        const os = opts.map((o, j) => {
          const cls = j === right ? "right" : j === mine ? "wrong" : "";
          const tag = j === right ? " ✓ پاسخ درست" : j === mine ? " ✗ پاسخ شما" : "";
          return '<div class="opt ' + cls + '"><span' + ltrOpt(o) + ">" + esc(o) + "</span><strong>" + tag + "</strong></div>";
        }).join("");
        return '<div class="card"><div class="rv-top">' + state + "</div><h2>" + faNum(i + 1) + ". " + esc(text) + "</h2>" + os + "</div>";
      }
      const m = isE(q) ? (done ? mk[i] : null) : au[i] === true || au[i] === false ? au[i] : null;
      let body;
      if (isE(q)) {
        const a = String(ans[i] == null ? "" : ans[i]);
        body = '<div class="es-a" dir="auto">' + (a.trim() ? esc(a) : '<i class="hint">پاسخی نوشته نشده</i>') + "</div>";
      } else {
        const opts = Array.isArray(q.options) ? q.options : [];
        const has = Number.isInteger(ans[i]) && ans[i] >= 0 && ans[i] < opts.length;
        body = '<div class="es-a" dir="auto">' + (has ? esc(opts[ans[i]]) : '<i class="hint">پاسخی داده نشده</i>') + "</div>";
      }
      const st = m === true ? '<span class="dq-s r-ok">✓ درست</span>' : m === false ? '<span class="dq-s r-bad">✗ نادرست</span>' : isE(q) ? '<span class="dq-s r-skip">تصحیح نشده</span>' : "";
      return '<div class="card"><div class="dq ' + (m === true ? "r-ok" : m === false ? "r-bad" : "r-skip") + '"><div class="dq-top"><span class="dq-n">' + faNum(i + 1) + '</span><span class="dq-t">' + esc(text) + "</span>" + st + "</div>" + body + "</div></div>";
    };
    app.innerHTML =
      '<div class="tk-page">' + backHtml +
      "<h1>" + esc(d.title || "") + "</h1>" +
      (d.group_name ? groupChip(d.group_name) : "") +
      '<div class="tk-meta">' + (when ? "<span>" + esc(when) + "</span>" : "") + "<span>" + faNum(n) + " بار شرکت کرده‌اید</span></div>" +
      (n > 1 ? '<p class="hint" style="margin-top:-4px">این صفحه نتیجه‌ی آخرین بار را نشان می‌دهد.</p>' : "") +
      scoreCard + acts +
      (qs.length ? "<h2>مرور پاسخ‌ها</h2>" + qs.map(review).join("") : "") +
      "</div>";
    renderMath(app);
    bindBack();
    const ring = document.getElementById("tdRing");
    if (ring) {
      if (reduceMotion()) ring.style.strokeDashoffset = String(100 - pct);
      else requestAnimationFrame(() => requestAnimationFrame(() => { if (ring.isConnected) ring.style.strokeDashoffset = String(100 - pct); }));
    }
  }

  /* ---------- آزمون تشریحی: صفحه‌ی ارسال، وضعیت و تصحیح ---------- */
  const faWhen = (v) => { const t = new Date(v); return isNaN(t) ? "" : faD(t, "fa-IR") + " — " + faD(t, "fa-IR", { hour: "2-digit", minute: "2-digit" }); };

  function showEssaySent(quiz, token, note, id) {
    const au = !!ESAUTO[id || quiz.id];
    setTitle(quiz.title);
    window.scrollTo(0, 0);
    app.innerHTML =
      (note ? '<div class="warn" role="status">' + esc(note) + "</div>" : "") +
      '<div class="card nomore es-sent" role="status">' +
      '<div class="nm-seal" aria-hidden="true">' + ICONS.tick + "</div>" +
      '<h1 class="nm-h">آزمون شما فرستاده شد</h1>' +
      '<div class="nm-orn" aria-hidden="true"><i></i><b></b><i></i></div>' +
      '<p class="nm-p q">' + (au ? "پاسخ‌های شما ثبت شد." : "پاسخ‌های شما برای سازنده‌ی آزمون ارسال شد.") + "</p>" +
      '<p class="nm-p">' + (au ? "نتیجه‌ی تصحیح را در «وضعیت آزمون» می‌بینید؛ وقتی تصحیح شد، در همین سایت هم به شما خبر می‌دهیم." : quiz.questions.some((q) => q && q.type !== "essay") ? "سؤال‌های تشریحی را سازنده‌ی آزمون تصحیح می‌کند؛ وقتی تصحیح شد در همین سایت به شما خبر می‌دهیم. نتیجه‌ی بخش تستی و درست/نادرست را همین الان در وضعیت آزمون می‌بینید." : "این آزمون خودکار تصحیح نمی‌شود. وقتی سازنده‌ی آزمون آن را تصحیح کند، در همین سایت به شما خبر می‌دهیم و نتیجه را همین‌جا می‌بینید.") + "</p>" +
      '<div class="actions"><button class="btn" type="button" id="esSt">دیدن وضعیت آزمون</button><a class="btn ghost" href="/">صفحه‌ی اصلی</a></div></div>' +
      '<div id="dnRes" aria-live="polite"></div>' +
      makeCta();
    document.getElementById("esSt").addEventListener("click", () => { viewTake(quiz.id, token); window.scrollTo(0, 0); });
    daneCard(quiz.id, token);
  }

  /* وضعیت آزمون تشریحی برای شرکت‌کننده: در انتظار تصحیح، یا نتیجه‌ی تصحیح (✓ / ✗ برای هر پاسخ) */
  function essayStatus(quiz, mine, canAgain, id, token) {
    setTitle(quiz.title);
    window.scrollTo(0, 0);
    const qs = Array.isArray(mine.questions) ? mine.questions : [];
    const subs = mine.submissions;
    const isE = (q) => !q || !q.type || q.type === "essay";   /* سرور قدیمی نوع سؤال را نمی‌فرستد: همه تشریحی */
    const hasAuto = qs.some((q) => !isE(q));
    const card = (s, k) => {
      const mk = Array.isArray(s.marks) ? s.marks : [];
      const au = Array.isArray(s.auto) ? s.auto : [];
      const done = !!s.graded_at && mk.length === qs.length;
      const ans = Array.isArray(s.answers) ? s.answers : [];
      const mOf = (i) => (isE(qs[i]) ? (done ? mk[i] : null) : au[i] === true || au[i] === false ? au[i] : null);
      const okN = qs.reduce((a, q, i) => a + (mOf(i) === true ? 1 : 0), 0);
      const autoTot = qs.filter((q) => !isE(q)).length;
      const autoOk = qs.reduce((a, q, i) => a + (!isE(q) && au[i] === true ? 1 : 0), 0);
      return '<div class="card es-st"><div class="es-st-h"><span class="es-chip ' + (done ? "done" : "pend") + '">' + (done ? ICONS.tick + " تصحیح شد" : "در انتظار تصحیح") + '</span><span class="hint">' +
        (subs.length > 1 ? "ارسال " + faNum(subs.length - k) + " · " : "") + esc(faWhen(s.created_at)) + "</span></div>" +
        (done
          ? '<p class="es-sum"><b>' + faNum(okN) + " از " + faNum(qs.length) + "</b> " + (hasAuto ? "نمره‌ی نهایی شما." : "پاسخ شما درست تشخیص داده شد.") + "</p>"
          : hasAuto
            ? '<p class="es-sum">بخش تستی و درست/نادرست: <b>' + faNum(autoOk) + " از " + faNum(autoTot) + '</b> درست.</p><p class="hint">' + (ESAUTO[id] ? "سؤال‌های تشریحی هنوز تصحیح نشده است؛ بعد از تصحیح، در همین سایت اعلان می‌گیرید." : "سؤال‌های تشریحی هنوز تصحیح نشده است؛ بعد از تصحیح سازنده، در همین سایت اعلان می‌گیرید.") + "</p>"
            : '<p class="hint">' + (ESAUTO[id] ? "تصحیح پاسخ‌ها هنوز انجام نشده است؛ بعد از تصحیح، در همین سایت اعلان می‌گیرید." : "سازنده‌ی آزمون هنوز آن را تصحیح نکرده است؛ بعد از تصحیح، در همین سایت اعلان می‌گیرید.") + "</p>") +
        qs.map((q, i) => {
          const m = mOf(i);
          let body;
          if (isE(q)) {
            const a = String(ans[i] == null ? "" : ans[i]);
            body = '<div class="es-a" dir="auto">' + (a.trim() ? esc(a) : '<i class="hint">پاسخی نوشته نشده</i>') + "</div>";
          } else {
            const opts = Array.isArray(q.options) ? q.options : [];
            const has = Number.isInteger(ans[i]) && ans[i] >= 0 && ans[i] < opts.length;
            body = '<div class="es-a" dir="auto">' + (has ? esc(opts[ans[i]]) : '<i class="hint">پاسخی داده نشده</i>') + "</div>";
          }
          return '<div class="dq ' + (m === true ? "r-ok" : m === false ? "r-bad" : "") + '"><div class="dq-top"><span class="dq-n">' + faNum(i + 1) + '</span><span class="dq-t">' + esc(q.text) + "</span>" +
            (m === true ? '<span class="dq-s r-ok">✓ درست</span>' : m === false ? '<span class="dq-s r-bad">✗ نادرست</span>' : "") + "</div>" + body + "</div>";
        }).join("") + "</div>";
    };
    app.innerHTML =
      "<h1>" + esc(quiz.title) + "</h1>" +
      (quiz.group_name ? groupChip(quiz.group_name) : "") +
      '<p class="muted">' + (ESAUTO[id] ? "پاسخ‌های تشریحی این آزمون تصحیح می‌شود و نتیجه را در همین صفحه می‌بینید." : hasAuto ? "سؤال‌های تشریحی این آزمون را سازنده‌ی آزمون تصحیح می‌کند." : "این آزمون تشریحی است و خودکار تصحیح نمی‌شود؛ سازنده‌ی آزمون آن را تصحیح می‌کند.") + "</p>" +
      '<div id="dnRes" aria-live="polite"></div>' +
      subs.slice(0, 20).map(card).join("") +
      makeCta() +
      '<div class="actions">' + (canAgain ? '<button class="btn" type="button" id="esAgain">شرکت دوباره</button>' : "") + '<a class="btn ghost" href="/">صفحه‌ی اصلی</a></div>';
    renderMath(app);
    daneCard(id, token);
    const ag = document.getElementById("esAgain");
    if (ag) ag.addEventListener("click", () => { viewTake(id, token, true); window.scrollTo(0, 0); });
  }

  /* صفحه‌ی مدیریت: بخش تصحیح. ctx = { id, secret, qs, es } */
  function esShell(es, qs) {
    if (!es || es.error || !Array.isArray(es.submissions)) {
      return '<div class="card"><h2>تصحیح آزمون</h2><div class="err" role="alert">پاسخ‌ها بارگذاری نشد' + (es && es.error ? ": " + esc(es.error) : "") + '.</div><button class="btn ghost small" type="button" id="refresh">تلاش دوباره</button></div>';
    }
    const subs = es.submissions;
    const g = subs.filter((s) => s.graded_at).length;
    return '<div class="stats"><div class="stat"><b id="esN">' + faNum(subs.length) + "</b><span>شرکت‌کننده</span></div>" +
      '<div class="stat"><b id="esP">' + faNum(subs.length - g) + "</b><span>در انتظار تصحیح</span></div>" +
      '<div class="stat"><b id="esG">' + faNum(g) + "</b><span>تصحیح‌شده</span></div></div>" +
      '<div class="card"><h2>تصحیح آزمون</h2>' +
      (subs.length
        ? '<p class="hint">پاسخ هر نفر را بخوانید و زیر هر پاسخ «درست» یا «نادرست» را بزنید. با «ثبت تصحیح»، برای همان شرکت‌کننده ثبت می‌شود.</p>' + '<div id="esList"></div>'
        : '<p class="muted">هنوز کسی در آزمون شرکت نکرده است. وقتی کسی پاسخ بدهد، همین‌جا پاسخ‌هایش را می‌بینید و تصحیح می‌کنید.</p>') +
      '<div class="actions"><button class="btn ghost small" type="button" id="refresh">به‌روزرسانی</button></div></div>';
  }
  function esMount(box, c) {
    const list = box.querySelector("#esList");
    if (!list || !c.es || !Array.isArray(c.es.submissions)) return;
    const qs = c.qs, nq = qs.length, subs = c.es.submissions;
    const isEsQ = (i) => !qs[i] || qs[i].type === "essay";
    const ne = qs.filter((q, i) => isEsQ(i)).length;   /* فقط سؤال‌های تشریحی نشانه می‌خورند */
    const dkey = (sid) => "esDraft:" + sid;
    const readDraft = (sid) => { try { const v = JSON.parse(sessionStorage.getItem(dkey(sid)) || "null"); return Array.isArray(v) && v.length === nq ? v.map((m, i) => (isEsQ(i) && (m === true || m === false) ? m : null)) : null; } catch (e) { return null; } };
    const writeDraft = (sid, m) => { try { sessionStorage.setItem(dkey(sid), JSON.stringify(m)); } catch (e) { /* بی‌اهمیت */ } };
    const dropDraft = (sid) => { try { sessionStorage.removeItem(dkey(sid)); } catch (e) { /* بی‌اهمیت */ } };
    const stats = () => {
      const g = subs.filter((s) => s.graded_at).length;
      const set = (id, v) => { const e = box.querySelector("#" + id); if (e) e.textContent = faNum(v); };
      set("esN", subs.length); set("esP", subs.length - g); set("esG", g);
    };
    subs.forEach((s, k) => {
      const ans = Array.isArray(s.answers) ? s.answers : [];
      const au = Array.isArray(s.auto) ? s.auto : [];
      const saved = Array.isArray(s.marks) && s.marks.length === nq ? s.marks.map((m, i) => (isEsQ(i) && (m === true || m === false) ? m : null)) : null;
      const marks = (s.graded_at && saved) || readDraft(s.sid) || (saved ? saved.slice() : new Array(nq).fill(null));
      /* نمره‌ی بخش خودکار در کارت */
      let base = s.graded_at && saved ? JSON.stringify(saved) : "";
      const wrap = el("div", { class: "es-sub" });
      const chip = el("span", { class: "es-chip" });
      const head = el("button", { class: "es-sub-h", type: "button", "aria-expanded": "false" }, [
        el("span", { class: "es-nm", text: s.name || "بدون نام" }),
        el("span", { class: "es-tm", text: faWhen(s.created_at) }),
        chip,
        el("span", { class: "es-chev", html: ICONS.down }),
      ]);
      const body = el("div", { class: "es-sub-b" });
      body.hidden = true;
      const btns = [];
      qs.forEach((q, i) => {
        if (!isEsQ(i)) { btns.push(null); return; }   /* فقط سؤال‌های تشریحی به سازنده می‌رسد */
        const a = String(ans[i] == null ? "" : ans[i]);
        const ok = el("button", { class: "es-m ok", type: "button", "aria-pressed": "false", "aria-label": "پاسخ سؤال " + faNum(i + 1) + " درست است", html: ICONS.tick });
        const no = el("button", { class: "es-m no", type: "button", "aria-pressed": "false", "aria-label": "پاسخ سؤال " + faNum(i + 1) + " نادرست است", html: ICONS.cross });
        btns.push([ok, no]);
        ok.addEventListener("click", () => { marks[i] = marks[i] === true ? null : true; paint(); writeDraft(s.sid, marks); });
        no.addEventListener("click", () => { marks[i] = marks[i] === false ? null : false; paint(); writeDraft(s.sid, marks); });
        const qa = el("div", { class: "es-q" }, [
          el("div", { class: "es-qt", html: "<b>" + faNum(i + 1) + ".</b> " + esc(q.text) }),
          a.trim() ? el("div", { class: "es-a", dir: "auto", text: a }) : el("div", { class: "es-a es-empty", text: "پاسخی نوشته نشده" }),
          el("div", { class: "es-mk", role: "group", "aria-label": "تصحیح سؤال " + faNum(i + 1) }, [ok, no]),
        ]);
        body.appendChild(qa);
      });
      const cnt = el("span", { class: "es-cnt", role: "status", "aria-live": "polite" });
      const save = el("button", { class: "btn small", type: "button" });
      const msg = el("span", { class: "es-msg", role: "status", "aria-live": "polite" });
      body.appendChild(el("div", { class: "es-foot" }, [cnt, msg, save]));
      let busy = false;
      function paint() {
        const n = marks.filter((m, i) => isEsQ(i) && m !== null).length;
        btns.forEach((b, i) => { if (!b) return; b[0].setAttribute("aria-pressed", String(marks[i] === true)); b[1].setAttribute("aria-pressed", String(marks[i] === false)); });
        const done = !!s.graded_at;
        chip.className = "es-chip " + (done ? "done" : "pend");
        chip.innerHTML = done ? ICONS.tick + " تصحیح شد" : "در انتظار تصحیح";
        const all = n === ne;
        cnt.textContent = all ? "همه‌ی سؤال‌ها علامت خورد" : faNum(n) + " از " + faNum(ne) + " علامت زده شد";
        save.textContent = done ? "به‌روزرسانی تصحیح" : "ثبت تصحیح";
        save.disabled = busy || !all || (done && JSON.stringify(marks) === base);
      }
      head.addEventListener("click", () => { const open = head.getAttribute("aria-expanded") !== "true"; head.setAttribute("aria-expanded", String(open)); body.hidden = !open; });
      save.addEventListener("click", async () => {
        if (save.disabled) return;
        busy = true; save.classList.add("loading"); msg.textContent = ""; msg.classList.remove("bad"); paint();
        try {
          await rpc("essay_grade", { p_id: c.id, p_secret: c.secret, p_sid: s.sid, p_marks: marks.slice() });
          s.marks = marks.slice(); s.graded_at = new Date().toISOString(); base = JSON.stringify(marks); dropDraft(s.sid);
          msg.textContent = "ثبت شد ✓ شرکت‌کننده باخبر می‌شود";
          stats();
          if (c.onChange) c.onChange();
        } catch (e) { msg.textContent = e.message || "ثبت نشد؛ دوباره تلاش کنید."; msg.classList.add("bad"); }
        busy = false; save.classList.remove("loading"); paint();
      });
      paint();
      wrap.appendChild(head); wrap.appendChild(body);
      list.appendChild(wrap);
    });
  }

  /* اعلان تصحیح: وقتی سازنده آزمونِ تشریحی شما را تصحیح کند، همان‌جا که دعوت گروه می‌آید یک پیام می‌آید */
  const gr = { busy: false, seen: null, fails: 0 };
  function gradeToast(title, id) {
    const box = document.getElementById("toasts");
    if (!box) return;
    const t = el("div", { class: "toast inv-toast", role: "alert" });
    t.appendChild(el("span", { text: "آزمون «" + title + "» تصحیح شد" }));
    t.appendChild(el("a", { href: "/q/" + encodeURIComponent(id), text: "مشاهده", onclick: () => t.remove() }));
    t.appendChild(el("button", { type: "button", "aria-label": "بستن", html: ICONS.cross, onclick: () => t.remove() }));
    box.appendChild(t);
    setTimeout(() => t.remove(), 15000);
  }
  async function pollGrades() {
    if (gr.busy || gr.fails >= 3 || !auth.get()) return;
    gr.busy = true;
    try {
      const list = await rpc("essay_notices", { p_token: tokenOf() });
      if (!auth.get() || document.querySelector(".qnav")) return;
      gr.fails = 0;
      const cur = auth.get() || {};
      const key = "seenGrade_" + (cur.phone || cur.email);
      if (!gr.seen) gr.seen = new Set(store.get(key, []));
      const fresh = (Array.isArray(list) ? list : []).filter((x) => x && x.sid && !gr.seen.has(x.sid + "|" + x.graded_at));
      if (fresh.length) {
        fresh.forEach((x) => gr.seen.add(x.sid + "|" + x.graded_at));
        store.set(key, Array.from(gr.seen).slice(-100));
        fresh.slice(0, 3).forEach((x) => gradeToast(String(x.title || "").slice(0, 60), x.quiz_id));
      }
    } catch (e) { gr.fails++; } finally { gr.busy = false; }
  }

  /* صفحه‌ی پایان فرصت‌ها: وقتی کسی همه‌ی دفعات مجاز آزمون را استفاده کرده است */
  function takeExhausted(quiz, att) {
    setTitle(quiz.title);
    window.scrollTo(0, 0);
    app.innerHTML =
      '<div class="card nomore" role="status">' +
      '<div class="nm-seal" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M24 40V22"/><path d="M24 26c-7 .5-12-3.5-12.5-11 7-.6 12 3.4 12.5 11z"/><path d="M24 22c.2-6.6 4.6-11 11.5-11.2.6 7-3.9 11.2-11.5 11.2z"/><path d="M15 40h18"/></svg></div>' +
      '<h1 class="nm-h">دیگر نمی‌توانی در این آزمون شرکت کنی</h1>' +
      '<div class="nm-orn" aria-hidden="true"><i></i><b></b><i></i></div>' +
      '<p class="nm-p q">همه‌ی فرصت‌های این آزمون را به‌کار بردی.</p>' +
      (att && okAtt(att.max) ? '<span class="nm-chip">' + faNum(att.max) + " از " + faNum(att.max) + " بار شرکت کرده‌ای</span>" : "") +
      '<div class="actions"><a class="btn" href="/create">ساخت آزمون خودم</a><a class="btn ghost" href="/">صفحه‌ی اصلی</a></div></div>';
  }

  /* ---------- آزمون نیمه‌کاره: اگر کاربر وسط آزمون از صفحه بیرون برود، پایین صفحه‌ها نوار «ادامه‌ی آزمون» می‌آید ---------- */
  const OPEN_KEY = "pz:open";
  const openWho = () => { const a = auth.get(); return a ? String(a.phone || a.email || "") : ""; };
  const openGet = () => {
    const o = store.get(OPEN_KEY, null);
    const ok = o && typeof o === "object" && /^[A-Za-z0-9_-]{1,64}$/.test(String(o.id || "")) && Number(o.n) > 0 && Number(o.e) > Date.now();
    if (!ok) { if (o) store.del(OPEN_KEY); return null; }
    return o;
  };
  const openDrop = (id) => { const o = store.get(OPEN_KEY, null); if (o && (!id || o.id === id)) store.del(OPEN_KEY); rsPaint(); };
  let rsTimer = 0, rsCssOn = false;
  function rsPaint() {
    let el = document.getElementById("rsBar");
    const o = openGet();
    const who = openWho();
    const show = !!(o && !o.x && who && o.w === who && !/^\/q\//.test(location.pathname));
    if (!show) {
      if (el) el.remove();
      document.body.classList.remove("rs-on");
      clearInterval(rsTimer); rsTimer = 0;
      return;
    }
    if (!rsCssOn) {
      rsCssOn = true;
      const st = document.createElement("style");
      st.textContent =
        ".rs-bar{position:fixed;z-index:89;bottom:14px;left:50%;transform:translateX(-50%);width:min(560px,calc(100vw - 24px));display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:20px;border:1.5px solid color-mix(in srgb,var(--accent) 45%,transparent);background:var(--bg);box-shadow:0 18px 40px -16px rgba(0,0,0,.45);animation:rsIn .35s cubic-bezier(.22,.8,.3,1) both}" +
        "@keyframes rsIn{from{opacity:0;transform:translate(-50%,16px)}to{opacity:1;transform:translateX(-50%)}}" +
        ".rs-ic{flex:none;width:42px;height:42px;border-radius:14px;display:grid;place-items:center;background:var(--btn-grad);color:var(--on-accent)}.rs-ic svg{width:24px;height:24px}" +
        ".rs-b{flex:1;min-width:0}.rs-b b{display:block;font-size:.98rem;line-height:1.7}" +
        ".rs-b span{display:block;font-size:.82rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;unicode-bidi:plaintext;text-align:start}" +
        ".rs-b small{display:block;font-size:.78rem;color:var(--accent);font-weight:800;margin-top:2px}" +
        ".rs-bar .btn{flex:none;margin:0;width:auto;padding:9px 14px;font-size:.88rem;white-space:nowrap}" +
        ".rs-x{position:absolute;top:-9px;left:-9px;width:26px;height:26px;border-radius:50%;border:1px solid var(--line);background:var(--bg);color:var(--muted);display:grid;place-items:center;padding:0;cursor:pointer}.rs-x svg{width:13px;height:13px}" +
        "body.rs-on{padding-bottom:104px}" +
        "body:has(.gd) .rs-bar,body:has(.fz-pill) .rs-bar{bottom:80px}" +
        "@media (max-width:380px){.rs-bar{gap:9px;padding:10px 12px}.rs-ic{display:none}.rs-b b{font-size:.9rem;white-space:nowrap}.rs-b small{font-size:.74rem;white-space:nowrap}.rs-bar .btn{padding:8px 11px;font-size:.84rem}}" +
        "@media (prefers-reduced-motion:reduce){.rs-bar{animation:none}}";
      document.head.appendChild(st);
    }
    if (!el) {
      el = document.createElement("div");
      el.id = "rsBar";
      el.className = "rs-bar";
      el.setAttribute("role", "region");
      el.setAttribute("aria-label", "آزمون نیمه‌کاره");
      document.body.appendChild(el);
      el.addEventListener("click", (e) => {
        if (!e.target.closest("[data-x]")) return;
        const cur = store.get(OPEN_KEY, null);
        if (cur) { cur.x = true; store.set(OPEN_KEY, cur); }
        rsPaint();
      });
    }
    document.body.classList.add("rs-on");
    const n = Number(o.n) || 0, k = Math.max(0, Math.min(n, Number(o.k) || 0));
    let sub = faNum(k) + " از " + faNum(n) + " سؤال";
    if (o.d) { const m = Math.ceil((Number(o.e) - Date.now()) / 60000); sub += " · " + (m <= 1 ? "کمتر از ۱ دقیقه مونده" : faNum(m) + " دقیقه مونده"); }
    else sub += " جواب دادی";
    const href = "/q/" + encodeURIComponent(o.id) + (o.g ? "?again=1" : "");
    const html =
      '<button class="rs-x" type="button" data-x aria-label="بستن"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '<span class="rs-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z" fill="currentColor"/></svg></span>' +
      '<span class="rs-b"><b>آزمونت نیمه‌کاره مونده!</b><span>' + esc(String(o.t || "آزمون")) + "</span><small>" + sub + "</small></span>" +
      '<a class="btn" href="' + href + '">ادامه‌ی آزمون</a>';
    if (el.innerHTML !== html) el.innerHTML = html;
    if (o.d && !rsTimer) rsTimer = setInterval(rsPaint, 15000);
    if (!o.d && rsTimer) { clearInterval(rsTimer); rsTimer = 0; }
  }
  window.addEventListener("authchange", () => rsPaint());
  window.addEventListener("storage", (e) => { if (!e.key || e.key === OPEN_KEY) rsPaint(); });

  function takeIntro(quiz, id, token, dur) {
    const cnt = Number(quiz.count) || 0;
    app.innerHTML =
      "<h1>" + esc(quiz.title) + "</h1>" +
      (quiz.group_name ? groupChip(quiz.group_name) : "") +
      (quiz.description ? '<p class="muted">' + esc(quiz.description) + "</p>" : "") +
      '<div class="card tk-intro"><div class="stats two"><div class="stat"><b>' + faNum(cnt) + "</b><span>سؤال</span></div>" +
      '<div class="stat"><b>' + fmtDur(dur) + "</b><span>زمان آزمون</span></div></div>" +
      "<p>با زدن «شروع آزمون» زمان شروع می‌شود و متوقف نمی‌شود. با تمام‌شدن زمان، پاسخ‌های شما خودکار ثبت می‌شود.</p>" +
      '<div id="msg"></div><button class="btn" type="button" id="startBtn">' + ICONS.clock + " شروع آزمون</button></div>";
    const btn = document.getElementById("startBtn"), msg = document.getElementById("msg");
    btn.addEventListener("click", async () => {
      msg.innerHTML = "";
      btn.disabled = true;
      btn.classList.add("loading");
      try {
        const r = await rpc("quiz_start", { p_id: id, p_token: tokenOf() });
        if (token !== routeToken) return;
        if (!r || !Array.isArray(r.questions) || !r.questions.length || r.remaining == null) throw new Error("شروع آزمون ممکن نشد. دوباره تلاش کنید.");
        try { sessionStorage.removeItem("takeDraft:" + id); } catch (e) { /* بی‌اهمیت */ }
        openDrop(id);
        takeRun(r, id, token, okDur(r.duration));
        window.scrollTo(0, 0);
      } catch (err) {
        if (token !== routeToken) return;
        btn.disabled = false;
        btn.classList.remove("loading");
        msg.innerHTML = '<div class="err" role="alert">' + esc(err.message) + "</div>";
      }
    });
  }

  function takeRun(quiz, id, token, dur) {
    const qs = quiz.questions.map((q) => ({ type: typeOf(q.type), text: String(q.text == null ? "" : q.text), options: Array.isArray(q.options) ? q.options.map(String) : [] }));
    const n = qs.length;
    const essay = qs.some((q) => q.type === "essay");   /* آزمونی که دست‌کم یک سؤال تشریحی دارد (ممکن است با تستی و درست/نادرست ترکیب شده باشد) */
    const allEssay = n > 0 && qs.every((q) => q.type === "essay");
    const answers = qs.map((q) => (q.type === "essay" ? "" : null));
    const isAnsAt = (i) => (qs[i].type === "essay" ? String(answers[i] == null ? "" : answers[i]).trim() !== "" : answers[i] !== null);
    const lastName = store.get("lastName", "");

    const qHtml = (q, i) => {
      const head = '<legend class="badge">سؤال ' + faNum(i + 1) + " از " + faNum(n) + "</legend>";
      if (q.type === "essay") {
        return head + "<h2>" + esc(q.text) + '</h2><textarea class="es-ans" name="q' + i + '" rows="4" maxlength="' + LIMITS.essayAns + '" placeholder="پاسخ خود را اینجا بنویسید…" aria-label="پاسخ سؤال ' + faNum(i + 1) + '"></textarea>';
      }
      if (q.type === "tf") {
        return head + "<h2>" + esc(q.text) + '</h2><div class="tf" role="radiogroup">' +
          [0, 1].map((j) =>
            '<label class="tf-opt ' + (j === 0 ? "tf-true" : "tf-false") + '"><input type="radio" name="q' + i + '" value="' + j + '">' +
            '<span class="ic">' + (j === 0 ? ICONS.tick : ICONS.cross) + "</span><span>" + esc(q.options[j] || (j === 0 ? "درست" : "نادرست")) + "</span></label>").join("") + "</div>";
      }
      return head + "<h2>" + esc(q.text) + "</h2>" +
        q.options.map((o, j) => '<label class="opt"><input type="radio" name="q' + i + '" value="' + j + '"><span' + ltrOpt(o) + '>' + esc(o) + "</span></label>").join("");
    };

    app.innerHTML =
      "<h1>" + esc(quiz.title) + "</h1>" +
      (quiz.group_name ? groupChip(quiz.group_name) : "") +
      (quiz.description ? '<p class="muted">' + esc(quiz.description) + "</p>" : "") +
      (essay ? '<div class="card es-note" role="note"><b>' + (allEssay ? "این آزمون تشریحی است." : "این آزمون سؤال تشریحی دارد.") + "</b> " + (ESAUTO[id] ? "پاسخ‌ها را بنویسید و ارسال کنید؛ نتیجه‌ی تصحیح را در همین سایت می‌بینید." : allEssay ? "پاسخ‌ها را بنویسید؛ نمره‌ی خودکار داده نمی‌شود و سازنده‌ی آزمون خودش آن را تصحیح می‌کند." : "سؤال‌های تشریحی را سازنده‌ی آزمون تصحیح می‌کند؛ بقیه‌ی سؤال‌ها همان لحظه تصحیح می‌شود.") + "</div>" : "") +
      (dur ? '<div class="ap"><div class="ap-top" style="justify-content:center;margin-bottom:0"><span class="ap-time" id="tm" role="timer" aria-label="زمان باقی‌مانده">' + ICONS.clock + '<span id="tmTxt"></span></span></div>' +
        '<div class="ap-bar ap-tbar" aria-hidden="true"><i id="tmBar"></i></div><span class="sr-only" id="tmSr" role="status" aria-live="polite"></span></div>' : "") +
      '<style>.qs-hide{display:none!important}.qnav{position:sticky;bottom:10px;z-index:6;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:12px 10px;margin:16px 0 10px;padding:10px;border-radius:22px;background:var(--bg)!important;border:1px solid var(--line);box-shadow:0 14px 34px -18px rgba(0,0,0,.45)}.qnav .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:104px;margin:0;width:auto;white-space:nowrap;padding-inline:16px}.qnav #qPrev{grid-column:1;justify-self:start}.qnav .qnav-pos{grid-column:2;text-align:center}.qnav #qNext,.qnav #submitBtn{grid-column:3;justify-self:end}.qnav #submitBtn.qs-extra{grid-column:1/-1;justify-self:center;min-width:min(100%,220px)}.qnav.qs-warn .btn{min-width:92px;min-height:40px;padding:8px 14px;font-size:.92rem;border-radius:14px}.qnav.qs-warn .btn svg{width:17px;height:17px}.qnav.qs-warn .qnav-pos{font-size:.85rem}.qnav .btn svg{width:20px;height:20px}.qnav-msg{grid-column:1/-1}.qnav-msg:empty{display:none}.qnav-msg>*{margin:0}.qnav-pos{color:var(--muted);font-weight:800;font-size:.92rem;white-space:nowrap}.qnav .btn[hidden]{display:none!important}.qnav .btn{translate:none!important}.qcard.qs-in-n{animation:qsInN .3s cubic-bezier(.22,.8,.3,1) both}.qcard.qs-in-p{animation:qsInP .3s cubic-bezier(.22,.8,.3,1) both}.qs-out-n,.qs-out-p{pointer-events:none}.qs-out-n{animation:qsOutN .13s ease-in both}.qs-out-p{animation:qsOutP .13s ease-in both}@keyframes qsInN{from{opacity:0;transform:translate3d(-26px,0,0) scale(.985)}to{opacity:1;transform:none}}@keyframes qsInP{from{opacity:0;transform:translate3d(26px,0,0) scale(.985)}to{opacity:1;transform:none}}@keyframes qsOutN{to{opacity:0;transform:translate3d(20px,0,0) scale(.985)}}@keyframes qsOutP{to{opacity:0;transform:translate3d(-20px,0,0) scale(.985)}}@media (max-width:400px){.qnav{gap:10px 6px;padding:8px}.qnav .btn{min-width:0;padding-inline:12px}.qnav-pos{font-size:.8rem}.qnav.qs-warn .btn{min-width:0;padding-inline:10px}}@media (prefers-reduced-motion:reduce){.qcard.qs-in-n,.qcard.qs-in-p,.qs-out-n,.qs-out-p{animation:none}}</style>' +
      '<form id="f" novalidate>' +
      '<div class="card" id="nameCard"><div id="nameAcc" class="name-acc" hidden></div>' +
      '<div id="nameField"><label for="name">نام شما</label><input id="name" type="text" maxlength="100" autocomplete="name"></div></div>' +
      qs.map((q, i) => '<fieldset class="card qcard" tabindex="-1" data-i="' + i + '">' + qHtml(q, i) + "</fieldset>").join("") +
      '<div class="qnav"><div id="msg" class="qnav-msg"></div><button class="btn ghost" type="button" id="qPrev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>قبلی</button>' +
      '<span class="qnav-pos" id="qPos" aria-live="polite"></span>' +
      '<button class="btn" type="button" id="qNext">بعدی<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>' +
      '<button class="btn" type="submit" id="submitBtn" hidden>' + (essay ? "ارسال پاسخ‌ها" : "ثبت پاسخ‌ها") + "</button></div>" +
      "</form>";

    renderMath(app);
    const form = document.getElementById("f");
    form.querySelectorAll("textarea.es-ans").forEach(autoGrow);
    const nameEl = document.getElementById("name");
    const msg = document.getElementById("msg");
    nameEl.value = lastName;
    const nameAcc = document.getElementById("nameAcc");
    const nameField = document.getElementById("nameField");
    /* اگر کاربر وارد حسابش شده باشد، نتیجه با نام حساب ثبت می‌شود و کارت نام اصلاً نشان داده نمی‌شود (فقط مهمان‌ها نام را می‌نویسند) */
    const accName = () => { const a = auth.get(); const n = a ? cleanName(a.name) : ""; return validName(n) ? n : ""; };
    const syncNameCard = () => {
      const an = accName();
      nameAcc.hidden = true;
      nameField.hidden = !!an;
      document.getElementById("nameCard").style.display = an ? "none" : "";
    };
    syncNameCard();
    const onAuth = () => {
      if (token !== routeToken || !nameCard.isConnected) { window.removeEventListener("authchange", onAuth); return; }
      syncNameCard();
    };
    const nameCard = document.getElementById("nameCard");
    window.addEventListener("authchange", onAuth);

    const updateProgress = () => {};
    /* پاسخ‌ها در همین زبانه نگه داشته می‌شوند تا اگر صفحه دوباره بارگذاری شد یا نشست منقضی شد و دوباره وارد شد، از دست نروند */
    const DKEY = "takeDraft:" + id;
    /* یک نسخه هم روی همین دستگاه نگه داشته می‌شود تا اگر کاربر بیرون رفت یا زبانه را بست، نوار «ادامه‌ی آزمون» بیاید و پاسخ‌ها برگردند */
    const openEnd = dur ? Date.now() + Math.max(0, Number(quiz.remaining) || 0) * 1000 : 0;
    const saveOpen = () => {
      if (token !== routeToken) return;
      let k = 0;
      for (let i = 0; i < n; i++) if (isAnsAt(i)) k++;
      if (!dur && !k) return;   /* آزمون بدون زمان تا وقتی به هیچ سؤالی جواب نداده، نیمه‌کاره حساب نمی‌شود */
      store.set(OPEN_KEY, { id: id, t: String(quiz.title == null ? "" : quiz.title).slice(0, 120), n: n, k: k, a: answers, d: dur ? 1 : 0, g: /(^|[?&])again=1(&|$)/.test(location.search) ? 1 : 0, e: dur ? openEnd : Date.now() + 7 * 864e5, w: openWho() });
    };
    const saveDraft = () => { try { sessionStorage.setItem(DKEY, JSON.stringify({ n: n, a: answers })); } catch (e) { /* بی‌اهمیت */ } saveOpen(); };
    const dropDraft = () => { try { sessionStorage.removeItem(DKEY); } catch (e) { /* بی‌اهمیت */ } openDrop(id); };
    try {
      let d = null;
      try { d = JSON.parse(sessionStorage.getItem(DKEY) || "null"); } catch (e) { d = null; }
      if (!d) { const o = openGet(); if (o && o.id === id && o.w === openWho() && Number(o.n) === n && Array.isArray(o.a)) d = { n: n, a: o.a }; }
      if (d && d.n === n && Array.isArray(d.a)) d.a.forEach((v, i) => {
        if (qs[i] && qs[i].type === "essay") {
          const ta = typeof v === "string" && v ? form.querySelector('textarea[name="q' + i + '"]') : null;
          if (ta) { ta.value = v.slice(0, LIMITS.essayAns); answers[i] = ta.value; grow(ta); }
          return;
        }
        const r = Number.isInteger(v) ? form.querySelector('input[name="q' + i + '"][value="' + v + '"]') : null;
        if (r) { r.checked = true; answers[i] = v; }
      });
    } catch (e) { /* بی‌اهمیت */ }
    saveOpen();
    /* یک سؤال در هر صفحه، با دکمه‌های «بعدی» و «قبلی» و شماره‌ی سؤال‌ها برای پرش مستقیم */
    let cur = 0, showSub = false;
    const cards = [...form.querySelectorAll(".qcard")];
    const qPrev = document.getElementById("qPrev"), qNext = document.getElementById("qNext"), qPos = document.getElementById("qPos"), subBtn = document.getElementById("submitBtn");
    /* رفتن خودکار به سؤال بعد پس از انتخاب گزینه، و جابه‌جایی نرمِ سؤال‌ها (فقط transform/opacity تا گوشی ضعیف هم روان بماند) */
    let autoT = 0, outT = 0, outEls = [], lastArrow = 0;
    const endOut = () => { clearTimeout(outT); outT = 0; outEls.forEach((el) => el.classList.remove("qs-out-n", "qs-out-p")); outEls = []; };
    const go = (i, focus, instant) => {
      i = Math.max(0, Math.min(n - 1, i));
      clearTimeout(autoT); autoT = 0;
      endOut();
      const dir = i >= cur ? "qs-in-n" : "qs-in-p";
      const moved = i !== cur;
      const old = cards[cur];
      cur = i;
      const show = () => {
        endOut();
        if (cur !== i) return;
        cards.forEach((c, k) => { c.classList.toggle("qs-hide", k !== i); c.classList.remove("qs-in-n", "qs-in-p"); });
        if (moved && !reduceMotion()) { void cards[i].offsetWidth; cards[i].classList.add(dir); }
        nameCard.classList.toggle("qs-hide", i !== 0);
        if (moved) { const r = cards[i].getBoundingClientRect(); if (r.top < 72) window.scrollTo({ top: window.scrollY + r.top - 84, behavior: reduceMotion() ? "auto" : "smooth" }); }
        if (focus) cards[i].focus({ preventScroll: true });
      };
      if (moved && !instant && old && !old.classList.contains("qs-hide") && !reduceMotion()) {
        const oc = dir === "qs-in-n" ? "qs-out-n" : "qs-out-p";
        outEls = [old];
        if (i !== 0 && !nameCard.classList.contains("qs-hide")) outEls.push(nameCard);
        outEls.forEach((el) => { el.classList.remove("qs-in-n", "qs-in-p"); el.classList.add(oc); });
        outT = setTimeout(show, 130);
      } else show();
      qPrev.hidden = i === 0;
      qNext.hidden = i === n - 1; subBtn.hidden = i !== n - 1 && !showSub; subBtn.classList.toggle("qs-extra", i !== n - 1); subBtn.parentNode.classList.toggle("qs-warn", showSub);
      qPos.textContent = "سؤال " + faNum(i + 1) + " از " + faNum(n);
    };
    qNext.addEventListener("click", () => go(cur + 1, true));
    qPrev.addEventListener("click", () => go(cur - 1, true));
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || !e.target || e.target.tagName === "TEXTAREA" || e.target.tagName === "BUTTON" || e.target.id === "name") return;
      if (cur < n - 1) { e.preventDefault(); go(cur + 1, true); }
    });
    go(0, false);
    updateProgress();

    form.addEventListener("change", (e) => {
      const t = e.target;
      if (t && t.type === "radio") {
        const m = /^q(\d+)$/.exec(t.name);
        if (m) {
          answers[Number(m[1])] = Number(t.value);
          const c = form.querySelector('.qcard[data-i="' + m[1] + '"]');
          if (c) c.classList.remove("unanswered");
          updateProgress();
          saveDraft();
          const qi = Number(m[1]);
          clearTimeout(autoT); autoT = 0;
          if (qi === cur && qi < n - 1 && Date.now() - lastArrow > 150) {
            autoT = setTimeout(() => {
              autoT = 0;
              if (!form.isConnected || cur !== qi || over || sending) return;
              go(qi + 1, true);
            }, 420);
          }
        }
      }
    });
    form.addEventListener("keydown", (e) => { if (/^Arrow/.test(e.key)) lastArrow = Date.now(); }, true);

    form.addEventListener("input", (e) => {
      const t = e.target;
      if (!essay || !t || !t.classList || !t.classList.contains("es-ans")) return;
      const m = /^q(\d+)$/.exec(t.name);
      if (!m) return;
      answers[Number(m[1])] = t.value;
      const c = form.querySelector('.qcard[data-i="' + m[1] + '"]');
      if (c) c.classList.remove("unanswered");
      updateProgress();
      saveDraft();
    });
    let skipOk = false, sending = false, over = false, tmId = 0;
    const stopTimer = () => { clearInterval(tmId); };
    const fail = (t) => { msg.innerHTML = '<div class="err" role="alert">' + esc(t) + "</div>"; };
    const send = async (auto) => {
      if (sending) return;
      msg.innerHTML = "";
      syncNameCard();
      let name = accName() || nameEl.value.trim();
      if (!name) {
        if (!over) {
          fail("نام خود را وارد کنید.");
          go(0, false, true);
          nameEl.classList.add("bad");
          nameEl.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
          nameEl.focus({ preventScroll: true });
          return;
        }
        name = "بدون نام";
      }
      nameEl.classList.remove("bad");
      const left = [];
      answers.forEach((a, i) => { if (!isAnsAt(i)) left.push(i); });
      form.querySelectorAll(".unanswered").forEach((c) => c.classList.remove("unanswered"));
      if (essay && !over && left.length === n) { fail("حداقل به یک سؤال پاسخ بدهید."); return; }
      if (left.length && !skipOk && !over) {
        skipOk = true;
        left.forEach((i) => { const c = form.querySelector('.qcard[data-i="' + i + '"]'); if (c) c.classList.add("unanswered"); });
        const lnum = left.length <= 8 ? " (سؤال " + left.map((i) => faNum(i + 1)).join("، ") + ")" : "";
        msg.innerHTML = '<div class="warn" role="alert">به ' + faNum(left.length) + " سؤال" + lnum + " پاسخ نداده‌اید. اگر می‌خواهید همین‌طور ثبت شود دوباره روی «ثبت پاسخ‌ها» بزنید.</div>";
        showSub = true;
        go(left[0], true);
        return;
      }
      const btn = document.getElementById("submitBtn");
      sending = true;
      btn.disabled = true;
      btn.classList.add("loading");
      try {
        const r = await rpc(essay ? "essay_submit" : "submit_quiz", { p_id: id, p_name: name, p_answers: answers, p_token: tokenOf() });
        stopTimer();
        dropDraft();
        if (token !== routeToken) return;
        if (!accName() && name !== "بدون نام") store.set("lastName", name);
        if (essay) {
          const enote = over ? "زمان آزمون تمام شد و پاسخ‌های شما خودکار ثبت شد." : "";
          let ai = null;
          try { ai = await rpc("essay_ai_state", { p_id: id, p_token: tokenOf() }); } catch (e2) { ai = null; }
          if (token !== routeToken) return;
          ESAUTO[id] = !!(ai && ai.auto);
          if (ai && ai.auto && (ai.status === "queued" || ai.status === "running")) cleanup = viewGrading(quiz, id, token, enote);
          else if (ai && ai.auto && ai.status === "done") viewTake(id, token);
          else showEssaySent(quiz, token, enote, id);
        } else showResult(quiz, qs, answers, r, token, over ? "زمان آزمون تمام شد و پاسخ‌های شما خودکار ثبت شد." : "");
      } catch (err) {
        sending = false;
        if (token !== routeToken) return;
        btn.disabled = false;
        btn.classList.remove("loading");
        if (/ATTEMPTS_EXHAUSTED/.test(String(err.message))) {
          stopTimer();
          dropDraft();
          return takeExhausted(quiz, null);
        }
        if (dur && /زمان آزمون تمام|اول «شروع/.test(err.message)) {
          stopTimer();
          dropDraft();
          btn.hidden = true;
          msg.innerHTML = '<div class="err" role="alert">' + esc(err.message) + '</div><button class="btn" type="button" id="restart">شروع دوباره</button>';
          document.getElementById("restart").addEventListener("click", () => { viewTake(id, token); window.scrollTo(0, 0); });
        } else fail(err.message);
      }
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); send(false); });

    /* تایمر آزمون زمان‌دار: پایان زمان از ساعت سرور (ثانیه‌ی باقی‌مانده‌ی دریافتی) حساب می‌شود، نه از ساعت دستگاه */
    if (dur) {
      const total = dur * 60;
      const endAt = Date.now() + Math.max(0, Number(quiz.remaining) || 0) * 1000;
      const ap = app.querySelector(".ap"), tmTxt = document.getElementById("tmTxt"), tmBar = document.getElementById("tmBar"), tmSr = document.getElementById("tmSr");
      let lvl = "";
      const tick = () => {
        if (token !== routeToken || !ap.isConnected) { stopTimer(); document.removeEventListener("visibilitychange", onVis); return; }
        const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
        tmTxt.textContent = clockTxt(left);
        tmBar.style.setProperty("--v", Math.min(1, left / total));
        const nl = left <= Math.max(10, Math.min(60, total * 0.12)) ? "danger" : left <= Math.min(300, total * 0.35) ? "warn" : "";
        if (nl !== lvl) {
          lvl = nl;
          if (nl) ap.setAttribute("data-t", nl); else ap.removeAttribute("data-t");
          if (nl) tmSr.textContent = nl === "danger" ? "زمان آزمون رو به پایان است." : "از زمان آزمون کمی باقی مانده است.";
        }
        if (left <= 0 && !over) {
          over = true;
          stopTimer();
          form.querySelectorAll("input[type=radio],textarea").forEach((r) => { r.disabled = true; });
          msg.innerHTML = '<div class="warn" role="alert">زمان آزمون تمام شد؛ در حال ثبت پاسخ‌های شما…</div>';
          send(true);
        }
      };
      const onVis = () => { if (!document.hidden) tick(); };
      document.addEventListener("visibilitychange", onVis);
      tmId = setInterval(tick, 1000);
      tick();
    }
  }

  /* کارت بزرگ «ساخت آزمون خودم» بعد از پایان هر آزمون (برای همه‌ی آزمون‌ها و همه‌ی کاربران) */
  const makeCta = () =>
    '<style>.cta-mk{margin:18px 0;padding:24px 20px;border-radius:24px;background:var(--btn-grad);color:var(--on-accent);display:flex;flex-direction:column;align-items:center;text-align:center;gap:16px;box-shadow:0 22px 44px -24px var(--accent)}' +
    '.cta-mk b{display:block;font-size:1.4rem;font-weight:900;line-height:1.6}.cta-mk span{display:block;max-width:34em;margin:4px auto 0;font-size:1rem;line-height:1.9;opacity:.93}' +
    '.cta-mk .cta-mk-b{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-width:min(100%,300px);padding:15px 30px;border-radius:999px;background:var(--on-accent);color:var(--accent);font:inherit;font-size:1.15rem;font-weight:900;text-decoration:none;box-shadow:0 12px 26px -14px rgba(0,0,0,.55);animation:ctaMk 2.4s ease-in-out infinite}' +
    '.cta-mk .cta-mk-b svg{width:22px;height:22px}.cta-mk .cta-mk-b:hover{transform:translateY(-2px)}.cta-mk .cta-mk-b:focus-visible{outline:3px solid var(--on-accent);outline-offset:3px}' +
    '@keyframes ctaMk{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}@media (prefers-reduced-motion:reduce){.cta-mk .cta-mk-b{animation:none}}</style>' +
    '<div class="cta-mk"><div><b>حالا نوبت خودت است!</b><span>آزمون خودت را بساز و لینکش را برای دوستان، شاگردان یا هم‌کلاسی‌هایت بفرست؛ دستی یا با هوش مصنوعی، در چند دقیقه.</span></div>' +
    '<a class="cta-mk-b" href="/create">' + ICONS.plus + "ساخت آزمون خودم</a></div>";
  function showResult(quiz, qs, answers, r, token, note) {
    const pct = r.total ? Math.round((r.score / r.total) * 100) : 0;

    const review = (q, i) => {
      const right = r.correct[i];
      const mine = answers[i];
      const state = mine == null ? '<span class="badge skipb">بدون پاسخ</span>' : mine === right ? '<span class="badge okb">درست</span>' : '<span class="badge badb">نادرست</span>';
      const opts = q.options.map((o, j) => {
        const cls = j === right ? "right" : j === mine ? "wrong" : "";
        const tag = j === right ? " ✓ پاسخ درست" : j === mine ? " ✗ پاسخ شما" : "";
        return '<div class="opt ' + cls + '"><span' + ltrOpt(o) + '>' + esc(o) + "</span><strong>" + tag + "</strong></div>";
      }).join("");
      return '<div class="card"><div class="rv-top">' + state + "</div><h2>" + faNum(i + 1) + ". " + esc(q.text) + "</h2>" + opts + "</div>";
    };

    app.innerHTML =
      (note ? '<div class="warn" role="status">' + esc(note) + "</div>" : "") +
      '<div class="card"><p class="muted center">نمره‌ی شما</p><div class="score">' + faNum(r.score) + " از " + faNum(r.total) + '</div><p class="muted center">' + faNum(pct) + "٪</p></div>" +
      '<div id="dnRes" aria-live="polite"></div>' +
      makeCta() +
      "<h2>مرور پاسخ‌ها</h2>" + qs.map(review).join("") +
      '<div class="actions"><button class="btn" type="button" id="again">شرکت دوباره</button><a class="btn ghost" href="/create">ساخت آزمون خودم</a></div>';
    renderMath(app);
    daneCard(quiz.id, token);
    document.getElementById("again").addEventListener("click", () => { viewTake(quiz.id, token); window.scrollTo(0, 0); });
    window.scrollTo(0, 0);
  }

  /* ---------- دانه: فقط با پاسخ درست جمع می‌شود (خریدنی نیست) ---------- */
  let daneOff = false;                                   /* اگر قابلیتش روی سرور نصب نباشد، هیچ‌جا نشان داده نمی‌شود */
  const DANE_LV = { easy: "آسان", medium: "متوسط", hard: "سخت" };
  const DANE_IC = '<svg class="dn-ic" viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="16" cy="25.5" rx="6.6" ry="4.2" fill="#b98545"/><ellipse cx="14.2" cy="24.4" rx="2.2" ry="1.1" fill="#d9a865" opacity=".8"/><g class="dn-lf"><path d="M16 23V13.5" stroke="#1f7a4c" stroke-width="2.2" stroke-linecap="round"/><path d="M16 16c-5.6 0-8.8-3.6-8.8-8.2 5.2 0 8.8 3.4 8.8 8.2z" fill="#3a9d5d"/><path d="M16 13.6c5-.1 8.6-3.3 8.6-8.4-5.1.1-8.6 3.4-8.6 8.4z" fill="#4cb36f"/></g></svg>';
  const daneRhTxt = (h) => (h === 0 ? "ساعت ۱۲ شب" : h < 12 ? "ساعت " + faNum(h) + " صبح" : h === 12 ? "ساعت ۱۲ ظهر" : "ساعت " + faNum(h - 12) + (h < 17 ? " بعدازظهر" : " شب"));
  const danePlus = (n) => '<bdi dir="ltr">+' + faNum(n) + "</bdi>";
  const daneTxt = () => { const v = store.get("pzDane", null); return typeof v === "number" && v >= 0 ? fmtN(v) : "…"; };
  function daneSet(v) {
    if (typeof v !== "number" || !(v >= 0)) return;
    store.set("pzDane", v);
    document.querySelectorAll("[data-dane]").forEach((e) => { e.textContent = fmtN(v); });
  }
  const daneMissing = (e) => /\(404\)|could not find|does not exist|dane_(me|last)/i.test(String((e && e.message) || ""));
  let daneCssOn = false;
  function daneCss() {
    if (daneCssOn || document.getElementById("pzDaneCss")) { daneCssOn = true; return; }
    daneCssOn = true;
    const st = document.createElement("style");
    st.id = "pzDaneCss";
    st.textContent =
      ".dn-ic{width:100%;height:100%;display:block}" +
      ".dn-card{margin:16px 0}" +
      ".dn-top{display:flex;align-items:center;gap:14px}" +
      ".dn-big{display:grid;place-items:center;width:58px;height:58px;border-radius:18px;background:color-mix(in srgb,var(--accent) 12%,transparent);padding:7px;flex:none}" +
      ".dn-plus{font-size:1.5rem;font-weight:900;color:var(--accent);line-height:1.4}" +
      ".dn-sub{font-size:.95rem;opacity:.82;line-height:1.85;margin:2px 0 0}" +
      ".dn-bar{height:10px;border-radius:99px;background:color-mix(in srgb,var(--accent) 12%,transparent);overflow:hidden;margin:14px 0 6px}" +
      ".dn-bar i{display:block;height:100%;width:0;border-radius:99px;background:var(--btn-grad,var(--accent));transition:width .9s cubic-bezier(.2,.8,.2,1)}" +
      ".dn-row{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:.92rem}" +
      ".dn-row a{font-weight:800;color:var(--accent);text-decoration:none;white-space:nowrap}" +
      ".dn-h{margin:6px 0 10px}" +
      ".dn-bal{font-size:2.3rem;font-weight:900;line-height:1.2}.dn-bal small{font-size:1.05rem;font-weight:800;margin-inline-start:6px}" +
      ".dn-note{font-size:.9rem;opacity:.78;line-height:1.9;margin:8px 0 0}" +
      ".dn-card h2{margin:0 0 8px;font-size:1.15rem}" +
      ".dn-t{width:100%;border-collapse:separate;border-spacing:0 6px;font-size:.95rem;text-align:center}" +
      ".dn-t th{font-weight:800;opacity:.75;font-size:.85rem;padding:4px}" +
      ".dn-t td{padding:9px 4px;background:color-mix(in srgb,var(--accent) 7%,transparent)}" +
      ".dn-t td:first-child{text-align:right;font-weight:800;border-radius:0 12px 12px 0;padding-right:12px}" +
      ".dn-t td:last-child{border-radius:12px 0 0 12px}" +
      ".dn-t b{color:var(--accent);font-size:1.05rem}" +
      ".dn-ul{margin:4px 0 0;padding-right:20px;line-height:2.05;font-size:.95rem}.dn-ul li{margin:2px 0}" +
      ".dn-hist{list-style:none;margin:0;padding:0}" +
      ".dn-hist li{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:11px 0;border-bottom:1px dashed color-mix(in srgb,var(--accent) 22%,transparent);font-size:.93rem}" +
      ".dn-hist li:last-child{border-bottom:0}.dn-hist li>span{min-width:0;overflow-wrap:anywhere}" +
      ".dn-hist b{color:var(--accent);white-space:nowrap}.dn-hist small{display:block;opacity:.68;font-size:.8rem;margin-top:2px}" +
      ".dn-foot{text-align:center;font-size:.9rem;opacity:.7;margin:18px 0 8px}" +
      ".dn-lf{transform-origin:16px 23px;animation:dnGrow .8s cubic-bezier(.2,.9,.3,1.25) both}" +
      ".dn-pop{animation:dnPop .55s ease-out both}" +
      "@keyframes dnGrow{from{transform:scale(0)}to{transform:scale(1)}}" +
      "@keyframes dnPop{0%{opacity:0;transform:translateY(6px)}100%{opacity:1;transform:none}}" +
      "@media (prefers-reduced-motion:reduce){.dn-lf,.dn-pop{animation:none}.dn-bar i{transition:none}}";
    document.head.appendChild(st);
  }
  /* موجودی منو: یک‌بار از سرور گرفته می‌شود؛ اگر قابلیت نصب نیست، ردیف منو برداشته می‌شود */
  async function daneRefresh(root) {
    if (daneOff || !tokenOf()) return;
    let d = null;
    try { d = await rpc("dane_me", { p_token: tokenOf() }); } catch (e) {
      if (daneMissing(e)) { daneOff = true; const a = root && root.querySelector('a[href="/dane"]'); if (a) a.remove(); }
      return;
    }
    if (d && d.ok) daneSet(d.bal);
  }
  /* کارت «دانه گرفتی» زیر نمره؛ فقط برای آزمون‌های عمومی و ساخته‌شده با هوش مصنوعی */
  async function daneCard(qid, token) {
    const box = document.getElementById("dnRes");
    if (!box || daneOff || !tokenOf()) return;
    let d = null;
    try { d = await rpc("dane_last", { p_token: tokenOf(), p_quiz: qid }); } catch (e) { if (daneMissing(e)) daneOff = true; return; }
    if (token !== routeToken || !box.isConnected || !d || !d.ok || !d.eligible) return;
    const earned = Number(d.earned) || 0, nNew = Number(d.n_new) || 0, nOld = Number(d.n_old) || 0, nCap = Number(d.n_cap) || 0;
    const pend = d.essay_pending === true, cap = Number(d.cap) || 0, today = Math.max(0, Number(d.today) || 0);
    const capTxt = "سقف امروز (" + faNum(cap) + " دانه) پر شد. اگر روز بعد دوباره همین آزمون را بزنی، دانه‌ی بقیه‌ی پاسخ‌های درستت را می‌گیری.";
    const lv = DANE_LV[d.level] ? " (سطح " + DANE_LV[d.level] + ")" : "";
    let big, sub;
    if (earned > 0) {
      big = danePlus(earned) + (pend ? " دانه تا الان" : " دانه گرفتی");
      sub = pend ? "دانه‌ی پاسخ‌های تشریحی بعد از تصحیح اضافه می‌شود." : nCap ? capTxt : "برای " + faNum(nNew) + " پاسخ درست در این آزمون" + lv;
    } else if (nCap) { big = "سقف امروز پر شد"; sub = capTxt; }
    else if (pend) { big = "دانه بعد از تصحیح"; sub = "دانه‌ی پاسخ‌های تشریحی بعد از تصحیح اضافه می‌شود."; }
    else if (d.low === true) {
      const mp = Number.isInteger(d.min_pct) && d.min_pct > 0 && d.min_pct <= 100 ? d.min_pct : 60;
      big = "به " + faNum(mp) + "٪ نرسیدی";
      sub = "دانه فقط وقتی داده می‌شود که دست‌کم " + faNum(mp) + "٪ پاسخ‌هایت درست باشد. دوباره امتحان کن؛ اگر به " + faNum(mp) + "٪ برسی، دانه‌ی پاسخ‌های درستت را می‌گیری.";
    }
    else if (nOld) { big = "دانه‌ی تازه‌ای نبود"; sub = "هر سؤال فقط یک بار دانه می‌دهد. یک آزمون تازه بزن تا دانه جمع کنی."; }
    else return;                                         /* پاسخ درستی نبود: کارتی لازم نیست */
    daneCss();
    const pct = cap > 0 ? Math.min(100, Math.round((today / cap) * 100)) : 0;
    box.innerHTML = '<div class="card dn-card dn-pop"><div class="dn-top"><span class="dn-big">' + DANE_IC + '</span><div><div class="dn-plus">' + big + '</div><p class="dn-sub">' + esc(sub) + "</p></div></div>" +
      (cap > 0 ? '<div class="dn-bar" role="img" aria-label="امروز ' + faNum(today) + " از " + faNum(cap) + ' دانه"><i></i></div>' : "") +
      '<div class="dn-row"><span>' + (cap > 0 ? "امروز: " + faNum(today) + " از " + faNum(cap) + " دانه" : "") + '</span><a href="/dane">دانه‌های من ←</a></div></div>';
    const bar = box.querySelector(".dn-bar i");
    if (bar) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + "%"; }));
    daneSet(Number(d.bal));
  }
  function viewDane(token) {
    daneCss();
    setTitle("دانه‌های من");
    app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
    (async () => {
      let d;
      try { d = await rpc("dane_me", { p_token: tokenOf() }); } catch (e) {
        if (token !== routeToken) return;
        if (daneMissing(e)) { daneOff = true; return showError("این بخش هنوز فعال نشده است."); }
        return showError(e.message, () => viewDane(token));
      }
      if (token !== routeToken) return;
      if (!d || !d.ok) {
        if (d && d.error === "no_session") { auth.clear(); return go("/signup?next=dane", true); }
        return showError("دانه‌ها بارگذاری نشد.", () => viewDane(token));
      }
      daneSet(d.bal);
      const cap = Number(d.cap) || 0, today = Math.max(0, Number(d.today) || 0), rh = Number.isInteger(d.reset_hour) ? d.reset_hour : 0;
      const mp = Number.isInteger(d.min_pct) && d.min_pct > 0 && d.min_pct <= 100 ? d.min_pct : 60;
      const pct = cap > 0 ? Math.min(100, Math.round((today / cap) * 100)) : 0;
      const hist = Array.isArray(d.hist) ? d.hist : [];
      const day = (v) => {
        const t = new Date(v); if (isNaN(t)) return "";
        const k = (x) => faD(x, "fa-IR");
        const y = new Date(); y.setDate(y.getDate() - 1);
        return k(t) === k(new Date()) ? "امروز" : k(t) === k(y) ? "دیروز" : k(t);
      };
      const row = (h) => '<li><span>' + esc(h.title || "آزمون") + "<small>" + [day(h.at), DANE_LV[h.level] || "", Number(h.n) > 0 ? faNum(h.n) + " پاسخ درست" : ""].filter(Boolean).join(" · ") + '</small></span><b dir="ltr">+' + faNum(Number(h.amount) || 0) + "</b></li>";
      const t = (a, b, c) => "<td><b>" + faNum(a) + "</b></td><td><b>" + faNum(b) + "</b></td><td><b>" + faNum(c) + "</b></td>";
      app.innerHTML =
        '<h1 class="dn-h">دانه‌های من</h1>' +
        '<div class="card dn-card"><div class="dn-top"><span class="dn-big">' + DANE_IC + '</span><div class="dn-bal">' + '<span data-dane>' + fmtN(Number(d.bal) || 0) + "</span><small>دانه</small></div></div>" +
        '<p class="dn-note">دانه با پول خریده نمی‌شود؛ فقط با پاسخ درست جمع می‌شود.</p></div>' +
        (cap > 0 ? '<div class="card dn-card"><div class="dn-row" style="font-weight:800"><span>امروز</span><span>' + faNum(today) + " از " + faNum(cap) + ' دانه</span></div><div class="dn-bar" role="img" aria-label="امروز ' + faNum(today) + " از " + faNum(cap) + ' دانه"><i></i></div>' +
          '<p class="dn-note">هر روز تا ' + faNum(cap) + " دانه می‌توانی جمع کنی. " + daneRhTxt(rh) + " دوباره پر می‌شود.</p></div>" : "") +
        '<div class="card dn-card"><h2>هر پاسخ درست چند دانه؟</h2>' +
        '<table class="dn-t"><thead><tr><th><span class="sr-only">نوع سؤال</span></th><th>آسان</th><th>متوسط</th><th>سخت</th></tr></thead><tbody>' +
        "<tr><td>درست / نادرست</td>" + t(1, 1, 2) + "</tr><tr><td>تستی</td>" + t(1, 2, 3) + "</tr><tr><td>تشریحی</td>" + t(2, 3, 5) + "</tr></tbody></table></div>" +
        '<div class="card dn-card"><h2>قوانین دانه</h2><ul class="dn-ul">' +
        "<li>دانه فقط با پاسخ درست به دست می‌آید. با پول خریده نمی‌شود، به پولک یا پول تبدیل نمی‌شود و به حساب دیگری منتقل نمی‌شود.</li>" +
        "<li>دانه فقط وقتی داده می‌شود که دست‌کم " + faNum(mp) + "٪ سؤال‌های آن آزمون را درست جواب بدهی. اگر کمتر شود، آن بار دانه‌ای نمی‌گیری؛ ولی اگر دوباره در همان آزمون شرکت کنی و به " + faNum(mp) + "٪ برسی، دانه‌ی پاسخ‌های درستت را می‌گیری. در آزمون‌هایی که سؤال تشریحی دارند، این درصد بعد از تصحیح حساب می‌شود.</li>" +
        "<li>هر سؤال فقط بار اولی که درست جواب بدهی دانه می‌دهد. اگر دوباره در همان آزمون شرکت کنی، فقط سؤال‌هایی که قبلاً درست نزده بودی دانه دارند.</li>" +
        "<li>آزمون‌های عمومی و آزمون‌هایی که با هوش مصنوعی ساخته شده‌اند (آزمون‌های خودت هم) دانه می‌دهند. سؤال‌هایی که دستی نوشته یا بعداً ویرایش شده‌اند دانه نمی‌دهند.</li>" +
        "<li>پاسخ تشریحی بعد از تصحیح، اگر درست باشد، دانه می‌دهد.</li>" +
        (cap > 0 ? "<li>هر روز تا " + faNum(cap) + " دانه می‌توانی جمع کنی و روز تازه " + daneRhTxt(rh) + " به وقت تهران شروع می‌شود. پاسخ‌های درستی که بعد از پر شدن سقف بدهی از دست نمی‌روند: اگر روز بعد دوباره همان آزمون را بزنی، دانه‌شان را می‌گیری.</li>" : "") +
        "<li>اگر از دانه سوءاستفاده شود (مثلاً با ساختن چند حساب)، پازمونک می‌تواند دانه‌هایی را که از راه نادرست به دست آمده حذف کند.</li>" +
        "<li>عددها و قوانین دانه ممکن است برای منصفانه‌تر شدن تغییر کند؛ هر تغییری همین‌جا نوشته می‌شود.</li></ul></div>" +
        '<div class="card dn-card"><h2>آخرین دانه‌ها</h2>' +
        (hist.length ? '<ul class="dn-hist">' + hist.map(row).join("") + "</ul>" : '<p class="muted" style="margin:0">هنوز دانه‌ای نگرفته‌ای. یک <a href="/public">آزمون عمومی</a> بزن و اولین دانه‌هایت را جمع کن.</p>') + "</div>" +
        '<p class="dn-foot">به‌زودی: شرکت در تورنمنت‌ها با دانه</p>';
      const bar = app.querySelector(".dn-bar i");
      if (bar) requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = pct + "%"; }));
      window.scrollTo(0, 0);
    })();
  }

  /* ---------- مدیریت و نتایج ---------- */
  function mgCss() {
    if (document.getElementById("mgCss")) return;
    const st = document.createElement("style");
    st.id = "mgCss";
    st.textContent =
      ".mg-link{display:flex;gap:8px;align-items:center;margin-top:8px}" +
      ".mg-link input{flex:1;min-width:0;direction:ltr;text-align:left;font-size:.9rem;font-family:ui-monospace,Menlo,Consolas,monospace}" +
      ".mg-ib{flex:none;width:48px;height:48px;border-radius:14px;display:grid;place-items:center;border:1px solid var(--line);background:var(--surface-solid,var(--surface));color:var(--accent);cursor:pointer;padding:0;transition:transform .15s,background .2s}" +
      ".mg-ib svg{width:20px;height:20px}.mg-ib:active{transform:scale(.94)}" +
      ".mg-ib.mg-pri{background:var(--btn-grad);color:var(--on-accent);border-color:transparent}" +
      ".mg-ib.done{background:#15803d;color:#fff}" +
      ".mg-mini{display:flex;gap:8px;margin:14px 0 4px}" +
      ".mg-mini div{flex:1;min-width:0;text-align:center;padding:8px 4px 7px;border-radius:16px;background:var(--surface);border:1px solid var(--line);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}" +
      ".mg-mini b{display:block;font-size:1.1rem;line-height:1.5;color:var(--accent);font-weight:900}" +
      ".mg-mini span{font-size:.78rem;color:var(--muted)}" +
      ".mg-h{font-size:.95rem;color:var(--muted);font-weight:700;margin:22px 4px 10px}" +
      ".mg-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}" +
      "@media (min-width:760px){.mg-grid{grid-template-columns:repeat(3,1fr)}.mg-grid .mg-w{grid-column:span 1}}" +
      ".mg-t{position:relative;display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:12px;padding:16px 14px;border-radius:22px;background:var(--surface);border:1px solid var(--line);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 10px 28px -20px rgba(15,81,50,.5);text-decoration:none;color:var(--text);font:inherit;text-align:right;cursor:pointer;min-height:112px;width:100%;margin:0;transition:transform .15s,border-color .2s}" +
      ".mg-t:hover{border-color:var(--line-2)}.mg-t:active{transform:scale(.97)}" +
      ".mg-t:focus-visible,.mg-back:focus-visible{outline:3px solid var(--accent);outline-offset:3px}" +
      ".mg-ic{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:color-mix(in srgb,var(--accent) 13%,transparent);color:var(--accent)}" +
      ".mg-ic svg{width:22px;height:22px}" +
      ".mg-t b{font-size:1rem;font-weight:800}" +
      ".mg-bd{position:absolute;top:14px;left:14px;min-width:26px;height:26px;padding:0 8px;box-sizing:border-box;border-radius:13px;background:var(--accent);color:var(--on-accent);font-size:.8rem;font-weight:800;line-height:26px;text-align:center}" +
      ".mg-bd[hidden]{display:none}.mg-bd.mg-bd-w{background:#b45309;color:#fff}" +
      ".mg-dots{display:flex;gap:5px;margin-top:-4px}.mg-dots i{width:14px;height:14px;border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.08)}" +
      ".mg-t.mg-w{flex-direction:row;align-items:center;min-height:0;padding:12px;gap:10px}" +
      ".mg-t.mg-w .mg-ic{width:38px;height:38px;border-radius:12px}.mg-t.mg-w .mg-ic svg{width:19px;height:19px}.mg-t.mg-w b{font-size:.94rem}" +
      ".mg-home>.actions{margin-top:22px}" +
      ".mg-home[hidden],.mg-page[hidden],.mg-sec[hidden]{display:none}" +
      ".mg-top{display:flex;align-items:center;margin-bottom:4px}" +
      ".mg-back{display:inline-flex;align-items:center;gap:6px;padding:8px 14px 8px 12px;border-radius:999px;border:1px solid var(--line);background:var(--surface);color:var(--accent);font:inherit;font-weight:700;font-size:.9rem;cursor:pointer}" +
      ".mg-back svg{width:18px;height:18px}" +
      ".mg-crumb{font-size:.85rem;color:var(--muted);margin:14px 2px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".mg-page h1{margin-top:2px;margin-bottom:14px}" +
      ".mg-sec[data-sec=look] .qt-card .att-head h2,.mg-sec[data-sec=grade]>.card>h2:first-child{display:none}" +
      "@media (prefers-reduced-motion:reduce){.mg-t,.mg-ib{transition:none}}";
    document.head.appendChild(st);
  }
  async function viewManage(id, secret, isNew, token, flags) {
    flags = flags || {};
    attCss();
    const attBad = attNote;
    attNote = false;
    setTitle();
    app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
    let d;
    try { d = await rpc("get_results", { p_id: id, p_secret: secret }); } catch (e) { if (token !== routeToken) return; return showError(e.message, () => viewManage(id, secret, isNew, token, flags)); }
    if (token !== routeToken) return;
    setTitle("مدیریت آزمون: " + d.title);

    const take = baseUrl() + "/q/" + id;
    const subs = Array.isArray(d.submissions) ? d.submissions : [];
    const qs = Array.isArray(d.questions) ? d.questions : [];
    const isEssay = hasEssayQ(qs);                      /* دست‌کم یک سؤال تشریحی (خالص یا ترکیبی) */
    const hybrid = isEssay && qs.some((q) => q && q.type !== "essay");
    const ratio = (s) => (s.total ? s.score / s.total : 0);
    const avg = subs.length ? subs.reduce((a, s) => a + ratio(s), 0) / subs.length : 0;
    const best = subs.length ? Math.max.apply(null, subs.map(ratio)) : 0;
    const when = (v) => { const t = new Date(v); return isNaN(t) ? "" : faD(t, "fa-IR") + " — " + faD(t, "fa-IR", { hour: "2-digit", minute: "2-digit" }); };

    let qfiles = [];
    try { const fl = await rpc("quiz_files_list", { p_id: id, p_secret: secret }); if (Array.isArray(fl)) qfiles = fl; } catch (e) { /* فایلی ذخیره نشده یا قابلیت نصب نیست */ }
    if (token !== routeToken) return;
    /* سقف دفعات شرکت؛ اگر قابلیتش روی سرور نصب نباشد، این کارت نشان داده نمی‌شود */
    let attSet = null;
    try { const as = await rpc("quiz_settings", { p_id: id, p_secret: secret }); if (as && typeof as === "object" && "max_attempts" in as) attSet = as; } catch (e) { /* قابلیت نصب نیست */ }
    if (token !== routeToken) return;
    /* ظاهر آزمون؛ اگر قابلیتش روی سرور نصب نباشد، این کارت نشان داده نمی‌شود */
    let qtCur = null;
    try { const tr = await rpc("quiz_theme", { p_id: id }); if (tr && typeof tr === "object" && "theme" in tr) qtCur = qtClean(tr.theme) || {}; } catch (e) { /* قابلیت نصب نیست */ }
    if (token !== routeToken) return;
    if (qtCur) qtCss();
    let es = null;
    if (isEssay) {
      try { es = await rpc("essay_list", { p_id: id, p_secret: secret }); } catch (e) { es = { error: e.message }; }
      if (token !== routeToken) return;
    }
    const fSize = (n) => n >= 1048576 ? faNum((n / 1048576).toFixed(1).replace(/\.0$/, "")) + " مگابایت" : faNum(Math.max(1, Math.round(n / 1024))) + " کیلوبایت";
    const filesCard = qfiles.length
      ? '<div class="card"><h2>این آزمون با این فایل‌ها ساخته شده</h2>' +
        qfiles.map((f, i) => '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" dir="auto" title="' + esc(f.name) + '">' + esc(f.name) + ' <span class="hint">· ' + fSize(f.size) + '</span></span>' +
          '<button class="btn ghost small" type="button" style="flex:none;width:auto" data-fdl="' + i + '">دانلود</button></div>').join("") +
        "</div>"
      : "";

    const qstat = qs.map((q, i) => {
      const ok = subs.filter((s) => Array.isArray(s.answers) && s.answers[i] === q.correct).length;
      const p = subs.length ? Math.round((ok / subs.length) * 100) : 0;
      const txt = String(q.text || "");
      return '<div class="qstat"><div class="qs-top"><span class="qs-n">' + faNum(i + 1) + '</span><span class="qs-t">' + esc(plainQ(txt).length > 90 ? plainQ(txt).slice(0, 90) + "…" : plainQ(txt)) +
        '</span><span class="badge">' + esc(QTYPES[typeOf(q.type)].short) + '</span><span class="qs-p">' + faNum(p) + '٪</span></div><div class="bar" role="img" aria-label="' + faNum(p) + ' درصد درست"><i style="--w:' + (p / 100) + '"></i></div></div>';
    }).join("");

    /* آزمونِ تازه‌ساخته با هوش مصنوعی: مصرف پولک را یک‌بار و آرام نشان می‌دهد */
    const tkNote = isNew && tkLast ? '<div class="tk-used">' + COIN + "<span>" + faNum(tkLast.used) + " پولک مصرف شد" + (tkLast.bal != null ? " · " + faNum(tkLast.bal) + " پولک باقی مانده" : "") + "</span></div>" : "";
    tkLast = null;
    /* صفحه‌ی «مدیریت آزمون»: صفحه‌ی اصلی با کاشی‌ها، و هر بخش در صفحه‌ی خودش (?s=بخش) */
    mgCss();
    const grpHref = d.group_id && GROUP_ID_RE.test(d.group_id) ? "/g/" + d.group_id : "/";
    const MGI = (p) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + "</svg>";
    const MG_IC = {
      results: MGI('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
      stats: MGI('<path d="M3 3v18h18"/><path d="M7 16v-5"/><path d="M12 16V8"/><path d="M17 16V7"/>'),
      grade: MGI('<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'),
      look: MGI('<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 9.8C22 5.5 17.5 2 12 2z"/>'),
      settings: MGI('<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>'),
      print: MGI('<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'),
      edit: MGI('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
      view: MGI('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>'),
      copy: MGI('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
      ok: MGI('<path d="M20 6L9 17l-5-5"/>'),
      share: MGI('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4"/><path d="M15.4 6.5l-6.8 4"/>'),
      back: MGI('<path d="M9 18l6-6-6-6"/>'),
    };
    const SECS = [
      ["results", "نتایج"],
      qs.length ? ["stats", "آمار سؤال‌ها"] : null,
      isEssay ? ["grade", "تصحیح تشریحی"] : null,
      qtCur ? ["look", "ظاهر آزمون"] : null,
      attSet ? ["settings", "تنظیمات"] : null,
      (qs.length || qfiles.length) ? ["print", "چاپ و فایل‌ها"] : null,
    ].filter(Boolean);
    const SEC_KEYS = SECS.map((x) => x[0]);
    const esPend0 = isEssay && es && Array.isArray(es.submissions) ? es.submissions.filter((x) => !x.graded_at).length : 0;
    const miniHtml = (n, a, b) => '<div><b>' + faNum(n) + "</b><span>شرکت‌کننده</span></div>" +
      "<div><b>" + (a == null ? "—" : faNum(Math.round(a * 100)) + "٪") + "</b><span>میانگین</span></div>" +
      "<div><b>" + (b == null ? "—" : faNum(Math.round(b * 100)) + "٪") + "</b><span>بهترین</span></div>";
    const tile = (k, name) => '<button type="button" class="mg-t" data-mg="' + k + '"><span class="mg-ic">' + MG_IC[k] + "</span>" +
      (k === "results" ? '<span class="mg-bd" id="mgBdR"' + ((isEssay ? (es && Array.isArray(es.submissions) ? es.submissions.length : 0) : subs.length) ? "" : " hidden") + ">" + faNum(isEssay ? (es && Array.isArray(es.submissions) ? es.submissions.length : 0) : subs.length) + "</span>" : "") +
      (k === "grade" ? '<span class="mg-bd mg-bd-w" id="mgBdG"' + (esPend0 ? "" : " hidden") + ' aria-label="' + faNum(esPend0) + ' پاسخ در انتظار تصحیح">' + faNum(esPend0) + "</span>" : "") +
      "<b>" + name + "</b>" +
      (k === "look" ? '<span class="mg-dots" aria-hidden="true"><i style="background:#ef4444"></i><i style="background:#facc15"></i><i style="background:#22c55e"></i></span>' : "") +
      "</button>";
    const sec = (k, html) => SEC_KEYS.indexOf(k) < 0 ? "" : '<section class="mg-sec" data-sec="' + k + '" hidden>' + html + "</section>";
    const resNon = '<div class="stats"><div class="stat"><b>' + faNum(subs.length) + "</b><span>شرکت‌کننده</span></div>" +
      '<div class="stat"><b>' + faNum(Math.round(avg * 100)) + "٪</b><span>میانگین</span></div>" +
      '<div class="stat"><b>' + faNum(Math.round(best * 100)) + "٪</b><span>بهترین نمره</span></div></div>" +
      '<div class="card">' +
      (subs.length
        ? '<div style="overflow-x:auto"><table class="rtbl"><thead><tr><th>نام</th><th>نمره</th><th>زمان</th><th></th></tr></thead><tbody>' +
          subs.map((s, i) => '<tr class="srow"><td class="c-name">' + esc(s.name) + '</td><td class="c-score" data-l="نمره">' + faNum(s.score) + " از " + faNum(s.total) + '</td><td class="c-time" data-l="زمان">' + esc(when(s.created_at)) + '</td><td class="det-cell"><button class="btn ghost small" type="button" data-det="' + i + '" aria-haspopup="dialog">مشاهده جزئیات</button></td></tr>').join("") +
          '</tbody></table></div><div class="actions"><button class="btn ghost small" type="button" id="xlsx">دانلود اکسل</button><button class="btn ghost small" type="button" id="refresh">به‌روزرسانی</button></div>'
        : '<p class="muted">هنوز کسی شرکت نکرده است. لینک آزمون را برای دیگران بفرستید.</p><button class="btn ghost small" type="button" id="refresh">به‌روزرسانی</button>') +
      "</div>";
    const noOne = '<p class="muted">هنوز کسی شرکت نکرده است؛ وقتی کسی پاسخ بدهد، اینجا می‌بینید کدام سؤال سخت‌تر بوده.</p>';
    app.innerHTML =
      '<div class="mg-home">' +
      '<h1 id="mgH0" tabindex="-1">' + esc(d.title) + "</h1>" +
      (d.group_name ? groupChip(d.group_name) + '<p class="hint" style="margin-top:-6px">این آزمون فقط برای اعضای گروه باز می‌شود.</p>' : "") +
      (okDur(d.duration) ? '<p class="dur-badge"><span class="badge">زمان آزمون: ' + fmtDur(d.duration) + "</span></p>" : "") +
      (isNew ? '<div class="card created"><strong>آزمون ساخته شد 🎉</strong><div class="hint">' + (isEssay ? (hybrid ? "سؤال‌های تستی و درست/نادرست خودکار تصحیح می‌شوند؛ سؤال‌های تشریحی را در بخش «تصحیح تشریحی» همین صفحه خودتان تصحیح می‌کنید." : "این آزمون خودکار تصحیح نمی‌شود؛ پاسخ شرکت‌کننده‌ها را در بخش «تصحیح تشریحی» همین صفحه می‌بینید و خودتان تصحیح می‌کنید.") + " اگر سؤالی اشتباه است، با «ویرایش» اصلاحش کنید." : "اگر سؤالی یا پاسخ درستی اشتباه است، با «ویرایش» در همین صفحه اصلاحش کنید.") + '</div>' + tkNote + "</div>" : "") +
      (flags.updated ? '<div class="card created"><strong>تغییرات ذخیره شد ✅</strong>' + (flags.cleared ? '<div class="hint">' + faNum(flags.cleared) + " نتیجه‌ی قبلی پاک شد.</div>" : "") + "</div>" : "") +
      '<div class="card"><h2>لینک آزمون</h2><div class="mg-link"><input id="l1" type="text" readonly value="' + esc(take) + '" aria-label="لینک آزمون">' +
      '<button class="mg-ib mg-pri" type="button" id="mgCopy" aria-label="کپی لینک" title="کپی لینک">' + MG_IC.copy + "</button>" +
      (navigator.share ? '<button class="mg-ib" type="button" id="shareBtn" aria-label="اشتراک‌گذاری" title="اشتراک‌گذاری">' + MG_IC.share + "</button>" : "") + '</div><span class="sr-only" id="mgCopyMsg" role="status" aria-live="polite"></span></div>' +
      (attBad ? '<div class="err" role="alert">آزمون ساخته شد ولی سقف تعداد دفعات شرکت ثبت نشد؛ از بخش «تنظیمات» همین صفحه دوباره تنظیمش کنید.</div>' : "") +
      '<div class="mg-mini" id="mgMini">' + (isEssay ? miniHtml(es && Array.isArray(es.submissions) ? es.submissions.length : 0, null, null) : miniHtml(subs.length, subs.length ? avg : null, subs.length ? best : null)) + "</div>" +
      '<div class="mg-h">بخش‌ها</div><div class="mg-grid">' + SECS.map((x) => tile(x[0], x[1])).join("") + "</div>" +
      '<div class="mg-h">آزمون</div><div class="mg-grid">' +
      '<a class="mg-t mg-w" href="/edit/' + encodeURIComponent(id) + '"><span class="mg-ic">' + MG_IC.edit + "</span><b>ویرایش</b></a>" +
      '<a class="mg-t mg-w" href="/q/' + encodeURIComponent(id) + '"><span class="mg-ic">' + MG_IC.view + "</span><b>دیدن آزمون</b></a></div>" +
      '<div class="actions"><a class="btn ghost" href="' + grpHref + '">' + ICONS.back + (d.group_id ? " بازگشت به گروه" : " بازگشت به صفحه‌ی اصلی") + "</a></div>" +
      "</div>" +
      '<div class="mg-page" hidden>' +
      '<div class="mg-top"><button type="button" class="mg-back" id="mgBack">' + MG_IC.back + "مدیریت آزمون</button></div>" +
      '<p class="mg-crumb">' + esc(d.title) + '</p><h1 id="mgH" tabindex="-1"></h1>' +
      sec("results", isEssay ? '<div id="esRes"></div>' : resNon) +
      sec("stats", isEssay ? '<div id="esQs"></div>' : (subs.length ? '<div class="card"><p class="hint" style="margin-top:0">درصد پاسخ درست هر سؤال</p>' + qstat + "</div>" : noOne)) +
      sec("grade", isEssay ? esShell(es, qs) : "") +
      sec("look", qtCur ? qtHtml() : "") +
      sec("settings", attSet ? attHtml(attSet.max_attempts) : "") +
      sec("print", (qs.length ? '<div class="card"><h2>دریافت آزمون برای چاپ</h2>' +
        '<div class="actions"><button class="btn small exp exp-w" type="button" id="expDocx">' + EXP_IC_W + '<span class="exp-t">فایل Word</span></button><button class="btn small exp exp-p" type="button" id="expPdf">' + EXP_IC_P + '<span class="exp-t">فایل PDF</span></button></div><p class="hint" id="expMsg" role="status" hidden></p></div>' : "") + filesCard) +
      "</div>";

    /* جزئیات پاسخ هر شرکت‌کننده (فقط در سایت؛ در فایل اکسل نیست) */
    const detailHtml = (s) => {
      const ans = Array.isArray(s.answers) ? s.answers : [];
      if (isEssay) {
        return qs.map((q, i) => {
          if (q.type !== "essay") {
            const opts = Array.isArray(q.options) ? q.options : [];
            const has = Number.isInteger(ans[i]) && ans[i] >= 0 && ans[i] < opts.length;
            const right = has && ans[i] === q.correct;
            const st2 = !has ? ["r-skip", "بدون پاسخ"] : right ? ["r-ok", "درست"] : ["r-bad", "غلط"];
            const row2 = (label, text, cls) => '<div class="dl ' + cls + '"><span class="dl-k">' + label + '</span><span class="dl-v">' + esc(text) + "</span></div>";
            let b2 = row2("پاسخ شرکت‌کننده", has ? opts[ans[i]] : "پاسخی نداده", has ? (right ? "r-ok" : "r-bad") : "r-skip");
            if (!right && opts[q.correct] != null) b2 += row2("پاسخ درست", opts[q.correct], "r-ok");
            return '<div class="dq ' + st2[0] + '"><div class="dq-top"><span class="dq-n">' + faNum(i + 1) + '</span><span class="dq-t">' + esc(q.text) + '</span><span class="dq-s ' + st2[0] + '">' + st2[1] + "</span></div>" + b2 + "</div>";
          }
          const t = ans[i] == null ? "" : String(ans[i]).trim();
          const mk = Array.isArray(s.marks) ? s.marks[i] : null;
          const state = mk === true ? ["r-ok", "درست"] : mk === false ? ["r-bad", "نادرست"] : ["r-skip", "تصحیح نشده"];
          return '<div class="dq ' + state[0] + '"><div class="dq-top"><span class="dq-n">' + faNum(i + 1) + '</span><span class="dq-t">' + esc(q.text) + '</span><span class="dq-s ' + state[0] + '">' + state[1] + "</span></div>" +
            '<div class="dl ' + (t ? "" : "r-skip") + '"><span class="dl-k">پاسخ شرکت‌کننده</span><span class="dl-v" style="white-space:pre-wrap">' + esc(t || "پاسخی نداده") + "</span></div></div>";
        }).join("");
      }
      return qs.map((q, i) => {
        const mine = ans[i];
        const opts = Array.isArray(q.options) ? q.options : [];
        const has = Number.isInteger(mine) && mine >= 0 && mine < opts.length;
        const right = has && mine === q.correct;
        const state = !has ? ["r-skip", "بدون پاسخ"] : right ? ["r-ok", "درست"] : ["r-bad", "غلط"];
        const row = (label, text, cls) => '<div class="dl ' + cls + '"><span class="dl-k">' + label + '</span><span class="dl-v">' + esc(text) + "</span></div>";
        let body = row("پاسخ شرکت‌کننده", has ? opts[mine] : "پاسخی نداده", has ? (right ? "r-ok" : "r-bad") : "r-skip");
        if (!right && opts[q.correct] != null) body += row("پاسخ درست", opts[q.correct], "r-ok");
        return '<div class="dq ' + state[0] + '"><div class="dq-top"><span class="dq-n">' + faNum(i + 1) + '</span><span class="dq-t">' + esc(q.text) + '</span><span class="dq-s ' + state[0] + '">' + state[1] + "</span></div>" + body + "</div>";
      }).join("");
    };
    let closeModal = null;
    const openDetails = (s, opener) => {
      if (closeModal) closeModal();
      const ov = document.createElement("div");
      ov.className = "modal";
      ov.innerHTML = '<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="mdT"><div class="modal-head"><h2 id="mdT">جزئیات پاسخ‌ها<span class="sub">' + esc(s.name) + " — " + (s.pending ? "در انتظار تصحیح" : faNum(s.score) + " از " + faNum(s.total)) + '</span></h2><button class="btn ghost small" type="button" id="mdX">بستن</button></div><div class="modal-body">' + (qs.length ? detailHtml(s) : '<p class="muted">جزئیاتی موجود نیست.</p>') + "</div></div>";
      document.body.appendChild(ov);
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const onKey = (e) => { if (e.key === "Escape") closeModal(); };
      closeModal = () => {
        document.removeEventListener("keydown", onKey);
        document.body.style.overflow = prevOverflow;
        ov.remove();
        closeModal = null;
        if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      };
      document.addEventListener("keydown", onKey);
      ov.addEventListener("click", (e) => { if (e.target === ov) closeModal(); });
      ov.querySelector("#mdX").addEventListener("click", () => closeModal());
      ov.querySelector("#mdX").focus({ preventScroll: true });
      renderMath(ov);
      const prevCleanup = cleanup;
      cleanup = () => { if (closeModal) closeModal(); if (prevCleanup) prevCleanup(); };
    };
    app.querySelectorAll("[data-det]").forEach((btn) => {
      btn.addEventListener("click", () => openDetails(subs[Number(btn.getAttribute("data-det"))], btn));
    });

    app.querySelectorAll("[data-fdl]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const f = qfiles[Number(btn.getAttribute("data-fdl"))];
        if (!f || btn.disabled) return;
        const old = btn.textContent;
        btn.disabled = true;
        try {
          const chunks = [];
          for (let p = 0; p < f.parts; p++) {
            btn.textContent = "…" + faNum(Math.round((p / f.parts) * 100)) + "٪";
            const b64 = await rpc("quiz_file_part", { p_id: id, p_secret: secret, p_file: f.id, p_part: p });
            const bin = atob(String(b64));
            const u = new Uint8Array(bin.length);
            for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
            chunks.push(u);
          }
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob(chunks, { type: f.mime || "application/octet-stream" }));
          a.download = f.name || "file";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        } catch (e) {
          btn.disabled = false; btn.textContent = "ناموفق؛ دوباره تلاش کنید";
          return;
        }
        btn.disabled = false; btn.textContent = old;
      });
    });
    copyHandlers(app);
    /* اعداد صفحه‌ی اصلی مدیریت (شرکت‌کننده، میانگین، بهترین) و نشان‌های روی کاشی‌ها */
    const mgSync = (n, a, b, pend) => {
      const mini = document.getElementById("mgMini");
      if (mini) mini.innerHTML = miniHtml(n, a, b);
      const br = document.getElementById("mgBdR");
      if (br) { br.textContent = faNum(n); br.hidden = !n; }
      const bg = document.getElementById("mgBdG");
      if (bg && pend != null) { bg.textContent = faNum(pend); bg.hidden = !pend; bg.setAttribute("aria-label", faNum(pend) + " پاسخ در انتظار تصحیح"); }
    };
    const mgCopy = document.getElementById("mgCopy");
    let mgCopyT = 0;
    mgCopy.addEventListener("click", async () => {
      const inp = document.getElementById("l1");
      let ok = true;
      try { await navigator.clipboard.writeText(inp.value); } catch (e) { inp.select(); try { ok = document.execCommand("copy"); } catch (e2) { ok = false; } }
      if (!ok) return;
      clearTimeout(mgCopyT);
      mgCopy.innerHTML = MG_IC.ok; mgCopy.classList.add("done");
      document.getElementById("mgCopyMsg").textContent = "لینک کپی شد";
      mgCopyT = setTimeout(() => { if (!mgCopy.isConnected) return; mgCopy.innerHTML = MG_IC.copy; mgCopy.classList.remove("done"); document.getElementById("mgCopyMsg").textContent = ""; }, 1600);
    });
    /* جابه‌جایی بین بخش‌ها بدون بارگذاری دوباره؛ آدرس هر بخش ‎/m/آزمون?s=بخش‎ است و دکمه‌ی «عقب» هم کار می‌کند */
    const mgHome = app.querySelector(".mg-home"), mgPage = app.querySelector(".mg-page"), mgH = document.getElementById("mgH");
    const mgOf = () => { const m = /(?:^|[?&])s=([a-z]+)(?:&|$)/.exec(location.search); return m && SEC_KEYS.indexOf(m[1]) >= 0 ? m[1] : "home"; };
    const mgUrl = (k) => "/m/" + encodeURIComponent(id) + (k === "home" ? "" : "?s=" + k);
    let mgCur = null, mgDepth = 0;
    const mgShow = (k, how) => {
      if (SEC_KEYS.indexOf(k) < 0) k = "home";
      if (closeModal) closeModal();
      if (how === "push" || how === "replace") { const to = mgUrl(k); if (to !== curPath()) { try { history[how === "push" ? "pushState" : "replaceState"](null, "", to); } catch (e) { /* ignore */ } } }
      mgHome.hidden = k !== "home";
      mgPage.hidden = k === "home";
      app.querySelectorAll(".mg-sec").forEach((x) => { x.hidden = x.dataset.sec !== k; });
      if (k !== "home") mgH.textContent = (SECS.filter((x) => x[0] === k)[0] || [])[1] || "";
      const moved = mgCur !== null && mgCur !== k;
      mgCur = k;
      if (moved) { window.scrollTo(0, 0); (k === "home" ? document.getElementById("mgH0") : mgH).focus({ preventScroll: true }); }
    };
    app.querySelectorAll(".mg-grid [data-mg]").forEach((b) => b.addEventListener("click", () => { mgDepth = 1; mgShow(b.dataset.mg, "push"); }));
    document.getElementById("mgBack").addEventListener("click", () => {
      if (mgDepth === 1) { mgDepth = 0; history.back(); return; }
      mgShow("home", "replace");
    });
    navHook = () => {
      if (token !== routeToken || !mgHome.isConnected) return false;
      const p = location.pathname.split("/").filter(Boolean);
      if (p.length !== 2 || p[0] !== "m" || safeDecode(p[1]) !== id) return false;
      const k = mgOf();
      mgDepth = k === "home" ? 0 : 1;
      mgShow(k, null);
      return true;
    };
    mgShow(mgOf(), null);
    /* آمار آزمون تشریحی (شرکت‌کننده، میانگین، بهترین نمره، جدول نتایج، آمار هر سؤال): فقط پاسخ‌های تصحیح‌شده در نمره و درصدها حساب می‌شوند */
    let esRows = [];
    const renderEsRes = () => {
      const box = document.getElementById("esRes");
      if (!box || !es || !Array.isArray(es.submissions)) return;
      const nq = qs.length;
      esRows = es.submissions.map((s) => {
        const marks = Array.isArray(s.marks) ? s.marks : [];
        const au = Array.isArray(s.auto) ? s.auto : [];
        const done = !!s.graded_at;
        /* نمره = درست‌های خودکار (تستی/درست‌نادرست) + درست‌های تشریحی که سازنده ✓ زده */
        const score = qs.reduce((a, q, i) => a + ((q.type === "essay" ? marks[i] : au[i]) === true ? 1 : 0), 0);
        const autoOk = qs.reduce((a, q, i) => a + (q.type !== "essay" && au[i] === true ? 1 : 0), 0);
        return { name: s.name, answers: s.answers, marks: marks, auto: au, pending: !done, score: score, autoOk: autoOk, total: nq, created_at: s.created_at };
      });
      const g = esRows.filter((r) => !r.pending);
      const rt = (r) => (r.total ? r.score / r.total : 0);
      const avgE = g.length ? g.reduce((a, r) => a + rt(r), 0) / g.length : null;
      const bestE = g.length ? Math.max.apply(null, g.map(rt)) : null;
      const pc = (v) => (v == null ? "—" : faNum(Math.round(v * 100)) + "٪");
      const qst = qs.map((q, i) => {
        const isQE = q.type === "essay";
        const src = isQE ? g : esRows;   /* تشریحی: فقط تصحیح‌شده‌ها؛ تستی/درست‌نادرست: همه‌ی شرکت‌کننده‌ها */
        const ok = src.filter((r) => (isQE ? r.marks[i] : r.auto[i]) === true).length;
        const p = src.length ? Math.round((ok / src.length) * 100) : 0;
        const txt = plainQ(String(q.text || ""));
        return '<div class="qstat"><div class="qs-top"><span class="qs-n">' + faNum(i + 1) + '</span><span class="qs-t">' + esc(txt.length > 90 ? txt.slice(0, 90) + "…" : txt) +
          '</span><span class="badge">' + esc(QTYPES[typeOf(q.type)].short) + '</span><span class="qs-p">' + faNum(p) + '٪</span></div><div class="bar" role="img" aria-label="' + faNum(p) + ' درصد درست"><i style="--w:' + (p / 100) + '"></i></div></div>';
      }).join("");
      box.innerHTML =
        '<div class="stats"><div class="stat"><b>' + faNum(esRows.length) + "</b><span>شرکت‌کننده</span></div>" +
        '<div class="stat"><b>' + pc(avgE) + "</b><span>میانگین</span></div>" +
        '<div class="stat"><b>' + pc(bestE) + "</b><span>بهترین نمره</span></div></div>" +
        (esRows.length && esRows.length !== g.length ? '<p class="hint">میانگین و بهترین نمره فقط از پاسخ‌های تصحیح‌شده حساب می‌شود.</p>' : "") +
        '<div class="card">' +
        (esRows.length
          ? '<div style="overflow-x:auto"><table class="rtbl"><thead><tr><th>نام</th><th>نمره</th><th>زمان</th><th></th></tr></thead><tbody>' +
            esRows.map((r, i) => '<tr class="srow"><td class="c-name">' + esc(r.name) + '</td><td class="c-score" data-l="نمره">' + (r.pending ? "در انتظار تصحیح" + (hybrid ? ' <span class="hint">(تستی: ' + faNum(r.autoOk) + " از " + faNum(qs.filter((q) => q.type !== "essay").length) + ")</span>" : "") : faNum(r.score) + " از " + faNum(r.total)) + '</td><td class="c-time" data-l="زمان">' + esc(when(r.created_at)) +
              '</td><td class="det-cell"><button class="btn ghost small" type="button" data-esdet="' + i + '" aria-haspopup="dialog">مشاهده جزئیات</button></td></tr>').join("") +
            '</tbody></table></div><div class="actions"><button class="btn ghost small" type="button" id="esXlsx">دانلود اکسل</button></div>'
          : '<p class="muted">هنوز کسی شرکت نکرده است. لینک آزمون را برای دیگران بفرستید.</p>') +
        "</div>";
      const qbox = document.getElementById("esQs");
      if (qbox) qbox.innerHTML = esRows.length && nq ? '<div class="card"><p class="hint" style="margin-top:0">درصد پاسخ درست هر سؤال' + (hybrid ? "؛ تشریحی‌ها از پاسخ‌های تصحیح‌شده" : "، از پاسخ‌های تصحیح‌شده") + '</p>' + qst + "</div>" : noOne;
      mgSync(esRows.length, avgE, bestE, esRows.length - g.length);
      box.querySelectorAll("[data-esdet]").forEach((btn) => {
        btn.addEventListener("click", () => openDetails(esRows[Number(btn.getAttribute("data-esdet"))], btn));
      });
      const xb = box.querySelector("#esXlsx");
      if (xb) xb.addEventListener("click", () => {
        const rows = [["نام", "نمره", "از", "وضعیت", "زمان"]].concat(esRows.map((r) => [r.name, r.pending ? "" : r.score, r.total, r.pending ? "در انتظار تصحیح" : "تصحیح شده", r.created_at]));
        const blob = new Blob([makeXlsx(rows)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = "results-" + id + ".xlsx";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    };
    if (isEssay) { esMount(app, { id: id, secret: secret, qs: qs, es: es, onChange: renderEsRes }); renderEsRes(); }
    renderMath(app);
    document.getElementById("refresh").addEventListener("click", () => viewManage(id, secret, false, token));
    const share = document.getElementById("shareBtn");
    if (share) share.addEventListener("click", () => { navigator.share({ title: d.title, url: take }).catch(() => {}); });
    /* تعداد دفعات شرکت: هر تغییر خودکار ذخیره می‌شود (آخرین انتخاب برنده است) */
    if (attSet) {
      let attSeq = 0, attChain = Promise.resolve();
      const attCtl = attBind(app, attSet.max_attempts, (v) => {
        const mine = ++attSeq;
        attChain = attChain.then(async () => {
          if (mine !== attSeq) return;
          try {
            await rpc("set_quiz_attempts", { p_id: id, p_secret: secret, p_max: v });
            if (token === routeToken && mine === attSeq) attCtl.flash(true);
          } catch (e) { if (token === routeToken && mine === attSeq) attCtl.flash(false); }
        });
      });
    }
    /* ظاهر آزمون: با دکمه‌ی «ذخیره‌ی ظاهر» ثبت می‌شود */
    if (qtCur) qtBind(app, qtCur, (t) => rpc("set_quiz_theme", { p_id: id, p_secret: secret, p_theme: t }));
    /* دریافت آزمون برای چاپ (Word و PDF) */
    const expMsg = document.getElementById("expMsg");
    const expRun = (btn, label, fn) => {
      if (!btn) return;
      btn.addEventListener("click", async () => {
        if (btn.disabled) return;
        const lbl = btn.querySelector(".exp-t") || btn;
        const old = lbl.textContent;
        btn.disabled = true; lbl.textContent = "در حال آماده‌سازی…";
        if (expMsg) expMsg.hidden = true;
        try { await fn(); } catch (e) { if (expMsg) { expMsg.hidden = false; expMsg.textContent = "ساخت " + label + " ناموفق بود؛ دوباره تلاش کنید."; } }
        btn.disabled = false; lbl.textContent = old;
      });
    };
    expRun(document.getElementById("expDocx"), "فایل Word", async () => {
      const P = prnData(d, qs);
      prnSave(new Blob([makeDocx(P)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), prnFileName(d.title) + ".docx");
    });
    expRun(document.getElementById("expPdf"), "فایل PDF", async () => {
      await printQuizPdf(prnData(d, qs));
      if (expMsg) { expMsg.hidden = false; expMsg.textContent = "در پنجره‌ی چاپ، مقصد را «ذخیره به‌صورت PDF» (Save as PDF) بگذارید."; }
    });
    const xlsxBtn = document.getElementById("xlsx");
    if (xlsxBtn) xlsxBtn.addEventListener("click", () => {
      const rows = [["نام", "نمره", "از", "زمان"]].concat(subs.map((s) => [s.name, s.score, s.total, s.created_at]));
      const bytes = makeXlsx(rows);
      const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "results-" + id + ".xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }

  /* ساخت فایل اکسل (xlsx) بدون کتابخانه: یک zip ساده (بدون فشرده‌سازی) از چند فایل XML. ردیف اول پررنگ، شیت راست‌به‌چپ */
  function makeXlsx(rows) {
    const enc = new TextEncoder();
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
    const col = (i) => String.fromCharCode(65 + i);
    const sheetRows = rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => {
      const ref = col(ci) + (ri + 1);
      if (ri > 0 && typeof v === "number" && isFinite(v)) return '<c r="' + ref + '"><v>' + v + "</v></c>";
      return '<c r="' + ref + '" t="inlineStr"' + (ri === 0 ? ' s="1"' : "") + "><is><t>" + esc(v == null ? "" : v) + "</t></is></c>";
    }).join("") + "</row>").join("");
    const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const files = [
      ["[Content_Types].xml", X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ["_rels/.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ["xl/workbook.xml", X + "<workbook " + NS + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Results" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ["xl/styles.xml", X + "<styleSheet " + NS + '><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ["xl/worksheets/sheet1.xml", X + "<worksheet " + NS + '><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><cols><col min="1" max="1" width="28" customWidth="1"/><col min="2" max="3" width="9" customWidth="1"/><col min="4" max="4" width="26" customWidth="1"/></cols><sheetData>' + sheetRows + "</sheetData></worksheet>"],
    ];
    const T = [];
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
    const crc = (u) => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const parts = [], central = [];
    let off = 0;
    const u16 = (n) => [n & 255, (n >>> 8) & 255], u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    files.forEach(([name, text]) => {
      const nm = enc.encode(name), data = enc.encode(text), c = crc(data);
      const head = [0x50, 0x4B, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nm.length), ...u16(0)];
      parts.push(new Uint8Array(head), nm, data);
      central.push(new Uint8Array([0x50, 0x4B, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
      off += head.length + nm.length + data.length;
    });
    const cdSize = central.reduce((a, x) => a + x.length, 0);
    const end = new Uint8Array([0x50, 0x4B, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
    return concatBytes(parts.concat(central, [end]));
  }
  function concatBytes(list) {
    const total = list.reduce((a, x) => a + x.length, 0), out = new Uint8Array(total);
    let o = 0; list.forEach((x) => { out.set(x, o); o += x.length; });
    return out;
  }

  /* ---------- خروجی چاپ: فایل Word (docx) و PDF؛ فقط سؤال و گزینه‌ها، بدون پاسخ ---------- */
  const PRN_LETTERS = ["الف", "ب", "ج", "د", "ه", "و", "ز", "ح"];
  const prnData = (d, qs) => ({
    title: String(d.title || "آزمون"),
    desc: String(d.description || ""),
    dur: okDur(d.duration),
    qs: (Array.isArray(qs) ? qs : []).map((q) => {
      const tf = typeOf(q.type) === "tf";
      let opts = Array.isArray(q.options) ? q.options.map((o) => String(o == null ? "" : o)) : [];
      if (tf && opts.length < 2) opts = ["درست", "نادرست"];
      return { tf, es: typeOf(q.type) === "essay", text: String(q.text == null ? "" : q.text), opts };
    }),
  });
  const prnFileName = (t) => (String(t || "").replace(/[\\/:*?"<>|\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "azmoon");
  const prnSave = (blob, name) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  /* فرمول LaTeX → متن ساده‌ی خوانا (برای Word که فرمول KaTeX را نمی‌فهمد) */
  const PRN_SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ" };
  const PRN_SUB = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎" };
  const PRN_SYM = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", omega: "ω", Delta: "Δ", Sigma: "Σ", Omega: "Ω", Pi: "Π", Theta: "Θ",
    times: "×", div: "÷", cdot: "·", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "∼", cong: "≅", propto: "∝", infty: "∞", circ: "°", degree: "°",
    to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftrightarrow: "⇔", cup: "∪", cap: "∩", in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", emptyset: "∅", varnothing: "∅",
    angle: "∠", triangle: "△", perp: "⊥", parallel: "∥", sum: "Σ", prod: "∏", int: "∫", ldots: "…", cdots: "⋯", dots: "…", prime: "′", forall: "∀", exists: "∃", therefore: "∴", because: "∵", neg: "¬", land: "∧", lor: "∨", mid: "|", nabla: "∇" };
  function latexToText(src) {
    const s = String(src);
    let i = 0;
    const group = () => {
      while (s[i] === " ") i++;
      if (s[i] === "{") {
        let dep = 1, j = i + 1;
        while (j < s.length && dep) { if (s[j] === "{") dep++; else if (s[j] === "}") dep--; j++; }
        const inner = s.slice(i + 1, dep ? j : j - 1);
        i = j;
        return inner;
      }
      if (s[i] === "\\") { const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); i += m[0].length; return m[0]; }
      return i < s.length ? s[i++] : "";
    };
    const simple = (x) => /^[\wα-ωΑ-Ω.٫°′]+$/.test(x);
    let out = "";
    while (i < s.length) {
      const c = s[i];
      if (c === "\\") {
        const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
        const name = m[1];
        i += m[0].length;
        if (name === "frac" || name === "dfrac" || name === "tfrac") {
          const a = latexToText(group()), b = latexToText(group());
          out += (simple(a) ? a : "(" + a + ")") + "/" + (simple(b) ? b : "(" + b + ")");
        } else if (name === "sqrt") {
          let idx = "";
          if (s[i] === "[") { const j = s.indexOf("]", i); if (j > i) { idx = s.slice(i + 1, j); i = j + 1; } }
          const a = latexToText(group());
          const r = idx === "3" ? "∛" : idx === "4" ? "∜" : idx ? (PRN_SUP[idx] || "") + "√" : "√";
          out += r + (simple(a) ? a : "(" + a + ")");
        } else if (/^(text|textbf|textit|mathrm|mathbf|mathit|mathbb|mathcal|boldsymbol|operatorname|overline|bar|overrightarrow|widehat|hat|underline)$/.test(name)) {
          out += latexToText(group());
        } else if (name === "vec") {
          out += latexToText(group()) + "⃗";
        } else if (name === "left" || name === "right") {
          if (s[i] === ".") i++;
        } else if (name === "{" || name === "}" || name === "%" || name === "$" || name === "&" || name === "_" || name === "#") {
          out += name;
        } else if (name === "," || name === ";" || name === ":" || name === " " || name === "quad" || name === "qquad" || name === "\\") {
          out += name === "quad" || name === "qquad" ? "  " : " ";
        } else if (PRN_SYM[name]) {
          out += PRN_SYM[name];
        } else if (/^(sin|cos|tan|cot|sec|csc|log|ln|lim|max|min|gcd|lcm|det|exp|mod)$/.test(name)) {
          out += name;
        } /* هر دستور ناشناخته نادیده گرفته می‌شود */
      } else if (c === "^" || c === "_") {
        i++;
        const g = latexToText(group());
        const map = c === "^" ? PRN_SUP : PRN_SUB;
        const mapped = Array.from(g).map((ch) => map[ch]);
        if (g === "°" || g === "′") out += g;
        else if (g && mapped.every(Boolean)) out += mapped.join("");
        else out += c + (g.length > 1 ? "(" + g + ")" : g);
      } else if (c === "{" || c === "}") { i++; }
      else if (c === "~") { out += " "; i++; }
      else { out += c; i++; }
    }
    return out;
  }
  /* متن سؤال → تکه‌های «متن» و «فرمول» */
  function prnSegments(text) {
    const t = normalizeMath(String(text));
    const out = [];
    const re = /\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g;
    let last = 0, m;
    while ((m = re.exec(t))) {
      if (m.index > last) out.push({ t: t.slice(last, m.index) });
      out.push({ m: m[1] != null ? m[1] : m[2] });
      last = re.lastIndex;
    }
    if (last < t.length) out.push({ t: t.slice(last) });
    return out;
  }

  /* zip ساده (بدون فشرده‌سازی) */
  function zipStore(files) {
    const enc = new TextEncoder();
    const T = [];
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
    const crc = (u) => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = T[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const parts = [], central = [];
    let off = 0;
    const u16 = (n) => [n & 255, (n >>> 8) & 255], u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
    files.forEach(([name, text]) => {
      const nm = enc.encode(name), data = enc.encode(text), c = crc(data);
      const head = [0x50, 0x4B, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nm.length), ...u16(0)];
      parts.push(new Uint8Array(head), nm, data);
      central.push(new Uint8Array([0x50, 0x4B, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
      off += head.length + nm.length + data.length;
    });
    const cdSize = central.reduce((a, x) => a + x.length, 0);
    const end = new Uint8Array([0x50, 0x4B, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
    return concatBytes(parts.concat(central, [end]));
  }

  /* هر نویسه‌ی غیرحرفی با علامت چپ‌به‌راست (LRM) همراه می‌شود تا فرمول در Word وارونه نشود (مثلاً (−۵) نشود (۵−)) */
  const prnLtr = (t) => "\u200E" + Array.from(String(t)).map((c) => (/[\p{L}\p{N}]/u.test(c) ? c : c + "\u200E")).join("");

  /* فایل Word (docx): A4، راست‌به‌چپ، هر گزینه در یک خط با الف) ب) ج) د) و هر سؤال با گزینه‌هایش در یک صفحه */
  function makeDocx(P) {
    const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const xe = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
    const FONT = "Tahoma";
    const rpr = (o) => '<w:rPr><w:rFonts w:ascii="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '"/>' + (o.b ? "<w:b/><w:bCs/>" : "") +
      '<w:sz w:val="' + o.sz + '"/><w:szCs w:val="' + o.sz + '"/>' + (o.rtl ? '<w:rtl/><w:lang w:bidi="fa-IR"/>' : "") + "</w:rPr>";
    const run = (text, o) => String(text).split("\n").map((t, k) => "<w:r>" + rpr(o) + (k ? "<w:br/>" : "") + '<w:t xml:space="preserve">' + xe(t) + "</w:t></w:r>").join("");
    const runsOf = (text, o) => prnSegments(text).map((sg) => sg.m != null
      ? run(prnLtr(latexToText(sg.m)), Object.assign({}, o, { rtl: false }))
      : run(sg.t, Object.assign({}, o, { rtl: true }))).join("");
    const para = (inner, o) => "<w:p><w:pPr>" + (o.keep ? "<w:keepNext/>" : "") + "<w:keepLines/>" +
      (o.border ? '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="6" w:color="000000"/></w:pBdr>' : "") + "<w:bidi/>" +
      '<w:spacing w:before="0" w:after="' + (o.after || 0) + '" w:line="' + (o.line || 340) + '" w:lineRule="auto"/>' + (o.jc ? '<w:jc w:val="' + o.jc + '"/>' : "") + "</w:pPr>" + inner + "</w:p>";
    const body = [];
    body.push(para(runsOf(P.title, { sz: 34, b: true }), { jc: "center", after: 120 }));
    if (P.desc.trim()) body.push(para(runsOf(P.desc.trim(), { sz: 22 }), { jc: "center", after: 120 }));
    const meta = "تعداد سؤال: " + faNum(P.qs.length) + (P.dur ? "      زمان آزمون: " + fmtDur(P.dur) : "");
    body.push(para(run(meta, { sz: 22, rtl: true }), { jc: "center", after: 160 }));
    body.push(para(run("نام و نام‌خانوادگی: ……………………………     تاریخ: …………………     نمره: ………………", { sz: 22, rtl: true }), { border: true, after: 280 }));
    P.qs.forEach((q, i) => {
      body.push(para(run(faNum(i + 1) + ". ", { sz: 24, b: true, rtl: true }) + runsOf(q.text, { sz: 24, b: true }), { keep: true, after: 60 }));
      if (q.tf) {
        const line = q.opts.slice(0, 2).map((o, j) => PRN_LETTERS[j] + ") " + o).join("          ");
        body.push(para(run(line, { sz: 24, rtl: true }), { after: 200 }));
      } else if (q.es) {
        for (let k = 0; k < 4; k++) body.push(para(run("………………………………………………………………………………………………………………", { sz: 24, rtl: true }), { after: k === 3 ? 200 : 60 }));
      } else {
        q.opts.forEach((o, j) => {
          const last = j === q.opts.length - 1;
          body.push(para(run(PRN_LETTERS[j] + ") ", { sz: 24, rtl: true }) + runsOf(o, { sz: 24 }), { keep: !last, after: last ? 200 : 0 }));
        });
      }
    });
    const sect = '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/><w:bidi/></w:sectPr>';
    const fld = (c) => '<w:r><w:fldChar w:fldCharType="' + c + '"/></w:r>';
    const footer = X + "<w:ftr " + W + '><w:p><w:pPr><w:jc w:val="center"/></w:pPr>' + fld("begin") + '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' + fld("separate") + '<w:r><w:t>1</w:t></w:r>' + fld("end") + "</w:p></w:ftr>";
    const styles = X + "<w:styles " + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="' + FONT + '" w:hAnsi="' + FONT + '" w:cs="' + FONT + '"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="fa-IR" w:bidi="fa-IR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>';
    const files = [
      ["[Content_Types].xml", X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'],
      ["_rels/.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ["word/_rels/document.xml.rels", X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>'],
      ["word/document.xml", X + "<w:document " + W + "><w:body>" + body.join("") + sect + "</w:body></w:document>"],
      ["word/styles.xml", styles],
      ["word/footer1.xml", footer],
    ];
    return zipStore(files);
  }

  /* PDF: صفحه‌ی چاپ A4 در یک iframe نامرئی و باز شدن پنجره‌ی چاپ مرورگر (همان‌جا «ذخیره به‌صورت PDF»). متن و فرمول‌ها کامل و درست می‌مانند */
  async function printQuizPdf(P) {
    const ok = await loadKatex();
    const fmt = (text) => {
      const parts = prnSegments(text).map((sg) => sg.m != null ? (ok ? "\\(" + esc(sg.m) + "\\)" : '<span dir="ltr">' + esc(latexToText(sg.m)) + "</span>") : esc(sg.t));
      return parts.join("").replace(/\n/g, "<br>");
    };
    let h = "<h1>" + esc(P.title) + "</h1>";
    if (P.desc.trim()) h += '<p class="desc">' + fmt(P.desc.trim()) + "</p>";
    h += '<p class="meta">تعداد سؤال: ' + faNum(P.qs.length) + (P.dur ? " &nbsp;&nbsp;|&nbsp;&nbsp; زمان آزمون: " + esc(fmtDur(P.dur)) : "") + "</p>";
    h += '<p class="who">نام و نام‌خانوادگی: ………………………………… &nbsp;&nbsp; تاریخ: …………………… &nbsp;&nbsp; نمره: ………………</p>';
    P.qs.forEach((q, i) => {
      h += '<div class="q"><div class="qt"><b>' + faNum(i + 1) + ".</b> " + fmt(q.text) + "</div>";
      if (q.es) { h += '<div class="es-lines"></div></div>'; return; }
      h += '<div class="opts' + (q.tf ? " tf" : "") + '">' + q.opts.map((o, j) => '<div class="o"><span class="l">' + PRN_LETTERS[j] + ")</span> " + fmt(o) + "</div>").join("") + "</div></div>";
    });
    const box = document.createElement("div");
    box.innerHTML = h;
    if (ok && window.renderMathInElement) {
      try { window.renderMathInElement(box, { delimiters: [{ left: "\\[", right: "\\]", display: false }, { left: "\\(", right: "\\)", display: false }], throwOnError: false }); } catch (e) { /* ignore */ }
    }
    const fr = document.createElement("iframe");
    fr.setAttribute("aria-hidden", "true");
    fr.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none";
    document.body.appendChild(fr);
    const doc = fr.contentDocument;
    doc.open();
    doc.write('<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>' + esc(prnFileName(P.title)) + "</title></head><body></body></html>");
    doc.close();
    const st = doc.createElement("style");
    st.textContent = '@font-face{font-family:PzPrint;src:url("' + location.origin + '/vazirmatn.woff2") format("woff2");font-weight:100 900}' +
      "@page{size:A4;margin:16mm}html,body{margin:0;padding:0;background:#fff}" +
      "body{font-family:PzPrint,Tahoma,Arial,sans-serif;direction:rtl;color:#000;font-size:12.5pt;line-height:1.9}" +
      "h1{text-align:center;font-size:19pt;margin:0 0 3mm;line-height:1.5}.desc{text-align:center;margin:0 0 3mm}.meta{text-align:center;margin:0 0 4mm;font-size:11pt}" +
      ".who{margin:0 0 7mm;padding-bottom:3mm;border-bottom:1.5px solid #000;font-size:11pt}" +
      ".q{break-inside:avoid;page-break-inside:avoid;margin:0 0 5mm}.qt{font-weight:700;margin-bottom:1mm}" +
      ".o{padding-inline-start:0}.tf .o{display:inline-block;margin-inline-end:16mm}.l{display:inline-block;min-width:1.6em}" +
      ".es-lines{height:32mm;background:repeating-linear-gradient(to bottom,transparent 0,transparent 9.2mm,#777 9.2mm,#777 9.5mm)}" +
      ".katex{font-size:1.05em;direction:ltr;unicode-bidi:isolate}";
    doc.head.appendChild(st);
    document.querySelectorAll("style").forEach((s) => { if (/KaTeX_Main/.test(s.textContent || "")) doc.head.appendChild(doc.importNode(s, true)); });
    doc.body.innerHTML = box.innerHTML;
    try { await Promise.race([doc.fonts.ready, new Promise((r) => setTimeout(r, 4000))]); } catch (e) { /* ignore */ }
    await new Promise((r) => setTimeout(r, 250));
    const cw = fr.contentWindow;
    let cleaned = false;
    const clean = () => { if (cleaned) return; cleaned = true; try { fr.remove(); } catch (e) { /* ignore */ } };
    cw.addEventListener("afterprint", () => setTimeout(clean, 500));
    setTimeout(clean, 10 * 60 * 1000);
    cw.focus();
    cw.print();
  }

  /* ---------- ثبت‌نام و ورود با شماره‌ی موبایل ---------- */
  const AUTH_FN = "auth-otp";
  const auth = {
    get() {
      const v = store.get("session", null);
      return v && typeof v.token === "string" && (typeof v.phone === "string" || typeof v.email === "string") ? v : null;
    },
    set(v) { store.set("session", v); syncAuthBtn(); window.dispatchEvent(new Event("authchange")); },
    clear() { store.del("session"); syncAuthBtn(); window.dispatchEvent(new Event("authchange")); },
  };

  const cleanName = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  const validName = (n) => n.length >= 2 && n.length <= 60;
  const initialOf = (n) => { const c = Array.from(cleanName(n))[0]; return c ? c.toUpperCase() : ""; };
  const USER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6"/><path d="M4.8 20c.9-3.6 3.8-5.4 7.2-5.4s6.3 1.8 7.2 5.4"/></svg>';

  /* رنگ‌های آواتار پروفایل */
  const AV_GRADS = { g1: ["#2A9D6F", "#0F5132"], g2: ["#4C8DF6", "#1E4DB7"], g3: ["#9B6BF2", "#5A2DB0"], g4: ["#F06BA8", "#B02A6A"], g5: ["#F59E4B", "#C4620F"], g6: ["#EF6A5E", "#B42318"], g7: ["#2CC5C0", "#0B7C80"], g8: ["#7A8CA0", "#3C4A5C"] };
  const avBg = (k) => { const g = AV_GRADS[k] || AV_GRADS.g1; return "background:linear-gradient(135deg," + g[0] + "," + g[1] + ")"; };
  const avStyle = (k) => (k && AV_GRADS[k] && k !== "g1" ? ' style="' + avBg(k) + '"' : "");
  const PENCIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14.5 7.5l3 3"/></svg>';

  async function doLogout(btn) {
    if (btn) { btn.disabled = true; btn.classList.add("loading"); }
    const cur = auth.get();
    /* گفت‌وگوهای معلم که هنوز به سرور نرسیده‌اند، پیش از خروج (حداکثر ۲ ثانیه) فرستاده می‌شوند */
    if (cur && TCS.pending()) { try { await Promise.race([TCS.flush(), new Promise((r) => setTimeout(r, 2000))]); } catch (e) { /* ignore */ } }
    /* خروج فوری: نشست روی دستگاه همین حالا پاک می‌شود و ابطال سمت سرور در پس‌زمینه انجام می‌شود */
    if (cur) { try { authCall({ action: "logout", token: cur.token }).catch(() => {}); } catch (e) { /* بی‌اهمیت */ } }
    auth.clear();
    TCS.wipe();   /* گفت‌وگوهای این کاربر از روی این دستگاه پاک می‌شود (روی حساب می‌ماند) */
    go("/");
  }

  /* دکمه‌ی «ثبت‌نام» بعد از ورود به یک آواتار دایره‌ای (با اسم و شماره) تبدیل می‌شود */
  function closeProfile() {
    const pop = document.getElementById("profPop"), btn = document.getElementById("profBtn");
    if (pop) pop.hidden = true;
    if (btn) btn.setAttribute("aria-expanded", "false");
  }
  function openProfile() {
    const pop = document.getElementById("profPop"), btn = document.getElementById("profBtn");
    if (!pop || !btn) return;
    pop.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    const r = btn.getBoundingClientRect(), w = pop.offsetWidth, vw = document.documentElement.clientWidth;
    pop.style.top = Math.round(r.bottom + 10) + "px";
    pop.style.left = Math.round(Math.max(12, Math.min(r.left, vw - w - 12))) + "px";
  }
  function syncAuthBtn() {
    const b = document.getElementById("authBtn");
    const wrap = document.getElementById("profWrap");
    if (!b) return;
    const s = auth.get();
    b.style.display = s ? "none" : "";
    if (!wrap) return;
    wrap.hidden = !s;
    if (!s) { wrap.innerHTML = ""; return; }
    const nm = cleanName(s.name);
    const av = nm ? "<span>" + esc(initialOf(nm)) + "</span>" : USER_ICON;
    const avSt = avStyle(s.avatar);
    wrap.innerHTML =
      '<button class="prof-btn" id="profBtn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="profPop" aria-label="پروفایل' + (nm ? "؛ " + esc(nm) : "") + '"' + avSt + ">" + av + "</button>" +
      '<div class="prof-pop" id="profPop" role="dialog" aria-label="اطلاعات حساب" hidden>' +
      '<button class="prof-av" id="profAv" type="button" aria-label="تغییر پروفایل"' + avSt + ">" + av + '<span class="prof-av-edit">' + PENCIL + "</span></button>" +
      '<div class="prof-namerow"><div class="prof-name">' + (nm ? esc(nm) : "کاربر پازمونک") + '</div><button class="prof-edit" id="profEdit" type="button" aria-label="تغییر پروفایل" title="تغییر پروفایل">' + PENCIL + "</button></div>" +
      '<div class="prof-phone" dir="ltr"' + (s.email && !s.phone ? " data-em" : "") + ">" + esc(showPhone(s.phone || s.email)) + "</div>" +
      (s.phone && s.email ? '<div class="prof-phone prof-2" dir="ltr" data-em>' + esc(showPhone(s.email)) + "</div>"
        : '<button class="prof-add" id="profAdd" type="button">+ ' + (s.phone ? "افزودن ایمیل" : "افزودن شماره‌ی موبایل") + "</button>") +
      '<a class="prof-tk" id="profTk" href="/tokens">' + COIN + '<span>پولک‌های من</span><b data-tk>' + tkTxt() + "</b></a>" +
      '<a class="prof-tk prof-wl" id="profWl" href="/wallet"><span>بخش مالی</span></a>' +
      '<button class="btn ghost small wide" id="profOut" type="button">خروج از حساب</button></div>';
    document.getElementById("profBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const pop = document.getElementById("profPop");
      if (pop.hidden) openProfile(); else closeProfile();
    });
    document.getElementById("profPop").addEventListener("click", (e) => e.stopPropagation());
    document.getElementById("profOut").addEventListener("click", (e) => { closeProfile(); doLogout(e.currentTarget); });
    document.getElementById("profTk").addEventListener("click", () => closeProfile());
    document.getElementById("profWl").addEventListener("click", () => closeProfile());
    const pa = document.getElementById("profAdd");
    if (pa) pa.addEventListener("click", () => { closeProfile(); openLinkModal(s.phone ? "email" : "phone"); });
    const edit = () => { closeProfile(); openProfileEdit(); };
    document.getElementById("profEdit").addEventListener("click", edit);
    document.getElementById("profAv").addEventListener("click", edit);
  }


  /* افزودن شماره‌ی موبایل (به حساب ایمیلی) یا ایمیل (به حساب موبایلی) با کد تأیید */
  function openLinkModal(kind) {
    const cur = auth.get();
    if (!cur) return;
    const isPhone = kind === "phone";
    const prev = document.activeElement;
    const ov = document.createElement("div");
    ov.className = "modal pf-modal";
    ov.innerHTML =
      '<div class="modal-box pf-box" role="dialog" aria-modal="true" aria-labelledby="lkT">' +
      '<div class="modal-head"><h2 id="lkT">' + (isPhone ? "افزودن شماره‌ی موبایل" : "افزودن ایمیل") + "</h2></div>" +
      '<form class="modal-body" id="lkForm" novalidate>' +
      '<p class="hint" style="margin:0">' + (isPhone ? "کد تأیید با پیامک برایتان فرستاده می‌شود." : "کد تأیید به ایمیل شما فرستاده می‌شود.") + "</p>" +
      '<div id="lkS1"><label for="lkV">' + (isPhone ? "شماره‌ی موبایل" : "ایمیل") + '</label>' +
      '<input id="lkV" class="auth-input" type="' + (isPhone ? "tel" : "email") + '" inputmode="' + (isPhone ? "tel" : "email") + '" dir="ltr" maxlength="' + (isPhone ? "14" : "254") + '" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (isPhone ? "09123456789" : "name@example.com") + '"' + (isPhone ? "" : ' style="letter-spacing:0;font-size:1.05rem!important"') + "></div>" +
      '<div id="lkS2" hidden><label for="lkC">کد ۵ رقمی</label><input id="lkC" class="auth-input" type="text" inputmode="numeric" dir="ltr" maxlength="5" autocomplete="one-time-code" placeholder="_ _ _ _ _"></div>' +
      '<div class="auth-msg" id="lkMsg" role="alert"></div>' +
      '<div class="actions"><button class="btn ghost" type="button" id="lkNo">انصراف</button><button class="btn" type="submit" id="lkYes">ارسال کد</button></div>' +
      '<button class="btn ghost small wide" type="button" id="lkAgain" hidden>ارسال دوباره‌ی کد</button></form></div>';
    document.body.appendChild(ov);
    const prevOv = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const $ = (id) => ov.querySelector("#" + id);
    const vEl = $("lkV"), cEl = $("lkC"), msg = $("lkMsg"), yes = $("lkYes"), again = $("lkAgain");
    let step = 1, value = "", done = false, tmr = 0;
    const say = (t, bad) => { msg.className = "auth-msg" + (bad ? " m-err" : " info"); msg.textContent = t || ""; };
    const close = () => {
      if (done) return;
      done = true;
      clearInterval(tmr);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pz:nav", close);
      document.body.style.overflow = prevOv;
      ov.remove();
      if (prev && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("pz:nav", close);
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
    $("lkNo").addEventListener("click", close);
    const wait = (n) => {
      clearInterval(tmr);
      again.hidden = false; again.disabled = true;
      let left = Math.max(1, n | 0);
      const tick = () => { again.textContent = left > 0 ? "ارسال دوباره‌ی کد (" + faNum(left) + ")" : "ارسال دوباره‌ی کد"; again.disabled = left > 0; if (left-- <= 0) clearInterval(tmr); };
      tick(); tmr = setInterval(tick, 1000);
    };
    const send = async (btn) => {
      btn.disabled = true; btn.classList.add("loading"); say("");
      const r = await authCall({ action: "link_send", token: cur.token, kind: kind, value: value });
      if (done) return false;
      btn.classList.remove("loading");
      if (r && r.ok) {
        step = 2; $("lkS1").hidden = true; $("lkS2").hidden = false;
        yes.textContent = "تأیید"; yes.disabled = false;
        say("کد به " + showPhone(value) + " فرستاده شد.");
        wait(r.resend_in || 60);
        cEl.value = ""; cEl.focus();
        return true;
      }
      btn.disabled = false;
      if (r && r.error === "no_session") { auth.clear(); close(); return false; }
      say(((r && r.message) || "ارسال ناموفق بود. دوباره تلاش کنید.") + (r && r.retry_in ? " (" + faNum(r.retry_in) + " ثانیه)" : ""), true);
      return false;
    };
    again.addEventListener("click", () => { if (!again.disabled) send(again).then(() => { if (!done) again.classList.remove("loading"); }); });
    vEl.addEventListener("input", () => { vEl.classList.remove("bad"); say(""); });
    cEl.addEventListener("input", () => { cEl.value = toLatinDigits(cEl.value).replace(/\D/g, "").slice(0, 5); cEl.classList.remove("bad"); say(""); });
    $("lkForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (yes.disabled) return;
      if (step === 1) {
        const id = cleanIdent(vEl.value);
        if (!id.ok || (id.v.indexOf("@") >= 0) === isPhone) { vEl.classList.add("bad"); say(isPhone ? "شماره‌ی موبایل معتبر نیست. مثل ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید." : "ایمیل معتبر نیست. مثل name@example.com وارد کنید.", true); vEl.focus(); return; }
        value = id.v;
        await send(yes);
        return;
      }
      const code = cEl.value;
      if (!/^\d{5}$/.test(code)) { cEl.classList.add("bad"); say("کد ۵ رقمی را وارد کنید.", true); cEl.focus(); return; }
      yes.disabled = true; yes.classList.add("loading"); say("");
      const r = await authCall({ action: "link_verify", token: cur.token, kind: kind, value: value, code: code });
      if (done) return;
      yes.classList.remove("loading");
      if (r && r.ok) {
        const s2 = auth.get();
        if (s2) auth.set(Object.assign({}, s2, isPhone ? { phone: value } : { email: value }));
        close();
        if (window.__pzToast) window.__pzToast(isPhone ? "شماره‌ی موبایل اضافه شد ✓" : "ایمیل اضافه شد ✓");
        return;
      }
      yes.disabled = false;
      if (r && r.error === "no_session") { auth.clear(); close(); return; }
      if (r && (r.error === "locked" || r.error === "expired")) { say(r.message || "کد معتبر نیست. یک کد جدید بگیرید.", true); return; }
      cEl.classList.add("bad");
      say((r && r.message) || "تأیید ناموفق بود. دوباره تلاش کنید.", true);
      cEl.focus(); cEl.select();
    });
    setTimeout(() => { if (!done) { try { vEl.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }, 60);
  }


  /* ---------- منوی همبرگری (گوشی): از سمت چپ باز می‌شود ---------- */
  const MENU_IC = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5a1 1 0 0 0 1 1H10v-5.5h4v5.5h3.5a1 1 0 0 0 1-1V10"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.2 19.5c.5-3.1 2.8-5 5.8-5s5.3 1.9 5.8 5"/><path d="M16 5.6a3.2 3.2 0 0 1 0 5.8M17.6 14.8c1.9.5 3.2 2.2 3.5 4.7"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.5 12h17M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3z"/></svg>',
    wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><path d="M4 7.5V17a2 2 0 0 0 2 2h12.5a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 18.5 8H6.5A2.5 2.5 0 0 1 4 7.5z"/><circle cx="16" cy="13.5" r="1.1" fill="currentColor" stroke="none"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.4 3 8 7.5 9.5 4.5-1.5 7.5-5.1 7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.7-3.6 3.6-5.6 7.5-5.6s6.8 2 7.5 5.6"/></svg>',
    theme: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.7 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11.5h7M8.5 14.5h4"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    out: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H10"/><path d="M15 8l4 4-4 4M19 12H9.5"/></svg>',
  };
  let menuClose = null;
  function openMenu() {
    if (menuClose) return;
    const s = auth.get();
    const prev = document.activeElement;
    const here = location.pathname;
    const visible = (id) => { const e = document.getElementById(id); return !!e && !e.hidden; };
    const nm = cleanName(s && s.name);
    const item = (href, ic, label, extra) => '<a class="dr-item" href="' + href + '"' + (here === href ? ' aria-current="page"' : "") + ">" + ic + "<span>" + label + "</span>" + (extra || "") + "</a>";
    const btn = (id, ic, label, cls) => '<button class="dr-item' + (cls ? " " + cls : "") + '" type="button" id="' + id + '">' + ic + "<span>" + label + "</span></button>";
    const gb = document.getElementById("grpBadge");
    const gcount = gb && !gb.hidden ? (gb.textContent || "").trim() : "";
    let html = '<div class="dr-head">';
    if (s) {
      html += '<span class="dr-av"' + avStyle(s.avatar) + ">" + (nm ? esc(initialOf(nm)) : USER_ICON) + "</span>" +
        '<div class="dr-who"><strong>' + (nm ? esc(nm) : "کاربر پازمونک") + "</strong><small dir=\"ltr\">" + esc(showPhone(s.phone || s.email)) + "</small></div>";
    } else {
      html += '<div class="dr-who"><strong>پازمونک</strong><small>آزمون‌ساز آنلاین</small></div>';
    }
    html += '<button class="dr-x" type="button" id="drX" aria-label="بستن منو">' + CROSS + "</button></div><nav class=\"dr-nav\" aria-label=\"منوی اصلی\">";
    html += item("/", MENU_IC.home, "خانه") + item("/create", MENU_IC.plus, "ساخت آزمون") + item("/public", MENU_IC.globe, "آزمون‌های عمومی") + (TUTOR_ON ? item("/tutor", TT_CAP, "معلم هوشمند") : "");
    if (s) {
      if (visible("grpBtn")) html += item("/groups", MENU_IC.users, "گروه‌ها", gcount ? '<b class="dr-badge">' + esc(gcount) + "</b>" : "");
      html += item("/tokens", COIN, "پولک‌های من", '<b class="dr-bal">' + tkTxt() + "</b>") + (daneOff ? "" : item("/dane", DANE_IC, "دانه‌های من", '<b class="dr-bal" data-dane>' + daneTxt() + "</b>")) + item("/wallet", MENU_IC.wallet, "بخش مالی");
      if (visible("admBtn")) html += item("/admin", MENU_IC.shield, "پنل مدیریت", '<b class="dr-badge" id="drAdmB" hidden></b>');
    }
    html += item("/support", MENU_IC.chat, "پشتیبانی", '<b class="dr-badge" id="drSupB" hidden></b>') + item("/terms", MENU_IC.doc, "قوانین و مقررات");
    html += '</nav><div class="dr-foot">';
    if (s) {
      html += btn("drEdit", MENU_IC.user, "ویرایش پروفایل");
      if (!(s.phone && s.email)) html += btn("drAdd", MENU_IC.plus, s.phone ? "افزودن ایمیل" : "افزودن شماره‌ی موبایل");
    } else {
      html += '<a class="btn wide" href="/signup">ثبت‌نام / ورود</a>';
    }
    html += btn("drTheme", MENU_IC.theme, "حالت روشن / تیره");
    if (s) html += btn("drOut", MENU_IC.out, "خروج از حساب", "dr-danger");
    html += "</div>";

    const ov = document.createElement("div");
    ov.className = "dr-ov";
    const dr = document.createElement("aside");
    dr.className = "drawer";
    dr.setAttribute("role", "dialog");
    dr.setAttribute("aria-modal", "true");
    dr.setAttribute("aria-label", "منو");
    dr.innerHTML = html;
    if (s) daneRefresh(dr);
    document.body.appendChild(ov);
    document.body.appendChild(dr);
    const prevOv = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const mb = document.getElementById("menuBtn");
    if (mb) mb.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => requestAnimationFrame(() => { ov.classList.add("on"); dr.classList.add("on"); }));
    let done = false;
    const close = (noFocus) => {
      if (done) return;
      done = true;
      menuClose = null;
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pz:nav", close);
      document.body.style.overflow = prevOv;
      if (mb) mb.setAttribute("aria-expanded", "false");
      ov.classList.remove("on"); dr.classList.remove("on");
      setTimeout(() => { ov.remove(); dr.remove(); }, reduceMotion() ? 0 : 260);
      if (noFocus !== true && prev && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === "Tab") {
        const f = Array.prototype.slice.call(dr.querySelectorAll("a[href],button"));
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      }
    };
    menuClose = close;
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("pz:nav", close);
    ov.addEventListener("click", () => close());
    dr.addEventListener("click", (e) => { if (e.target.closest("a[href]")) close(true); });
    const $ = (id) => dr.querySelector("#" + id);
    $("drX").addEventListener("click", () => close());
    const on = (id, fn) => { const b = $(id); if (b) b.addEventListener("click", fn); };
    on("drEdit", () => { close(true); openProfileEdit(); });
    on("drAdd", () => { close(true); openLinkModal(s.phone ? "email" : "phone"); });
    on("drTheme", (e) => { const t = document.getElementById("themeBtn"); if (t) { window.__pzThemeSrc = e.currentTarget; t.click(); } });
    on("drOut", (e) => { close(true); doLogout(e.currentTarget); });
    setTimeout(() => { if (!done) { const f = dr.querySelector(".dr-item"); if (f) f.focus({ preventScroll: true }); } }, 60);
    /* تعداد پیام‌های خوانده‌نشده‌ی پشتیبانی (برای کاربر) و صندوق مدیر */
    if (s) {
      const badge = (id, n) => { const b = $(id); if (b && !done && n > 0) { b.textContent = faNum(n > 99 ? "99+" : n); b.hidden = false; } };
      if (isSupAgent()) rpc("admin_support_threads", { p_token: tokenOf(), p_limit: 1 }).then((r) => badge("drSupB", r && r.unread)).catch(() => {});
      else rpc("support_unread", { p_token: tokenOf() }).then((r) => badge("drSupB", r && r.n)).catch(() => {});
      if ($("drAdmB")) rpc("admin_support_threads", { p_token: tokenOf(), p_limit: 1 }).then((r) => badge("drAdmB", r && r.unread)).catch(() => {});
    }
  }

  /* ---------- قوانین و مقررات ---------- */
  const TERMS_INTRO = "با ثبت‌نام و استفاده از پازمونک (pazmoonak.com)، شما این قوانین را می‌پذیرید. این متن حقوق و وظایف شما و پازمونک را روشن می‌کند. لطفاً پیش از استفاده آن را بخوانید. اگر با بخشی از آن موافق نیستید، از سایت استفاده نکنید.";
  /* هر بخش: [عنوان، ...بلوک‌ها]؛ بلوک رشته = پاراگراف، بلوک آرایه = فهرست. (متن ثابت و امن است) */
  const TERMS = [
    ["پازمونک چیست؟", "پازمونک یک سرویس آنلاین برای ساخت آزمون با کمک هوش مصنوعی است. می‌توانید از روی موضوع، متن یا فایل درسی خود آزمون بسازید، به آن پاسخ بدهید و نتیجه را ببینید. این خدمات به مدل‌های هوش مصنوعی متصل است."],
    ["حساب کاربری", [
      "ورود با شماره‌ی موبایل یا ایمیل انجام می‌شود. هر شماره و هر ایمیل یک حساب مستقل است.",
      "حساب‌ها فقط از سوی صاحب آن‌ها قابل اتصال به هم هستند و پازمونک در اتصال یا غیرفعال‌کردن آن‌ها دخالت نمی‌کند.",
      "نگه‌داشتن امنیت حساب و دستگاه خود با شماست. اگر استفاده‌ی غیرمجاز دیدید، سریع به پشتیبانی خبر دهید.",
      "فروش، انتقال یا اشتراک‌گذاری حساب با دیگران ممنوع است و ممکن است به مسدود شدن حساب بینجامد.",
      "اگر حساب خود را حذف کنید، دیگر قابل بازیابی نیست."]],
    ["پولک", [
      "پولک واحد مصرف داخلی پازمونک است و فقط داخل سایت کاربرد دارد. ارزش پولی بیرون از سایت ندارد و قابل تبدیل به پول یا انتقال به دیگران نیست.",
      "هر آزمون به‌ازای هر سؤال پولک مصرف می‌کند. با مدل پایه، هر سؤال ۱ پولک است. مدل‌های قوی‌تر برای هر سؤال ۲ تا ۸ پولک می‌گیرند. پردازش فایل‌ها هم ممکن است هزینه‌ی جدا داشته باشد.",
      "مقدار پولک لازم و موجودی شما پیش از شروع ساخت آزمون نمایش داده می‌شود و پولک فقط بابت کاری کم می‌شود که انجام شده است.",
      "پولک‌ها تاریخ انقضا ندارند و با هر خرید به موجودی شما اضافه می‌شوند.",
      "قیمت پولک پلکانی است: هر چه تعداد بیشتر باشد، نرخ هر پولک کمتر می‌شود. جدول قیمت در صفحه‌ی خرید است. پازمونک می‌تواند قیمت‌ها را تغییر دهد. تغییر فقط روی خریدهای بعدی اثر دارد."]],
    ["پرداخت", [
      "پرداخت از طریق درگاه بانکی انجام می‌شود. اطلاعات کارت بانکی شما فقط در صفحه‌ی بانک وارد می‌شود و پازمونک آن را نمی‌بیند و نگه نمی‌دارد.",
      "پس از پرداخت موفق، پولک به‌صورت خودکار به حساب شما اضافه می‌شود. کد پیگیری پرداخت را نگه دارید.",
      "اگر پولی از حساب شما کم شده ولی پولک اضافه نشد، ابتدا چند دقیقه صبر کنید. بعد با پشتیبانی تماس بگیرید. اگر پرداخت ناموفق بماند، بانک مبلغ را طبق قوانین خودش (معمولاً تا ۷۲ ساعت) برمی‌گرداند."]],
    ["بازگشت وجه", "پولک یک خدمات دیجیتال است که پس از اضافه‌شدن به حساب مصرف می‌شود. بنابراین پولکِ خرج‌شده قابل بازگشت نیست. در این موارد پشتیبانی بررسی می‌کند:",
      ["مبلغ کم شده ولی پولک اضافه نشده است؛", "پرداخت تکراری انجام شده است؛", "در ساخت آزمون خطای فنی پیش آمده و پولک بی‌نتیجه کم شده است."]],
    ["هوش مصنوعی و دقت پاسخ‌ها", [
      "سؤال‌ها، پاسخ‌ها و تحلیل‌ها را هوش مصنوعی می‌سازد. ممکن است گاهی اشتباه، ناقص یا نامناسب باشند.",
      "پازمونک صحت کامل خروجی را تضمین نمی‌کند. آزمون‌ها و پاسخ‌نامه‌ها را پیش از تکیه روی آن‌ها بررسی کنید، به‌ویژه برای امتحان‌های مهم.",
      "پازمونک ابزار کمک‌آموزشی است و جای معلم، کتاب درسی یا متخصص را نمی‌گیرد."]],
    ["تصحیح سؤال‌های تشریحی", [
      "در ساخت آزمون با هوش مصنوعی، اگر سؤال تشریحی انتخاب شود و گزینه‌ی «تصحیح خودکار پاسخ‌های تشریحی» روشن بماند، پاسخ‌های نوشتاری شرکت‌کنندگان خودکار تصحیح می‌شود و برای آن پولک اضافه کم می‌شود. این مبلغ پیش از ساخت آزمون، همراه هزینه‌ی عادی ساخت، روی دکمه و در کادر هزینه نشان داده می‌شود.",
      "هزینه‌ی عادی ساخت در یک ضریب ضرب می‌شود: اگر همه‌ی سؤال‌ها تشریحی باشد ×۲؛ اگر تشریحی با یک نوع دیگر باشد ×۱٫۵؛ اگر تشریحی با دو نوع دیگر باشد ×۴/۳ (حدود ۱٫۳۳). نتیجه به نزدیک‌ترین عدد صحیح گرد می‌شود و اگر دقیقاً وسط دو عدد بود، عدد کمتر حساب می‌شود (مثلاً ۳ پولک × ۱٫۵ = ۴٫۵ می‌شود ۴ پولک).",
      "اگر گزینه‌ی تصحیح خودکار را خاموش کنید، هزینه‌ی اضافه‌ای گرفته نمی‌شود و پاسخ‌های تشریحی را خودتان تصحیح می‌کنید. آزمون‌هایی که پیش‌تر ساخته شده‌اند یا دستی ساخته می‌شوند تغییری نمی‌کنند.",
      "در تصحیح خودکار، هوش مصنوعی فقط پاسخ هر سؤال را «درست» یا «نادرست» می‌کند و توضیحی نمی‌دهد. ممکن است اشتباه کند و نمره‌ی آن را نباید قطعی یا رسمی دانست. سازنده‌ی آزمون هر نمره را می‌تواند خودش تغییر دهد.",
      "تصحیح خودکار برای ۱۰۰ شرکت‌کننده‌ی اول هر آزمون انجام می‌شود (فقط برای اولین شرکت هر نفر)؛ پاسخ‌های بقیه را سازنده‌ی آزمون دستی تصحیح می‌کند. اگر تصحیح خودکار به هر دلیل انجام نشود هم، پاسخ‌ها برای تصحیح دستی می‌ماند.",
      "اگر ساخت آزمون انجام نشود، کل مبلغ، از جمله بخش اضافه، برمی‌گردد. اگر کمتر از تعداد درخواستی سؤال ساخته شود، هزینه برای همان تعداد و با همان ضریب حساب می‌شود و باقی برمی‌گردد."]],
    ["حریم خصوصی و داده‌ها", [
      "شماره‌ی موبایل، ایمیل و اطلاعات حساب شما فقط برای ارائه‌ی خدمات و پشتیبانی استفاده می‌شود و فروخته نمی‌شود.",
      "برای ساخت آزمون، موضوع، متن و فایلی که وارد می‌کنید به سرویس‌دهنده‌ی مدل هوش مصنوعیِ انتخاب‌شده فرستاده می‌شود. پس اطلاعات شخصی، محرمانه یا حساس (مثل رمز، شماره‌ی کارت و مدارک هویتی) را وارد نکنید.",
      "آزمون‌ها و نتایج شما برای نمایش در حساب خودتان نگه داشته می‌شوند. حذف آن‌ها از بخش‌های مربوطه در دست شماست.",
      "پازمونک اطلاعات را مگر در موارد لازم برای ارائه‌ی خدمات یا الزام قانونی به دیگران نمی‌دهد."]],
    ["محتوایی که وارد می‌کنید", [
      "محتوایی که بارگذاری می‌کنید باید متعلق به شما باشد یا حق استفاده از آن را داشته باشید. مسئولیت قانونی آن با شماست.",
      "آزمون‌هایی که می‌سازید برای استفاده‌ی شما و کاربردهای آموزشی است. پازمونک بر محتوای شخصی شما ادعای مالکیت ندارد.",
      "نام، لوگو، طراحی و کد پازمونک متعلق به پازمونک است و کپی یا استفاده‌ی غیرمجاز از آن‌ها ممنوع است."]],
    ["استفاده‌ی ممنوع", "موارد زیر ممنوع است:", [
      "ساخت یا ارسال محتوای مغایر با قانون یا اخلاق عمومی، توهین‌آمیز، تهدیدآمیز، نژادپرستانه یا مستهجن؛",
      "نقض حقوق دیگران، از جمله کپی‌رایت؛",
      "تلاش برای دسترسی غیرمجاز، دور زدن محدودیت‌ها، فشار بیش از حد به سرور یا حمله‌ی سایبری؛",
      "استفاده‌ی خودکار انبوه (ربات و اسکریپت) بدون اجازه؛",
      "هرگونه سوءاستفاده از پولک یا پرداخت."],
      "نقض این موارد می‌تواند به محدود یا مسدود شدن حساب و پیگیری قانونی بینجامد. در صورت مسدود شدن به دلیل نقض قوانین، بازگشت پولک انجام نمی‌شود."],
    ["محدودیت مسئولیت", "پازمونک تلاش می‌کند سرویس همیشه در دسترس باشد، اما ممکن است قطعی سرور، اینترنت، بانک یا سرویس مدل‌های هوش مصنوعی باعث وقفه شود. در این حالت پازمونک مسئول خسارت‌های غیرمستقیم نیست. مسئولیت پازمونک در هر حال بیشتر از مبلغ پرداختیِ شما بابت همان خدمت نخواهد بود. نتیجه‌ی امتحان یا هر تصمیم مبتنی بر خروجی سایت با خود کاربر است."],
    ["تغییر قوانین و خدمات", "پازمونک ممکن است خدمات، قیمت‌ها و این قوانین را تغییر دهد. تغییرات مهم در همین صفحه اعلام می‌شود. ادامه‌ی استفاده از سایت پس از تغییر، پذیرش آن است."],
    ["قانون حاکم", "این قوانین تابع قوانین جمهوری اسلامی ایران است. در صورت اختلاف، ابتدا از راه پشتیبانی گفتگو می‌کنیم و در صورت نرسیدن به نتیجه، مراجع قانونی صالح بررسی می‌کنند."],
    ["تماس با ما", 'برای پرسش، مشکل پرداخت یا گزارش سوءاستفاده، از <a href="/support">بخش پشتیبانی</a> داخل سایت پیام بدهید یا با شماره‌ی <a class="tm-tel" href="tel:+982126378190">۰۲۱-۲۶۳۷۸۱۹۰</a> تماس بگیرید.'],
  ];
  /* ---------- آزمون‌های عمومی: فهرست آزمون‌هایی که مدیر عمومی کرده؛ دیدن فهرست بدون ورود ممکن است، شرکت در آزمون با ورود ---------- */
  /* تگ‌های فهرست آزمون‌های عمومی: درس و پایه جدا انتخاب می‌شوند. پایه: ۱۲ پایه + «عمومی» (آزمون‌هایی که پایه در عنوانشان نیست) */
  const PUB_GRADES = ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم", "یازدهم", "دوازدهم"];
  const PUB_TAGS = PUB_GRADES.map((g, i) => [String(i + 1), g]).concat([["0", "عمومی"]]);
  /* تگ درس: [شناسه، برچسب، عبارت‌هایی که در عنوان می‌آیند]؛ درسی که زودتر در عنوان آمده درس همان آزمون است (همان منطق صفحه‌ی /bank) */
  const PUB_SUBJ = [["riazi", "ریاضی", ["ریاضی"]], ["olum", "علوم", ["علوم"]], ["farsi", "فارسی", ["فارسی", "ادبیات فارسی"]], ["fizik", "فیزیک", ["فیزیک"]], ["shimi", "شیمی", ["شیمی"]], ["zist", "زیست‌شناسی", ["زیست شناسی"]],
    ["zaban", "زبان انگلیسی", ["زبان انگلیسی"]], ["arabi", "عربی", ["عربی"]], ["motaleat", "مطالعات اجتماعی", ["مطالعات اجتماعی"]], ["x", "متفرقه", []]];
  let pubSel = { d: "", g: "" };   /* انتخاب درس و پایه تا وقتی صفحه باز است می‌ماند؛ برگشت از آزمون، فهرست را از نو شروع نمی‌کند */
  function viewPublic(token) {
    setTitle("آزمون‌های عمومی");
    const ok = () => token === routeToken;
    const PER = 30, PAGE = 100, CAP = 3000;
    let all = [], complete = false, mode = "local", q = "", g = pubSel.g, d = pubSel.d, lim = PER, seq = 0, tmr = 0, busy = false, srvOff = 0, srvTotal = 0, gone = false;
    app.innerHTML =
      '<div class="page-head"><h1>آزمون‌های عمومی</h1></div>' +
      '<p class="muted">آزمون‌های آماده‌ای که پازمونک برای همه گذاشته است. روی هر آزمون بزنید، وارد شوید و آن را بدهید.</p>' +
      '<style>.pub-f{display:grid;grid-template-columns:auto 1fr;gap:10px 14px;align-items:start;margin:0 0 16px}.pub-f b{padding-top:8px;font-size:.95rem}.pub-tags{display:flex;flex-wrap:wrap;gap:8px;min-width:0}.pub-tag:disabled{opacity:.38;cursor:default;border-color:var(--line)}@media(max-width:640px){.pub-f{grid-template-columns:1fr;gap:6px}.pub-f b{padding-top:4px}.pub-tags{gap:7px;margin-bottom:6px}.pub-f .pub-tag{padding:6px 12px;font-size:.86rem}}.pub-sum{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px}.pub-sum span{font-weight:700}.pub-tag{padding:7px 14px;border-radius:999px;border:1.5px solid var(--line);background:var(--chip);color:var(--text);font:inherit;font-size:.9rem;font-weight:700;cursor:pointer;transition:background .2s,border-color .2s,color .2s}.pub-tag:hover{border-color:var(--line-2)}.pub-tag[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}.pub-tag:focus-visible{outline:3px solid var(--accent);outline-offset:2px}@media (prefers-reduced-motion:reduce){.pub-tag{transition:none}}</style>' +
      '<div class="pub-f" id="pubTags"><b id="pubLd">درس</b><div class="pub-tags" role="group" aria-labelledby="pubLd">' +
      PUB_SUBJ.map((t) => '<button type="button" class="pub-tag" data-d="' + t[0] + '" aria-pressed="' + (d === t[0]) + '">' + t[1] + "</button>").join("") + '</div><b id="pubLg">پایه</b><div class="pub-tags" role="group" aria-labelledby="pubLg">' +
      PUB_TAGS.map((t) => '<button type="button" class="pub-tag" data-g="' + t[0] + '" aria-pressed="' + (g === t[0]) + '">' + t[1] + "</button>").join("") + "</div></div>" +
      '<div class="card" id="pubCard">' +
      '<div style="display:flex;margin:0 0 12px"><input type="text" inputmode="search" id="pubQ" placeholder="جستجو در آزمون‌ها (مثلاً ریاضی پایه هفتم)" aria-label="جستجو در آزمون‌های عمومی" autocomplete="off" enterkeyhint="search" maxlength="100" style="width:100%"></div>' +
      '<div class="pub-sum" id="pubSum" hidden><span id="pubSumT" role="status"></span><button class="btn ghost small" type="button" id="pubClr">پاک کردن انتخاب</button></div>' +
      '<p class="muted" id="pubSt" role="status">در حال بارگذاری…</p><div class="mine-list" id="pubList" hidden></div>' +
      '<div class="actions" id="pubMoreW" hidden><button class="btn ghost" type="button" id="pubMore">نمایش بیشتر</button></div></div>';
    const tagsBox = document.getElementById("pubTags"), st = document.getElementById("pubSt"), list = document.getElementById("pubList"), more = document.getElementById("pubMore"), moreW = document.getElementById("pubMoreW"), inp = document.getElementById("pubQ"), sum = document.getElementById("pubSum"), sumT = document.getElementById("pubSumT");
    const row = (m) => '<div class="mine-row"><span class="mine-t">' + esc(m.title) +
      '<small class="mine-n">' + faNum(m.count || 0) + " سؤال</small></span>" +
      '<a class="btn small" href="/q/' + encodeURIComponent(m.id) + '">شروع آزمون</a></div>';
    /* یک شکل برای ي/ی، ك/ک، ة/ۀ/ه، أ/إ/آ/ا، اعراب و همزه (پایهٔ = پایه)، نیم‌فاصله و رقم */
    const nz = (t) => String(t || "").toLowerCase().replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[ةۀ]/g, "ه").replace(/[أإآ]/g, "ا").replace(/ؤ/g, "و")
      .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
      .replace(/[\u064B-\u065F\u0670\u0640\u200D\u200E\u200F\u2066-\u2069]/g, "").replace(/[\u200C\s.,،؛:!?؟()\-_«»"'/]+/g, " ").trim();
    /* پایه از روی عنوان: «پایه‌ی هفتم» / «پایهٔ هفتم» / «کلاس هفتم»؛ اگر نبود «0» (عمومی). همان منطق صفحه‌های /bank */
    const gradeOf = (x) => { if (x._g) return x._g; const m = (" " + nz(x.title) + " ").match(/ (?:پایه|کلاس) (?:ی )?(اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم|یازدهم|دوازدهم) /); return (x._g = m ? String(PUB_GRADES.indexOf(m[1]) + 1) : "0"); };
    const subjOf = (x) => { if (x._d) return x._d; const t = " " + nz(x.title) + " "; let best = "x", at = Infinity; for (const z of PUB_SUBJ) for (const w of z[2]) { const i = t.indexOf(" " + w); if (i >= 0 && i < at) { at = i; best = z[0]; } } return (x._d = best); };
    const chapOf = (x) => { const m = (" " + nz(x.title) + " ").match(/ (?:فصل|درس) (\d+) /); return m ? +m[1] : 999; };
    /* تگ‌هایی که با انتخاب دیگر هیچ آزمونی ندارند کم‌رنگ می‌شوند تا کسی به فهرست خالی نرسد */
    const paintTags = () => {
      const hasG = new Set(), hasD = new Set();
      all.forEach((x) => { if (!d || subjOf(x) === d) hasG.add(gradeOf(x)); if (!g || gradeOf(x) === g) hasD.add(subjOf(x)); });
      tagsBox.querySelectorAll(".pub-tag").forEach((b) => {
        const v = b.dataset.g != null ? b.dataset.g : b.dataset.d, on = b.dataset.g != null ? v === g : v === d;
        b.setAttribute("aria-pressed", String(on));
        b.disabled = !on && complete && !(b.dataset.g != null ? hasG : hasD).has(v);
      });
    };
    const emptyText = () => (q ? "آزمونی با این عبارت پیدا نشد. کلمه‌ی دیگری را امتحان کنید." : g || d ? "هنوز آزمونی با این درس و پایه نیست." : "هنوز آزمون عمومی‌ای گذاشته نشده است. به‌زودی اینجا پر می‌شود.");
    const paint = (items, hasMore) => {
      list.innerHTML = items.map(row).join("");
      list.hidden = !items.length;
      st.hidden = items.length > 0;
      if (!items.length) st.textContent = emptyText();
      moreW.hidden = !hasMore;
    };
    /* حالت اصلی: فهرست کامل در دستگاه است و جستجو همان لحظه، بدون هیچ درخواست و بدون هیچ حالت میانی، آزمون‌های نامربوط را برمی‌دارد و بقیه به همان ترتیب بالا می‌آیند */
    const view = () => {
      mode = "local";
      const words = nz(q).split(" ").filter(Boolean);
      let m = words.length || g || d ? all.filter((x) => { if (g && gradeOf(x) !== g) return false; if (d && subjOf(x) !== d) return false; const t = x._n || (x._n = nz(x.title)); return words.every((w) => t.indexOf(w) >= 0); }) : all;
      if (g && d) m = m.map((x, i) => [chapOf(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);   /* درس و پایه هر دو انتخاب شده: به ترتیب فصل */
      paint(m.slice(0, lim), m.length > lim);
      paintTags();
      const lab = [d && (PUB_SUBJ.find((z) => z[0] === d) || [])[1], g && (g === "0" ? "عمومی" : "پایه‌ی " + PUB_GRADES[g - 1])].filter(Boolean).join("، ");
      sum.hidden = !lab;
      if (lab) sumT.textContent = lab + ": " + faNum(m.length) + " آزمون";
    };
    const fail = (retry) => {
      list.hidden = true; moreW.hidden = true; st.hidden = false;
      st.innerHTML = (navigator.onLine === false ? "اتصال اینترنت برقرار نیست. اتصال را بررسی کنید و " : "فهرست الان بارگذاری نشد. چند لحظه بعد ") + '<button class="btn ghost small" type="button" id="pubRe">دوباره تلاش کنید</button>';
      const b = document.getElementById("pubRe"); if (b) b.addEventListener("click", () => { st.textContent = "در حال بارگذاری…"; retry(); });
    };
    /* حالت پشتیبان (وقتی آزمون‌ها خیلی زیاد شدند): جستجو را سرور انجام می‌دهد؛ فهرست قبلی تا رسیدن جواب سر جایش می‌ماند */
    const srvLoad = async (reset) => {
      if (busy && !reset) return;
      const my = ++seq, off = reset ? 0 : srvOff;
      mode = "srv";
      if (tagsBox) tagsBox.style.display = "none";
      sum.hidden = true;
      busy = true; more.disabled = true;
      try {
        const r = await rpc("public_quizzes_list", q ? { p_limit: PER, p_offset: off, p_q: q } : { p_limit: PER, p_offset: off });
        if (!ok() || gone || my !== seq) return;
        if (!r || !r.ok || !Array.isArray(r.items)) throw new Error("x");
        if (reset) list.innerHTML = "";
        list.insertAdjacentHTML("beforeend", r.items.map(row).join(""));
        srvOff = off + r.items.length; srvTotal = r.total || 0;
        list.hidden = !srvOff; st.hidden = srvOff > 0;
        if (!srvOff) st.textContent = emptyText();
        moreW.hidden = !(srvOff < srvTotal && r.items.length > 0);
      } catch (e) {
        if (!ok() || gone || my !== seq) return;
        fail(() => srvLoad(true));
      } finally { if (my === seq) { busy = false; more.disabled = false; } }
    };
    const init = async () => {
      try {
        let off = 0, total = 0, first = true;
        for (;;) {
          const r = await rpc("public_quizzes_list", { p_limit: PAGE, p_offset: off });
          if (!ok() || gone) return;
          if (!r || !r.ok || !Array.isArray(r.items)) throw new Error("x");
          total = r.total || 0;
          all = all.concat(r.items);
          off += r.items.length;
          complete = off >= total || !r.items.length;
          if (first) {
            first = false;
            if (total > CAP) { all = []; q = inp.value.trim(); return srvLoad(true); }
            if (!q) view();
          }
          if (complete || off >= CAP) break;
        }
        if (complete) { seq++; mode = "local"; view(); } else { all = []; srvLoad(true); }
      } catch (e) {
        if (!ok() || gone) return;
        all = []; complete = false;
        fail(init);
      }
    };
    more.addEventListener("click", () => { if (mode === "local") { lim += PER; view(); } else srvLoad(false); });
    const run = () => {
      const v = inp.value.trim();
      if (v === q) return;
      q = v;
      if (complete) { lim = PER; view(); } else srvLoad(true);
    };
    inp.addEventListener("input", () => {
      clearTimeout(tmr);
      if (complete) run(); else tmr = setTimeout(run, 350);
    });
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(tmr); run(); } });
    /* درس و پایه مستقل‌اند و با هم کار می‌کنند؛ دوباره زدن روی همان تگ، همان انتخاب را برمی‌دارد */
    const pick = (nd, ng) => { d = nd; g = ng; pubSel = { d: d, g: g }; lim = PER; view(); };
    tagsBox.addEventListener("click", (e) => {
      const b = e.target.closest(".pub-tag");
      if (!b || b.disabled || mode !== "local") return;
      if (b.dataset.g != null) pick(d, g === b.dataset.g ? "" : b.dataset.g); else pick(d === b.dataset.d ? "" : b.dataset.d, g);
    });
    document.getElementById("pubClr").addEventListener("click", () => pick("", ""));
    init();
    return () => { gone = true; seq++; clearTimeout(tmr); };
  }

  function viewTerms() {
    setTitle("قوانین و مقررات");
    let h = '<div class="tm-logo"><a href="/" aria-label="پازمونک، صفحه‌ی اصلی"><img src="/logo/mark.png" width="45" height="32" alt=""><span>پازمونک</span></a></div>' +
      '<article class="tm-doc"><h1>قوانین و مقررات</h1><p class="tm-intro">' + esc(TERMS_INTRO) + "</p>";
    TERMS.forEach((s, i) => {
      h += '<section class="tm-sec"><h2><span class="tm-n" aria-hidden="true">' + faNum(i + 1) + "</span>" + esc(s[0]) + "</h2>";
      s.slice(1).forEach((b) => {
        if (Array.isArray(b)) h += "<ul>" + b.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>";
        else h += "<p>" + (/<a /.test(b) ? b : esc(b)) + "</p>";
      });
      h += "</section>";
    });
    app.innerHTML = h + "</article>";
    return null;
  }

  /* ---------- پشتیبانی: گفتگوی کاربر با تیم پشتیبانی ---------- */
  const SUP_MAX = 1000;
  /* شماره‌هایی که در بخش پشتیبانی به‌جای گفتگو، صندوق پیام‌ها را می‌بینند (سرور هم همین را بررسی می‌کند) */
  const SUP_AGENTS = ["9129331866"];
  const isSupAgent = () => { const a = auth.get(); const d = String((a && a.phone) || "").replace(/\D/g, ""); return d.length >= 10 && SUP_AGENTS.indexOf(d.slice(-10)) >= 0; };
  /* گفتگو تا ته صفحه کشیده می‌شود (بدون جای خالی زیرش) */
  function supFull(box) {
    const root = document.documentElement;
    root.classList.add("sp-full");
    const fit = () => {
      if (!box.isConnected) return;
      const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
      const top = box.getBoundingClientRect().top + (window.pageYOffset || 0);
      box.style.height = Math.max(300, Math.floor(vh - top - 12)) + "px";
    };
    window.scrollTo(0, 0);
    fit();
    requestAnimationFrame(() => { fit(); requestAnimationFrame(fit); });
    const t1 = setTimeout(fit, 250), t2 = setTimeout(fit, 900);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit).catch(() => {});
    window.addEventListener("resize", fit);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", fit);
    return function () { clearTimeout(t1); clearTimeout(t2); root.classList.remove("sp-full"); window.removeEventListener("resize", fit); if (window.visualViewport) window.visualViewport.removeEventListener("resize", fit); };
  }
  const supTime = (v) => {
    const t = new Date(v);
    if (isNaN(t)) return "";
    try {
      const same = new Date().toDateString() === t.toDateString();
      return (same ? "" : faD(t, "fa-IR", { timeZone: "Asia/Tehran", month: "long", day: "numeric" }) + " · ") + faD(t, "fa-IR", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  };
  const supMsg = (m, mine, who) => '<div class="sp-m ' + (mine ? "me" : "sup") + '" data-id="' + esc(m.id) + '">' + (mine ? "" : '<b class="sp-who">' + esc(who) + "</b>") + '<div class="sp-b">' + esc(m.b) + '</div><time class="sp-t">' + esc(supTime(m.t)) + "</time></div>";
  /* گفتگوی مشترک: دو حالت کاربر و مدیر. api = { load(after), send(text) } */
  function supChat(box, api, opt) {
    box.innerHTML =
      '<div class="sp-log" id="spLog" role="log" aria-live="polite" aria-label="پیام‌ها"><p class="muted sp-load">در حال بارگذاری…</p></div>' +
      '<div class="err sp-err" id="spErr" role="alert" hidden></div>' +
      '<form class="sp-form" id="spForm" autocomplete="off"><textarea id="spTx" rows="1" maxlength="' + SUP_MAX + '" placeholder="' + esc(opt.placeholder) + '" aria-label="متن پیام"></textarea>' +
      '<button class="btn sp-send" id="spSend" type="submit" aria-label="ارسال پیام"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/></svg></button></form>';
    const $ = (id) => box.querySelector("#" + id);
    const log = $("spLog"), tx = $("spTx"), form = $("spForm"), errEl = $("spErr"), sendB = $("spSend");
    let alive = true, last = 0, sending = false, loaded = false, timer = 0, busyPoll = false;
    const ids = new Set();
    const showErr = (m) => { errEl.hidden = !m; errEl.textContent = m || ""; };
    const near = () => log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    const toEnd = () => { log.scrollTop = log.scrollHeight; };
    const draw = (msgs, first, noTrack) => {
      const stick = first || near();
      const fresh = (msgs || []).filter((m) => m && !ids.has(m.id));
      if (first) log.innerHTML = "";
      if (!fresh.length) { if (first) log.innerHTML = '<p class="sp-empty">' + esc(opt.empty) + "</p>"; return false; }
      const em = log.querySelector(".sp-empty"); if (em) em.remove();
      let html = "";
      fresh.forEach((m) => { ids.add(m.id); if (!noTrack && typeof m.id === "number" && m.id > last) last = m.id; html += supMsg(m, opt.asAdmin ? !!m.a : !m.a, opt.who); });
      log.insertAdjacentHTML("beforeend", html);
      if (stick) toEnd();
      return true;
    };
    const poll = async (first) => {
      if (!alive || busyPoll || sending) return;
      busyPoll = true;
      try {
        const r = await api.load(last);
        if (!alive) return;
        loaded = true;
        if (r && r.ok) { draw(r.msgs, first); if (opt.onLoad) opt.onLoad(r); }
        showErr("");
      } catch (e) {
        if (!alive) return;
        if (first && !loaded) { log.innerHTML = '<p class="muted sp-load">' + esc(e.message || "بارگذاری ممکن نشد.") + ' <button type="button" class="btn small ghost" id="spRe">دوباره</button></p>'; const b = $("spRe"); if (b) b.addEventListener("click", () => { log.innerHTML = '<p class="muted sp-load">در حال بارگذاری…</p>'; poll(true); }); }
      } finally { busyPoll = false; }
    };
    const fit = () => { tx.style.height = "auto"; tx.style.height = Math.min(tx.scrollHeight, 140) + "px"; };
    const submit = async () => {
      const text = tx.value.replace(/\s+$/g, "").replace(/^\s+/g, "");
      if (!text || sending || !alive) return;
      sending = true; sendB.disabled = true; showErr("");
      try {
        const r = await api.send(text);
        if (!alive) return;
        const m = { id: r && r.id ? r.id : "t" + Date.now(), a: !!opt.asAdmin, b: text, t: (r && r.t) || new Date().toISOString() };
        tx.value = ""; fit();
        draw([m], false, true); toEnd();
        tx.focus({ preventScroll: true });
      } catch (e) {
        if (alive) showErr(e.message || "ارسال نشد. دوباره تلاش کنید.");
      } finally { sending = false; if (alive) sendB.disabled = false; }
    };
    form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
    tx.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); submit(); } });
    tx.addEventListener("input", fit);
    fit();
    const tick = () => { if (!document.hidden) poll(false); };
    timer = setInterval(tick, 5000);
    const vis = () => { if (!document.hidden) poll(false); };
    document.addEventListener("visibilitychange", vis);
    poll(true);
    return function () { alive = false; clearInterval(timer); document.removeEventListener("visibilitychange", vis); };
  }

  function viewSupport(token) {
    setTitle("پشتیبانی");
    app.innerHTML =
      '<a class="back" href="/">' + ICONS.back + " صفحه‌ی اصلی</a>" +
      '<div class="page-head"><h1>پشتیبانی</h1></div>' +
      '<p class="muted sp-lead">سؤال یا مشکل خود را بنویسید. پاسخ تیم پشتیبانی همین‌جا نمایش داده می‌شود و هر وقت برگردید، گفتگو همین‌جاست.</p>' +
      '<div class="card sp-box" id="spBox"></div>';
    const unfit = supFull(document.getElementById("spBox"));
    const stop0 = supChat(document.getElementById("spBox"), {
      load: (after) => rpc("support_list", { p_token: tokenOf(), p_after: after || 0 }),
      send: (text) => rpc("support_send", { p_token: tokenOf(), p_body: text }),
    }, { placeholder: "پیام خود را بنویسید…", empty: "هنوز پیامی ندارید. سؤال خود را بنویسید و ارسال کنید.", who: "پشتیبانی پازمونک" });
    return function () { stop0(); unfit(); };
  }

  /* پنل مدیریت: صندوق پیام‌های پشتیبانی */
  function viewAdminSupport(token, agent) {
    setTitle(agent ? "پشتیبانی" : "پیام‌های پشتیبانی");
    if (!auth.get()) { go("/signup", true); return null; }
    const ok = () => token === routeToken;
    const REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
    app.innerHTML =
      (agent ? '<a class="back" href="/">' + ICONS.back + " صفحه‌ی اصلی</a>" : '<a class="back" href="/admin">' + ICONS.back + " پنل مدیریت</a>") +
      '<div class="page-head"><h1>' + (agent ? "پشتیبانی" : "پیام‌های پشتیبانی") + '</h1><button class="btn small ghost" id="spaRef" type="button">' + REFRESH + " بروزرسانی</button></div>" +
      '<div id="spaBody" aria-live="polite"><p class="muted">در حال بارگذاری…</p></div>';
    let stopChat = null, unfit = null, timer = 0, curUid = "";
    const body = () => document.getElementById("spaBody");
    const fail = (e) => { if (/forbidden|دسترسی مجاز نیست/.test(e.message || "")) { go("/", true); return true; } return false; };
    const who = (r) => cleanName(r.name) || showPhone(r.phone || r.email || "") || "کاربر";
    const drawList = (r) => {
      const rows = r.rows || [];
      const b = body(); if (!b) return;
      b.innerHTML = rows.length
        ? '<div class="card adm-card spa-list">' + rows.map((u) =>
          '<button type="button" class="spa-row' + (u.un > 0 ? " un" : "") + '" data-u="' + esc(u.uid) + '" data-n="' + esc(who(u)) + '"><span class="spa-av" aria-hidden="true">' + esc(gInitial(who(u))) + '</span><span class="spa-mid"><b>' + esc(who(u)) + '</b><small>' + esc((u.a ? "شما: " : "") + String(u.last || "").slice(0, 80)) + '</small></span><span class="spa-end"><time>' + esc(supTime(u.t)) + "</time>" + (u.un > 0 ? '<i class="spa-b">' + faNum(u.un) + "</i>" : "") + "</span></button>").join("") + "</div>"
        : '<p class="muted adm-empty">هنوز پیامی نیامده است.</p>';
      b.querySelectorAll(".spa-row").forEach((x) => x.addEventListener("click", () => openThread(x.dataset.u, x.dataset.n)));
    };
    const loadList = async () => {
      try {
        const r = await rpc("admin_support_threads", { p_token: tokenOf(), p_limit: 60 });
        if (!ok() || curUid) return;
        if (!r || r.ok !== true) { go("/", true); return; }
        drawList(r);
      } catch (e) {
        if (!ok() || curUid) return;
        if (fail(e)) return;
        const b = body(); if (b) b.innerHTML = '<div class="err" role="alert">' + esc(e.message || "بارگذاری ممکن نشد.") + "</div>";
      }
    };
    const openThread = (uid, name) => {
      curUid = uid;
      const b = body(); if (!b) return;
      b.innerHTML = '<button type="button" class="back spa-back" id="spaBack">' + ICONS.back + " همه‌ی گفتگوها</button><h2 class=\"spa-h\">" + esc(name) + '</h2><div class="card sp-box" id="spBox"></div>';
      unfit = supFull(document.getElementById("spBox"));
      document.getElementById("spaBack").addEventListener("click", () => { if (stopChat) { stopChat(); stopChat = null; } if (unfit) { unfit(); unfit = null; } curUid = ""; b.innerHTML = '<p class="muted">در حال بارگذاری…</p>'; loadList(); });
      stopChat = supChat(document.getElementById("spBox"), {
        load: (after) => rpc("admin_support_thread", { p_token: tokenOf(), p_uid: uid, p_after: after || 0 }),
        send: (text) => rpc("admin_support_reply", { p_token: tokenOf(), p_uid: uid, p_body: text }),
      }, { placeholder: "پاسخ را بنویسید…", empty: "پیامی نیست.", asAdmin: true, who: name });
    };
    document.getElementById("spaRef").addEventListener("click", () => { if (!curUid) loadList(); });
    loadList();
    timer = setInterval(() => { if (!document.hidden && !curUid) loadList(); }, 12000);
    return () => { clearInterval(timer); if (stopChat) stopChat(); if (unfit) unfit(); };
  }

  /* ---------- بخش مالی: خریدها و مصرف پولک ---------- */
  function viewWallet(token) {
    setTitle("بخش مالی");
    const ok = () => token === routeToken;
    app.innerHTML =
      '<a class="back" href="/tokens">' + ICONS.back + " پولک‌های من</a>" +
      '<div class="page-head"><h1>بخش مالی</h1><a class="btn small" href="/tokens">' + COIN + " خرید پولک</a></div>" +
      '<div id="wlBox" aria-live="polite"><p class="muted">در حال بارگذاری…</p></div>';
    const fmtDT = (v) => {
      const t = new Date(v);
      if (isNaN(t)) return "";
      try { return faD(t, "fa-IR", { timeZone: "Asia/Tehran", year: "numeric", month: "long", day: "numeric" }) + " · " + faD(t, "fa-IR", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit" }); }
      catch (e) { return faD(t, "fa-IR"); }
    };
    const REASON = { ai: "ساخت آزمون با هوش مصنوعی", tutor: "پرسش از معلم هوشمند", refund: "برگشت پولک", admin: "تغییر توسط پشتیبانی", gift: "هدیه" };
    const load = async () => {
      const box = document.getElementById("wlBox");
      let r;
      try { r = await rpc("my_wallet", { p_token: tokenOf() }); }
      catch (e) { if (ok() && box) box.innerHTML = '<div class="err" role="alert">' + esc(e.message || "بارگذاری ممکن نشد.") + '</div><div class="actions"><button class="btn" type="button" id="wlRetry">تلاش دوباره</button></div>'; const b = document.getElementById("wlRetry"); if (b) b.addEventListener("click", load); return; }
      if (!ok() || !box) return;
      if (!r || r.ok !== true) { if (r && r.error === "no_session") { auth.clear(); go("/signup?next=wallet", true); return; } box.innerHTML = '<div class="err" role="alert">بارگذاری ممکن نشد.</div>'; return; }
      const sm = r.summary || {};
      const cards = [
        ["موجودی فعلی", COIN + "<b>" + fmtN(r.balance || 0) + "</b>", "پولک"],
        ["مجموع پرداخت", "<b>" + fmtN(sm.amount || 0) + "</b>", "تومان"],
        ["پولک خریداری‌شده", "<b>" + fmtN(sm.tokens || 0) + "</b>", faNum(sm.count || 0) + " خرید"],
        ["پولک مصرف‌شده", "<b>" + fmtN(Math.max(r.used || 0, 0)) + "</b>", "پولک"],
      ];
      const buys = r.purchases || [], log = r.log || [];
      box.innerHTML =
        '<div class="wl-st">' + cards.map((c) => '<div class="wl-c"><span>' + c[0] + '</span><div class="wl-v">' + c[1] + "</div><small>" + c[2] + "</small></div>").join("") + "</div>" +
        '<div class="card"><h2 class="wl-h">خریدها</h2>' +
        (buys.length ? buys.map((p) =>
          '<div class="wl-row"><div class="wl-m"><b>' + fmtN(p.tokens) + " پولک</b><small>" + esc(fmtDT(p.at)) + "</small></div>" +
          '<div class="wl-a"><b>' + fmtN(p.amount) + " تومان</b></div></div>").join("")
          : '<p class="muted" style="margin:0">هنوز خریدی انجام نداده‌اید.</p>') + "</div>" +
        '<div class="card"><h2 class="wl-h">مصرف و تغییرات</h2>' +
        (log.length ? log.map((l) => {
          const pos = l.delta > 0;
          return '<div class="wl-row"><div class="wl-m"><b>' + esc(REASON[l.reason] || "تغییر موجودی") + "</b><small>" + esc(fmtDT(l.at)) + "</small></div>" +
            '<div class="wl-a"><b class="' + (pos ? "wl-pos" : "wl-neg") + '" dir="ltr">' + (pos ? "+" : "−") + faNum(Math.abs(l.delta)) + "</b><small>موجودی: " + fmtN(l.balance) + "</small></div></div>";
        }).join("") : '<p class="muted" style="margin:0">هنوز پولکی مصرف نشده است.</p>') + "</div>";
    };
    load();
    return null;
  }

  /* پنجره‌ی «تغییر پروفایل»: نام و رنگ */
  function openProfileEdit() {
    const cur = auth.get();
    if (!cur) return;
    const prev = document.activeElement;
    let color = AV_GRADS[cur.avatar] ? cur.avatar : "g1";
    const ov = document.createElement("div");
    ov.className = "modal pf-modal";
    ov.innerHTML =
      '<div class="modal-box pf-box" role="dialog" aria-modal="true" aria-labelledby="pfT">' +
      '<div class="modal-head"><h2 id="pfT">تغییر پروفایل</h2></div>' +
      '<form class="modal-body" id="pfForm" novalidate>' +
      '<div class="pf-prev" id="pfPrev" aria-hidden="true"></div>' +
      '<label for="pfName">نام و نام خانوادگی</label>' +
      '<input id="pfName" class="auth-input auth-name" type="text" autocomplete="name" maxlength="60">' +
      '<div class="pf-lbl" id="pfL">رنگ پروفایل</div>' +
      '<div class="pf-sw" role="radiogroup" aria-labelledby="pfL">' +
      Object.keys(AV_GRADS).map((k) => '<button type="button" role="radio" data-c="' + k + '" aria-label="رنگ ' + faNum(k.slice(1)) + '" aria-checked="false" style="' + avBg(k) + '"></button>').join("") +
      "</div>" +
      '<div class="auth-msg" id="pfMsg" role="alert"></div>' +
      '<div class="actions"><button class="btn ghost" type="button" id="pfNo">انصراف</button><button class="btn" type="submit" id="pfYes">ذخیره</button></div></form></div>';
    document.body.appendChild(ov);
    const prevOv = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const nmEl = ov.querySelector("#pfName"), prevEl = ov.querySelector("#pfPrev"), msg = ov.querySelector("#pfMsg"), yes = ov.querySelector("#pfYes");
    nmEl.value = cleanName(cur.name);
    const paint = () => {
      const n = cleanName(nmEl.value);
      prevEl.style.background = AV_GRADS[color] ? "linear-gradient(135deg," + AV_GRADS[color][0] + "," + AV_GRADS[color][1] + ")" : "";
      prevEl.innerHTML = n ? esc(initialOf(n)) : USER_ICON.replace("<svg", '<svg style="width:55%;height:55%"');
      ov.querySelectorAll(".pf-sw button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.c === color)));
    };
    paint();
    let done = false;
    const close = () => {
      if (done) return;
      done = true;
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pz:nav", close);
      document.body.style.overflow = prevOv;
      ov.remove();
      if (prev && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("pz:nav", close);
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
    ov.querySelector("#pfNo").addEventListener("click", close);
    nmEl.addEventListener("input", () => { nmEl.classList.remove("bad"); msg.textContent = ""; paint(); });
    ov.querySelectorAll(".pf-sw button").forEach((b) => b.addEventListener("click", () => { color = b.dataset.c; paint(); }));
    ov.querySelector("#pfForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const n = cleanName(nmEl.value);
      if (!validName(n)) { nmEl.classList.add("bad"); msg.className = "auth-msg m-err"; msg.textContent = "نام و نام خانوادگی‌تان را وارد کنید (حداقل ۲ حرف)."; nmEl.focus(); return; }
      yes.disabled = true; yes.classList.add("loading"); msg.textContent = "";
      const r = await authCall({ action: "profile_update", token: cur.token, name: n, avatar: color });
      if (done) return;
      yes.disabled = false; yes.classList.remove("loading");
      if (r && r.ok) {
        const s2 = auth.get();
        if (s2) auth.set(Object.assign({}, s2, { name: cleanName(r.name), avatar: r.avatar || undefined }));
        close();
        if (window.__pzToast) window.__pzToast("پروفایل ذخیره شد");
        return;
      }
      msg.className = "auth-msg m-err";
      msg.textContent = (r && r.message) || "ذخیره نشد. دوباره تلاش کنید.";
    });
    setTimeout(() => { if (!done) { try { nmEl.focus({ preventScroll: true }); nmEl.select(); } catch (e) { /* ignore */ } } }, 60);
  }
  document.addEventListener("click", closeProfile);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { const pop = document.getElementById("profPop"); if (pop && !pop.hidden) { closeProfile(); const b = document.getElementById("profBtn"); if (b) b.focus(); } } });
  window.addEventListener("resize", closeProfile);
  window.addEventListener("pz:nav", closeProfile);

  async function authCall(body) {
    let res;
    try {
      res = await fetch(cfg.SUPABASE_URL + "/functions/v1/" + AUTH_FN, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
        body: JSON.stringify(body),
      });
    } catch (e) {
      return { ok: false, error: "network", message: "ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید." };
    }
    let d = null;
    try { d = await res.json(); } catch (e) { /* ignore */ }
    if (d && typeof d.ok === "boolean") return d;
    return {
      ok: false,
      error: "server",
      message: res.status === 404 ? "بخش ثبت‌نام هنوز روی سرور راه‌اندازی نشده است." : "خطایی رخ داد (" + res.status + "). دوباره تلاش کنید.",
    };
  }

  const toLatinDigits = (s) => String(s).replace(/[۰-۹]/g, (d) => FA.indexOf(d)).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
  function cleanPhone(v) {
    let d = toLatinDigits(v).replace(/\D/g, "");
    if (d.indexOf("0098") === 0) d = "0" + d.slice(4);
    else if (d.indexOf("98") === 0 && d.length >= 12) d = "0" + d.slice(2);
    else if (d.charAt(0) === "9") d = "0" + d;
    return d.slice(0, 11);
  }
  const validPhone = (p) => /^09\d{9}$/.test(p);
  /* ایمیل همان‌طور که هست؛ شماره در گروه‌های ۴-۳-۴. هر دو «جدا» (LRI…PDI) تا وسط متن فارسی ترتیبشان برعکس نشود */
  const showPhone = (p) => "\u2066" + (p.indexOf("@") >= 0 ? p : faNum(p.slice(0, 4) + " " + p.slice(4, 7) + " " + p.slice(7))) + "\u2069";
  const validEmail = (e) => e.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  /* ورودیِ «شماره یا ایمیل» (برای دعوت به گروه) → { v: مقدار پاک‌شده, ok } */
  function cleanIdent(raw) {
    const t = String(raw == null ? "" : raw).trim();
    if (t.indexOf("@") >= 0) { const e = t.toLowerCase().replace(/\s+/g, ""); return { v: e, ok: validEmail(e) }; }
    const p = cleanPhone(t);
    return { v: p, ok: validPhone(p) };
  }
  const mmss = (sec) => faNum(Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"));

  const LOGO_CHECK = '<img class="logo" src="/logo/mark.png" width="73" height="52" alt="" decoding="async">';

  function ringSvg() {
    let ticks = "";
    for (let i = 0; i < 12; i++) {
      const big = i % 3 === 0;
      ticks += '<line class="tk' + (big ? " big" : "") + '" x1="60" y1="' + (big ? 7 : 8.5) + '" x2="60" y2="' + (big ? 14 : 12) + '" transform="rotate(' + i * 30 + ' 60 60)"/>';
    }
    return '<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A9D6F"/><stop offset="1" stop-color="#0F5132"/></linearGradient></defs>' +
      '<circle class="track" cx="60" cy="60" r="46"/>' +
      '<circle class="prog" id="ringProg" cx="60" cy="60" r="46" pathLength="100"/>' +
      '<g>' + ticks + "</g>" +
      '</svg>';
  }

  function viewSignup() {
    setTitle("ثبت‌نام");
    if (auth.get()) { go(signupNext ? "/" + signupNext : "/"); return null; }
    const nextHash = signupNext ? "/" + signupNext : "/";

    app.innerHTML =
      '<div class="auth-wrap"><div class="card auth-card">' +
      '<div class="auth-logo">' + LOGO_CHECK + "</div>" +
      '<div id="authStep"></div></div>' +
      '<div class="actions" id="authBack" style="justify-content:center"><a class="back" href="/">' + ICONS.back + " بازگشت به صفحه‌ی اصلی</a></div></div>";
    const box = document.getElementById("authStep");

    let alive = true;
    let raf = 0;
    let navTimer = 0;
    let phone = "";
    let fullName = "";
    let method = "phone";       /* روش ورود: phone | email */
    let email = "";
    let kind = "phone";         /* کدِ تأیید به کجا رفته: phone | email */

    const stopTimers = () => { cancelAnimationFrame(raf); raf = 0; };
    const mount = (html) => { stopTimers(); box.innerHTML = '<div class="auth-step">' + html + "</div>"; return box.firstChild; };

    const methodSeg = () => '<div class="seg auth-seg" role="group" aria-label="روش ثبت‌نام و ورود"><button type="button" data-m="phone" aria-pressed="' + (method === "phone") + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18h2"/></svg><span>با موبایل</span></button><button type="button" data-m="email" aria-pressed="' + (method === "email") + '"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg><span>با ایمیل</span></button></div>';
    const bindSeg = () => box.querySelectorAll("button[data-m]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.m === method) return;
      method = b.dataset.m;
      stepStart();
    }));
    const stepStart = () => { if (method === "email") stepEmail(email); else stepPhone(phone); };

    /* ----- مرحله‌ی ۱: شماره ----- */
    function stepPhone(prefill) {
      mount(
        "<h1>ثبت‌نام</h1>" + methodSeg() +
        '<p class="sub">شماره‌ی موبایل‌تان را وارد کنید تا یک کد تأیید برایتان بفرستیم. اگر قبلاً ثبت‌نام کرده‌اید، وارد حساب‌تان می‌شوید.</p>' +
        '<form id="phoneForm" novalidate><label for="nm">نام و نام خانوادگی</label>' +
        '<input id="nm" class="auth-input auth-name" type="text" autocomplete="name" maxlength="60" placeholder="مثلاً علی رضایی" aria-describedby="phMsg">' +
        '<label for="ph">شماره‌ی موبایل</label>' +
        '<input id="ph" class="auth-input" type="text" inputmode="numeric" autocomplete="tel" maxlength="14" placeholder="۰۹۱۲۳۴۵۶۷۸۹" aria-describedby="phMsg">' +
        '<div class="auth-msg" id="phMsg" role="alert"></div>' +
        '<button class="btn wide" id="phGo" type="submit">دریافت کد</button></form>'
      );
      bindSeg();
      const ph = document.getElementById("ph");
      const nmEl = document.getElementById("nm");
      const msg = document.getElementById("phMsg");
      const go = document.getElementById("phGo");
      ph.value = faNum(prefill || "");
      nmEl.value = fullName;
      nmEl.addEventListener("input", () => { nmEl.classList.remove("bad"); msg.textContent = ""; });
      /* هنگام تایپ فقط رقم‌ها فارسی می‌شوند (و جای مکان‌نما حفظ می‌شود)؛ پیش‌شماره‌ی ‎+98‎ و صفر اول هنگام ارسال درست می‌شود */
      ph.addEventListener("input", () => {
        const v = ph.value;
        const keep = (t) => toLatinDigits(t).replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
        const clean = keep(v).slice(0, 14);
        const out = clean.replace(/\d/g, (d) => FA[d]);
        if (out !== v) {
          const pos = Math.min(keep(v.slice(0, ph.selectionStart == null ? v.length : ph.selectionStart)).length, out.length);
          ph.value = out;
          try { ph.setSelectionRange(pos, pos); } catch (e) { /* بی‌اهمیت */ }
        }
        ph.classList.remove("bad");
        msg.textContent = "";
      });
      document.getElementById("phoneForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const n = cleanName(nmEl.value);
        if (!validName(n)) {
          nmEl.classList.add("bad");
          msg.className = "auth-msg m-err";
          msg.textContent = "نام و نام خانوادگی‌تان را وارد کنید (حداقل ۲ حرف).";
          nmEl.focus();
          return;
        }
        const p = cleanPhone(ph.value);
        if (!validPhone(p)) {
          ph.classList.add("bad");
          msg.className = "auth-msg m-err";
          msg.textContent = "شماره‌ی موبایل معتبر نیست. مثل ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید.";
          ph.focus();
          return;
        }
        go.disabled = true; go.classList.add("loading"); msg.textContent = "";
        const r = await authCall({ action: "send", phone: p });
        if (!alive) return;
        go.disabled = false; go.classList.remove("loading");
        if (r.ok) { phone = p; fullName = n; kind = "phone"; stepCode(r); return; }
        msg.className = "auth-msg m-err";
        msg.textContent = r.message || "ارسال کد ناموفق بود.";
        if (r.retry_in) msg.textContent += " (" + faNum(r.retry_in) + " ثانیه)";
      });
      const first = fullName ? ph : nmEl;
      if (!reduceMotion()) setTimeout(() => { if (alive) first.focus({ preventScroll: true }); }, 350);
      else first.focus({ preventScroll: true });
    }


    /* ----- مرحله‌ی ۱ (ایمیل): نام + ایمیل → کد تأیید (بدون رمز عبور؛ همان روشِ شماره‌ی موبایل) ----- */
    function stepEmail(prefill) {
      mount(
        "<h1>ثبت‌نام</h1>" + methodSeg() +
        '<p class="sub">ایمیل‌تان را وارد کنید تا یک کد تأیید برایتان بفرستیم. اگر قبلاً ثبت‌نام کرده‌اید، وارد حساب‌تان می‌شوید.</p>' +
        '<form id="emForm" novalidate>' +
        '<label for="nm">نام و نام خانوادگی</label><input id="nm" class="auth-input auth-name" type="text" autocomplete="name" maxlength="60" placeholder="مثلاً علی رضایی">' +
        '<label for="em">ایمیل</label><input id="em" class="auth-input auth-plain" type="email" inputmode="email" autocomplete="email" maxlength="254" autocapitalize="off" spellcheck="false" placeholder="name@example.com">' +
        '<div class="auth-msg" id="emMsg" role="alert"></div>' +
        '<button class="btn wide" id="emGo" type="submit">دریافت کد</button></form>'
      );
      bindSeg();
      const emEl = document.getElementById("em"), nmEl = document.getElementById("nm");
      const msg = document.getElementById("emMsg"), go = document.getElementById("emGo");
      emEl.value = prefill || "";
      nmEl.value = fullName;
      const clearBad = (el) => () => { el.classList.remove("bad"); msg.textContent = ""; };
      [emEl, nmEl].forEach((el) => el.addEventListener("input", clearBad(el)));
      const bad = (el, text) => { el.classList.add("bad"); msg.className = "auth-msg m-err"; msg.textContent = text; el.focus(); };
      document.getElementById("emForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const n = cleanName(nmEl.value);
        const em = emEl.value.trim().toLowerCase();
        if (!validName(n)) return bad(nmEl, "نام و نام خانوادگی‌تان را وارد کنید (حداقل ۲ حرف).");
        if (!validEmail(em)) return bad(emEl, "ایمیل معتبر نیست. مثل name@example.com وارد کنید.");
        go.disabled = true; go.classList.add("loading"); msg.textContent = "";
        const r = await authCall({ action: "email_send", email: em });
        if (!alive) return;
        go.disabled = false; go.classList.remove("loading");
        if (r.ok) { email = em; fullName = n; kind = "email"; stepCode(r); return; }
        msg.className = "auth-msg m-err";
        msg.textContent = r.message || "درخواست ناموفق بود.";
        if (r.retry_in) msg.textContent += " (" + faNum(r.retry_in) + " ثانیه)";
      });
      if (!reduceMotion()) setTimeout(() => { if (alive) (fullName ? emEl : nmEl).focus({ preventScroll: true }); }, 350);
      else (fullName ? emEl : nmEl).focus({ preventScroll: true });
    }

    /* ----- مرحله‌ی ۲: کد + ساعت دایره‌ای ----- */
    function stepCode(info) {
      mount(
        "<h1>کد تأیید</h1>" +
        '<p class="sub">کد ۵ رقمی به ' + (kind === "email" ? "ایمیل" : "شماره‌ی") + ' <span class="auth-phone">' + esc(kind === "email" ? email : showPhone(phone)) + "</span> ارسال شد. " +
        (kind === "email" ? "اگر پیدایش نکردید، پوشه‌ی هرزنامه (Spam) را هم ببینید. " : "") +
        '<button class="auth-link" id="editPh" type="button">' + (kind === "email" ? "ویرایش ایمیل" : "ویرایش شماره") + "</button></p>" +
        '<div class="ring" id="ring" role="timer" aria-label="زمان باقی‌مانده تا انقضای کد">' + ringSvg() +
        '<div class="ring-t"><b id="ringT">۲:۰۰</b><span>زمان باقی‌مانده</span></div></div>' +
        '<div class="otp" id="otp" role="group" aria-label="کد ۵ رقمی">' +
        [0, 1, 2, 3, 4].map((i) => '<input type="text" inputmode="numeric" maxlength="' + (i === 0 ? 5 : 1) + '" autocomplete="' + (i === 0 ? "one-time-code" : "off") + '" aria-label="رقم ' + faNum(i + 1) + '">').join("") +
        "</div>" +
        (info.dev_code ? '<div class="auth-dev">حالت آزمایشی (ارسال ' + (kind === "email" ? "ایمیل" : "پیامک") + ' هنوز فعال نیست): کد شما <b>' + faNum(info.dev_code) + "</b></div>" : "") +
        '<div class="auth-msg info" id="cMsg" role="alert"></div>' +
        '<button class="btn ghost wide" id="resend" type="button" hidden>ارسال دوباره‌ی کد</button>'
      );
      const ring = document.getElementById("ring");
      const prog = document.getElementById("ringProg");
      const timeEl = document.getElementById("ringT");
      const otp = document.getElementById("otp");
      const boxes = Array.prototype.slice.call(otp.querySelectorAll("input"));
      const msg = document.getElementById("cMsg");
      const resend = document.getElementById("resend");

      let total = (info.expires_in || 120) * 1000;
      let deadline = Date.now() + total;
      let expired = false;
      let busy = false;
      let lastSec = -1;

      const setMsg = (t, cls) => { msg.className = "auth-msg " + (cls === "err" ? "m-err" : "info"); msg.textContent = t || ""; };
      const getCode = () => boxes.map((b) => b.dataset.d || "").join("");
      const clearBoxes = () => { boxes.forEach((b) => { b.value = ""; b.dataset.d = ""; b.classList.remove("filled"); }); };
      const lock = (v) => boxes.forEach((b) => { b.disabled = v; });

      function showResend() { resend.hidden = false; resend.disabled = false; }

      function paint() {
        const now = Date.now();
        const left = Math.max(0, deadline - now);
        const used = 1 - left / total;
        prog.style.strokeDashoffset = String(100 * used);
        const sec = Math.ceil(left / 1000);
        if (sec !== lastSec) {
          lastSec = sec;
          timeEl.textContent = mmss(sec);
          ring.classList.toggle("low", sec <= 10 && sec > 0);
        }
        if (left <= 0 && !expired) {
          expired = true;
          ring.classList.remove("low"); ring.classList.add("off");
          lock(true);
          setMsg("زمان کد تمام شد. یک کد جدید بگیرید.", "err");
          showResend();
        }
        if (!expired) raf = requestAnimationFrame(paint);
      }

      async function submit() {
        if (busy || expired) return;
        const code = getCode();
        if (code.length !== 5) return;
        busy = true; lock(true); setMsg("در حال بررسی…", "info");
        const r = kind === "email"
          ? await authCall({ action: "email_verify", email: email, code: code, name: fullName })
          : await authCall({ action: "verify", phone: phone, code: code, name: fullName });
        if (!alive) return;
        busy = false;
        if (r.ok) {
          fullName = cleanName(r.name || fullName);
          auth.set(kind === "email" ? { token: r.token, email: r.email, name: fullName, avatar: r.avatar || undefined } : { token: r.token, phone: r.phone, name: fullName });
          stepWelcome(!!r.created);
          return;
        }
        if (r.error === "wrong") {
          otp.classList.remove("bad-code"); void otp.offsetWidth; otp.classList.add("bad-code");
          const left = Number(r.attempts_left || 0);
          setMsg("کد اشتباه است." + (left > 0 ? " " + faNum(left) + " بار دیگر می‌توانید تلاش کنید." : " دیگر نمی‌توانید تلاش کنید؛ یک کد جدید بگیرید."), "err");
          setTimeout(() => {
            if (!alive) return;
            otp.classList.remove("bad-code"); clearBoxes();
            if (left > 0 && !expired) { lock(false); boxes[0].focus(); }
          }, 650);
          if (left <= 0) { lock(true); showResend(); }
          return;
        }
        if (r.error === "network" || r.error === "server") { lock(false); setMsg(r.message, "err"); return; }
        /* منقضی یا قفل */
        otp.classList.add("bad-code");
        lock(true);
        setMsg(r.message || "کد معتبر نیست. یک کد جدید بگیرید.", "err");
        showResend();
      }

      function fill(start, digits) {
        let i = start;
        for (let k = 0; k < digits.length && i < 5; k++, i++) {
          boxes[i].dataset.d = digits[k];
          boxes[i].value = FA[digits[k]];
          boxes[i].classList.add("filled");
        }
        const next = Math.min(i, 4);
        boxes[next].focus();
        if (getCode().length === 5) submit();
      }

      boxes.forEach((b, i) => {
        b.addEventListener("input", () => {
          const d = toLatinDigits(b.value).replace(/\D/g, "");
          setMsg("");
          otp.classList.remove("bad-code");
          if (!d) { b.value = ""; b.dataset.d = ""; b.classList.remove("filled"); return; }
          b.value = ""; b.dataset.d = ""; b.classList.remove("filled");
          fill(i, d);
        });
        b.addEventListener("keydown", (e) => {
          if (e.key === "Backspace" && !b.value && i > 0) {
            boxes[i - 1].value = ""; boxes[i - 1].dataset.d = ""; boxes[i - 1].classList.remove("filled");
            boxes[i - 1].focus(); e.preventDefault();
          } else if (e.key === "ArrowLeft" && i > 0) { boxes[i - 1].focus(); e.preventDefault(); }
          else if (e.key === "ArrowRight" && i < 4) { boxes[i + 1].focus(); e.preventDefault(); }
        });
        b.addEventListener("focus", () => { try { b.select(); } catch (e) { /* ignore */ } });
        b.addEventListener("paste", (e) => {
          const t = (e.clipboardData && e.clipboardData.getData("text")) || "";
          const d = toLatinDigits(t).replace(/\D/g, "").slice(0, 5);
          if (!d) return;
          e.preventDefault();
          clearBoxes();
          fill(0, d);
        });
      });

      resend.addEventListener("click", async () => {
        if (resend.disabled) return;
        resend.disabled = true; resend.classList.add("loading");
        const r = kind === "email"
          ? await authCall({ action: "email_send", email: email })
          : await authCall({ action: "send", phone: phone });
        if (!alive) return;
        resend.classList.remove("loading");
        if (r.ok) {
          total = (r.expires_in || 120) * 1000;
          deadline = Date.now() + total;
          resend.hidden = true;
          expired = false; lastSec = -1;
          ring.classList.remove("off", "low");
          clearBoxes(); lock(false); otp.classList.remove("bad-code");
          setMsg("کد جدید ارسال شد.", "info");
          const dev = box.querySelector(".auth-dev b");
          if (r.dev_code && dev) dev.textContent = faNum(r.dev_code);
          boxes[0].focus();
          cancelAnimationFrame(raf); raf = requestAnimationFrame(paint);
        } else {
          setMsg((r.message || "ارسال دوباره ناموفق بود.") + (r.retry_in ? " (" + faNum(r.retry_in) + " ثانیه)" : ""), "err");
          resend.disabled = false;
        }
      });
      document.getElementById("editPh").addEventListener("click", () => { method = kind; stepStart(); });

      paint();
      if (!reduceMotion()) setTimeout(() => { if (alive && !expired) boxes[0].focus({ preventScroll: true }); }, 350);
      else boxes[0].focus({ preventScroll: true });
    }

    /* ----- موفقیت: خودکار وارد می‌شود ----- */
    function stepWelcome(created) {
      const bk = document.getElementById("authBack");
      if (bk) bk.hidden = true;   /* دکمه‌ی «ورود به سایت» همین کار را می‌کند */
      mount(
        '<div class="auth-welcome"><div class="ring done" id="ring">' + ringSvg() +
        '<div class="okmark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path pathLength="1" d="M5 12.5l4.5 4.5L19 7.5"/></svg></div></div>' +
        "<h1>" + (created ? "ثبت‌نام شما انجام شد 🎉" : "خوش آمدید 👋") + "</h1>" +
        (fullName ? '<p class="auth-hello">' + esc(fullName) + "</p>" : "") +
        '<p class="sub">' + (created ? "به پازمونک خوش آمدید." : "با موفقیت وارد شدید.") + " در حال انتقال به " + (/^q\//.test(signupNext) ? "آزمون…" : /^(groups|g\/)/.test(signupNext) ? "گروه‌ها…" : signupNext === "tutor" ? "معلم هوشمند…" : signupNext === "dane" ? "دانه‌های من…" : signupNext ? "صفحه‌ی ساخت آزمون…" : "صفحه‌ی اصلی…") + "</p>" +
        (created ? '<div class="tk-gift">' + COIN + "<span><b>" + faNum(TK_FREE) + " پولک</b> هدیه‌ی ثبت‌نام برای ساخت آزمون با هوش مصنوعی</span></div>" : "") +
        '<a class="btn wide" href="' + nextHash + '">' + (/^q\//.test(signupNext) ? "ادامه و شرکت در آزمون" : /^(groups|g\/)/.test(signupNext) || signupNext === "tutor" || signupNext === "dane" ? "ادامه" : signupNext ? "ادامه و ساخت آزمون" : "ورود به سایت") + "</a></div>"
      );
      const prog = document.getElementById("ringProg");
      prog.style.strokeDashoffset = "100";
      requestAnimationFrame(() => requestAnimationFrame(() => { prog.style.strokeDashoffset = "0"; }));
      navTimer = setTimeout(() => { if (alive) go(nextHash); }, created ? 3000 : 1700);
    }

    stepStart();
    return function cleanup() { alive = false; stopTimers(); clearTimeout(navTimer); };
  }

  function viewAccount() {
    setTitle("حساب من");
    const s = auth.get();
    if (!s) { go("/signup"); return null; }
    app.innerHTML =
      '<div class="auth-wrap"><div class="card auth-card"><div class="auth-logo">' + LOGO_CHECK + "</div>" +
      '<div class="auth-step"><h1>حساب من</h1><p class="sub">' + (cleanName(s.name) ? "<strong>" + esc(cleanName(s.name)) + "</strong><br>" : "") + (s.phone ? "با این شماره" : "با این ایمیل") + " وارد شده‌اید:</p>" +
      '<div class="acc-phone">' + esc(showPhone(s.phone || s.email)) + "</div>" +
      (s.phone && s.email ? '<div class="acc-phone" style="font-size:1rem;letter-spacing:0;margin-top:-10px">' + esc(showPhone(s.email)) + "</div>" : "") +
      '<a class="btn wide" href="/create">ساخت آزمون</a>' +
      '<button class="btn ghost wide" id="logout" type="button">خروج از حساب</button></div></div></div>';
    document.getElementById("logout").addEventListener("click", (e) => doLogout(e.currentTarget));
    return null;
  }

  async function validateSession() {
    const s = auth.get();
    if (!s || !cfg.SUPABASE_URL) return;
    const r = await authCall({ action: "me", token: s.token });
    if (r && r.ok === false && r.error === "no_session") { auth.clear(); if (/^\/account/.test(location.pathname)) go("/signup"); }
    else if (r && r.ok && (cleanName(r.name) !== cleanName(s.name) || (r.avatar || "") !== (s.avatar || "") || (r.phone || "") !== (s.phone || "") || (r.email || "") !== (s.email || ""))) auth.set(Object.assign({}, s, { name: cleanName(r.name), avatar: r.avatar || undefined, phone: r.phone || undefined, email: r.email || undefined }));
  }



  /* ---------- آزمایشگاه مدل‌ها: دکمه‌ی گرد کنار صفحه + چت با همه‌ی مدل‌ها (فقط مدیر؛ دسترسی سمت سرور بررسی می‌شود) ---------- */
  const LAB = { fab: null, panel: null, models: null, sel: null, hist: [], busy: false, ctl: null, stopped: false, open: false, loading: false, failedText: "", vvOn: false };
  const LAB_IC = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12z"/><path d="M12 8.2l.9 1.9 1.9.9-1.9.9-.9 1.9-.9-1.9-1.9-.9 1.9-.9z" fill="currentColor" stroke="none"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/></svg>',
  };
  const labSrcTag = (m) => (m.src === "ds" ? "مستقیم" : m.group === "DeepSeek" ? "سرویس دوم" : "");
  const labFmtS = (ms) => faNum((ms / 1000).toFixed(1)).replace(".", "٫");
  const labCopy = (t, done) => {
    const ok = () => { if (done) done(); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(ok, () => labCopyOld(t, ok)); return; }
    } catch (e) { /* ادامه با روش قدیمی */ }
    labCopyOld(t, ok);
  };
  function labCopyOld(t, ok) {
    const a = document.createElement("textarea");
    a.value = t; a.setAttribute("readonly", ""); a.style.cssText = "position:fixed;top:-100px;opacity:0";
    document.body.appendChild(a); a.select();
    try { if (document.execCommand("copy")) ok(); } catch (e) { /* ignore */ }
    a.remove();
  }
  function labStore(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* ignore */ } return null; }

  function labSync(on) {
    if (on && !LAB.fab) labMount();
    else if (!on && LAB.fab) labUnmount();
  }
  function labUnmount() {
    try { if (LAB.ctl) LAB.ctl.abort(); } catch (e) { /* ignore */ }
    if (LAB.imgStop) { LAB.imgStop(); LAB.imgStop = null; }
    labVV(false);
    if (LAB.fab) LAB.fab.remove();
    if (LAB.panel) LAB.panel.remove();
    LAB.fab = LAB.panel = null; LAB.models = null; LAB.sel = null; LAB.hist = []; LAB.busy = false; LAB.ctl = null; LAB.open = false; LAB.loading = false; LAB.failedText = "";
  }
  /* روی گوشی وقتی کیبورد باز می‌شود، پنل با ارتفاعِ دیدنی صفحه هماهنگ می‌شود تا ورودی زیر کیبورد نماند */
  function labVV(on) {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const p = LAB.panel;
      if (!p) return;
      if (!LAB.open || window.innerWidth >= 640) { p.style.removeProperty("--lab-h"); p.style.removeProperty("--lab-b"); return; }
      p.style.setProperty("--lab-h", Math.max(260, Math.round(vv.height - 16)) + "px");
      p.style.setProperty("--lab-b", Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 8 + "px");
    };
    if (on && !LAB.vvOn) { LAB.vvOn = true; vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit); LAB.vvFit = fit; fit(); }
    else if (!on && LAB.vvOn) { LAB.vvOn = false; vv.removeEventListener("resize", LAB.vvFit); vv.removeEventListener("scroll", LAB.vvFit); if (LAB.panel) { LAB.panel.style.removeProperty("--lab-h"); LAB.panel.style.removeProperty("--lab-b"); } }
  }

  /* ---------- آزمایشگاه: تب «تصویر» با مدل‌های gpt-image (فقط مدیر؛ سرور هم دسترسی را بررسی می‌کند) ---------- */
  const LI_MODELS = [
    ["gpt-image-2.6-sunburst", "GPT-Image-2.6 Sunburst", 26],
    ["gpt-image-2.6-flare", "GPT-Image-2.6 Flare", 26],
    ["gpt-image-2.5-sunburst", "GPT-Image-2.5 Sunburst", 25],
    ["gpt-image-2.5-flare", "GPT-Image-2.5 Flare", 25],
  ];
  const LI_SIZES = [
    ["auto", "خودکار"], ["1024x1024", "مربع ۱۰۲۴×۱۰۲۴"], ["1536x1024", "افقی ۳:۲"], ["1024x1536", "عمودی ۲:۳"],
    ["1536x864", "افقی ۱۶:۹"], ["864x1536", "عمودی ۹:۱۶ (ریل و استوری)"], ["2048x1152", "افقی ۱۶:۹ بزرگ"], ["1152x2048", "عمودی ۹:۱۶ بزرگ"],
  ];
  const LI_QUALITY = [["auto", "خودکار"], ["low", "کم"], ["medium", "متوسط"], ["high", "زیاد"], ["xhigh", "خیلی زیاد (گران)"], ["max", "حداکثر (خیلی گران)"]];
  const LI_FORMATS = [["png", "PNG"], ["jpeg", "JPEG"], ["webp", "WebP"], ["svg", "SVG (برداری)"], ["gif", "GIF (متحرک)"]];
  const LI_CX = [["", "پیش‌فرض"], ["low", "کم"], ["medium", "متوسط"], ["high", "زیاد"]];
  const LI_EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg", "image/gif": "gif" };
  function labImgCss() {
    if (document.getElementById("labImgCss")) return;
    const st = document.createElement("style");
    st.id = "labImgCss";
    st.textContent =
      ".lab-ht{flex:1;min-width:0;display:none;padding:0 6px;font-weight:800;font-size:.98rem}" +
      ".lab-tabs{display:flex;gap:6px;padding:8px 12px 0;flex:none;align-items:center}" +
      ".lab-tab{flex:1;padding:7px 10px;border-radius:12px;border:1px solid var(--line);background:transparent;color:var(--muted);font:inherit;font-size:.88rem;font-weight:700;cursor:pointer}" +
      ".lab-tab[aria-selected=true]{background:var(--chip);color:var(--text);border-color:var(--line-2);box-shadow:inset 0 0 0 1px var(--line-2)}" +
      ".lab-tab.lab-clr{flex:none;font-weight:600;padding:7px 12px}" +
      ".lab-tab[hidden]{display:none}" +
      ".lab-panel.lab-img-on>.lab-hd .lab-model,.lab-panel.lab-img-on>.lab-hd #labNew,.lab-panel.lab-img-on>.lab-log,.lab-panel.lab-img-on>.lab-in{display:none}" +
      ".lab-panel.lab-img-on>.lab-hd .lab-ht{display:block}" +
      ".lab-ip{display:flex;flex-direction:column;flex:1;min-height:0}" +
      ".lab-ip[hidden]{display:none}" +
      ".lab-ilog{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:12px;display:flex;flex-direction:column;gap:14px;-webkit-overflow-scrolling:touch}" +
      ".lab-ic{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--line);border-radius:16px;background:var(--chip);min-width:0}" +
      ".lab-ic.err{border-color:var(--bad);background:var(--bad-bg)}" +
      ".lab-ic .lab-tag{margin:0;direction:rtl;unicode-bidi:normal;text-align:start}" +
      ".lab-it{font-size:.9rem;line-height:1.8;overflow-wrap:anywhere;white-space:pre-wrap;max-height:7.2em;overflow:auto}" +
      ".lab-iw{display:flex;align-items:center;gap:10px;font-size:.88rem;color:var(--muted);padding:6px 2px;flex-wrap:wrap}" +
      ".lab-igrid2{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}" +
      ".lab-igrid2.one{grid-template-columns:minmax(0,1fr)}" +
      ".lab-fig{margin:0;display:flex;flex-direction:column;gap:6px;min-width:0}" +
      ".lab-fig img{display:block;width:100%;height:auto;max-height:62vh;object-fit:contain;border-radius:12px;border:1px solid var(--line);background:repeating-conic-gradient(#9aa6a033 0 25%,transparent 0 50%) 50%/16px 16px}" +
      ".lab-fig .btn{align-self:flex-start}" +
      ".lab-iact{display:flex;gap:6px;flex-wrap:wrap;align-items:center}" +
      ".lab-ierr{color:var(--bad);font-size:.9rem;line-height:1.8}" +
      ".lab-idet{direction:ltr;text-align:left;font-size:.74rem;color:var(--muted);overflow-wrap:anywhere}" +
      ".lab-igrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px 8px;padding:2px 12px 8px;flex:none}" +
      ".lab-igrid[hidden]{display:none}" +
      ".lab-sum{display:flex;align-items:center;gap:8px;width:100%;margin:0;padding:8px 12px;border:0;border-top:1px solid var(--line);background:transparent;color:var(--muted);font:inherit;font-size:.8rem;cursor:pointer;text-align:start;flex:none}" +
      ".lab-sum span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:rtl;text-align:start}" +
      ".lab-sum svg{width:15px;height:15px;flex:none;transition:transform .2s}" +
      ".lab-sum[aria-expanded=true] svg{transform:rotate(180deg)}" +
      ".lab-fl{display:flex;flex-direction:column;gap:2px;min-width:0;font-size:.72rem;color:var(--muted)}" +
      ".lab-fl[hidden]{display:none}" +
      ".lab-fl span{line-height:1.3}" +
      ".lab-fl select{width:100%;min-width:0;height:34px;min-height:0;padding:0 8px;margin:0;border-radius:10px;border:1px solid var(--line-2);background:var(--surface-solid);color:var(--text);font:inherit;font-size:.82rem;line-height:1.2}" +
      ".lab-fl select:disabled{opacity:.5}" +
      "@media (min-width:640px){.lab-panel.lab-img-on{width:min(780px,calc(100vw - 36px));height:min(780px,calc(100dvh - 36px))}.lab-igrid{grid-template-columns:repeat(4,minmax(0,1fr))}}" +
      "@media (max-width:639px){.lab-igrid{grid-template-columns:repeat(2,minmax(0,1fr))}}" +
      "@media (hover:none){.lab-fl select{font-size:16px}}";
    document.head.appendChild(st);
  }
  function labB64Blob(b64, mime) {
    const bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (let i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: mime });
  }
  function labImgMount(p) {
    labImgCss();
    const $ = (id) => p.querySelector("#" + id);
    const mk = (tag, cls, text) => { const d = document.createElement(tag); if (cls) d.className = cls; if (text) d.textContent = text; return d; };
    const coarse = () => { try { return window.matchMedia("(pointer: coarse)").matches; } catch (e) { return false; } };
    const IM = { busy: 0, ctls: [], urls: [], cards: 0 };
    LAB.imgStop = () => {
      IM.ctls.forEach((c) => { try { c.abort(); } catch (e) { /* ignore */ } });
      IM.urls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } });
      IM.ctls = []; IM.urls = [];
    };

    /* ----- نوار تب‌ها ----- */
    const hd = p.querySelector(".lab-hd");
    hd.insertBefore(mk("span", "lab-ht", "ساخت تصویر"), hd.firstChild);
    const tabs = mk("div", "lab-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.innerHTML = '<button type="button" class="lab-tab" role="tab" id="labTabC" aria-selected="true">گفت‌وگو</button>' +
      '<button type="button" class="lab-tab" role="tab" id="labTabI" aria-selected="false">تصویر</button>' +
      '<button type="button" class="lab-tab lab-clr" id="labIClr" hidden>پاک‌کردن</button>';
    hd.parentNode.insertBefore(tabs, hd.nextSibling);

    /* ----- بخش تصویر ----- */
    const pane = mk("div", "lab-ip"); pane.id = "labIP"; pane.hidden = true;
    const opt = (list) => list.map((o) => '<option value="' + o[0] + '">' + o[1] + "</option>").join("");
    pane.innerHTML =
      '<div class="lab-ilog" id="labILog" role="log" aria-live="off"><p class="lab-empty">یک مدل و اندازه انتخاب کن، متن تصویر را بنویس و بفرست.<br>برای نتیجه‌ی بهتر، توصیف دقیق (و ترجیحاً انگلیسی) بنویس.<br>کیفیت‌های «خیلی زیاد» و «حداکثر» گران‌ترند و کندتر ساخته می‌شوند.</p></div>' +
      '<form class="lab-ifm" id="labIF" autocomplete="off">' +
      '<button type="button" class="lab-sum" id="liSum" aria-expanded="true" aria-controls="liGrid"><span id="liSumT"></span>' + LAB_IC.chev + "</button>" +
      '<div class="lab-igrid" id="liGrid">' +
      '<label class="lab-fl"><span>مدل</span><select id="liModel">' + opt(LI_MODELS.map((m) => [m[0], m[1]])) + "</select></label>" +
      '<label class="lab-fl"><span>اندازه</span><select id="liSize">' + opt(LI_SIZES) + "</select></label>" +
      '<label class="lab-fl"><span>کیفیت</span><select id="liQ">' + opt(LI_QUALITY) + "</select></label>" +
      '<label class="lab-fl"><span>قالب</span><select id="liFmt"></select></label>' +
      '<label class="lab-fl"><span>تعداد</span><select id="liN"><option value="1">۱</option><option value="2">۲</option><option value="3">۳</option><option value="4">۴</option></select></label>' +
      '<label class="lab-fl"><span>پس‌زمینه</span><select id="liBg"><option value="auto">خودکار</option><option value="transparent">شفاف</option><option value="opaque">غیرشفاف</option></select></label>' +
      '<label class="lab-fl" id="liCxW"><span>پیچیدگی</span><select id="liCx">' + opt(LI_CX) + "</select></label>" +
      "</div>" +
      '<div class="lab-in"><textarea id="liTa" rows="2" maxlength="4000" placeholder="توصیف تصویر…" aria-label="توصیف تصویر"></textarea>' +
      '<button type="submit" class="lab-send" id="liGo" aria-label="ساخت تصویر" disabled>' + LAB_IC.send + "</button></div></form>";
    p.appendChild(pane);
    const log = $("labILog"), ta = $("liTa"), go = $("liGo");
    const sel = { model: $("liModel"), size: $("liSize"), q: $("liQ"), fmt: $("liFmt"), n: $("liN"), bg: $("liBg"), cx: $("liCx") };
    const ver = () => { const m = LI_MODELS.filter((x) => x[0] === sel.model.value)[0]; return m ? m[2] : 25; };
    const label = (list, v) => { const o = list.filter((x) => x[0] === v)[0]; return o ? o[1] : v; };

    function deps() {
      const v = ver(), cur = sel.fmt.value;
      const fm = v >= 26 ? LI_FORMATS : LI_FORMATS.slice(0, 3);
      sel.fmt.innerHTML = opt(fm);
      sel.fmt.value = fm.some((x) => x[0] === cur) ? cur : "png";
      $("liCxW").hidden = v < 26;
      const f = sel.fmt.value;
      const canT = f === "png" || f === "webp";
      sel.bg.querySelector('option[value="transparent"]').disabled = !canT;
      if (!canT && sel.bg.value === "transparent") sel.bg.value = "auto";
      sel.bg.disabled = f === "svg" || f === "gif";
      if (sel.bg.disabled) sel.bg.value = "auto";
      if (f === "svg") { sel.n.value = "1"; sel.n.disabled = true; } else sel.n.disabled = false;
    }
    const grid = $("liGrid"), sumB = $("liSum");
    function summary() {
      const m = label(LI_MODELS.map((x) => [x[0], x[1]]), sel.model.value);
      $("liSumT").textContent = m + " · " + label(LI_SIZES, sel.size.value) + " · " + label(LI_QUALITY, sel.q.value) + " · " + sel.fmt.value.toUpperCase() + (Number(sel.n.value) > 1 ? " · ×" + sel.n.value : "");
    }
    function setGrid(open, keep) {
      grid.hidden = !open; sumB.setAttribute("aria-expanded", String(open));
      if (!keep) labStore("lab:imgset", open ? "1" : "0");
    }
    sumB.addEventListener("click", () => setGrid(grid.hidden));
    {
      const sv = labStore("lab:imgset");
      setGrid(sv === "1" ? true : sv === "0" ? false : window.innerWidth >= 640, true);
    }
    function saveSel() { labStore("lab:img", JSON.stringify({ model: sel.model.value, size: sel.size.value, q: sel.q.value, fmt: sel.fmt.value, n: sel.n.value, bg: sel.bg.value, cx: sel.cx.value })); }
    try {
      const saved = JSON.parse(labStore("lab:img") || "null") || {};
      const set = (el, v) => { if (v !== undefined && Array.prototype.some.call(el.options, (o) => o.value === String(v))) el.value = String(v); };
      set(sel.model, saved.model); set(sel.size, saved.size); set(sel.q, saved.q || "medium"); deps(); set(sel.fmt, saved.fmt); deps(); set(sel.n, saved.n); set(sel.bg, saved.bg); set(sel.cx, saved.cx);
    } catch (e) { sel.q.value = "medium"; deps(); }
    if (!sel.q.value) sel.q.value = "medium";
    summary();
    Object.keys(sel).forEach((k) => sel[k].addEventListener("change", () => { deps(); saveSel(); summary(); }));

    const syncGo = () => { go.disabled = !ta.value.trim() || IM.busy >= 2; };
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 132) + "px"; };
    ta.addEventListener("input", () => { grow(); syncGo(); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !coarse()) { e.preventDefault(); submit(); }
    });
    $("labIF").addEventListener("submit", (e) => { e.preventDefault(); submit(); });

    /* ----- تعویض تب ----- */
    function setMode(m) {
      const img = m === "img";
      p.classList.toggle("lab-img-on", img);
      pane.hidden = !img;
      $("labTabC").setAttribute("aria-selected", String(!img));
      $("labTabI").setAttribute("aria-selected", String(img));
      $("labIClr").hidden = !img || !IM.cards;
      labStore("lab:mode", img ? "img" : "chat");
      if (img && !coarse()) setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 30);
      if (img) log.scrollTop = log.scrollHeight;
    }
    $("labTabC").addEventListener("click", () => setMode("chat"));
    $("labTabI").addEventListener("click", () => setMode("img"));
    $("labIClr").addEventListener("click", () => {
      Array.prototype.slice.call(log.querySelectorAll(".lab-ic:not(.run)")).forEach((c) => removeCard(c));
    });

    function removeCard(c) {
      (c.__urls || []).forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } IM.urls = IM.urls.filter((x) => x !== u); });
      c.remove(); IM.cards = log.querySelectorAll(".lab-ic").length;
      if (!IM.cards) { log.innerHTML = '<p class="lab-empty">هنوز تصویری نساخته‌ای.</p>'; $("labIClr").hidden = true; }
    }
    function addBtn(row, text, fn, cls) { const b = mk("button", "btn small" + (cls ? " " + cls : ""), text); b.type = "button"; b.addEventListener("click", fn); row.appendChild(b); return b; }

    /* ----- ساخت تصویر ----- */
    function submit(again) {
      const s = auth.get();
      if (!s) { labUnmount(); return; }
      const prm = again || {
        model: sel.model.value, size: sel.size.value, quality: sel.q.value, format: sel.fmt.value, n: Number(sel.n.value) || 1,
        background: sel.bg.value, complexity: ver() >= 26 ? sel.cx.value : "", prompt: ta.value.trim(),
      };
      if (!prm.prompt || IM.busy >= 2) return;
      if (!again) { ta.value = ""; grow(); }
      const empty = log.querySelector(".lab-empty"); if (empty) empty.remove();
      const card = mk("div", "lab-ic run");
      const tag = mk("div", "lab-tag", label(LI_MODELS.map((m) => [m[0], m[1]]), prm.model) + " · " + label(LI_SIZES, prm.size) + " · " + label(LI_QUALITY, prm.quality) + " · " + prm.format.toUpperCase() + (prm.n > 1 ? " · ×" + faNum(prm.n) : ""));
      const pt = mk("div", "lab-it", prm.prompt);
      const body = mk("div", "lab-ibody");
      card.appendChild(tag); card.appendChild(pt); card.appendChild(body);
      log.appendChild(card);
      IM.cards = log.querySelectorAll(".lab-ic").length; $("labIClr").hidden = false;
      while (log.querySelectorAll(".lab-ic:not(.run)").length > 24) removeCard(log.querySelector(".lab-ic:not(.run)"));
      log.scrollTop = log.scrollHeight;
      IM.busy++; syncGo();
      const dots = mk("span", "tt-dots"); dots.setAttribute("role", "status"); dots.setAttribute("aria-label", "در حال ساخت"); dots.innerHTML = "<i></i><i></i><i></i>";
      const w = mk("div", "lab-iw"); const wt = mk("span", "", "در حال ساخت… ۰ ثانیه");
      w.appendChild(dots); w.appendChild(wt);
      const ctl = window.AbortController ? new AbortController() : null;
      let cancelled = false;
      addBtn(w, "لغو", () => { cancelled = true; try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ } });
      body.appendChild(w);
      const t0 = performance.now();
      const tick = setInterval(() => { wt.textContent = "در حال ساخت… " + faNum(Math.round((performance.now() - t0) / 1000)) + " ثانیه"; }, 1000);
      if (ctl) IM.ctls.push(ctl);
      const hard = setTimeout(() => { try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ } }, 310000);
      (async () => {
        let res = null, err = "", detail = "", out = null, stall = false;
        try {
          res = await fetch(cfg.SUPABASE_URL + "/functions/v1/labimg", {
            method: "POST", signal: ctl ? ctl.signal : undefined,
            headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
            body: JSON.stringify({ action: "image", token: s.token, model: prm.model, prompt: prm.prompt, size: prm.size, quality: prm.quality, format: prm.format, n: prm.n, background: prm.background, complexity: prm.complexity }),
          });
        } catch (e) { err = cancelled ? "" : "اتصال به سرور برقرار نشد."; }
        if (res && res.ok && /text\/event-stream/i.test(res.headers.get("content-type") || "") && res.body && res.body.getReader) {
          const rd = res.body.getReader(), dec = new TextDecoder();
          let buf = "";
          const line = (ln) => {
            ln = ln.replace(/\r$/, "");
            if (ln.indexOf("data:") !== 0) return;
            let j; try { j = JSON.parse(ln.slice(5)); } catch (e) { return; }
            if (j.img && j.img.length) out = j; else if (j.error) { err = String(j.error); detail = String(j.detail || ""); }
          };
          const read = () => new Promise((resolve, reject) => {
            const tm = setTimeout(() => { stall = true; try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ } reject(new Error("stall")); }, 60000);
            rd.read().then((v) => { clearTimeout(tm); resolve(v); }, (e) => { clearTimeout(tm); reject(e); });
          });
          try {
            for (;;) {
              const r = await read();
              if (r.done) break;
              buf += dec.decode(r.value, { stream: true });
              let i;
              while ((i = buf.indexOf("\n")) >= 0) { const ln = buf.slice(0, i); buf = buf.slice(i + 1); line(ln); }
            }
            if (buf) line(buf);
          } catch (e) { if (!out && !err && !cancelled) err = stall ? "پاسخ دیر رسید و قطع شد." : "اتصال در میانه‌ی کار قطع شد."; }
        } else if (res) {
          let d = null; try { d = await res.json(); } catch (e) { /* ignore */ }
          err = (d && d.error) || "ساخت تصویر ممکن نشد.";
        }
        clearInterval(tick); clearTimeout(hard);
        IM.ctls = IM.ctls.filter((c) => c !== ctl);
        if (!p.isConnected) return;   /* در همین حین خارج شده‌اید */
        IM.busy = Math.max(0, IM.busy - 1); syncGo();
        card.classList.remove("run");
        body.textContent = "";
        const near = log.scrollHeight - log.scrollTop - log.clientHeight < 140;
        if (out) {
          const mime = out.mime || "image/png", ext = LI_EXT[mime] || "png";
          const one = out.img.length === 1;
          const grid = mk("div", "lab-igrid2" + (one ? " one" : ""));
          card.__urls = [];
          const stamp = new Date(); const pad = (x) => (x < 10 ? "0" : "") + x;
          const ts = stamp.getFullYear() + pad(stamp.getMonth() + 1) + pad(stamp.getDate()) + "-" + pad(stamp.getHours()) + pad(stamp.getMinutes()) + pad(stamp.getSeconds());
          const metaDims = [];
          out.img.forEach((b64, i) => {
            let url = "";
            try { url = URL.createObjectURL(labB64Blob(b64, mime)); } catch (e) { return; }
            card.__urls.push(url); IM.urls.push(url);
            const fig = mk("figure", "lab-fig");
            const im = document.createElement("img");
            im.alt = prm.prompt.slice(0, 120); im.src = url; im.decoding = "async";
            im.addEventListener("load", () => { if (!i && im.naturalWidth) { const m = card.querySelector(".lab-meta"); if (m) m.textContent = m.textContent.replace("{dims}", faNum(im.naturalWidth) + "×" + faNum(im.naturalHeight)); } });
            if (ext === "svg") fig.appendChild(im);   /* SVG را باز نمی‌کنیم تا اسکریپت احتمالی با دامنه‌ی سایت اجرا نشود */
            else { const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; a.appendChild(im); fig.appendChild(a); }
            const dl = document.createElement("a"); dl.className = "btn small"; dl.href = url; dl.download = "pazmoonak-" + prm.model + "-" + ts + (i ? "-" + (i + 1) : "") + "." + ext; dl.textContent = "دانلود";
            fig.appendChild(dl);
            grid.appendChild(fig);
          });
          if (!grid.children.length) { err = "نمایش تصویر ممکن نشد."; out = null; }
          else {
            body.appendChild(grid);
            const parts = [out.img.length > 1 ? faNum(out.img.length) + " تصویر" : "{dims}", faNum(((out.ms || 0) / 1000).toFixed(1)).replace(".", "٫") + " ثانیه"];
            if (out.usage && out.usage.out) parts.push(faNum(out.usage.out) + " توکن خروجی");
            const meta = mk("div", "lab-meta", parts.join(" · "));
            body.appendChild(meta);
            const row = mk("div", "lab-iact");
            addBtn(row, "کپی متن", () => labCopy(prm.prompt, () => { if (window.__pzToast) window.__pzToast("کپی شد"); }));
            addBtn(row, "استفاده‌ی دوباره از متن", () => { ta.value = prm.prompt; grow(); syncGo(); try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } });
            addBtn(row, "ساخت دوباره", () => submit(prm));
            addBtn(row, "حذف", () => removeCard(card));
            body.appendChild(row);
          }
        }
        if (!out) {
          card.classList.add("err");
          if (cancelled) { body.appendChild(mk("div", "lab-ierr", "لغو شد.")); }
          else { body.appendChild(mk("div", "lab-ierr", err || "پاسخی نرسید.")); if (detail) body.appendChild(mk("div", "lab-idet", detail)); }
          const row = mk("div", "lab-iact");
          addBtn(row, "تلاش دوباره", () => { removeCard(card); submit(prm); });
          addBtn(row, "حذف", () => removeCard(card));
          body.appendChild(row);
        }
        if (near) log.scrollTop = log.scrollHeight;
      })();
    }
    syncGo();
    if (labStore("lab:mode") === "img") setMode("img");
  }

  function labMount() {
    const fab = document.createElement("button");
    fab.type = "button"; fab.className = "lab-fab"; fab.id = "labFab";
    fab.setAttribute("aria-label", "چت با مدل‌های هوش مصنوعی"); fab.setAttribute("aria-haspopup", "dialog"); fab.setAttribute("aria-expanded", "false");
    fab.innerHTML = LAB_IC.chat + '<i class="lab-dot" hidden></i>';
    const p = document.createElement("section");
    p.className = "lab-panel"; p.id = "labPanel"; p.hidden = true;
    p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "چت با مدل‌های هوش مصنوعی");
    p.innerHTML =
      '<header class="lab-hd"><button type="button" class="lab-model" id="labModel" aria-haspopup="listbox" aria-expanded="false"><span class="lab-mname" id="labMName">در حال بارگذاری…</span><span class="lab-mtag" id="labMTag" hidden></span>' + LAB_IC.chev + "</button>" +
      '<button type="button" class="lab-ib" id="labNew" aria-label="گفت‌وگوی تازه" title="گفت‌وگوی تازه">' + LAB_IC.plus + "</button>" +
      '<button type="button" class="lab-ib" id="labClose" aria-label="بستن" title="بستن">' + LAB_IC.x + "</button></header>" +
      '<div class="lab-log" id="labLog" role="log" aria-live="off"><p class="lab-empty">یک مدل انتخاب کنید و شروع به نوشتن کنید.<br>می‌توانید وسط گفت‌وگو مدل را عوض کنید و جواب‌ها را مقایسه کنید.</p></div>' +
      '<form class="lab-in" id="labForm" autocomplete="off"><textarea id="labTa" rows="1" maxlength="12000" placeholder="پیام…" aria-label="پیام"></textarea>' +
      '<button type="submit" class="lab-send" id="labSend" aria-label="ارسال" disabled>' + LAB_IC.send + "</button></form>" +
      '<div class="lab-pick" id="labPick" hidden><div class="lab-ph"><input type="search" id="labQ" placeholder="جست‌وجوی مدل…" aria-label="جست‌وجوی مدل" autocomplete="off"><button type="button" class="lab-ib" id="labPX" aria-label="بستن فهرست">' + LAB_IC.x + '</button></div><div class="lab-pl" id="labPL" role="listbox" aria-label="مدل‌ها"></div></div>';
    document.body.appendChild(fab);
    document.body.appendChild(p);
    LAB.fab = fab; LAB.panel = p;

    const $ = (id) => p.querySelector("#" + id);
    const log = $("labLog"), ta = $("labTa"), sendBtn = $("labSend"), pick = $("labPick"), pl = $("labPL"), qIn = $("labQ"), mBtn = $("labModel");
    const coarse = () => { try { return window.matchMedia("(pointer: coarse)").matches; } catch (e) { return false; } };
    const near = () => log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    const toEnd = () => { log.scrollTop = log.scrollHeight; };

    /* ----- باز و بسته ----- */
    function setOpen(v) {
      LAB.open = v;
      p.hidden = !v; fab.hidden = v;
      fab.setAttribute("aria-expanded", String(v));
      labVV(v);
      if (v) {
        if (!LAB.models && !LAB.loading) loadModels(false);
        if (!coarse()) setTimeout(() => { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 30);
        toEnd();
      } else {
        closePick();
        try { fab.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }
    fab.addEventListener("click", () => setOpen(true));
    $("labClose").addEventListener("click", () => setOpen(false));
    p.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (!pick.hidden) closePick(); else setOpen(false);
    });

    /* ----- فهرست مدل‌ها ----- */
    function renderModelBtn() {
      const m = LAB.sel;
      $("labMName").textContent = m ? m.name : (LAB.loading ? "در حال بارگذاری…" : "انتخاب مدل");
      const tg = $("labMTag"), t = m ? labSrcTag(m) : "";
      tg.hidden = !t; tg.textContent = t;
      sync();
    }
    async function loadModels(refresh) {
      const s = auth.get();
      if (!s) return;
      LAB.loading = true; renderModelBtn();
      let err = "";
      try {
        const r = await fetch(cfg.SUPABASE_URL + "/functions/v1/lab", {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
          body: JSON.stringify({ action: "models", token: s.token, refresh: !!refresh }),
        });
        const d = await r.json().catch(() => null);
        if (!LAB.panel) return;
        if (r.ok && d && Array.isArray(d.models) && d.models.length) {
          LAB.models = d.models;
          const saved = labStore("lab:model");
          LAB.sel = (LAB.sel && d.models.find((m) => m.src === LAB.sel.src && m.id === LAB.sel.id)) || d.models.find((m) => m.src + ":" + m.id === saved) || d.models[0];
        } else err = (d && d.error) || "فهرست مدل‌ها نیامد.";
      } catch (e) { err = "اتصال برقرار نشد."; }
      if (!LAB.panel) return;
      LAB.loading = false;
      renderModelBtn();
      if (err && !LAB.models) { log.querySelector(".lab-empty") && (log.querySelector(".lab-empty").textContent = err + " دوباره روی نام مدل بزنید."); }
      if (!pick.hidden) renderPick();
    }
    function renderPick() {
      const q = qIn.value.trim().toLowerCase();
      pl.textContent = "";
      if (!LAB.models) {
        const d = document.createElement("div"); d.className = "lab-pm";
        d.textContent = LAB.loading ? "در حال بارگذاری…" : "فهرست نیامد.";
        if (!LAB.loading) { const b = document.createElement("button"); b.type = "button"; b.className = "btn small"; b.textContent = "تلاش دوباره"; b.addEventListener("click", () => loadModels(true)); d.appendChild(b); }
        pl.appendChild(d); return;
      }
      const list = LAB.models.filter((m) => !q || (m.name + " " + m.group + " " + m.id).toLowerCase().indexOf(q) >= 0);
      if (!list.length) { const d = document.createElement("div"); d.className = "lab-pm"; d.textContent = "مدلی پیدا نشد."; pl.appendChild(d); return; }
      let last = "";
      list.forEach((m) => {
        const g = m.group + (m.src === "ds" ? " · مستقیم" : m.group === "DeepSeek" ? " · سرویس دوم" : "");
        if (g !== last) { last = g; const h = document.createElement("div"); h.className = "lab-pg"; h.textContent = g; pl.appendChild(h); }
        const b = document.createElement("button");
        const on = LAB.sel && LAB.sel.src === m.src && LAB.sel.id === m.id;
        b.type = "button"; b.className = "lab-po"; b.setAttribute("role", "option"); b.setAttribute("aria-selected", String(!!on));
        b.textContent = m.name;
        b.addEventListener("click", () => { LAB.sel = m; labStore("lab:model", m.src + ":" + m.id); renderModelBtn(); closePick(); if (!coarse()) ta.focus({ preventScroll: true }); });
        pl.appendChild(b);
      });
    }
    function openPick() {
      if (!LAB.models && !LAB.loading) loadModels(true);
      pick.hidden = false; mBtn.setAttribute("aria-expanded", "true");
      qIn.value = ""; renderPick();
      if (!coarse()) setTimeout(() => qIn.focus({ preventScroll: true }), 30);
      const sel = pl.querySelector('[aria-selected="true"]');
      if (sel) sel.scrollIntoView({ block: "center" });
    }
    function closePick() { pick.hidden = true; mBtn.setAttribute("aria-expanded", "false"); }
    mBtn.addEventListener("click", () => { if (pick.hidden) openPick(); else closePick(); });
    $("labPX").addEventListener("click", () => { closePick(); try { mBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } });
    qIn.addEventListener("input", renderPick);

    /* ----- گفت‌وگو ----- */
    function sync() {
      sendBtn.classList.toggle("stop", LAB.busy);
      sendBtn.innerHTML = LAB.busy ? LAB_IC.stop : LAB_IC.send;
      sendBtn.setAttribute("aria-label", LAB.busy ? "توقف پاسخ" : "ارسال");
      sendBtn.disabled = LAB.busy ? false : (!ta.value.trim() || !LAB.sel);
      $("labNew").disabled = false;
      const dot = fab.querySelector(".lab-dot");
      if (dot) dot.hidden = !LAB.busy;
      log.setAttribute("aria-busy", String(LAB.busy));
    }
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 132) + "px"; };
    ta.addEventListener("input", () => { grow(); sync(); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !coarse()) { e.preventDefault(); if (!LAB.busy) submit(); }
    });
    $("labForm").addEventListener("submit", (e) => { e.preventDefault(); if (LAB.busy) { LAB.stopped = true; try { if (LAB.ctl) LAB.ctl.abort(); } catch (x) { /* ignore */ } } else submit(); });
    $("labNew").addEventListener("click", () => {
      if (LAB.busy) { LAB.stopped = true; try { if (LAB.ctl) LAB.ctl.abort(); } catch (x) { /* ignore */ } }
      LAB.hist = []; LAB.failedText = "";
      log.innerHTML = '<p class="lab-empty">گفت‌وگوی تازه. هر مدلی را که می‌خواهید انتخاب کنید و بنویسید.</p>';
      sync();
    });

    const mk = (cls, html) => { const d = document.createElement("div"); d.className = cls; if (html) d.innerHTML = html; return d; };
    function userBubble(t) { const d = mk("lab-m me"); const b = mk("lab-b"); b.textContent = t; d.appendChild(b); return d; }

    async function submit(retryText) {
      if (LAB.busy || !LAB.sel) return;
      const s = auth.get();
      if (!s) { labUnmount(); return; }
      const text = retryText || ta.value.trim();
      if (!text) return;
      const model = LAB.sel;
      const empty = log.querySelector(".lab-empty"); if (empty) empty.remove();
      log.querySelectorAll(".lab-m.err").forEach((n) => n.remove());
      if (!retryText) { log.appendChild(userBubble(text)); ta.value = ""; grow(); }
      else { /* تلاش دوباره: پیام کاربر قبلاً در صفحه است */ }
      LAB.hist.push({ r: "u", c: text });
      LAB.failedText = "";
      const wrap = mk("lab-m ai streaming");
      const tag = mk("lab-tag"); tag.textContent = model.name + (labSrcTag(model) ? " · " + labSrcTag(model) : "");
      const body = mk("lab-b tt-md"); body.innerHTML = '<span class="tt-dots" role="status" aria-label="در حال نوشتن"><i></i><i></i><i></i></span>';
      const meta = mk("lab-meta");
      wrap.appendChild(tag); wrap.appendChild(body); wrap.appendChild(meta);
      log.appendChild(wrap);
      LAB.busy = true; LAB.stopped = false; sync(); toEnd();

      const t0 = performance.now();
      let txt = "", first = 0, usage = null, trunc = false, err = "", done = false, stall = false, shown = "", timer = 0, lastDraw = 0;
      const draw = (final) => {
        timer = 0;
        if (!final && shown === txt) return;
        shown = txt;
        const stick = near();
        body.innerHTML = ttMd(txt, !final);
        if (final) renderMath(body);
        lastDraw = performance.now();
        if (stick) toEnd();
      };
      const sched = () => { if (timer) return; const w = Math.max(0, 110 - (performance.now() - lastDraw)); timer = setTimeout(() => draw(false), w); };
      LAB.ctl = window.AbortController ? new AbortController() : null;
      let res = null;
      try {
        res = await fetch(cfg.SUPABASE_URL + "/functions/v1/lab", {
          method: "POST", signal: LAB.ctl ? LAB.ctl.signal : undefined,
          headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
          body: JSON.stringify({ action: "chat", token: s.token, model: model.id, src: model.src, messages: LAB.hist.slice(-24).map((m) => ({ role: m.r === "u" ? "user" : "assistant", content: m.c })) }),
        });
      } catch (e) { err = LAB.stopped ? "" : "اتصال به سرور برقرار نشد."; }

      if (res && res.ok && /text\/event-stream/i.test(res.headers.get("content-type") || "") && res.body && res.body.getReader) {
        const rd = res.body.getReader(), dec = new TextDecoder();
        let buf = "";
        const line = (ln) => {
          ln = ln.replace(/\r$/, "");
          if (ln.indexOf("data:") !== 0) return;
          let j; try { j = JSON.parse(ln.slice(5)); } catch (e) { return; }
          if (typeof j.d === "string") { if (!first) first = performance.now() - t0; txt += j.d; sched(); }
          else if (j.done) { done = true; trunc = !!j.truncated; if (j.usage) usage = j.usage; }
          else if (j.error) err = String(j.error);
        };
        const read = () => new Promise((resolve, reject) => {
          const tm = setTimeout(() => { stall = true; try { if (LAB.ctl) LAB.ctl.abort(); } catch (e) { /* ignore */ } reject(new Error("stall")); }, 90000);
          rd.read().then((v) => { clearTimeout(tm); resolve(v); }, (e) => { clearTimeout(tm); reject(e); });
        });
        try {
          for (;;) {
            const r = await read();
            if (r.done) break;
            buf += dec.decode(r.value, { stream: true });
            let i;
            while ((i = buf.indexOf("\n")) >= 0) { const ln = buf.slice(0, i); buf = buf.slice(i + 1); line(ln); }
          }
          if (buf) line(buf);
        } catch (e) { if (!err && !done && !LAB.stopped) err = stall ? "پاسخ دیر رسید و قطع شد." : "اتصال در میانه‌ی پاسخ قطع شد."; }
      } else if (res) {
        let d = null; try { d = await res.json(); } catch (e) { /* ignore */ }
        err = (d && d.error) || "پاسخ دادن ممکن نشد.";
        if (res.status === 401 || (d && d.code === "forbidden")) { err = (d && d.error) || err; }
      }

      /* پایان */
      if (!LAB.panel) return;   /* در همین حین خارج شده‌اید */
      clearTimeout(timer); timer = 0;
      const total = performance.now() - t0;
      LAB.busy = false; LAB.ctl = null;
      wrap.classList.remove("streaming");
      if (txt) {
        draw(true);
        LAB.hist.push({ r: "a", c: txt });
        const parts = [];
        if (first) parts.push("اولین کلمه " + labFmtS(first) + " ثانیه");
        parts.push("کل " + labFmtS(total) + " ثانیه");
        if (usage && usage.out) {
          parts.push(faNum(usage.out) + " توکن");
          const gen = (total - (first || 0)) / 1000;
          if (gen > 0.3 && usage.out > 5) parts.push(faNum(Math.round(usage.out / gen)) + " توکن بر ثانیه");
        }
        const note = LAB.stopped ? "متوقف شد" : err ? err : trunc ? "پاسخ ناقص ماند" : "";
        meta.textContent = parts.join(" · ") + (note ? " · " + note : "");
        const cp = document.createElement("button");
        cp.type = "button"; cp.className = "lab-cp"; cp.setAttribute("aria-label", "کپی پاسخ"); cp.title = "کپی پاسخ"; cp.innerHTML = LAB_IC.copy;
        cp.addEventListener("click", () => labCopy(txt, () => { if (window.__pzToast) window.__pzToast("کپی شد"); }));
        meta.appendChild(cp);
        if (err && !LAB.stopped) wrap.classList.add("warn");
      } else {
        /* بدون هیچ متنی: پیام کاربر را از تاریخچه برمی‌داریم تا دوباره‌فرستادنش پیام تکراری نسازد */
        LAB.hist.pop();
        wrap.remove();
        if (!LAB.stopped) {
          LAB.failedText = text;
          const e = mk("lab-m err");
          const b = mk("lab-b");
          const sp = document.createElement("span"); sp.textContent = (model.name + ": " + (err || "پاسخی نرسید."));
          b.appendChild(sp);
          const rt = document.createElement("button"); rt.type = "button"; rt.className = "btn small"; rt.textContent = "تلاش دوباره (با مدل انتخاب‌شده)";
          rt.addEventListener("click", () => { if (!LAB.busy) submit(LAB.failedText); });
          b.appendChild(rt);
          e.appendChild(b); log.appendChild(e);
        } else {
          const u = log.querySelectorAll(".lab-m.me"); if (u.length) u[u.length - 1].remove(); if (!ta.value) { ta.value = text; grow(); }
        }
      }
      sync();
      toEnd();
    }
    renderModelBtn();
    sync();
    labImgMount(p);
  }

  /* ---------- پنل مدیریت (فقط برای ادمین؛ دسترسی سمت سرور بررسی می‌شود و این دکمه فقط یک میان‌بر است) ---------- */
  let adminTok = "", adminOk = false;
  function adminSync() {
    const b = document.getElementById("admBtn");
    if (!b) return;
    const s = auth.get();
    const root = document.documentElement;
    if (!s) { adminTok = ""; adminOk = false; b.hidden = true; root.classList.remove("has-adm"); labSync(false); return; }
    if (adminTok === s.token) { b.hidden = !adminOk; root.classList.toggle("has-adm", adminOk); labSync(adminOk); return; }
    const t = s.token;
    adminTok = t; adminOk = false; b.hidden = true; root.classList.remove("has-adm");
    rpc("admin_check", { p_token: t }).then((r) => {
      const cur = auth.get();
      if (!cur || cur.token !== t) return;
      adminOk = r === true;
      b.hidden = !adminOk;
      document.documentElement.classList.toggle("has-adm", adminOk);
      labSync(adminOk);
      if (adminOk) pubLoad().then(() => { if (pubHook) pubHook(); });
    }).catch(() => { if (adminTok === t) adminTok = ""; });
  }

  function viewAdmin(token) {
    setTitle("پنل مدیریت");
    if (!auth.get()) { go("/signup", true); return null; }
    const ok = () => token === routeToken;
    const PER = 25;
    let page = 0, q = "", seq = 0, timer = 0, total = 0, loaded = false;
    const REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
    const fmtD = (v) => {
      const t = new Date(v);
      if (isNaN(t)) return ["—", ""];
      try {
        return [faD(t, "fa-IR", { timeZone: "Asia/Tehran", year: "numeric", month: "long", day: "numeric" }), faD(t, "fa-IR", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit" })];
      } catch (e) {
        return [faD(t, "fa-IR"), faD(t, "fa-IR", { hour: "2-digit", minute: "2-digit" })];
      }
    };
    app.innerHTML =
      '<a class="back" href="/">' + ICONS.back + " بازگشت به صفحه‌ی اصلی</a>" +
      '<div class="page-head"><h1>پنل مدیریت</h1><button class="btn small ghost" id="admRef" type="button">' + REFRESH + " بروزرسانی</button></div>" +
      '<p class="muted">فهرست کاربرانی که در پازمونک ثبت‌نام کرده‌اند؛ تازه‌ترین‌ها بالاتر.</p>' +
      '<a class="card adm-card spa-link" href="/admin/support"><span class="spa-ic" aria-hidden="true">' + MENU_IC.chat + '</span><b>پیام‌های پشتیبانی</b><i class="spa-b" id="admSupB" hidden></i></a>' +
      '<div class="adm-st" id="admSt" aria-live="polite"></div>' +
      '<div class="adm-st" id="admQz" aria-live="polite" style="grid-template-columns:repeat(3,minmax(0,1fr))" hidden></div>' +
      '<div class="card adm-card"><div class="adm-search"><input type="text" id="admQ" inputmode="search" autocomplete="off" spellcheck="false" maxlength="80" placeholder="جستجو بر اساس نام، شماره یا ایمیل" aria-label="جستجو"></div>' +
      '<div id="admErr" class="err" role="alert" hidden></div>' +
      '<div id="admList" aria-live="polite"><p class="muted">در حال بارگذاری…</p></div>' +
      '<div class="adm-pager" id="admPager" hidden></div></div>' +
      '<div class="card adm-card" id="acrCard"><div class="acr-h"><h2>سازندگان آزمون</h2></div>' +
      '<p class="muted">فقط کاربرانی که دست‌کم یک آزمون ساخته‌اند؛ تازه‌ترین سازنده بالاتر. روی نام بزنید تا آزمون‌هایش را ببینید.</p>' +
      '<div class="adm-st" id="acrSt" hidden></div>' +
      '<div class="adm-search"><input type="text" id="acrQ" inputmode="search" autocomplete="off" spellcheck="false" maxlength="80" placeholder="جستجو در سازندگان" aria-label="جستجو در سازندگان آزمون"></div>' +
      '<div id="acrList" aria-live="polite"><p class="muted">در حال بارگذاری…</p></div>' +
      '<div class="adm-pager" id="acrPager" hidden></div></div>' +
      '<div class="card adm-card" id="agrCard" hidden><div class="acr-h"><h2>گروه‌ها</h2></div>' +
      '<p class="muted">همه‌ی گروه‌هایی که ساخته شده‌اند؛ تازه‌ترین بالاتر. روی نام گروه بزنید تا اعضا و آزمون‌هایش را ببینید.</p>' +
      '<div class="adm-st" id="agrSt" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:14px"></div>' +
      '<div class="adm-search"><input type="text" id="agrQ" inputmode="search" autocomplete="off" spellcheck="false" maxlength="80" placeholder="جستجوی نام گروه یا سازنده" aria-label="جستجو در گروه‌ها"></div>' +
      '<div id="agrList" aria-live="polite"></div>' +
      '<div class="adm-pager" id="agrPager" hidden></div></div>' +
      '<div class="card adm-card" id="apCard"><h2 class="apay-h">پرداخت‌ها</h2><div class="adm-st apay-st" id="apSt"></div><div id="apList" aria-live="polite"><p class="muted">در حال بارگذاری…</p></div></div>';
    const $ = (id) => document.getElementById(id);
    const en = (v) => String(v).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d));

    const drawStats = (st) => {
      const it = [["کل کاربران", st.total], ["امروز", st.today], ["۷ روز اخیر", st.week], ["با شماره‌ی موبایل", st.phone], ["با ایمیل", st.email]];
      $("admSt").innerHTML = it.map((x) => "<div><b>" + faNum(x[1] || 0) + "</b><span>" + x[0] + "</span></div>").join("");
    };
    /* تعداد آزمون‌های ساخته‌شده (جدا از فهرست کاربران؛ اگر تابعش روی سرور نصب نباشد، پنهان می‌ماند) */
    const loadQz = async () => {
      let r;
      try { r = await rpc("admin_quiz_stats", { p_token: tokenOf() }); } catch (e) { return; }
      if (!ok() || !r || r.ok !== true || !$("admQz")) return;
      const it = [["آزمون‌های ساخته‌شده", r.total], ["آزمون‌های امروز", r.today], ["آزمون‌های ۷ روز اخیر", r.week]];
      $("admQz").innerHTML = it.map((x) => "<div><b>" + faNum(x[1] || 0) + "</b><span>" + x[0] + "</span></div>").join("");
      $("admQz").hidden = false;
    };
    const rowHtml = (u, i) => {
      const d = fmtD(u.created_at);
      const nm = cleanName(u.name);
      return "<tr><td data-l=\"ردیف\" class=\"adm-i\">" + faNum(page * PER + i + 1) + "</td>" +
        '<td data-l="نام"><button class="adm-n adm-nb" type="button" data-id="' + esc(u.id) + '" title="آزمون‌های این کاربر"><span class="av-s" aria-hidden="true">' + esc(nm ? initialOf(nm) : "؟") + "</span><span>" + (nm ? esc(nm) : '<em class="muted">بدون نام</em>') + "</span></button></td>" +
        '<td data-l="موبایل">' + (u.phone ? "<span class=\"adm-ltr\">" + esc(showPhone(u.phone)) + "</span>" : '<span class="muted">—</span>') + "</td>" +
        '<td data-l="ایمیل">' + (u.email ? '<span class="adm-ltr adm-em" dir="ltr">' + esc(u.email) + "</span>" : '<span class="muted">—</span>') + "</td>" +
        '<td data-l="پولک"><span class="adm-tk">' + COIN + "<b>" + fmtN(u.tokens || 0) + '</b></span><button class="adm-tkb" type="button" data-id="' + esc(u.id) + '" aria-label="تغییر پولک' + (nm ? "؛ " + esc(nm) : "") + '" title="تغییر پولک">' + PENCIL + "</button></td>" +
        '<td data-l="تاریخ ثبت‌نام"><span>' + esc(d[0]) + '</span> <small class="muted">' + esc(d[1]) + "</small></td></tr>";
    };
    let rowsById = {};
    const drawList = (r) => {
      const rows = r.rows || [];
      rowsById = {};
      rows.forEach((u) => { if (u && u.id) rowsById[u.id] = u; });
      total = r.total || 0;
      const pages = Math.max(1, Math.ceil(total / PER));
      $("admList").innerHTML = rows.length
        ? '<div class="adm-tw"><table class="adm-t"><thead><tr><th>ردیف</th><th>نام</th><th>موبایل</th><th>ایمیل</th><th>پولک</th><th>تاریخ ثبت‌نام</th></tr></thead><tbody>' + rows.map(rowHtml).join("") + "</tbody></table></div>"
        : '<p class="muted adm-empty">' + (q ? "نتیجه‌ای پیدا نشد." : "هنوز کسی ثبت‌نام نکرده است.") + "</p>";
      const pg = $("admPager");
      pg.hidden = total <= PER;
      pg.innerHTML =
        '<button class="btn small ghost" type="button" id="admPrev"' + (page <= 0 ? " disabled" : "") + ">قبلی</button>" +
        "<span>صفحه‌ی " + faNum(page + 1) + " از " + faNum(pages) + (q ? " · " + faNum(total) + " نتیجه" : "") + "</span>" +
        '<button class="btn small ghost" type="button" id="admNext"' + (page >= pages - 1 ? " disabled" : "") + ">بعدی</button>";
      const go = (n) => { page = n; load(); const t = $("admQ"); if (t) t.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" }); };
      const pv = $("admPrev"), nx = $("admNext");
      if (pv) pv.addEventListener("click", () => go(page - 1));
      if (nx) nx.addEventListener("click", () => go(page + 1));
    };

    /* تغییر دستی پولک یک کاربر: افزودن، کم‌کردن یا تنظیم روی یک عدد */
    const openTok = (u) => {
      const prev = document.activeElement;
      let mode = "add";
      const cur = u.tokens || 0;
      const who = cleanName(u.name) || showPhone(u.phone || u.email || "");
      const ov = document.createElement("div");
      ov.className = "modal tk-modal";
      ov.innerHTML =
        '<div class="modal-box tk-box" role="dialog" aria-modal="true" aria-labelledby="tkmT">' +
        '<div class="modal-head"><h2 id="tkmT">پولک‌های <span id="tkmN"></span></h2></div>' +
        '<form class="modal-body" id="tkmF" novalidate>' +
        '<div class="tkm-cur">موجودی فعلی: <b>' + fmtN(cur) + "</b> پولک</div>" +
        '<div class="seg" role="group" aria-label="نوع تغییر"><button type="button" data-m="add" aria-pressed="true">افزودن</button><button type="button" data-m="sub" aria-pressed="false">کم کردن</button><button type="button" data-m="set" aria-pressed="false">تنظیم روی عدد</button></div>' +
        '<label for="tkmA">مقدار</label><input id="tkmA" type="text" inputmode="numeric" autocomplete="off" maxlength="7">' +
        '<div class="tkm-new" id="tkmNew" aria-live="polite"></div>' +
        '<div class="auth-msg" id="tkmMsg" role="alert"></div>' +
        '<div class="actions"><button class="btn ghost" type="button" id="tkmNo">انصراف</button><button class="btn" type="submit" id="tkmYes">ثبت</button></div></form></div>';
      document.body.appendChild(ov);
      ov.querySelector("#tkmN").textContent = who;
      const prevOv = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const A = ov.querySelector("#tkmA"), nw = ov.querySelector("#tkmNew"), mg = ov.querySelector("#tkmMsg"), yes = ov.querySelector("#tkmYes");
      const val = () => { const t = en(A.value).replace(/\D/g, ""); return t ? Math.min(parseInt(t.slice(0, 7), 10), 1000000) : null; };
      const paint = () => {
        const v = val();
        if (v == null) { nw.textContent = ""; return; }
        const nx = mode === "add" ? cur + v : mode === "sub" ? Math.max(cur - v, 0) : v;
        nw.innerHTML = "موجودی جدید: <b>" + fmtN(nx) + "</b> پولک";
      };
      let done = false;
      const close = () => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("pz:nav", close);
        document.body.style.overflow = prevOv;
        ov.remove();
        if (prev && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      };
      const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("pz:nav", close);
      ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
      ov.querySelector("#tkmNo").addEventListener("click", close);
      ov.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => {
        mode = b.dataset.m;
        ov.querySelectorAll(".seg button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        mg.textContent = ""; paint(); A.focus();
      }));
      A.addEventListener("input", () => { A.classList.remove("bad"); mg.textContent = ""; paint(); });
      ov.querySelector("#tkmF").addEventListener("submit", async (e) => {
        e.preventDefault();
        const v = val();
        if (v == null) { A.classList.add("bad"); mg.className = "auth-msg m-err"; mg.textContent = "مقدار را وارد کنید."; A.focus(); return; }
        yes.disabled = true; yes.classList.add("loading"); mg.textContent = "";
        let r = null, err = "";
        try { r = await rpc("admin_tokens", { p_token: tokenOf(), p_id: u.id, p_mode: mode, p_amount: v }); } catch (e2) { err = e2.message || "ذخیره نشد."; }
        if (done) return;
        yes.disabled = false; yes.classList.remove("loading");
        if (!r || r.ok !== true) { mg.className = "auth-msg m-err"; mg.textContent = err || "ذخیره نشد. دوباره تلاش کنید."; return; }
        close();
        if (window.__pzToast) window.__pzToast("موجودی شد " + faNum(r.tokens) + " پولک");
        tkSync(true);
        if (ok()) load();
      });
      setTimeout(() => { if (!done) { try { A.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }, 60);
    };
    const SRC_NAME = { ai: "هوش مصنوعی · موضوع", file: "هوش مصنوعی · فایل", manual: "دستی" };
    const srcBadge = (k, label) => SRC_NAME[k] ? '<span class="aq-src ' + k + '">' + esc(label || SRC_NAME[k]) + "</span>" : "";
    /* آزمون‌هایی که یک کاربر ساخته (فقط خواندنی) */
    const openQuizzes = (u) => {
      const prev = document.activeElement;
      const nm = cleanName(u.name);
      const ov = document.createElement("div");
      ov.className = "modal";
      ov.innerHTML =
        '<div class="modal-box aq-box" role="dialog" aria-modal="true" aria-labelledby="aqT">' +
        '<div class="modal-head"><h2 id="aqT"></h2><small class="muted aq-sub"></small></div>' +
        '<div class="modal-body"><div id="aqList" aria-live="polite"><p class="muted">در حال بارگذاری…</p></div>' +
        '<div class="actions"><button class="btn ghost" type="button" id="aqNo">بستن</button></div></div></div>';
      document.body.appendChild(ov);
      ov.querySelector("#aqT").textContent = "آزمون‌های " + (nm || "این کاربر");
      ov.querySelector(".aq-sub").textContent = u.phone ? showPhone(u.phone) : (u.email || "");
      const prevOv = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      let done = false;
      const close = () => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("pz:nav", close);
        document.body.style.overflow = prevOv;
        ov.remove();
        if (prev && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      };
      const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("pz:nav", close);
      ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
      ov.querySelector("#aqNo").addEventListener("click", close);
      const box = ov.querySelector("#aqList");
      /* نسخه‌ی تازه، نوع ساخت هر آزمون را هم می‌دهد؛ اگر روی سرور نصب نباشد، همان فهرست قبلی نشان داده می‌شود */
      rpc("admin_user_quizzes2", { p_token: tokenOf(), p_user: u.id }).catch(() => rpc("admin_user_quizzes", { p_token: tokenOf(), p_user: u.id })).then((r) => {
        if (done) return;
        if (!r || r.ok !== true) { box.innerHTML = '<p class="muted">بارگذاری ممکن نشد.</p>'; return; }
        const items = r.items || [];
        const c = r.counts;
        const sum = c && items.length ? '<div class="aq-sum">' + srcBadge("ai", faNum(c.ai || 0) + " با هوش مصنوعی (موضوع)") + srcBadge("file", faNum(c.file || 0) + " با هوش مصنوعی (فایل)") + srcBadge("manual", faNum(c.manual || 0) + " دستی") + "</div>" : "";
        box.innerHTML = items.length ? sum + items.map((x) => {
          const d = fmtD(x.created_at);
          return '<div class="aq-row"><div class="aq-t"><b>' + esc(x.title) + "</b>" + (x.src ? srcBadge(x.src) : "") + "<small>" + faNum(x.questions || 0) + " سؤال · " + faNum(x.participants || 0) + " شرکت‌کننده" +
            (x.group_name ? " · گروه «" + esc(x.group_name) + "»" : "") + " · " + esc(d[0]) + "</small></div>" +
            '<a class="btn small ghost" href="/q/' + encodeURIComponent(x.id) + '">باز کردن</a></div>';
        }).join("") + (r.total > items.length ? '<p class="muted aq-more">' + faNum(items.length) + " آزمونِ تازه از " + faNum(r.total) + "</p>" : "")
          : '<p class="muted">این کاربر هنوز آزمونی نساخته است.</p>';
      }).catch(() => { if (!done) box.innerHTML = '<p class="muted">بارگذاری ممکن نشد.</p>'; });
      setTimeout(() => { if (!done) { const b = ov.querySelector("#aqNo"); if (b) b.focus({ preventScroll: true }); } }, 60);
    };
    $("admList").addEventListener("click", (e) => {
      const b = e.target.closest(".adm-tkb");
      if (b) { const u = rowsById[b.dataset.id]; if (u) openTok(u); return; }
      const n = e.target.closest(".adm-nb");
      if (n) { const u = rowsById[n.dataset.id]; if (u) openQuizzes(u); }
    });


    /* سازندگان آزمون: فقط کاربرانی که آزمون ساخته‌اند (اگر تابعش روی سرور نصب نباشد، این بخش پنهان می‌شود) */
    let cPage = 0, cQ = "", cSeq = 0, cTimer = 0, cById = {};
    const loadCr = async () => {
      const my = ++cSeq;
      const list = $("acrList");
      if (!list) return;
      list.classList.add("busy");
      let r;
      try { r = await rpc("admin_creators", { p_token: tokenOf(), p_q: cQ || null, p_limit: PER, p_offset: cPage * PER }); } catch (e) { r = null; }
      if (my !== cSeq || !ok() || !$("acrList")) return;
      list.classList.remove("busy");
      if (!r || r.ok !== true) { const cd = $("acrCard"); if (cd && !cQ && !cPage) cd.hidden = true; else list.innerHTML = '<p class="muted">بارگذاری ممکن نشد.</p>'; return; }
      if (!(r.rows || []).length && cPage > 0 && r.total > 0) { cPage = 0; return loadCr(); }
      const st = r.stats || {};
      const sb = $("acrSt");
      sb.innerHTML = [["سازنده‌ی آزمون", st.creators], ["آزمون", st.quizzes], ["با هوش مصنوعی (موضوع)", st.ai], ["با هوش مصنوعی (فایل)", st.file], ["دستی", st.manual]]
        .map((x) => "<div><b>" + faNum(x[1] || 0) + "</b><span>" + x[0] + "</span></div>").join("");
      sb.hidden = false;
      const rows = r.rows || [];
      cById = {};
      rows.forEach((x) => { if (x && x.id) cById[x.id] = x; });
      list.innerHTML = rows.length
        ? '<div class="adm-tw"><table class="adm-t"><thead><tr><th>ردیف</th><th>نام</th><th>موبایل</th><th>آزمون‌ها</th><th>آخرین آزمون</th></tr></thead><tbody>' + rows.map((x, i) => {
            const d = fmtD(x.last_at), nm = cleanName(x.name);
            const parts = [];
            if (x.ai) parts.push(faNum(x.ai) + " موضوع");
            if (x.file) parts.push(faNum(x.file) + " فایل");
            if (x.manual) parts.push(faNum(x.manual) + " دستی");
            return '<tr><td data-l="ردیف" class="adm-i">' + faNum(cPage * PER + i + 1) + "</td>" +
              '<td data-l="نام"><button class="adm-n adm-nb" type="button" data-id="' + esc(x.id) + '" title="آزمون‌های این کاربر"><span class="av-s" aria-hidden="true">' + esc(nm ? initialOf(nm) : "؟") + "</span><span>" + (nm ? esc(nm) : '<em class="muted">بدون نام</em>') + "</span></button></td>" +
              '<td data-l="موبایل">' + (x.phone ? '<span class="adm-ltr">' + esc(showPhone(x.phone)) + "</span>" : x.email ? '<span class="adm-ltr adm-em" dir="ltr">' + esc(x.email) + "</span>" : '<span class="muted">—</span>') + "</td>" +
              '<td data-l="آزمون‌ها" class="acr-c"><b>' + faNum(x.quizzes || 0) + "</b><small>(" + esc(parts.join("، ")) + ")</small></td>" +
              '<td data-l="آخرین آزمون"><span>' + esc(d[0]) + '</span> <small class="muted">' + esc(d[1]) + "</small></td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="muted adm-empty">' + (cQ ? "نتیجه‌ای پیدا نشد." : "هنوز کسی آزمونی نساخته است.") + "</p>";
      const total2 = r.total || 0, pages = Math.max(1, Math.ceil(total2 / PER)), pg = $("acrPager");
      pg.hidden = total2 <= PER;
      pg.innerHTML =
        '<button class="btn small ghost" type="button" id="acrPrev"' + (cPage <= 0 ? " disabled" : "") + ">قبلی</button>" +
        "<span>صفحه‌ی " + faNum(cPage + 1) + " از " + faNum(pages) + (cQ ? " · " + faNum(total2) + " نتیجه" : "") + "</span>" +
        '<button class="btn small ghost" type="button" id="acrNext"' + (cPage >= pages - 1 ? " disabled" : "") + ">بعدی</button>";
      const goC = (n) => { cPage = n; loadCr(); const t = $("acrQ"); if (t) t.scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" }); };
      const pv = $("acrPrev"), nx = $("acrNext");
      if (pv) pv.addEventListener("click", () => goC(cPage - 1));
      if (nx) nx.addEventListener("click", () => goC(cPage + 1));
    };
    $("acrList").addEventListener("click", (e) => {
      const n = e.target.closest(".adm-nb");
      if (n) { const x = cById[n.dataset.id]; if (x) openQuizzes(x); }
    });
    $("acrQ").addEventListener("input", (e) => {
      clearTimeout(cTimer);
      const v = cleanName(en(e.target.value));
      cTimer = setTimeout(() => { if (v === cQ) return; cQ = v; cPage = 0; loadCr(); }, 300);
    });

    /* گروه‌ها: فهرست همه‌ی گروه‌ها، و با زدن روی هر گروه، اعضا و آزمون‌هایش (اگر تابعش روی سرور نصب نباشد، این بخش پنهان می‌ماند) */
    let gPage = 0, gQ = "", gSeq = 0, gTimer = 0, gById = {};
    const openGroup = (g) => {
      const prev = document.activeElement;
      const ov = document.createElement("div");
      ov.className = "modal";
      ov.innerHTML =
        '<div class="modal-box aq-box" role="dialog" aria-modal="true" aria-labelledby="agT">' +
        '<div class="modal-head"><h2 id="agT"></h2></div>' +
        '<div class="modal-body"><div id="agBody" aria-live="polite"><p class="muted">در حال بارگذاری…</p></div>' +
        '<div class="actions"><button class="btn ghost" type="button" id="agNo">بستن</button></div></div></div>';
      document.body.appendChild(ov);
      ov.querySelector("#agT").textContent = "گروه «" + cleanName(g.name) + "»";
      const prevOv = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      let done = false;
      const close = () => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("pz:nav", close);
        document.body.style.overflow = prevOv;
        ov.remove();
        if (prev && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      };
      const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } };
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("pz:nav", close);
      ov.addEventListener("click", (e) => { if (e.target === ov) close(); });
      ov.querySelector("#agNo").addEventListener("click", close);
      const box = ov.querySelector("#agBody");
      const fail = (t) => { if (!done) box.innerHTML = '<p class="muted">' + t + "</p>"; };
      const RF = { owner: "مالک", manager: "مدیر" };
      rpc("admin_group", { p_token: tokenOf(), p_group: g.id }).then((r) => {
        if (done) return;
        if (!r || r.ok !== true) { fail(r && r.error === "not_found" ? "این گروه دیگر وجود ندارد." : "بارگذاری ممکن نشد."); return; }
        const ms = r.members || [], qs = r.quizzes || [];
        box.innerHTML =
          '<div class="seg ag-seg" role="group" aria-label="بخش‌های گروه"><button type="button" data-p="m" aria-pressed="true">اعضا (' + faNum(ms.length) + ')</button><button type="button" data-p="q" aria-pressed="false">آزمون‌ها (' + faNum(qs.length) + ")</button></div>" +
          '<div data-pane="m">' + ms.map((m) => {
            const nm = cleanName(m.name);
            return '<div class="aq-row"><div class="adm-n"><span class="av-s" aria-hidden="true">' + esc(nm ? initialOf(nm) : "؟") + '</span><div class="aq-t"><b>' + (nm ? esc(nm) : "بدون نام") + "</b>" + (RF[m.role] ? ' <span class="badge">' + RF[m.role] + "</span>" : "") +
              '<small><span class="adm-ltr">' + esc(m.phone ? showPhone(m.phone) : m.email || "—") + "</span></small></div></div>" +
              (m.role === "owner" ? "" : '<small class="muted ag-d">عضویت: ' + esc(fmtD(m.at)[0]) + "</small>") + "</div>";
          }).join("") + "</div>" +
          '<div data-pane="q" hidden>' + (qs.length ? qs.map((x) =>
            '<div class="aq-row"><div class="aq-t"><b>' + esc(x.title) + "</b><small>" + faNum(x.questions || 0) + " سؤال · " + faNum(x.participants || 0) + " شرکت‌کننده" +
            (cleanName(x.by) ? " · سازنده: " + esc(cleanName(x.by)) : "") + " · " + esc(fmtD(x.created_at)[0]) + "</small></div>" +
            '<a class="btn small ghost" href="/q/' + encodeURIComponent(x.id) + '">باز کردن</a></div>').join("") : '<p class="muted">هنوز آزمونی در این گروه نیست.</p>') + "</div>";
        box.querySelectorAll(".ag-seg button").forEach((b) => b.addEventListener("click", () => {
          box.querySelectorAll(".ag-seg button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
          box.querySelectorAll("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.p; });
        }));
      }).catch(() => fail("بارگذاری ممکن نشد."));
      setTimeout(() => { if (!done) { const b = ov.querySelector("#agNo"); if (b) b.focus({ preventScroll: true }); } }, 60);
    };
    const loadGr = async () => {
      const my = ++gSeq;
      const list = $("agrList");
      if (!list) return;
      list.classList.add("busy");
      let r;
      try { r = await rpc("admin_groups", { p_token: tokenOf(), p_q: gQ || null, p_limit: PER, p_offset: gPage * PER }); } catch (e) { r = null; }
      if (my !== gSeq || !ok() || !$("agrList")) return;
      list.classList.remove("busy");
      if (!r || r.ok !== true) { if (!$("agrCard").hidden) list.innerHTML = '<p class="muted">بارگذاری ممکن نشد.</p>'; return; }
      const rows = r.rows || [], tot = r.total || 0;
      if (!rows.length && gPage > 0 && tot > 0) { gPage = 0; return loadGr(); }
      const st = r.stats || {};
      $("agrSt").innerHTML = [["گروه", st.groups], ["نفر در گروه‌ها", st.people], ["آزمون گروهی", st.quizzes]]
        .map((x) => "<div><b>" + faNum(x[1] || 0) + "</b><span>" + x[0] + "</span></div>").join("");
      $("agrCard").hidden = false;
      gById = {};
      rows.forEach((x) => { gById[x.id] = x; });
      list.innerHTML = rows.length
        ? '<div class="adm-tw"><table class="adm-t"><thead><tr><th>ردیف</th><th>نام گروه</th><th>مالک</th><th>اعضا</th><th>آزمون‌ها</th><th>تاریخ ساخت</th></tr></thead><tbody>' + rows.map((x, i) => {
            const on = cleanName(x.owner);
            return '<tr><td data-l="ردیف" class="adm-i">' + faNum(gPage * PER + i + 1) + "</td>" +
              '<td data-l="نام گروه"><button class="adm-n adm-nb" type="button" data-id="' + esc(x.id) + '" title="اعضا و آزمون‌های این گروه"><span class="av-s" aria-hidden="true">' + esc(initialOf(cleanName(x.name)) || "؟") + "</span><span>" + esc(cleanName(x.name)) + "</span></button></td>" +
              '<td data-l="مالک"><div class="ag-o">' + (on ? esc(on) : "بدون نام") + '<small class="muted"><span class="adm-ltr">' + esc(x.phone ? showPhone(x.phone) : x.email || "") + "</span></small></div></td>" +
              '<td data-l="اعضا"><span><b>' + faNum(x.members || 0) + "</b> نفر</span></td>" +
              '<td data-l="آزمون‌ها"><b>' + faNum(x.quizzes || 0) + "</b></td>" +
              '<td data-l="تاریخ ساخت"><span>' + esc(fmtD(x.created_at)[0]) + "</span></td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="muted adm-empty">' + (gQ ? "نتیجه‌ای پیدا نشد." : "هنوز گروهی ساخته نشده است.") + "</p>";
      const pages = Math.max(1, Math.ceil(tot / PER)), pg = $("agrPager");
      pg.hidden = tot <= PER;
      pg.innerHTML =
        '<button class="btn small ghost" type="button" id="agrPrev"' + (gPage <= 0 ? " disabled" : "") + ">قبلی</button>" +
        "<span>صفحه‌ی " + faNum(gPage + 1) + " از " + faNum(pages) + (gQ ? " · " + faNum(tot) + " نتیجه" : "") + "</span>" +
        '<button class="btn small ghost" type="button" id="agrNext"' + (gPage >= pages - 1 ? " disabled" : "") + ">بعدی</button>";
      const goG = (n) => { gPage = n; loadGr(); $("agrQ").scrollIntoView({ block: "start", behavior: reduceMotion() ? "auto" : "smooth" }); };
      $("agrPrev").addEventListener("click", () => goG(gPage - 1));
      $("agrNext").addEventListener("click", () => goG(gPage + 1));
    };
    $("agrList").addEventListener("click", (e) => {
      const n = e.target.closest(".adm-nb");
      if (n) { const x = gById[n.dataset.id]; if (x) openGroup(x); }
    });
    $("agrQ").addEventListener("input", (e) => {
      clearTimeout(gTimer);
      const v = cleanName(en(e.target.value));
      gTimer = setTimeout(() => { if (v === gQ) return; gQ = v; gPage = 0; loadGr(); }, 300);
    });

    const loadPay = async () => {
      let r;
      try { r = await rpc("admin_payments", { p_token: tokenOf(), p_limit: 30 }); } catch (e) { if (ok() && $("apList")) $("apList").innerHTML = '<p class="muted">بارگذاری پرداخت‌ها ممکن نشد.</p>'; return; }
      if (!ok() || !r || r.ok !== true || !$("apList")) return;
      const st = r.stats || {};
      $("apSt").innerHTML = [["پرداخت موفق", faNum(st.paid || 0)], ["مجموع فروش (تومان)", fmtN(st.sum || 0)]]
        .map((x) => "<div><b>" + x[1] + "</b><span>" + x[0] + "</span></div>").join("");
      const rows = r.rows || [];
      $("apList").innerHTML = rows.length ? rows.map((p) => {
        const d = fmtD(p.created_at), nm = cleanName(p.name);
        const who = nm || (p.phone ? showPhone(p.phone) : p.email || "—");
        return '<div class="apay-row"><div class="apay-u">' + esc(who) + "<small>" + esc(p.phone ? showPhone(p.phone) : p.email || "") + "</small></div>" +
          '<div class="apay-m">' + fmtN(p.tokens) + " پولک <small>· " + fmtN(p.amount) + " تومان</small><span class=\"apay-d\">" + d[0] + " · " + d[1] + (p.ref ? " · " + esc(p.ref) : "") + "</span></div>" +
          "</div>";
      }).join("") : '<p class="muted">هنوز پرداخت موفقی ثبت نشده است.</p>';
    };

    const load = async () => {
      const my = ++seq;
      const list = $("admList");
      if (list && loaded) list.classList.add("busy");
      let r;
      try {
        r = await rpc("admin_users", { p_token: tokenOf(), p_q: q || null, p_limit: PER, p_offset: page * PER });
      } catch (e) {
        if (my !== seq || !ok()) return;
        if (/forbidden|دسترسی مجاز نیست/.test(e.message)) { go("/", true); return; }
        if (list) list.classList.remove("busy");
        const er = $("admErr");
        if (!loaded) $("admList").innerHTML = "";
        er.hidden = false; er.textContent = e.message || "خطایی رخ داد.";
        return;
      }
      if (my !== seq || !ok()) return;
      if (!r || r.ok !== true) { go("/", true); return; }
      if (!(r.rows || []).length && page > 0 && r.total > 0) { page = 0; return load(); }
      loaded = true;
      $("admErr").hidden = true;
      if (list) list.classList.remove("busy");
      drawStats(r.stats || {});
      drawList(r);
    };

    $("admQ").addEventListener("input", (e) => {
      clearTimeout(timer);
      const v = cleanName(en(e.target.value));
      timer = setTimeout(() => { if (v === q) return; q = v; page = 0; load(); }, 300);
    });
    const loadSupB = () => rpc("admin_support_threads", { p_token: tokenOf(), p_limit: 1 }).then((r) => { const b = $("admSupB"); if (b && ok() && r && r.unread > 0) { b.textContent = faNum(r.unread); b.hidden = false; } }).catch(() => {});
    $("admRef").addEventListener("click", () => { load(); loadPay(); loadQz(); loadSupB(); loadCr(); loadGr(); });
    load();
    loadPay();
    loadQz();
    loadSupB();
    loadCr();
    loadGr();
    return () => { clearTimeout(timer); clearTimeout(cTimer); clearTimeout(gTimer); seq++; cSeq++; gSeq++; };
  }

  /* ---------- گروه‌ها ---------- */
  const GROUP_ID_RE = /^[0-9a-f]{8}$/;
  let createGroup = "";        /* گروهِ انتخاب‌شده برای ساخت آزمون ("" یعنی آزمون عمومی) */
  let groupsCache = null;      /* آخرین فهرست گروه‌ها (برای نام گروه) */
  const gcall = (name, args) => rpc(name, Object.assign({ p_token: tokenOf() }, args || {}));
  const withG = (href) => (createGroup ? href + (href.indexOf("?") < 0 ? "?" : "&") + "g=" + createGroup : href);
  const gInitial = (n) => { const c = Array.from(cleanName(n))[0]; return c ? c.toUpperCase() : "؟"; };
  const USERS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.2 19.5c.5-3.1 2.8-5 5.8-5s5.3 1.9 5.8 5"/><path d="M16 5.6a3.2 3.2 0 0 1 0 5.8M17.6 14.8c1.9.5 3.2 2.2 3.5 4.7"/></svg>';

  /* پنجره‌ی تأیید با دکمه‌ی «برگشت» (برای جلوگیری از اشتباه) */
  function askConfirm(o) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const ov = document.createElement("div");
      ov.className = "modal confirm";
      ov.innerHTML =
        '<div class="modal-box confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="cfT" aria-describedby="cfD">' +
        '<h2 id="cfT"></h2><p id="cfD"></p>' +
        '<div class="actions"><button class="btn ghost" type="button" id="cfNo">برگشت</button><button class="btn' + (o.danger ? " danger" : "") + '" type="button" id="cfYes"></button></div></div>';
      document.body.appendChild(ov);
      ov.querySelector("#cfT").textContent = o.title;
      ov.querySelector("#cfD").textContent = o.text || "";
      ov.querySelector("#cfYes").textContent = o.yes || "تأیید";
      const prevOv = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("pz:nav", onHash);
        document.body.style.overflow = prevOv;
        ov.remove();
        if (prev && prev.isConnected && v !== "nav") { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
        resolve(v === true);
      };
      const onHash = () => finish("nav");
      const onKey = (e) => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
        else if (e.key === "Tab") {
          const b = [ov.querySelector("#cfNo"), ov.querySelector("#cfYes")];
          const i = b.indexOf(document.activeElement);
          e.preventDefault();
          b[(i + (e.shiftKey ? -1 : 1) + 2) % 2].focus();
        }
      };
      document.addEventListener("keydown", onKey, true);
      window.addEventListener("pz:nav", onHash);
      ov.addEventListener("click", (e) => { if (e.target === ov) finish(false); });
      ov.querySelector("#cfNo").addEventListener("click", () => finish(false));
      ov.querySelector("#cfYes").addEventListener("click", () => finish(true));
      ov.querySelector("#cfNo").focus();
    });
  }

  /* ----- اعلان دعوت‌ها (نشان روی دکمه‌ی گروه‌ها + پیام داخل برنامه) ----- */
  const inv = { timer: 0, busy: false, seen: null };
  function setInviteBadge(n) {
    const b = document.getElementById("grpBadge");
    if (!b) return;
    b.hidden = !(n > 0);
    b.textContent = n > 99 ? "۹۹+" : faNum(n);
    const mb = document.getElementById("menuBtn");
    if (mb) { mb.classList.toggle("dot", n > 0); mb.setAttribute("aria-label", n > 0 ? "منو؛ " + faNum(n) + " دعوت جدید به گروه" : "منو"); }
    const g = document.getElementById("grpBtn");
    if (g) g.setAttribute("aria-label", n > 0 ? "گروه‌ها؛ " + faNum(n) + " دعوت جدید" : "گروه‌ها");
  }
  function inviteToast(text) {
    const box = document.getElementById("toasts");
    if (!box) return;
    const t = el("div", { class: "toast inv-toast", role: "alert" });
    t.appendChild(el("span", { text: text }));
    t.appendChild(el("a", { href: "/groups", text: "مشاهده", onclick: () => t.remove() }));
    t.appendChild(el("button", { type: "button", "aria-label": "بستن", html: ICONS.cross, onclick: () => t.remove() }));
    box.appendChild(t);
    setTimeout(() => t.remove(), 12000);
  }
  async function pollInvites() {
    if (inv.busy || !auth.get() || document.hidden) return;
    if (document.querySelector(".qnav")) return;   /* وسط آزمون اعلان نمی‌آید تا دکمه‌ی «بعدی» را نپوشاند؛ بعد از آزمون نشان داده می‌شود */
    inv.busy = true;
    pollGrades();
    try {
      const r = await gcall("groups_mine");
      if (!auth.get()) return;
      const list = (r && Array.isArray(r.invites)) ? r.invites : [];
      if (r && Array.isArray(r.groups)) groupsCache = r.groups;
      setInviteBadge(list.length);
      if (document.querySelector(".qnav")) return;
      const cur = auth.get() || {};
      const seenKey = "seenInv_" + (cur.phone || cur.email);
      if (!inv.seen) inv.seen = new Set(store.get(seenKey, []));
      const fresh = list.filter((x) => !inv.seen.has(x.group_id));
      if (fresh.length) {
        fresh.forEach((x) => inv.seen.add(x.group_id));
        store.set(seenKey, Array.from(inv.seen).slice(-200));
        if (!/^\/groups/.test(location.pathname)) {
          inviteToast(fresh.length === 1 ? "دعوت جدید به گروه «" + fresh[0].group_name + "»" : faNum(fresh.length) + " دعوت جدید به گروه دارید");
        }
      }
    } catch (e) { /* اتصال ضعیف؛ دفعه‌ی بعد */ } finally { inv.busy = false; }
  }
  function syncInviteWatch() {
    clearInterval(inv.timer);
    inv.timer = 0;
    inv.seen = null;
    gr.seen = null;
    gr.fails = 0;
    const g = document.getElementById("grpBtn");
    if (g) g.hidden = !auth.get();
    adminSync();
    tkSync(true);
    if (!auth.get()) { setInviteBadge(0); groupsCache = null; return; }
    pollInvites();
    inv.timer = setInterval(pollInvites, 45000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollInvites(); });
  window.addEventListener("focus", () => pollInvites());

  async function ensureGroups(force) {
    if (groupsCache && !force) return groupsCache;
    const r = await gcall("groups_mine");
    groupsCache = (r && Array.isArray(r.groups)) ? r.groups : [];
    setInviteBadge(r && Array.isArray(r.invites) ? r.invites.length : 0);
    return groupsCache;
  }
  const groupName = (id) => { const g = (groupsCache || []).find((x) => x.id === id); return g ? g.name : ""; };
  const ROLE_FA = { owner: "مالک", manager: "مدیر", member: "عضو" };
  const grpMeta = (g) => (ROLE_FA[g.role] || "عضو") + " · " + faNum(g.members) + " عضو · " + faNum(g.quizzes) + " آزمون";

  /* ---------- صفحه‌ی گروه‌ها ---------- */
  function viewGroups(token) {
    setTitle("گروه‌ها");
    let data = null;
    let showForm = false;
    const ok = () => token === routeToken;

    const load = async (soft) => {
      if (!soft) app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
      try {
        data = await gcall("groups_mine");
      } catch (e) {
        if (!ok()) return;
        if (!soft) return showError(e.message, () => load(false));
        return;
      }
      if (!ok()) return;
      groupsCache = data.groups || [];
      setInviteBadge((data.invites || []).length);
      draw("");
    };

    const draw = (errMsg) => {
      const invs = data.invites || [];
      const gs = data.groups || [];
      app.innerHTML =
        '<a class="back" href="/">' + ICONS.back + " بازگشت به صفحه‌ی اصلی</a>" +
        '<div class="page-head"><h1>گروه‌ها</h1><button class="btn small" id="newGrp" type="button" aria-expanded="' + showForm + '">' + ICONS.plus + " گروه جدید</button></div>" +
        '<p class="muted">در گروه می‌توانید آزمونی بسازید که فقط اعضای همان گروه آن را ببینند و بدهند.</p>' +
        (errMsg ? '<div class="err" role="alert">' + esc(errMsg) + "</div>" : "") +
        '<div id="newBox"></div>' +
        (invs.length
          ? '<div class="card"><div class="sec-t"><h2>دعوت‌ها</h2><span class="badge">' + faNum(invs.length) + "</span></div>" +
            invs.map((x) =>
              '<div class="grp-row"><span class="av-s" aria-hidden="true">' + esc(gInitial(x.group_name)) + '</span><div class="grp-t"><strong>' + esc(x.group_name) + "</strong><small>دعوت از طرف " + esc(x.from_name) + "</small></div>" +
              '<div class="grp-a"><button class="btn small" type="button" data-act="acc" data-g="' + esc(x.group_id) + '">پذیرفتن</button>' +
              '<button class="btn small ghost" type="button" data-act="rej" data-g="' + esc(x.group_id) + '">رد کردن</button></div></div>'
            ).join("") + "</div>"
          : "") +
        (gs.length
          ? '<div class="card"><div class="sec-t"><h2>گروه‌های من</h2></div>' +
            gs.map((g) =>
              '<a class="grp-row" href="/g/' + esc(g.id) + '"><span class="av-s" aria-hidden="true">' + esc(gInitial(g.name)) + '</span><div class="grp-t"><strong>' + esc(g.name) + "</strong><small>" + esc(grpMeta(g)) + "</small></div>" + '<span class="grp-go">' + ICONS.back + "</span></a>"
            ).join("") + "</div>"
          : '<div class="card empty">' + USERS_ICON.replace("<svg", '<svg width="54" height="54"') + "<h2>هنوز در هیچ گروهی نیستید</h2>" +
            '<p class="muted">یک گروه بسازید و شماره‌ی دوستان یا دانش‌آموزهایتان را دعوت کنید. یا منتظر دعوت بمانید.</p></div>');
      if (showForm) drawForm();
      app.querySelector("#newGrp").addEventListener("click", () => { showForm = !showForm; draw(""); if (showForm) { const i = document.getElementById("gName"); if (i) i.focus(); } });
    };

    const drawForm = () => {
      const box = document.getElementById("newBox");
      box.innerHTML =
        '<div class="card"><h2>گروه جدید</h2><label for="gName">نام گروه</label>' +
        '<input id="gName" type="text" maxlength="60" autocomplete="off" placeholder="مثلاً: کلاس نهم ۲">' +
        '<div id="gMsg"></div><div class="actions"><button class="btn ghost" type="button" id="gBack">برگشت</button><button class="btn" type="button" id="gMake">ساخت گروه</button></div></div>';
      const inp = document.getElementById("gName"), mk = document.getElementById("gMake"), msg = document.getElementById("gMsg");
      document.getElementById("gBack").addEventListener("click", () => { showForm = false; draw(""); });
      const make = async () => {
        const nm = cleanName(inp.value);
        if (nm.length < 2) { msg.innerHTML = '<div class="err" role="alert">نام گروه را بنویسید (حداقل ۲ حرف).</div>'; inp.focus(); return; }
        mk.disabled = true; mk.classList.add("loading"); msg.innerHTML = "";
        try {
          const r = await gcall("group_create", { p_name: nm });
          groupsCache = null;
          if (r && r.id) go("/g/" + r.id); else { showForm = false; load(true); }
        } catch (e) {
          if (!ok()) return;
          mk.disabled = false; mk.classList.remove("loading");
          msg.innerHTML = '<div class="err" role="alert">' + esc(e.message) + "</div>";
        }
      };
      mk.addEventListener("click", make);
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); make(); } });
    };

    app.addEventListener("click", onClick);
    async function onClick(e) {
      const b = e.target.closest("button[data-act]");
      if (!b || !app.contains(b)) return;
      const gid = b.dataset.g;
      const item = (data.invites || []).find((x) => x.group_id === gid);
      if (!item) return;
      const accept = b.dataset.act === "acc";
      const yes = await askConfirm(accept
        ? { title: "عضو گروه «" + item.group_name + "» شوید؟", text: "با پذیرفتن، آزمون‌های این گروه را می‌بینید و می‌توانید در آن‌ها شرکت کنید. مدیر گروه نام و شماره‌ی شما را می‌بیند.", yes: "بله، عضو می‌شوم" }
        : { title: "دعوت رد شود؟", text: "دعوت به گروه «" + item.group_name + "» رد می‌شود و پاک می‌شود. برای عضویت دوباره، باید دوباره دعوتتان کنند.", yes: "بله، رد کن", danger: true });
      if (!yes || !ok()) return;
      b.disabled = true; b.classList.add("loading");
      try {
        await gcall("group_invite_respond", { p_group: gid, p_accept: accept });
        if (!ok()) return;
        groupsCache = null;
        await load(true);
        if (ok() && window.__pzToast) window.__pzToast(accept ? "به گروه پیوستید ✓" : "دعوت رد شد");
      } catch (err) {
        if (!ok()) return;
        await load(true);
        if (ok()) draw(err.message);
      }
    }

    load(false);
    return function cleanup() { app.removeEventListener("click", onClick); };
  }

  /* ---------- گپ گروه ---------- */
  const CHAT_MAX = 2000;      /* حداکثر حرف هر پیام (هم‌خوان با سرور) */
  const CHAT_KEEP = 400;      /* تعداد پیام نگه‌داشته‌شده در صفحه بعد از پاک‌سازی */
  const CHAT_TRIM = 600;      /* از این تعداد بیشتر شد، پیام‌های قدیمیِ صفحه حذف می‌شوند */
  const svgI = (d, w) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  const CI = {
    send: svgI('<path d="M21 3 10.5 13.5"/><path d="m21 3-6.5 18-4-7.5L3 9.5z"/>'),
    reply: svgI('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v3"/>'),
    copy: svgI('<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/>'),
    edit: svgI('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
    trash: svgI('<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>'),
    close: svgI('<path d="M6 6l12 12M18 6 6 18"/>', 2.4),
    down: svgI('<path d="M12 5v14M5 12l7 7 7-7"/>', 2.4),
  };
  let chatFmt = null;
  function chatFmts() {
    if (chatFmt) return chatFmt;
    const mk = (o) => { try { return new Intl.DateTimeFormat("fa-IR", o); } catch (e) { return new Intl.DateTimeFormat(undefined, o); } };
    chatFmt = { time: mk({ hour: "2-digit", minute: "2-digit" }), day: mk({ weekday: "long", day: "numeric", month: "long" }), dayY: mk({ weekday: "long", day: "numeric", month: "long", year: "numeric" }) };
    return chatFmt;
  }
  const dayNum = (d) => d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* روش جایگزین */ }
    try {
      const a = el("textarea", { readonly: true, style: "position:fixed;top:0;opacity:0;pointer-events:none", value: t });
      document.body.appendChild(a);
      a.select();
      a.setSelectionRange(0, t.length);
      const done = document.execCommand("copy");
      a.remove();
      return !!done;
    } catch (e) { return false; }
  }

  /* گپ گروه؛ o = { gid, toast, draft, onDraft }؛ تابع پاک‌سازی برمی‌گرداند */
  function mountChat(box, o) {
    const gid = o.gid, F = chatFmts();
    const msgs = [], byId = new Map(), nodes = new Map(), pend = [];
    let rev = 0, more = false, ready = false, dead = false, fails = 0, idle = 0, sending = 0, busyOlder = false, inflight = false;
    let timer = 0, replyTo = null, editing = null, menuEl = null, menuFor = 0, unseen = 0, lp = null, lpBlock = 0;
    const fine = window.matchMedia("(pointer: fine)");

    box.innerHTML =
      '<div class="chat">' +
      '<div class="chat-list" role="log" aria-label="پیام‌های گروه" tabindex="0"><div class="chat-more" hidden></div><div class="chat-state"></div><div class="chat-msgs"></div></div>' +
      '<button type="button" class="chat-new" hidden></button>' +
      '<div class="chat-net" role="status" hidden>ارتباط قطع است؛ دوباره تلاش می‌کنیم…</div>' +
      '<div class="chat-ctx" hidden><span class="chat-ctx-i" aria-hidden="true"></span><div class="chat-ctx-t"><b></b><span></span></div><button type="button" class="chat-ctx-x" aria-label="لغو">' + CI.close + "</button></div>" +
      '<form class="chat-in" autocomplete="off"><textarea rows="1" maxlength="' + CHAT_MAX + '" dir="auto" enterkeyhint="send" placeholder="پیام بنویسید…" aria-label="متن پیام"></textarea>' +
      '<button class="chat-send" type="submit" aria-label="ارسال" disabled>' + CI.send + "</button></form>" +
      '<div class="chat-cnt" hidden></div></div>';
    const q = (s) => box.querySelector(s);
    const list = q(".chat-list"), wrap = q(".chat-msgs"), moreBox = q(".chat-more"), stateEl = q(".chat-state"), newBtn = q(".chat-new"), net = q(".chat-net");
    const ctx = q(".chat-ctx"), ctxI = q(".chat-ctx-i"), ctxT = q(".chat-ctx-t b"), ctxS = q(".chat-ctx-t span"), form = q(".chat-in"), ta = q("textarea"), sendBtn = q(".chat-send"), cnt = q(".chat-cnt");
    ta.value = o.draft || "";

    const nearBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 90;
    const toBottom = () => { list.scrollTop = list.scrollHeight; unseen = 0; newBtn.hidden = true; };
    const keepBottom = (fn) => { const nb = nearBottom(); fn(); if (nb) toBottom(); };
    const prep = (m) => { m._d = new Date(m.created_at); m._k = dayNum(m._d); return m; };
    const quote = (r) => { const f = byId.get(r.id); return f ? f : r; };

    function dayLabel(d) {
      const t = new Date(), k = dayNum(d);
      if (k === dayNum(t)) return "امروز";
      if (k === dayNum(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1))) return "دیروز";
      return (d.getFullYear() === t.getFullYear() ? F.day : F.dayY).format(d);
    }
    const daySep = (m) => el("div", { class: "cday" }, [el("span", { text: dayLabel(m._d) })]);

    function build(m, prev) {
      const cont = !!prev && prev._k === m._k && prev.u === m.u && m._d - prev._d < 600000;
      const kids = [];
      if (!m.mine && !cont) kids.push(el("div", { class: "cn" }, [el("span", { text: m.name }), (m.owner || m.manager) ? el("span", { class: "cbadge", text: m.owner ? "مالک" : "مدیر" }) : null]));
      if (m.reply && !m.deleted) {
        const r = quote(m.reply);
        kids.push(el("div", { class: "cq", "data-q": m.reply.id }, [el("b", { text: r.name }), el("span", { text: r.deleted ? "پیام حذف شده" : r.body })]));
      }
      kids.push(el("div", { class: "ct", dir: "auto", text: m.deleted ? "این پیام حذف شد" : m.body }));
      kids.push(el("div", { class: "cf" }, [
        m.edited && !m.deleted ? el("span", { text: "ویرایش‌شده" }) : null,
        m.pending ? el("span", { text: "در حال ارسال…" }) : el("time", { datetime: m.created_at, text: F.time.format(m._d) }),
      ]));
      return el("div", { class: "cm " + (m.mine ? "me" : "ot") + (cont ? " cont" : "") + (m.pending ? " pending" : ""), "data-id": m.pending ? null : m.id }, [el("div", { class: "cb" + (m.deleted ? " del" : ""), tabindex: "-1" }, kids)]);
    }

    function appendNode(m, prev) {
      const frag = document.createDocumentFragment();
      if (!prev || prev._k !== m._k) frag.appendChild(daySep(m));
      const n = build(m, prev);
      n.classList.add("in");
      nodes.set(m.id, n);
      frag.appendChild(n);
      wrap.insertBefore(frag, pend[0] || null);
    }

    function renderAll() {
      const frag = document.createDocumentFragment();
      nodes.clear();
      msgs.forEach((m, i) => {
        const prev = msgs[i - 1];
        if (!prev || prev._k !== m._k) frag.appendChild(daySep(m));
        const n = build(m, prev);
        nodes.set(m.id, n);
        frag.appendChild(n);
      });
      pend.forEach((n) => frag.appendChild(n));
      wrap.textContent = "";
      wrap.appendChild(frag);
      closeMenu();
      renderMore();
      showState(ready && !msgs.length && !pend.length ? "empty" : "");
    }

    function refreshNode(m) {
      const old = nodes.get(m.id);
      if (!old) return;
      const nw = build(m, msgs[msgs.indexOf(m) - 1]);
      const had = old.contains(document.activeElement);
      old.replaceWith(nw);
      nodes.set(m.id, nw);
      if (had) nw.firstChild.focus({ preventScroll: true });
      if (menuFor === m.id) closeMenu();
    }

    function showState(kind, msg) {
      stateEl.textContent = "";
      stateEl.hidden = !kind;
      if (!kind) return;
      if (kind === "loading") stateEl.textContent = "در حال بارگذاری گپ…";
      else if (kind === "empty") stateEl.textContent = "هنوز پیامی نیست. اولین پیام را شما بنویسید.";
      else stateEl.append(el("span", { text: msg }), el("button", { class: "btn small ghost", type: "button", text: "تلاش دوباره", onclick: load }));
    }

    function renderMore() {
      moreBox.textContent = "";
      moreBox.hidden = !more;
      if (more) moreBox.appendChild(el("button", { class: "btn small ghost", type: "button", text: "پیام‌های قدیمی‌تر", onclick: older }));
    }

    /* ---- ورود پیام‌های تازه یا تغییریافته ---- */
    function ingest(arr, force) {
      const wasNear = nearBottom();
      let added = 0, others = 0, full = false;
      for (const raw of arr) {
        const old = byId.get(raw.id);
        if (old) {
          if (raw.rev > old.rev) {
            Object.assign(old, prep(raw));
            refreshNode(old);
            msgs.forEach((x) => { if (x.reply && x.reply.id === old.id) refreshNode(x); });
            if (editing && editing.id === old.id && old.deleted) cancelCtx(true);
          }
          continue;
        }
        if (msgs.length && raw.id < msgs[0].id) continue;   /* مربوط به تاریخچه‌ی بارگذاری‌نشده است */
        const m = prep(raw);
        const last = msgs[msgs.length - 1];
        if (last && m.id < last.id) full = true;
        msgs.push(m);
        byId.set(m.id, m);
        added++;
        if (!m.mine) others++;
        if (!full) appendNode(m, msgs[msgs.length - 2]);
      }
      if (!ready) return;
      if (full) { msgs.sort((a, b) => a.id - b.id); renderAll(); }
      if (added) showState("");
      if (force || wasNear) toBottom();
      else if (others) { unseen += others; newBtn.hidden = false; newBtn.querySelector("span").textContent = unseen > 1 ? faNum(unseen) + " پیام جدید" : "پیام جدید"; }
      if (msgs.length > CHAT_TRIM && (force || wasNear)) {
        msgs.splice(0, msgs.length - CHAT_KEEP).forEach((d) => byId.delete(d.id));
        more = true;
        renderAll();
        toBottom();
      }
    }

    /* ---- پیام‌های پاک‌شده: از صفحه برداشته می‌شوند و هیچ ردی نمی‌ماند ---- */
    function removeMsgs(ids) {
      let touched = false;
      for (const id of ids) {
        const i = msgs.findIndex((x) => x.id === id);
        if (i < 0) continue;
        touched = true;
        const n = nodes.get(id), prev = msgs[i - 1], next = msgs[i + 1];
        if (n) {
          const sep = n.previousElementSibling;
          if (sep && sep.classList.contains("cday")) sep.remove();
          n.remove();
        }
        nodes.delete(id); byId.delete(id);
        msgs.splice(i, 1);
        if (menuFor === id) closeMenu();
        if (editing && editing.id === id) cancelCtx(true);
        if (replyTo && replyTo.id === id) { replyTo = null; syncCtx(); }
        if (next) {
          const nn = nodes.get(next.id);
          if (nn && (!prev || prev._k !== next._k) && !(nn.previousElementSibling && nn.previousElementSibling.classList.contains("cday"))) wrap.insertBefore(daySep(next), nn);
          refreshNode(next);
        }
      }
      if (!touched) return;
      msgs.forEach((x) => { if (x.reply && ids.indexOf(x.reply.id) >= 0) { x.reply = null; refreshNode(x); } });
      if (ready && !msgs.length && !pend.length) showState("empty");
    }

    /* ---- خطاهایی که یعنی دیگر به گروه دسترسی ندارید ---- */
    function fatal(e) {
      if (!/این گروه پیدا نشد|دوباره وارد شوید/.test(e.message)) return false;
      dead = true;
      clearTimeout(timer);
      o.toast(/گروه/.test(e.message) ? "دیگر عضو این گروه نیستید." : e.message);
      go("/groups");
      return true;
    }

    /* ---- بارگذاری اولیه و قدیمی‌ترها ---- */
    async function load() {
      showState("loading");
      try {
        const r = await gcall("chat_list", { p_group: gid, p_limit: 40 });
        if (dead) return;
        msgs.length = 0; byId.clear();
        r.messages.forEach((m) => { prep(m); msgs.push(m); byId.set(m.id, m); });
        rev = r.rev; more = !!r.more; ready = true;
        renderAll();
        toBottom();
        sync();
        schedule(delay());
      } catch (e) {
        if (dead || fatal(e)) return;
        showState("error", e.message);
      }
    }

    async function older() {
      if (busyOlder || !more || !msgs.length || dead) return;
      busyOlder = true;
      const b = moreBox.querySelector("button");
      if (b) { b.disabled = true; b.classList.add("loading"); }
      try {
        const r = await gcall("chat_list", { p_group: gid, p_before: msgs[0].id, p_limit: 40 });
        if (dead) return;
        const fresh = r.messages.filter((m) => !byId.has(m.id)).map(prep);
        fresh.forEach((m) => byId.set(m.id, m));
        msgs.unshift(...fresh);
        more = !!r.more;
        const h = list.scrollHeight, t = list.scrollTop;
        renderAll();
        list.scrollTop = t + (list.scrollHeight - h);
      } catch (e) {
        if (dead || fatal(e)) return;
        o.toast(e.message);
        renderMore();
      } finally { busyOlder = false; }
    }

    /* ---- نظرسنجیِ پیام‌های تازه (کُندتر می‌شود وقتی خبری نیست) ---- */
    const delay = () => (idle < 20 ? 3000 : idle < 60 ? 6000 : 10000);
    function schedule(ms) { clearTimeout(timer); if (!dead) timer = setTimeout(tick, ms); }
    async function tick() {
      timer = 0;
      if (dead || !ready || document.hidden) return;
      if (sending || inflight) return schedule(500);
      inflight = true;
      let next = delay();
      try {
        const r = await gcall("chat_list", { p_group: gid, p_since: rev });
        if (dead) return;
        fails = 0; net.hidden = true;
        if (r.rev > rev) rev = r.rev;
        const gone = r.gone || [];
        if (r.messages.length || gone.length) {
          idle = 0;
          const wasNear = nearBottom();
          if (r.messages.length) ingest(r.messages, false);
          if (gone.length) { removeMsgs(gone); if (wasNear) toBottom(); }
          if (r.messages.length >= 200) next = 200;
        } else idle++;
      } catch (e) {
        if (dead || fatal(e)) return;
        fails++;
        if (fails >= 2) net.hidden = false;
        next = Math.min(3000 * Math.pow(2, fails), 20000);
      } finally { inflight = false; }
      schedule(next);
    }
    const onVis = () => { if (!document.hidden && ready) { idle = 0; schedule(0); } };
    const onOnline = () => { if (ready) schedule(0); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);

    /* ---- نوشتن، ارسال، ویرایش ---- */
    function sync() {
      sendBtn.disabled = !ready || !ta.value.trim();
      const n = ta.value.length;
      cnt.hidden = n < 1700;
      if (!cnt.hidden) cnt.textContent = faNum(n) + " / " + faNum(CHAT_MAX);
    }
    function autosize() {
      keepBottom(() => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 132) + "px"; });
    }
    function syncCtx() {
      const m = editing || replyTo;
      keepBottom(() => {
        ctx.hidden = !m;
        if (!m) return;
        ctxI.innerHTML = editing ? CI.edit : CI.reply;
        ctxT.textContent = editing ? "ویرایش پیام" : "پاسخ به " + m.name;
        ctxS.textContent = m.deleted ? "پیام حذف شده" : m.body;
      });
      ta.setAttribute("aria-label", editing ? "ویرایش پیام" : "متن پیام");
      sendBtn.setAttribute("aria-label", editing ? "ذخیره‌ی ویرایش" : "ارسال");
    }
    function cancelCtx(clear) {
      const wasEdit = !!editing;
      editing = null; replyTo = null;
      if (wasEdit || clear) { ta.value = ""; o.onDraft(""); }
      syncCtx(); autosize(); sync();
    }
    function setReply(m) {
      if (editing) { editing = null; ta.value = ""; }
      replyTo = m;
      syncCtx(); autosize(); sync();
      ta.focus({ preventScroll: true });
    }
    function startEdit(m) {
      replyTo = null; editing = m;
      ta.value = m.body;
      syncCtx(); autosize(); sync();
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }

    async function submit() {
      const text = ta.value.trim();
      if (!text || !ready || dead) return;
      if (editing) return saveEdit(text);
      const rp = replyTo;
      const p = prep({ id: 0, mine: true, body: text, pending: true, reply: rp ? { id: rp.id, name: rp.name, body: rp.body, deleted: rp.deleted } : null, created_at: new Date().toISOString() });
      const node = build(p, msgs[msgs.length - 1]);
      pend.push(node);
      wrap.appendChild(node);
      showState("");
      ta.value = ""; o.onDraft("");
      replyTo = null;
      syncCtx(); autosize(); sync();
      toBottom();
      sending++;
      try {
        const m = await gcall("chat_send", { p_group: gid, p_body: text, p_reply: rp ? rp.id : null });
        pend.splice(pend.indexOf(node), 1); node.remove();
        if (dead) return;
        ingest([m], true);
        idle = 0;
        schedule(1500);
      } catch (e) {
        pend.splice(pend.indexOf(node), 1); node.remove();
        if (dead || fatal(e)) return;
        if (!ta.value && !editing) { ta.value = text; o.onDraft(text); if (rp && byId.has(rp.id)) replyTo = rp; syncCtx(); autosize(); sync(); }
        showState(ready && !msgs.length && !pend.length ? "empty" : "");
        o.toast(e.message);
      } finally { sending--; }
    }

    async function saveEdit(text) {
      const m = editing;
      if (text === m.body) { cancelCtx(false); return; }
      sendBtn.disabled = true;
      sending++;
      try {
        const r = await gcall("chat_edit", { p_msg: m.id, p_body: text });
        if (dead) return;
        if (editing === m) cancelCtx(false);
        ingest([r], false);
      } catch (e) {
        if (dead || fatal(e)) return;
        o.toast(e.message);
        sync();
      } finally { sending--; }
    }

    async function del(m) {
      if (!(await askConfirm({ title: "این پیام حذف شود؟", text: "پیام برای همه‌ی اعضای گروه حذف می‌شود و برگشت ندارد.", yes: "بله، حذف کن", danger: true })) || dead) return;
      sending++;
      try {
        const r = await gcall("chat_delete", { p_msg: m.id });
        if (dead) return;
        keepBottom(() => removeMsgs([r.id]));
      } catch (e) {
        if (dead || fatal(e)) return;
        o.toast(e.message);
      } finally { sending--; }
    }

    /* ---- منوی کلیک راست / نگه داشتن ---- */
    function closeMenu() {
      if (!menuEl) return;
      const b = nodes.get(menuFor);
      if (b) b.firstChild.classList.remove("sel");
      menuEl.remove();
      menuEl = null; menuFor = 0;
    }
    function openMenu(m, x, y, fromKey) {
      if (m.deleted || m.pending || dead) return;
      if (menuEl && menuFor === m.id) return;
      closeMenu();
      const bub = nodes.get(m.id).firstChild;
      const sel = window.getSelection ? window.getSelection() : null;
      const selText = sel && !sel.isCollapsed && bub.contains(sel.anchorNode) ? String(sel).trim() : "";
      const items = [["reply", "پاسخ", CI.reply], ["copy", "کپی", CI.copy]];
      if (m.mine) items.push(["edit", "ویرایش", CI.edit], ["del", "حذف", CI.trash]);
      menuEl = el("div", { class: "cmenu", role: "menu", "aria-label": "گزینه‌های پیام" },
        items.map((it) => el("button", { type: "button", role: "menuitem", class: it[0] === "del" ? "dng" : "", "data-a": it[0], html: it[2] + "<span>" + it[1] + "</span>" })));
      document.body.appendChild(menuEl);
      menuFor = m.id;
      bub.classList.add("sel");
      const w = menuEl.offsetWidth, h = menuEl.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
      menuEl.style.left = Math.max(8, Math.min(x, vw - w - 8)) + "px";
      menuEl.style.top = Math.max(8, y + h + 8 > vh ? y - h : y) + "px";
      menuEl.addEventListener("click", (e) => {
        const b = e.target.closest("button[data-a]");
        if (!b) return;
        const a = b.dataset.a;
        closeMenu();
        if (a === "reply") setReply(m);
        else if (a === "edit") startEdit(m);
        else if (a === "del") del(m);
        else copyText(selText || m.body).then((ok) => o.toast(ok ? "کپی شد ✓" : "کپی نشد؛ متن را دستی انتخاب کنید."));
      });
      menuEl.addEventListener("keydown", (e) => {
        const bs = Array.from(menuEl.querySelectorAll("button")), i = bs.indexOf(document.activeElement);
        if (e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
        else if (e.key === "Home") { e.preventDefault(); bs[0].focus(); }
        else if (e.key === "End") { e.preventDefault(); bs[bs.length - 1].focus(); }
        else if (e.key === "Escape" || e.key === "Tab") {
          e.preventDefault();
          closeMenu();
          bub.focus({ preventScroll: true });
        }
      });
      menuEl.querySelector("button").focus({ preventScroll: true });
      if (fromKey) menuEl.classList.add("kb");
    }
    const msgOf = (t) => { const r = t.closest && t.closest(".cm[data-id]"); return r && list.contains(r) ? byId.get(+r.dataset.id) : null; };
    const onDocDown = (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); };
    document.addEventListener("pointerdown", onDocDown, true);
    window.addEventListener("resize", closeMenu);

    list.addEventListener("contextmenu", (e) => {
      const m = msgOf(e.target);
      if (!m || m.deleted) return;
      e.preventDefault();
      cancelLP();
      openMenu(m, e.clientX, e.clientY, false);
    });
    function cancelLP() { if (lp) { clearTimeout(lp.t); lp = null; } }
    list.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" || e.button) return;
      const m = msgOf(e.target);
      cancelLP();
      if (!m || m.deleted) return;
      const x = e.clientX, y = e.clientY;
      lp = { x, y, t: setTimeout(() => { lp = null; lpBlock = Date.now() + 700; openMenu(m, x, y, false); }, 450) };
    });
    list.addEventListener("pointermove", (e) => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) cancelLP(); });
    ["pointerup", "pointercancel"].forEach((t) => list.addEventListener(t, cancelLP));
    list.addEventListener("scroll", () => {
      cancelLP();
      if (menuEl) closeMenu();
      if (!newBtn.hidden && nearBottom()) { unseen = 0; newBtn.hidden = true; }
    }, { passive: true });

    list.addEventListener("keydown", (e) => {
      const bub = e.target.closest && e.target.closest(".cb");
      if (bub && list.contains(bub)) {
        const row = bub.parentNode;
        if (e.key === "Enter" || e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
          const m = byId.get(+row.dataset.id), r = bub.getBoundingClientRect();
          if (m && !m.deleted) { e.preventDefault(); openMenu(m, r.left + r.width / 2, r.top + r.height / 2, true); }
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          let n = row;
          do { n = e.key === "ArrowUp" ? n.previousElementSibling : n.nextElementSibling; } while (n && !n.classList.contains("cm"));
          if (n) n.firstChild.focus();
        }
      } else if (e.target === list && e.key === "ArrowUp") {
        const last = wrap.querySelector(".cm:last-child .cb");
        if (last) { e.preventDefault(); last.focus(); }
      }
    });

    function jumpTo(id) {
      const n = nodes.get(id);
      if (!n) { o.toast("پیام اصلی در بخش بالاتر است؛ «پیام‌های قدیمی‌تر» را بزنید."); return; }
      n.scrollIntoView({ block: "center", behavior: reduceMotion() ? "auto" : "smooth" });
      n.classList.add("flash");
      setTimeout(() => n.classList.remove("flash"), 1300);
    }
    list.addEventListener("click", (e) => {
      if (Date.now() < lpBlock) return;
      const c = e.target.closest(".cq");
      if (c && list.contains(c)) jumpTo(+c.dataset.q);
    });

    newBtn.innerHTML = CI.down + "<span></span>";
    newBtn.addEventListener("click", toBottom);
    q(".chat-ctx-x").addEventListener("click", () => { cancelCtx(false); ta.focus({ preventScroll: true }); });
    form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
    ta.addEventListener("input", () => { if (!editing) o.onDraft(ta.value); autosize(); sync(); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && fine.matches) { e.preventDefault(); submit(); }
      else if (e.key === "Escape" && (editing || replyTo)) { e.preventDefault(); cancelCtx(false); }
    });

    sync(); autosize();
    load();

    return function unmount() {
      dead = true;
      clearTimeout(timer);
      cancelLP();
      closeMenu();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("pointerdown", onDocDown, true);
      window.removeEventListener("resize", closeMenu);
    };
  }

  /* ---------- صفحه‌ی یک گروه ---------- */
  function viewGroup(gid, token) {
    setTitle("گروه");
    let g = null;
    let tab = "quizzes";
    let phoneVal = "";
    let editName = false;
    let chatOff = null;       /* بستن گپِ باز */
    let chatDraft = "";       /* پیش‌نویسِ گپ؛ با ساخت دوباره‌ی صفحه نمی‌پرد */
    const ok = () => token === routeToken;
    const toast = (m) => { if (window.__pzToast) window.__pzToast(m); };

    const load = async (soft) => {
      if (!soft) app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
      try { g = await gcall("group_get", { p_group: gid }); }
      catch (e) { if (!ok()) return; if (!soft) return showError(e.message, () => load(false)); return; }
      if (!ok()) return;
      setTitle(g.name);
      draw("");
    };

    const owner = () => g && g.role === "owner";
    const staff = () => g && (g.role === "owner" || g.role === "manager");

    const quizzesTab = () => {
      const qs = g.quizzes || [];
      return (staff() ? '<div class="actions" style="margin-top:6px"><a class="btn" href="/create?g=' + esc(g.id) + '">' + ICONS.plus + " آزمون جدید برای این گروه</a></div>" : "") +
        '<div class="card">' +
        (qs.length
          ? qs.map((q) =>
              '<div class="mine-row"><span class="mine-t">' + esc(q.title) + (staff() && q.participants != null ? '<small class="mine-n">' + faNum(q.participants) + " شرکت‌کننده</small>" : "") + "</span>" +
              (staff()
                ? '<a class="btn small ghost" href="/q/' + encodeURIComponent(q.id) + '">باز کردن</a>' + (q.secret ? '<a class="btn small" href="/m/' + encodeURIComponent(q.id) + '">مدیریت</a>' : "")
                : '<a class="btn small" href="/q/' + encodeURIComponent(q.id) + '">شروع آزمون</a>') + "</div>"
            ).join("")
          : '<p class="muted" style="margin:0">' + (staff() ? "هنوز آزمونی برای این گروه نساخته‌اید. با دکمه‌ی بالا اولین آزمون را بسازید." : "هنوز آزمونی در این گروه نیست. وقتی مالک یا مدیر آزمون بسازد، اینجا می‌بینید.") + "</p>") +
        "</div>";
    };

    const membersTab = () => {
      const ms = g.members || [];
      const pend = g.invites || [];
      return (staff()
          ? '<div class="card"><h2>دعوت با شماره‌ی موبایل یا ایمیل</h2><p class="hint" style="margin-top:0">شخص فوراً عضو نمی‌شود؛ دعوت را داخل پازمونک می‌بیند و خودش می‌پذیرد یا رد می‌کند.</p>' +
            '<div class="grp-add"><input id="gPhone" type="text" inputmode="email" dir="ltr" maxlength="254" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="09123456789 یا name@example.com" aria-label="شماره‌ی موبایل یا ایمیل" value="' + esc(phoneVal) + '"><button class="btn" type="button" id="gInv">دعوت</button></div><div id="gMsg"></div></div>'
          : "") +
        '<div class="card"><div class="sec-t"><h2>اعضا</h2><span class="badge">' + faNum(ms.length) + "</span></div>" +
        ms.map((m) => {
          const canAct = m.role !== "owner" && m.user_id;
          const acts = [];
          if (canAct && owner()) {
            acts.push('<button class="btn small ghost" type="button" data-act="role" data-r="' + (m.role === "manager" ? "member" : "manager") + '" data-u="' + esc(m.user_id) + '" data-n="' + esc(m.name) + '">' + (m.role === "manager" ? "برداشتن از مدیریت" : "مدیر شود") + "</button>");
            acts.push('<button class="btn small ghost" type="button" data-act="mk" data-u="' + esc(m.user_id) + '" data-n="' + esc(m.name) + '">مالک شود</button>');
          }
          if (canAct && (owner() || (staff() && m.role === "member"))) acts.push('<button class="btn small danger" type="button" data-act="rm" data-u="' + esc(m.user_id) + '" data-n="' + esc(m.name) + '">حذف</button>');
          return '<div class="grp-row"><span class="av-s" aria-hidden="true">' + esc(gInitial(m.name)) + '</span><div class="grp-t"><strong>' + esc(m.name) + (m.role === "owner" || m.role === "manager" ? ' <span class="badge">' + ROLE_FA[m.role] + "</span>" : "") + "</strong>" +
            (staff() && m.phone ? '<small><bdi class="grp-ph">' + esc(showPhone(m.phone)) + "</bdi></small>" : "") + "</div>" +
            (acts.length ? '<div class="grp-a">' + acts.join("") + "</div>" : "") + "</div>";
        }).join("") + "</div>" +
        (staff() && pend.length
          ? '<div class="card"><div class="sec-t"><h2>منتظر پاسخ</h2><span class="badge">' + faNum(pend.length) + "</span></div>" +
            pend.map((p) =>
              '<div class="grp-row"><span class="av-s" aria-hidden="true">' + USERS_ICON + '</span><div class="grp-t"><strong><bdi class="grp-ph">' + esc(showPhone(p.phone)) + "</bdi></strong><small>دعوت فرستاده شده</small></div>" +
              '<button class="btn small ghost" type="button" data-act="cancel" data-p="' + esc(p.phone) + '">لغو دعوت</button></div>'
            ).join("") + "</div>"
          : "");
    };

    const draw = (errMsg) => {
      if (chatOff) { chatOff(); chatOff = null; }
      app.innerHTML =
        '<a class="back" href="/groups">' + ICONS.back + " گروه‌ها</a>" +
        (editName
          ? '<div class="card"><label for="gNewName">نام گروه</label><input id="gNewName" type="text" maxlength="60" autocomplete="off" value="' + esc(g.name) + '">' +
            '<div id="gRenMsg"></div><div class="actions"><button class="btn ghost" type="button" id="gRenBack">برگشت</button><button class="btn" type="button" id="gRenSave">ذخیره‌ی نام</button></div></div>'
          : '<div class="page-head grp-head"><h1>' + esc(g.name) + "</h1>" +
            (staff() ? '<button class="btn small ghost" type="button" data-act="rename">تغییر نام گروه</button>' : "") +
            '<span class="badge">' + (ROLE_FA[g.role] || "عضو") + "</span></div>") +
        (errMsg ? '<div class="err" role="alert">' + esc(errMsg) + "</div>" : "") +
        '<div class="grp-tabs"><div class="seg" role="group" aria-label="بخش‌های گروه">' +
        '<button type="button" data-tab="quizzes" aria-pressed="' + (tab === "quizzes") + '">آزمون‌ها (' + faNum((g.quizzes || []).length) + ")</button>" +
        '<button type="button" data-tab="chat" aria-pressed="' + (tab === "chat") + '">گپ</button>' +
        '<button type="button" data-tab="members" aria-pressed="' + (tab === "members") + '">اعضا (' + faNum((g.members || []).length) + ")</button></div></div>" +
        (tab === "quizzes" ? quizzesTab() : tab === "chat" ? '<div id="chatBox"></div>' : membersTab()) +
        (tab === "chat" ? "" : '<div class="actions"><button class="btn danger" type="button" data-act="' + (owner() ? "del" : "leave") + '">' + (owner() ? "حذف گروه" : "ترک گروه") + "</button></div>");
      if (tab === "chat") chatOff = mountChat(document.getElementById("chatBox"), { gid, toast, draft: chatDraft, onDraft: (t) => { chatDraft = t; } });
      const inp = document.getElementById("gPhone");
      if (inp) {
        inp.addEventListener("input", () => { phoneVal = inp.value; });
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); invite(); } });
      }
      const ib = document.getElementById("gInv");
      if (ib) ib.addEventListener("click", invite);
      const rn = document.getElementById("gNewName");
      if (rn) {
        rn.focus();
        rn.setSelectionRange(rn.value.length, rn.value.length);
        const save = async () => {
          const nm = cleanName(rn.value), msg = document.getElementById("gRenMsg"), sb = document.getElementById("gRenSave");
          if (nm === g.name) { editName = false; draw(""); return; }
          if (nm.length < 2) { msg.innerHTML = '<div class="err" role="alert">نام گروه را بنویسید (حداقل ۲ حرف).</div>'; rn.focus(); return; }
          sb.disabled = true; sb.classList.add("loading"); msg.innerHTML = "";
          try {
            await gcall("group_rename", { p_group: gid, p_name: nm });
            if (!ok()) return;
            editName = false;
            groupsCache = null;
            await load(true);
            toast("نام گروه تغییر کرد ✓");
          } catch (e) {
            if (!ok()) return;
            sb.disabled = false; sb.classList.remove("loading");
            msg.innerHTML = '<div class="err" role="alert">' + esc(e.message) + "</div>";
          }
        };
        document.getElementById("gRenSave").addEventListener("click", save);
        document.getElementById("gRenBack").addEventListener("click", () => { editName = false; draw(""); });
        rn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } else if (e.key === "Escape") { e.preventDefault(); editName = false; draw(""); } });
      }
    };

    const invite = async () => {
      const inp = document.getElementById("gPhone"), msg = document.getElementById("gMsg"), btn = document.getElementById("gInv");
      if (!inp) return;
      const id = cleanIdent(inp.value), p = id.v;
      if (!id.ok) { msg.innerHTML = '<div class="err" role="alert">شماره‌ی موبایل یا ایمیل معتبر نیست. مثل ۰۹۱۲۳۴۵۶۷۸۹ یا name@example.com وارد کنید.</div>'; inp.focus(); return; }
      msg.innerHTML = "";
      const yes = await askConfirm({ title: "دعوت فرستاده شود؟", text: "برای " + (p.indexOf("@") >= 0 ? "ایمیل " : "شماره‌ی ") + showPhone(p) + " دعوت‌نامه‌ی گروه «" + g.name + "» فرستاده می‌شود. اگر اشتباه نوشته‌اید، «برگشت» را بزنید.", yes: "بله، دعوت را بفرست" });
      if (!yes || !ok()) return;
      btn.disabled = true; btn.classList.add("loading");
      try {
        await gcall("group_invite", { p_group: gid, p_phone: p });
        if (!ok()) return;
        phoneVal = "";
        groupsCache = null;
        await load(true);
        toast("دعوت فرستاده شد ✓");
      } catch (e) {
        if (!ok()) return;
        btn.disabled = false; btn.classList.remove("loading");
        msg.innerHTML = '<div class="err" role="alert">' + esc(e.message) + "</div>";
      }
    };

    const run = async (fn, doneMsg) => {
      try { await fn(); if (!ok()) return; groupsCache = null; await load(true); if (ok() && doneMsg) toast(doneMsg); }
      catch (e) { if (!ok()) return; await load(true); if (ok()) draw(e.message); }
    };

    async function onClick(e) {
      const t = e.target.closest("button[data-tab]");
      if (t && app.contains(t)) { tab = t.dataset.tab; draw(""); return; }
      const b = e.target.closest("button[data-act]");
      if (!b || !app.contains(b) || !g) return;
      const act = b.dataset.act;
      if (act === "rename") { editName = true; draw(""); return; }
      if (act === "role") {
        const nm = b.dataset.n, uid = b.dataset.u, r = b.dataset.r;
        const up = r === "manager";
        if (!(await askConfirm({ title: up ? "«" + nm + "» مدیر شود؟" : "«" + nm + "» از مدیریت برداشته شود؟", text: up ? "مدیر به همه‌ی اطلاعات گروه «" + g.name + "» (اعضا، آزمون‌ها و نتایج) دسترسی دارد و می‌تواند دعوت بفرستد و عضو عادی را حذف کند. فقط شما می‌توانید مدیر تعیین یا برکنار کنید و گروه را ببندید." : "او دیگر عضو عادی است و نتایج و اطلاعات مدیریتی گروه را نمی‌بیند. لینک‌های مدیریت آزمون‌های گروه هم تازه می‌شود.", yes: up ? "بله، مدیر شود" : "بله، بردار", danger: !up })) || !ok()) return;
        b.disabled = true; b.classList.add("loading");
        tab = "members";
        run(() => gcall("group_set_role", { p_group: gid, p_user: uid, p_role: r }), up ? "مدیر تعیین شد" : "از مدیریت برداشته شد");
        return;
      }
      if (act === "mk") {
        const nm = b.dataset.n, uid = b.dataset.u;
        if (!(await askConfirm({ title: "«" + nm + "» مالک گروه شود؟", text: "از این به بعد او مالک گروه «" + g.name + "» است و شما مدیر می‌شوید. فقط مالک می‌تواند مدیر تعیین یا برکنار کند، مالک را عوض کند و گروه را ببندد؛ برگرداندنش هم فقط دست خود اوست.", yes: "بله، مالک شود", danger: true })) || !ok()) return;
        b.disabled = true; b.classList.add("loading");
        tab = "members";
        run(() => gcall("group_transfer", { p_group: gid, p_user: uid }), "مالک گروه عوض شد");
        return;
      }
      if (act === "rm") {
        const nm = b.dataset.n, uid = b.dataset.u;
        if (!(await askConfirm({ title: "«" + nm + "» از گروه حذف شود؟", text: "این شخص دیگر آزمون‌های گروه را نمی‌بیند. نتایجی که قبلاً داده می‌ماند.", yes: "بله، حذف کن", danger: true })) || !ok()) return;
        b.disabled = true; b.classList.add("loading");
        run(() => gcall("group_member_remove", { p_group: gid, p_user: uid }), "عضو حذف شد");
      } else if (act === "cancel") {
        const ph = b.dataset.p;
        if (!(await askConfirm({ title: "دعوت لغو شود؟", text: "دعوت برای " + (String(ph).indexOf("@") >= 0 ? "ایمیل " : "شماره‌ی ") + showPhone(ph) + " لغو می‌شود و او دیگر آن را نمی‌بیند.", yes: "بله، لغو کن", danger: true })) || !ok()) return;
        b.disabled = true; b.classList.add("loading");
        run(() => gcall("group_invite_cancel", { p_group: gid, p_phone: ph }), "دعوت لغو شد");
      } else if (act === "leave") {
        if (!(await askConfirm({ title: "گروه را ترک می‌کنید؟", text: "دیگر آزمون‌های گروه «" + g.name + "» را نمی‌بینید. برای برگشتن، باید دوباره دعوتتان کنند.", yes: "بله، ترک می‌کنم", danger: true })) || !ok()) return;
        b.disabled = true; b.classList.add("loading");
        try { await gcall("group_leave", { p_group: gid }); groupsCache = null; if (ok()) go("/groups"); }
        catch (err) { if (ok()) { b.disabled = false; b.classList.remove("loading"); draw(err.message); } }
      } else if (act === "del") {
        if (!(await askConfirm({ title: "گروه «" + g.name + "» حذف شود؟", text: "گروه، همه‌ی آزمون‌های گروه و نتایجشان برای همیشه پاک می‌شود و برگشت ندارد.", yes: "بله، همه را حذف کن", danger: true })) || !ok()) return;
        b.disabled = true; b.classList.add("loading");
        try { await gcall("group_delete", { p_group: gid }); groupsCache = null; if (ok()) go("/groups"); }
        catch (err) { if (ok()) { b.disabled = false; b.classList.remove("loading"); draw(err.message); } }
      }
    }
    app.addEventListener("click", onClick);
    load(false);
    return function cleanup() { app.removeEventListener("click", onClick); if (chatOff) { chatOff(); chatOff = null; } };
  }

  /* نام گروه روی نشانک بالای صفحه‌ی ساخت آزمون؛ اگر گروه معتبر نبود هشدار می‌دهد */
  function fillGroupChip() {
    const gid = createGroup;
    if (!gid) return;
    ensureGroups().then((gs) => {
      const bx = document.getElementById("grpChipBox");
      if (!bx || gid !== createGroup) return;
      const g = gs.find((x) => x.id === gid && (x.role === "owner" || x.role === "manager"));
      bx.innerHTML = g ? groupChip(g.name) : '<div class="err" role="alert">این گروه پیدا نشد یا شما مالک یا مدیر آن نیستید؛ آزمون ساخته نمی‌شود. با «بازگشت» یک گروه دیگر یا حالت عمومی را انتخاب کنید.</div>';
    }).catch(() => {});
  }

  /* جمله‌ی کوتاه «آزمون گروهی» روی صفحه‌ها */
  const groupChip = (name) => '<div class="grp-chip">' + USERS_ICON + " آزمون گروهی" + (name ? " · " + esc(name) : "") + "</div>";

  /* ---------- قفل «ساخت آزمون»: فقط برای کاربران واردشده ---------- */
  let signupNext = "";
  let gateOn = false;
  const GATE_SEL = "header.top, #hero, #app, #siteFoot";
  const LOCK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.6"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>';

  function syncHeroNow() {
    const h = document.getElementById("hero");
    if (h) h.hidden = !(isHomeHash() || gateOn);
  }

  function closeGate() {
    gateOn = false;
    document.documentElement.classList.remove("gate-on");
    document.querySelectorAll(GATE_SEL).forEach((el) => el.removeAttribute("inert"));
    const g = document.getElementById("gate");
    if (g) g.remove();
    document.removeEventListener("keydown", onGateKey, true);
    syncHeroNow();
  }
  function onGateKey(e) {
    if (e.key === "Escape") { e.preventDefault(); go("/"); }
  }

  function viewGate(target, token) {
    const take = /^q\//.test(target);
    const grp = /^(groups|g\/)/.test(target);
    const tut = target === "tutor";
    const tok = target === "tokens" || target === "wallet";
    const sup = target === "support";
    const dn = target === "dane";
    setTitle(dn ? "ورود برای دیدن دانه‌ها" : sup ? "ورود برای پشتیبانی" : tut ? "ورود برای معلم هوشمند" : tok ? "ورود برای خرید پولک" : grp ? "ورود برای گروه‌ها" : take ? "ورود برای شرکت در آزمون" : "ورود برای ساخت آزمون");
    viewHome();                               /* پس‌زمینه‌ی تار: صفحه‌ی اصلی */
    gateOn = true;
    document.documentElement.classList.add("gate-on");
    syncHeroNow();
    document.querySelectorAll(GATE_SEL).forEach((el) => el.setAttribute("inert", ""));
    const g = document.createElement("div");
    g.className = "gate";
    g.id = "gate";
    g.innerHTML =
      '<div class="gate-box" role="dialog" aria-modal="true" aria-labelledby="gateT" aria-describedby="gateD">' +
      '<div class="gate-ic">' + LOCK_ICON + "</div>" +
      '<h2 id="gateT">' + (dn ? "برای دیدن دانه‌هایتان وارد شوید" : sup ? "برای گفتگو با پشتیبانی وارد شوید" : tut ? "برای استفاده از معلم هوشمند وارد شوید" : tok ? "برای خرید پولک وارد شوید" : grp ? "برای دیدن گروه‌ها وارد شوید" : take ? "برای شرکت در آزمون وارد شوید" : "برای ساخت آزمون وارد شوید") + "</h2>" +
      '<p id="gateD">' + (dn ? "دانه‌ها" : sup ? "گفتگو با پشتیبانی" : tut ? "معلم هوشمند" : tok ? "خرید پولک" : grp ? "گروه‌ها" : take ? "شرکت در آزمون" : "ساخت آزمون") + " فقط برای کاربران ثبت‌نام‌شده است. ثبت‌نام با شماره‌ی موبایل یا ایمیل است و کمتر از یک دقیقه طول می‌کشد." + (take ? " بعد از ورود، مستقیم به همین آزمون برمی‌گردید." : "") + "</p>" +
      '<a class="btn wide" id="gateGo" href="/signup' + (/^create/.test(target) ? "" : "?next=" + target) + '">ثبت‌نام / ورود</a>' +
      '<a class="gate-back" href="/">بازگشت به صفحه‌ی اصلی</a></div>';
    document.body.appendChild(g);
    document.addEventListener("keydown", onGateKey, true);
    setTimeout(() => { if (token === routeToken) { const b = document.getElementById("gateGo"); if (b) b.focus({ preventScroll: true }); } }, 30);
    return function () { closeGate(); };
  }

  /* ---------- معلم هوشمند ---------- */
  /* برای خاموش‌کردن: این مقدار false، دکمه‌ی ttBtn در index.html با hidden، و TUTOR_ENABLED=0 روی سرور */
  const TUTOR_ON = true;
  const TT_GRADES = ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم", "یازدهم", "دوازدهم", "دانشگاه", "عمومی"];
  const TT_JR = ["ریاضی", "علوم تجربی", "فارسی", "عربی", "زبان انگلیسی", "مطالعات اجتماعی", "دینی"];
  const TT_EL = ["ریاضی", "فارسی", "نگارش", "علوم تجربی", "مطالعات اجتماعی", "هدیه‌های آسمان", "آموزش قرآن"];
  const TT_SUBJECTS = {
    "اول": TT_EL, "دوم": TT_EL, "سوم": TT_EL, "چهارم": TT_EL, "پنجم": TT_EL, "ششم": TT_EL,
    "هفتم": TT_JR, "هشتم": TT_JR, "نهم": TT_JR,
    "دهم": ["ریاضی", "فیزیک", "شیمی", "زیست‌شناسی", "فارسی", "عربی", "زبان انگلیسی", "دین و زندگی", "هندسه", "زمین‌شناسی", "جامعه‌شناسی", "اقتصاد", "تاریخ", "جغرافیا", "منطق"],
    "یازدهم": ["ریاضی", "حسابان", "هندسه", "آمار و احتمال", "فیزیک", "شیمی", "زیست‌شناسی", "فارسی", "عربی", "زبان انگلیسی", "دین و زندگی", "جامعه‌شناسی", "اقتصاد", "تاریخ", "جغرافیا", "فلسفه"],
    "دوازدهم": ["حسابان", "هندسه", "ریاضیات گسسته", "فیزیک", "شیمی", "زیست‌شناسی", "فارسی", "عربی", "زبان انگلیسی", "دین و زندگی", "جامعه‌شناسی", "اقتصاد", "تاریخ", "جغرافیا", "فلسفه", "روان‌شناسی"],
    "دانشگاه": ["ریاضی عمومی", "فیزیک عمومی", "شیمی عمومی", "آمار و احتمال", "برنامه‌نویسی", "اقتصاد"],
    "عمومی": ["هر درسی"],
  };
  const TT_OTHER = "__other";
  const ttSafe = (m) => String(m == null ? "" : m).replace(/دیپ[\s\u200c]*سیک|deep[\s-]*seek/gi, "معلم");   /* اسم مدل در هیچ پیامی به کاربر نشان داده نمی‌شود */
  const TT_GROUPS = [
    { t: "دبستان", g: ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم"] },
    { t: "متوسطه‌ی اول", g: ["هفتم", "هشتم", "نهم"] },
    { t: "متوسطه‌ی دوم", g: ["دهم", "یازدهم", "دوازدهم"] },
    { t: "سایر", g: ["دانشگاه", "عمومی"] },
  ];
  const TT_SVG = (p, w) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + "</svg>";
  const TT_BOOK = TT_SVG('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>');
  const TT_CHECK = TT_SVG('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 3.2);
  const TT_GO = TT_SVG('<path d="M19 12H5M11 6l-6 6 6 6"/>', 2.4);
  const TT_BACK = TT_SVG('<path d="M5 12h14M13 6l6 6-6 6"/>', 2.4);
  const TT_SWAP = TT_SVG('<path d="m7 4-4 4 4 4M3 8h15M17 20l4-4-4-4M21 16H6"/>');
  const TT_CAP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9.5 12 5l10 4.5-10 4.5z"/><path d="M6 11.6v4.4c0 1.4 2.7 3 6 3s6-1.6 6-3v-4.4"/><path d="M22 9.5V15"/></svg>';
  const TT_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/></svg>';
  const TT_IMG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3.5"/><circle cx="9" cy="10" r="1.7"/><path d="m21 16-5.2-5.2L8 19"/></svg>';
  const TT_NEW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

  /* ---------- اصلاحِ نگارشِ فارسیِ پاسخ‌ها (فقط هنگام نمایش و کپی؛ متنِ اصلی دست نمی‌خورد) ----------
     نیم‌فاصله‌ی «می‌/نمی‌» و «‌ها/‌های»، چسبیدنِ «میشود»، و خط‌تیره بینِ دو کلمه‌ی فارسی (مثلاً «می-شود»). کد و فرمول دست نمی‌خورند. */
  const FA_L = "؀-ۿ";
  const FA_J = "بپتثجچحخسشصضطظعغفقکگلمنهیئكيى";
  const FA_PL_NO = ["أي", "اي", "ای", "انت", "ابت"];
  const FA_RE = {
    miSp: new RegExp("(?<![" + FA_L + "‌])(ن?می)[  ]+(?=[" + FA_L + "])(?!و[  ])", "g"),
    miGl: new RegExp("(?<![" + FA_L + "‌])(ن?می)(?=(?:شو[دنمیو]|کن[دمین]|ده[دمی]|خواه|خوان|توان|باش|گوی|گیر|رو[دنمی]|آی[دن]|بین|ساز|کش[دمین]|یاب|پذیر|نویس|پرس|ماند|افتد|رس[دن]|افزا|کاه|شناس|فهم|کوش|ریز|پرداز|دان(?:م|د|یم|ید|ند)(?![" + FA_L + "])))", "g"),
    plSp: new RegExp("(?<=[" + FA_L + "])[  ]+(ها|های|هایی)(?![" + FA_L + "])", "g"),
    plGl: new RegExp("(?<![" + FA_L + "‌])([" + FA_L + "]{2,}?)(هایی|های|ها)(?![" + FA_L + "])", "g"),
    hy: new RegExp("(?<=[" + FA_L + "])[-‐‑](?=[" + FA_L + "])", "g"),
  };
  function faFix(t) {
    if (!/[؀-ۿ]/.test(t)) return t;
    return t.replace(FA_RE.miSp, "$1‌").replace(FA_RE.miGl, "$1‌")
      .replace(FA_RE.plSp, "‌$1")
      .replace(FA_RE.plGl, (m, w, suf) => (FA_J.indexOf(w.charAt(w.length - 1)) >= 0 && FA_PL_NO.indexOf(w) < 0 ? w + "‌" + suf : m))
      .replace(FA_RE.hy, "‌");
  }
  /* همین اصلاح روی یک متنِ کامل (برای دکمه‌ی کپی)، به‌جز کد و فرمول */
  const ttFa = (src) => String(src == null ? "" : src).split(/(```[\s\S]*?```|`[^`\n]*`|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$)/).map((x, i) => (i % 2 ? x : faFix(x))).join("");

  /* ---------- تخته‌ی معلم: کتابخانه‌ی شکل‌های گچی ----------
     معلم در پاسخ یک خط مثل  [[fig tri(A,B,C,base=6,h=4) | توضیح کوتاه]]  می‌نویسد؛ سایت خودش شکل را می‌کشد (SVG).
     کدِ ناشناخته نادیده گرفته و در کنسول و window.__ttBoardLog ثبت می‌شود. هیچ‌چیز از مدل اجرا نمی‌شود (فقط عدد و برچسبِ متنی). */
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
  const ttFigLb = (s, max) => esc(faNum(String(s == null ? "" : s).trim().slice(0, max || 18)).replace(/\*/g, "×"));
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
      text: (x, y, s, c, sz, o) => { if (s == null || String(s).trim() === "") return b; T.push('<text class="t ' + (c || "w") + (o ? " " + o : "") + '" x="' + f1(x) + '" y="' + f1(y) + '"' + (sz ? ' font-size="' + sz + '"' : "") + ' style="' + dl() + '">' + ttFigLb(s, 40) + "</text>"); return b; },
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
      const cx = 100, cy = 170, r = 120, deg = Math.max(10, Math.min(300, parseFloat(ttFigNum(k.deg || "90")) || 90));
      const x1 = cx + r, y1 = cy, x2 = cx + r * Math.cos(deg * D2R), y2 = cy - r * Math.sin(deg * D2R);
      b.fill("M" + cx + " " + cy + "L" + f1(x1) + " " + y1 + "A" + r + " " + r + " 0 " + (deg > 180 ? 1 : 0) + " 0 " + f1(x2) + " " + f1(y2) + "Z", "y");
      b.path("M" + cx + " " + cy + "L" + f1(x1) + " " + y1 + "A" + r + " " + r + " 0 " + (deg > 180 ? 1 : 0) + " 0 " + f1(x2) + " " + f1(y2) + "Z", "w");
      b.arc(cx, cy, 30, 0, deg, "g");
      const mid = deg / 2 * D2R;
      b.text(cx + 54 * Math.cos(mid), cy - 54 * Math.sin(mid) + 5, /°/.test(k.deg || "") || !isNumL(k.deg || "90") ? (k.deg || "") : (k.deg || "90") + "°", "g", 15);
      if (k.r != null) b.text(cx + r / 2, cy + 20, nmv(k.r, "r"), "y", 16, "n");
      b.dot(cx, cy, "y");
      if (a.length) b.text(cx - 14, cy + 20, a[0], "w", 17);
    },
    angle: (b, a, k) => {
      const vx = 70, vy = 172, deg = Math.max(5, Math.min(175, parseFloat(ttFigNum(k.deg || "60")) || 60));
      const L1 = 190, L2 = 160, x2 = vx + L2 * Math.cos(deg * D2R), y2 = vy - L2 * Math.sin(deg * D2R);
      b.line(vx, vy, vx + L1, vy, "w").line(vx, vy, x2, y2, "w");
      if (deg === 90) b.rt(vx, vy, [1, 0], [0, -1], 18, "g"); else b.arc(vx, vy, 42, 0, deg, "g");
      const mid = deg / 2 * D2R, lab = k.name || (isNumL(k.deg || "60") ? (k.deg || "60") + "°" : k.deg);
      b.text(vx + 72 * Math.cos(mid), vy - 72 * Math.sin(mid) + 5, lab, "y", 17);
      b.dot(vx, vy, "w");
      if (a[0]) b.text(vx + L1 + 14, vy + 6, a[0], "w", 17);
      if (a[1]) b.text(vx - 8, vy + 24, a[1], "w", 17);
      if (a[2]) b.text(x2 + 6, y2 - 10, a[2], "w", 17);
    },
    parallel: (b, a, k) => {
      const y1 = 70, y2 = 150, P1 = [170, y1], P2 = [130, y2], ang = Math.atan2(80, 40) / D2R;   /* ~63.4° */
      b.line(25, y1, 275, y1, "w").line(25, y2, 275, y2, "w").line(P2[0] - 33, y2 + 66, P1[0] + 33, y1 - 66, "g");
      b.line(250, y1 - 7, 258, y1, "w").line(258, y1, 250, y1 + 7, "w").line(250, y2 - 7, 258, y2, "w").line(258, y2, 250, y2 + 7, "w");   /* نشانه‌ی موازی */
      const mk = String(k.mark || "alt").toLowerCase();
      const set = mk === "corr" ? [[P1, 0, ang, k.a1], [P2, 0, ang, k.a2]] : mk === "co" ? [[P1, 180, 180 + ang, k.a1], [P2, ang, 180, k.a2]] : mk === "none" ? [] : [[P1, 180, 180 + ang, k.a1], [P2, 0, ang, k.a2]];
      set.forEach((s) => { b.arc(s[0][0], s[0][1], 24, s[1], s[2], "y"); const m = (s[1] + s[2]) / 2 * D2R; b.text(s[0][0] + 44 * Math.cos(m), s[0][1] - 44 * Math.sin(m) + 5, s[3], "y", 15); });
      b.text(24, y1 - 10, nameOf(a, 0, "d₁"), "w", 16).text(24, y2 - 10, nameOf(a, 1, "d₂"), "w", 16).text(P1[0] + 46, y1 - 60, nameOf(a, 2, "t"), "g", 16);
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
      const num = Math.max(0, parseInt(ttFigNum(a[0] || k.n || "1"), 10) || 0), den = Math.max(1, Math.min(12, parseInt(ttFigNum(a[1] || k.d || "2"), 10) || 2)), cx = 150, cy = 98, r = 76;
      const sl = Math.min(num, den);
      for (let i = 0; i < sl; i++) {
        const s = 90 - i * 360 / den, e = 90 - (i + 1) * 360 / den;
        b.fill("M" + cx + " " + cy + "L" + f1(cx + r * Math.cos(s * D2R)) + " " + f1(cy - r * Math.sin(s * D2R)) + "A" + r + " " + r + " 0 " + (360 / den > 180 ? 1 : 0) + " 1 " + f1(cx + r * Math.cos(e * D2R)) + " " + f1(cy - r * Math.sin(e * D2R)) + "Z", "y");
      }
      b.circ(cx, cy, r, "w");
      if (den > 1) for (let i = 0; i < den; i++) { const t = (90 - i * 360 / den) * D2R; b.line(cx, cy, cx + r * Math.cos(t), cy - r * Math.sin(t), "w"); }
      fracTxt(b, cx, 196, num, den);
    },
    frac_bar: (b, a, k) => {
      const num = Math.max(0, parseInt(ttFigNum(a[0] || k.n || "1"), 10) || 0), den = Math.max(1, Math.min(16, parseInt(ttFigNum(a[1] || k.d || "2"), 10) || 2)), x0 = 30, W = 240, y0 = 78, H = 56, w = W / den;
      for (let i = 0; i < Math.min(num, den); i++) b.fill("M" + f1(x0 + i * w) + " " + y0 + "h" + f1(w) + "v" + H + "h" + f1(-w) + "Z", "y");
      b.path("M" + x0 + " " + y0 + "h" + W + "v" + H + "h" + -W + "Z", "w");
      for (let i = 1; i < den; i++) b.line(x0 + i * w, y0, x0 + i * w, y0 + H, "w");
      fracTxt(b, 150, 188, num, den);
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
      for (let i = 1; i <= 12; i++) { const t = (90 - i * 30) * D2R; b.text(cx + (r - 18) * Math.cos(t), cy - (r - 18) * Math.sin(t) + 5, i, "w", 15); }
      for (let i = 0; i < 60; i++) { if (i % 5) { const t = (90 - i * 6) * D2R; b.line(cx + (r - 3) * Math.cos(t), cy - (r - 3) * Math.sin(t), cx + (r - 8) * Math.cos(t), cy - (r - 8) * Math.sin(t), "w"); } }
      const ha = (90 - ((h % 12) * 30 + m * 0.5)) * D2R, ma = (90 - m * 6) * D2R;
      b.line(cx, cy, cx + 40 * Math.cos(ha), cy - 40 * Math.sin(ha), "y").line(cx, cy, cx + 62 * Math.cos(ma), cy - 62 * Math.sin(ma), "g").dot(cx, cy, "w", 4);
    },
  };
  function cuboidFig(b, a, k, W, H, dx, dy, cube) {
    const x0 = 50 + (cube ? 0 : -6), y1 = 196, y0 = y1 - H;
    const F = [[x0, y1], [x0 + W, y1], [x0 + W, y0], [x0, y0]], G = F.map((p) => [p[0] + dx, p[1] + dy]);
    b.poly(F, "w").line(G[3][0], G[3][1], G[2][0], G[2][1], "w").line(G[2][0], G[2][1], G[1][0], G[1][1], "w").line(F[3][0], F[3][1], G[3][0], G[3][1], "w").line(F[2][0], F[2][1], G[2][0], G[2][1], "w").line(F[1][0], F[1][1], G[1][0], G[1][1], "w");
    b.line(F[0][0], F[0][1], G[0][0], G[0][1], "w", 1).line(G[0][0], G[0][1], G[1][0], G[1][1], "w", 1).line(G[0][0], G[0][1], G[3][0], G[3][1], "w", 1);
    if (cube) { if (k.side != null) b.text(x0 + W / 2, y1 + 18, k.side, "y").tick(F[0][0], F[0][1], F[1][0], F[1][1], 1).tick(F[1][0], F[1][1], F[2][0], F[2][1], 1).tick(F[2][0], F[2][1], G[2][0], G[2][1], 1); }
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
  function dvPlace(L, obs, box) {
    const placed = [];
    const order = L.map((l, i) => i).sort((a, b) => (L[b].prio || 0) - (L[a].prio || 0) || a - b);
    order.forEach((idx) => {
      const l = L[idx], w = dvTextW(l.s, l.sz) + 2, h = l.sz * 1.08;
      let best = null;
      const tryAt = (cx, cy, pen) => {
        const r = [cx - w / 2 - 1.5, cy - h / 2 - 1, cx + w / 2 + 1.5, cy + h / 2 + 1];
        let cost = pen;
        for (let i = 0; i < obs.length; i++) { const o = obs[i]; if (o[0] < r[0] - 2 && o[2] < r[0] - 2) continue; cost += dvClip(o, r) * (l.soft ? 0.35 : 1.3); }
        for (let i = 0; i < placed.length; i++) {
          const q = placed[i], ox = Math.min(r[2], q.r[2]) - Math.max(r[0], q.r[0]), oy = Math.min(r[3], q.r[3]) - Math.max(r[1], q.r[1]);
          if (ox > 0 && oy > 0) cost += 40 + ox * oy * 0.7;
        }
        if (box) { if (r[0] < box.x0) cost += (box.x0 - r[0]) * 6; if (r[2] > box.x1) cost += (r[2] - box.x1) * 6; }
        if (!best || cost < best.cost) best = { cost: cost, cx: cx, cy: cy, r: r };
      };
      if (l.fixed) tryAt(l.fixed[0], l.fixed[1], 0);
      else {
        const dirs = l.dirs && l.dirs.length ? l.dirs : [90];
        dirs.forEach((th0, di) => {
          [0, 20, -20, 40, -40, 65, -65, 95, -95, 130, -130, 180].forEach((dth) => {
            [1, 1.7, 2.5].forEach((m) => {
              const th = (th0 + dth) * D2R, ux = Math.cos(th), uy = -Math.sin(th), sup = Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2, d = (l.gap || 6) * m + sup;
              tryAt(l.x + ux * d, l.y + uy * d, Math.abs(dth) * 0.05 + (m - 1) * 3.5 + di * 6);
            });
          });
        });
      }
      placed.push({ r: best.r, i: idx, cx: best.cx, cy: best.cy });
      l.cost = best.cost; L.cost = (L.cost || 0) + best.cost;
      l.cx = best.cx; l.cy = best.cy; l.w = w; l.h = h;
    });
    return L;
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
      b: b, T: fit.T, kx: fit.kx, ky: fit.ky, k: Math.min(fit.kx, fit.ky), fit: fit, L: L, obs: obs, S: S, reg: reg,
      uniform: Math.abs(fit.kx - fit.ky) < 1e-6 * Math.max(fit.kx, fit.ky),
      seg(a, c, col, dash, ex) { b.line(a[0], a[1], c[0], c[1], col, dash); if (ex) b.S; obs.push([a[0], a[1], c[0], c[1]]); },
      poly(sp, col, dash, close) {
        if (sp.length < 2) return;
        b.path("M" + sp.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + (close ? "Z" : ""), col, dash);
        for (let i = 0; i < sp.length - (close ? 0 : 1); i++) { const p = sp[i], q = sp[(i + 1) % sp.length]; obs.push([p[0], p[1], q[0], q[1]]); }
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
    dvPlace(L, obs, box);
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
        const ka = keys.filter((k) => A[k] != null);
        if (ka.length === 2) { const m = keys.find((k) => A[k] == null); sA(m, 180 - A[ka[0]] - A[ka[1]]); }
        let Rr = null;
        keys.forEach((k) => { if (Rr == null && s[k] != null && A[k] != null) Rr = s[k] / Math.sin(A[k] * R); });
        if (Rr != null) keys.forEach((m) => {
          if (A[m] != null && s[m] == null) sS(m, Rr * Math.sin(A[m] * R));
          else if (s[m] != null && A[m] == null) {
            const q = s[m] / Rr;
            if (q <= 1 + 1e-9) {
              let x = Math.asin(Math.min(1, q)) / R;
              const sum = keys.reduce((t, k) => t + (A[k] != null ? A[k] : 0), 0);
              if (sum + x >= 180 - 1e-6) x = 180 - x;   /* حالتِ مبهمِ ضلع-ضلع-زاویه */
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
    if (!hasS && hasA >= 2) tries.unshift([{ c: 1 }, {}]);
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
      for (let i = 0; i < n; i++) {
        const r = r0 + i * 4.2;
        x.b.arc(B[0], B[1], r, a1, a1 + d, col);
        let prev = null;
        for (let j = 0; j <= 6; j++) { const t = (a1 + d * j / 6) * D2R, q = [B[0] + r * Math.cos(t), B[1] - r * Math.sin(t)]; if (prev) x.obs.push([prev[0], prev[1], q[0], q[1]]); prev = q; }
      }
      if (label) {
        const m = (a1 + d / 2) * D2R, r = r0 + (n - 1) * 4.2;
        x.lab({ x: B[0] + Math.cos(m) * r, y: B[1] - Math.sin(m) * r, s: label, sz: 14, c: o.lc || "p", dirs: [a1 + d / 2], gap: 3, soft: false, prio: 1 });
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
      x.lab({ x: M[0], y: M[1], s: text, sz: sz || 15, c: col || "y", dirs: [Math.atan2(-nrm[1], nrm[0]) / D2R], gap: 3.5, prio: 2 });
    });
  }
  function dvTicks(S, p, q, k, col) {
    dvAdd(S, [], (x) => {
      const P = x.T(p), Q = x.T(q), M = V.mid(P, Q), u = V.unit(V.sub(Q, P)), n = [-u[1], u[0]];
      for (let i = 0; i < k; i++) { const o = (i - (k - 1) / 2) * 5.2; const c = [M[0] + u[0] * o, M[1] + u[1] * o]; x.b.line(c[0] + n[0] * 5.5 + u[0] * 1.6, c[1] + n[1] * 5.5 + u[1] * 1.6, c[0] - n[0] * 5.5 - u[0] * 1.6, c[1] - n[1] * 5.5 - u[1] * 1.6, col || "y"); x.obs.push([c[0] + n[0] * 5.5, c[1] + n[1] * 5.5, c[0] - n[0] * 5.5, c[1] - n[1] * 5.5]); }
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
      const onlyBH = hv && hv.n && K.s.a && !K.s.b && !K.s.c && !Object.keys(K.A).length && !K.eq.length;
      if (onlyBH) { coords = [[K.s.a * 0.62, hv.n], [0, 0], [K.s.a, 0]]; }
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
      if (label) { const m = V.mid(v, h), nrm = V.unit([-(v[1] - h[1]), v[0] - h[0]]), cen = x.T(V.cen([Vp, Pp, Qp])), sg = V.dot(nrm, V.sub(m, cen)) >= 0 ? 1 : -1; x.lab({ x: m[0], y: m[1], s: label, sz: 15, c: "g", dirs: [Math.atan2(-nrm[1] * sg, nrm[0] * sg) / D2R], gap: 3, prio: 2 }); }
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
        P = [[-p, 0], [0, -q], [p, 0], [0, q]]; lab[0] = txt(Ks);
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
      const d1 = num(dvK(a, "d1"), 7), d2 = num(dvK(a, "d2"), 4.4); P = [[0, 0], [d2 / 2, d1 * 0.32], [0, d1], [-d2 / 2, d1 * 0.32]]; extra = { kite: true };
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
    if (kind === "rhombus") {
      const O = [0, 0];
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
    if (kind === "parallelogram") { dvTicks(S, P[0], P[1], 1, "y"); dvTicks(S, P[3], P[2], 1, "y"); dvTicks(S, P[1], P[2], 2, "y"); dvTicks(S, P[0], P[3], 2, "y"); }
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
      while (span0 / step * (w2 + 6) > axisPx * 1.02 && guard++ < 8) step *= 2;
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
  /* برای دکمه‌ی کپی: خطِ شکل برداشته می‌شود و فقط توضیحش می‌ماند */
  const ttNoFig = (src) => ttDrawJoin(String(src == null ? "" : src).replace(/\[\[[ \t]*board\b[\s\S]*?(?:\]\]|$)\n?/gi, ""), false).split("\n").map((ln) => { if (ln.indexOf("[[") < 0) return ln; const p = ttFigParse(ln); return p ? (p.bad ? "" : p.cap || "") : ln; }).filter((ln, i, arr) => ln !== "" || (i > 0 && arr[i - 1] !== "")).join("\n");

  /* بلوک‌های چندخطیِ [[draw ... ]] را به یک خطِ واحد تبدیل می‌کند (دستورها با «;» جدا می‌شوند)؛ بلوکِ ناتمام: در حالت زنده کنار گذاشته می‌شود و در حالتِ نهایی تا پایانِ پاراگراف حذف */
  function ttDrawJoin(t, live) {
    t = String(t == null ? "" : t);
    if (!/\[\[\s*(?:draw|رسم|نقاشی)(?![A-Za-z؀-ۿ])/i.test(t)) return t;
    t = t.replace(/```[A-Za-z]*[ \t]*\n(\s*\[\[\s*(?:draw|رسم|نقاشی)(?![A-Za-z؀-ۿ])[\s\S]*?\]\])\s*```/gi, "$1");
    t = t.replace(/`(\[\[\s*(?:draw|رسم|نقاشی)(?![A-Za-z؀-ۿ]))/gi, "$1").replace(/(\]\])`/g, "$1");
    const RE = /\[\[\s*(?:draw|رسم|نقاشی)(?![A-Za-z؀-ۿ])/gi;
    let out = "", pos = 0, m;
    while ((m = RE.exec(t))) {
      const st = m.index, en = t.indexOf("]]", st + 2);
      const lineStart = t.lastIndexOf("\n", st) + 1;
      const before = t.slice(lineStart, st);
      if (en < 0 || t.slice(st, en).split("\n").length > 80 || en - st > 6000) {
        out += t.slice(pos, lineStart);
        if (live) { pos = t.length; break; }
        const nb = /\n[ \t]*\n/.exec(t.slice(st)); pos = nb ? st + nb.index : t.length; RE.lastIndex = pos; continue;
      }
      let body = t.slice(st, en + 2).split("\n").map((l) => l.trim()).filter((l) => l);
      let joined = body[0];
      for (let i = 1; i < body.length; i++) joined += (/^\|/.test(body[i]) || /;\s*$/.test(joined) ? " " : " ; ") + body[i];
      joined = joined.replace(/\s*;\s*\]\]$/, " ]]").replace(/\[\[\s*(draw|رسم|نقاشی)\s*;\s*/i, "[[$1 ");
      out += t.slice(pos, st) + (/\S/.test(before) ? "\n" : "") + joined; pos = en + 2; RE.lastIndex = pos;
    }
    return out + t.slice(pos);
  }
  /* خطِ معادله‌مانند (مثلاً «مساحت = ½ × قاعده × ارتفاع») که نباید وسطش شکسته شود؛ اگر جا نبود خودکار کوچک می‌شود */
  const ttIsEq = (s) => {
    s = String(s).replace(/\*\*|__/g, "").trim();
    if (s.length < 5 || s.length > 96) return false;
    if (!/[=≈≠≤≥<>]/.test(s)) return false;
    if (!/[0-9۰-۹x²³½¼¾√×÷+\-−*\/^%]/i.test(s)) return false;
    if (/[.؟?!؛:،]/.test(s.replace(/[0-9۰-۹]\.[0-9۰-۹]/g, ""))) return false;
    return (s.match(/[آ-ی]{2,}/g) || []).length <= 8;
  };
  function ttFit1(el) {
    el.style.fontSize = "";
    const eq = el.classList.contains("tt-eqline");
    el.classList.remove("tt-wrapok");
    const avail = el.clientWidth;
    if (avail < 60) return;
    let need = 0;
    if (eq) need = el.scrollWidth;
    else {
      const bs = el.querySelectorAll(".katex-html > .base");
      if (bs.length) bs.forEach((x) => { need += x.getBoundingClientRect().width; });
      else need = el.scrollWidth;
    }
    if (!need || need <= avail + 1) return;
    const base = parseFloat(getComputedStyle(el).fontSize) || 16;
    el.style.fontSize = (base * Math.max(0.55, (avail / need) * 0.97)).toFixed(2) + "px";
    if (eq && el.scrollWidth > el.clientWidth + 1) el.classList.add("tt-wrapok");
  }
  function ttFitEq(root) {
    if (!root || !root.querySelectorAll) return;
    try {
      if (root.matches && root.matches(".katex-display,.tt-eqline")) ttFit1(root);
      root.querySelectorAll(".katex-display,.tt-eqline").forEach(ttFit1);
    } catch (e) { /* ignore */ }
  }
  /* فرمول‌ها دیرتر (با رسیدن KaTeX و فونت‌ها) اندازه می‌گیرند؛ چند بار با فاصله دوباره اندازه‌گیری می‌شود */
  function ttFitSoon(root) {
    ttFitEq(root);
    if (window.requestAnimationFrame) requestAnimationFrame(() => ttFitEq(root));
    setTimeout(() => ttFitEq(root), 350);
    setTimeout(() => ttFitEq(root), 1400);
  }
  /* دستورِ نمایش روی تخته؛ فقط به پیامِ آخرِ کاربر (در همان درخواست، بدون ذخیره در گفت‌وگو) اضافه می‌شود */
  const TT_NOIMG = "\n\n[No photo is attached to this message. Photos from earlier messages are no longer visible to you; rely only on their text. Answer only this message and do not answer earlier questions again.]";
  const TT_BD = { board: true, anim: false }, TT_BD_A = { board: true, anim: true };
  const ttBoardMark = (r) => { if (r && r.querySelector && r.querySelector(".tt-fig")) r.classList.add("has-fig"); };
  const TT_BOARD_RULES = "\n\n[Board display rules. Follow silently, never mention them.]\nYour answer is shown on a chalkboard. Write normal Persian Markdown, but:\n1) Every formula on its own short line, one step per line.\n2) Only when a picture truly helps (max 3, none for pure theory) put a drawing block right BEFORE the paragraph it explains:\n[[draw\none statement per line\n| short Persian caption\n]]\nGive only known true data; the program computes the picture, never invent coordinates.\ntri ABC AB=5 BC=6 CA=7 | tri ABC A=40° B=60° c=5 | tri ABC right B | tri ABC iso AB AC\nrect|square|rhombus|parallelogram|trapezoid ABCD w= h= side= base= angle= b1= b2=\ncircle O r=3 | circle O through A | A@30 (on circle) | regpoly 6 | arc|sector|chord|radius|diameter | tangent A O\nangle B A C \"40°\" | right | eq AB CD | parallel AB CD | perp AB CD | dim A B \"5 cm\" | mid M AB | foot H A BC | alt|median|bis A | incircle | circumcircle | inter P AB CD\nnumline 0..489 | mark 3 | open 2 | closed 5 | range 2..5 | ineq x>=3 | jump +2\naxes -4..4 -5..10 grid | fn y=x^2-4 \"label\" dom=0..3 | ineq y>x+1 | area y=x^2 from 0 to 2 | tangent y=x^2 at x=1 | inter y=2x y=x+1 | A(2,3) | dot A coords | reflect ABC axis=y | rotate ABC about=O angle=90 | translate ABC by=(2,-3) | dilate ABC center=O k=2\nbox w= d= h= ABCDEFGH | cube side= | pyramid n=4 h= | prism n=3 h=\nShapes may nest. panel \"title\" starts a side-by-side scene. Else one-line [[fig CODE(args) | caption]] still works: bars(a=1,b=2) pie(a=1,b=2) frac_bar(3,4) table(cols=2,..) circuit lever atom cycle flow venn timeline clock cone cylinder sphere.\nNo LaTeX inside drawings.\n3) When you give the full solution of a question that has ONE clear final result (an exercise, a calculation, a number, the correct option of a multiple-choice question, a short definite fact), end with one separate last line exactly like: جواب نهایی: \\( x = 6 \\) (after the colon only the result; math inside \\( \\)). Write it once, as the very last line, with nothing after it. Do not write it when you only give hints, explain a lesson, summarize, or ask the student a question.";

  /* ظاهرِ تمام‌صفحه‌ی چت، نمایشِ نرمِ متن و عکس‌های پیوست؛ فقط وقتی صفحه‌ی معلم باز می‌شود به صفحه اضافه می‌شود */
  const TT_CSS = [
    "html.tt-chat,html.tt-chat body{height:var(--vvh,100dvh);min-height:0;overflow:hidden;overscroll-behavior:none}",
    "html.tt-chat body{position:fixed;inset-inline:0;top:0;width:100%;transform:translateY(var(--vvt,0px));display:flex;flex-direction:column}",
    ".tt-log>*{flex:none}",
    ".tt-m.err{background:none;padding:0;border:0;border-radius:0;margin:0;animation:none;font-weight:inherit}",
    "html.tt-chat #hero,html.tt-chat #homeSeo,html.tt-chat #siteFoot{display:none !important}",
    "html.tt-chat #app.wrap{flex:1 1 auto;min-height:0;width:100%;max-width:none;margin:0;padding:0;display:flex;flex-direction:column;overflow:hidden;scroll-margin-top:0}",
    "html.tt-chat .tt{flex:1 1 auto;min-height:0;width:100%;max-width:none;margin:0;gap:0}",
    "html.tt-chat .tt-ctx{flex:none;margin:0;border-width:0 0 1px;border-radius:0;padding:8px max(12px,calc((100% - 820px)/2))}",
    "html.tt-chat .tt-box{flex:1 1 auto;min-height:0;height:auto;border:0;border-radius:0;display:flex;flex-direction:column}",
    ".tt-logw{position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column}",
    "html.tt-chat .tt-log{flex:1 1 auto;min-height:0;overflow-anchor:none;padding:16px max(14px,calc((100% - 820px)/2))}",
    "html.tt-chat .tt-att{padding-inline:max(12px,calc((100% - 820px)/2))}",
    "html.tt-chat .tt-in{padding:10px max(12px,calc((100% - 820px)/2)) calc(10px + env(safe-area-inset-bottom,0px))}",
    "html.tt-chat .tt-b{max-width:min(92%,680px)}",
    "@media (min-width:1100px){html.tt-chat.tt-side-on #app.wrap{padding:0 0 0 272px}}",
    ".tt-empty h2{margin:6px 0 2px}",
    ".tt-empty p.tt-price{margin:0;font-size:.78rem;color:var(--muted);line-height:1.6}",
    ".tt-fd{animation:ttFd .46s ease-out both}",
    "@keyframes ttFd{from{opacity:0}to{opacity:1}}",
    "@media (prefers-reduced-motion:reduce){.tt-fd{animation:none}}",
    ".tt-down{position:absolute;inset-inline:0;bottom:10px;margin-inline:auto;width:40px;height:40px;border-radius:50%;border:1px solid var(--line);background:var(--surface-solid);color:var(--accent-2);display:grid;place-items:center;cursor:pointer;box-shadow:var(--shadow);padding:0;-webkit-tap-highlight-color:transparent}",
    ".tt-down[hidden]{display:none}.tt-down svg{width:20px;height:20px}",
    ".tt-pic-b{display:block;padding:0;border:0;border-radius:12px;background:rgba(255,255,255,.2);cursor:zoom-in;overflow:hidden;line-height:0;font:inherit}",
    ".tt-pic-b.ld{min-width:88px;min-height:88px;background:linear-gradient(110deg,rgba(255,255,255,.12) 30%,rgba(255,255,255,.3) 50%,rgba(255,255,255,.12) 70%) 0 0/200% 100%;animation:ttSh 1.2s linear infinite}",
    ".tt-pic-b.gone{cursor:default;min-width:88px;min-height:88px;display:grid;place-items:center;font-size:.7rem;line-height:1.5;padding:6px;color:inherit;opacity:.8}",
    "@keyframes ttSh{to{background-position:-200% 0}}",
    ".tt-lb{position:fixed;inset:0;z-index:300;background:rgba(5,25,19,.86);display:grid;place-items:center;padding:16px;cursor:zoom-out}",
    ".tt-lb img{max-width:100%;max-height:100%;border-radius:12px;background:#fff;object-fit:contain}",
    ".tt-lb-x{position:absolute;inset-block-start:14px;inset-inline-end:14px;width:42px;height:42px;border-radius:50%;border:0;background:rgba(255,255,255,.92);color:#0b3427;display:grid;place-items:center;cursor:pointer;padding:0}",
    ".tt-lb-x svg{width:16px;height:16px}",
    /* تخته‌ی معلم */
    ".tt-fig{margin:0;text-align:center}",
    ".tt-fig svg{display:block;width:100%;height:auto;max-width:340px;margin-inline:auto;overflow:visible}",
    ".tt-fig figcaption{margin-top:4px;font-size:.88em;line-height:1.85;color:#E4E2D2}",
    ".tt-fg .c{fill:none;stroke-width:3.1;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;opacity:0;animation:ttDraw .75s ease-out var(--d,0s) both}",
    ".tt-fg .c.d{stroke-width:2.4;stroke-dasharray:7 7;stroke-dashoffset:0;animation:ttFadeIn .5s ease-out var(--d,0s) both}",
    ".tt-fg .fl{stroke:none;fill-opacity:.2;opacity:0;animation:ttFadeIn .6s ease-out var(--d,0s) both}",
    ".tt-fg .t{unicode-bidi:plaintext;font-family:inherit;font-size:16px;font-weight:700;text-anchor:middle;stroke:none;opacity:0;animation:ttFadeIn .5s ease-out var(--d,0s) both}",
    ".tt-fg .t.n{direction:ltr;unicode-bidi:embed}.tt-fg .t.ea{text-anchor:end}.tt-fg .t.sa{text-anchor:start}.tt-fg .t.n.ea{text-anchor:start}.tt-fg .t.n.sa{text-anchor:end}",
    ".tt-fg .dt{stroke:none;opacity:0;animation:ttFadeIn .4s ease-out var(--d,0s) both}",
    ".tt-fg.still *{animation:none !important;opacity:1}",
    ".tt-fg.still .c{stroke-dashoffset:0}",
    ".tt-fg .c.w{stroke:#F3F1E4}.tt-fg .c.y{stroke:#F6D86B}.tt-fg .c.g{stroke:#9FE0C2}.tt-fg .c.p{stroke:#F4A6A0}.tt-fg .c.b{stroke:#9CCBFF}",
    ".tt-fg .t.w,.tt-fg .dt.w{fill:#F3F1E4}.tt-fg .t.y,.tt-fg .dt.y{fill:#F6D86B}.tt-fg .t.g,.tt-fg .dt.g{fill:#9FE0C2}.tt-fg .t.p,.tt-fg .dt.p{fill:#F4A6A0}.tt-fg .t.b,.tt-fg .dt.b{fill:#9CCBFF}",
    ".tt-fg .fl.w{fill:#F3F1E4}.tt-fg .fl.y{fill:#F6D86B}.tt-fg .fl.g{fill:#9FE0C2}.tt-fg .fl.p{fill:#F4A6A0}.tt-fg .fl.b{fill:#9CCBFF}",
    ".tt-fg .rg{filter:url(#ttRough)}",
    ".tt-nofx .tt-fg .rg{filter:none}",
    "@keyframes ttDraw{0%{stroke-dashoffset:1;opacity:0}4%{opacity:1}100%{stroke-dashoffset:0;opacity:1}}",
    "@keyframes ttFadeIn{from{opacity:0}to{opacity:1}}",
    "@media (prefers-reduced-motion:reduce){.tt-fg *{animation:none !important;opacity:1}.tt-fg .c{stroke-dashoffset:0}}",
    ".tt-fg .c.th{stroke-width:2}",
    ".tt-fg .c.tk{stroke-width:5.6}",
    ".tt-fg .c.mn{stroke-width:1.5}",
    ".tt-fg .c.w.mn{stroke:rgba(243,241,228,.72)}",
    ".tt-fg .c.gr{stroke-width:1.1;stroke:rgba(243,241,228,.2)}",
    "html.tt-chat .tt-box{width:calc(100% - 20px);max-width:1120px;margin:8px auto 0;padding:10px 10px 0;border-radius:18px 18px 0 0;background:url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='700'%20height='260'%3E%3Cfilter%20id='n'%20x='0'%20y='0'%20width='100%25'%20height='100%25'%3E%3CfeTurbulence%20type='fractalNoise'%20baseFrequency='.006%20.2'%20numOctaves='4'%20seed='7'%20stitchTiles='stitch'/%3E%3CfeColorMatrix%20values='0%200%200%200%20.12%20%200%200%200%200%20.055%20%200%200%200%200%20.01%20%200%200%200%201.7%20-.62'/%3E%3C/filter%3E%3Crect%20width='100%25'%20height='100%25'%20filter='url%28%23n%29'%20opacity='0.85'/%3E%3C/svg%3E\"),url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='640'%20height='240'%3E%3Cfilter%20id='n'%20x='0'%20y='0'%20width='100%25'%20height='100%25'%3E%3CfeTurbulence%20type='fractalNoise'%20baseFrequency='.01%20.45'%20numOctaves='3'%20seed='11'%20stitchTiles='stitch'/%3E%3CfeColorMatrix%20values='0%200%200%200%201%20%200%200%200%200%20.84%20%200%200%200%200%20.58%20%200%200%200%201.5%20-.78'/%3E%3C/filter%3E%3Crect%20width='100%25'%20height='100%25'%20filter='url%28%23n%29'%20opacity='0.55'/%3E%3C/svg%3E\"),linear-gradient(90deg,rgba(255,225,185,.16) 0,transparent 4%,transparent 96%,rgba(0,0,0,.22) 100%),linear-gradient(180deg,#bd8650 0,#9a6431 14px,#7e4f26 52%,#6a4220 100%);box-shadow:0 0 0 1px rgba(36,17,4,.7),0 20px 42px -22px rgba(30,16,4,.9),inset 0 2px 0 rgba(255,228,190,.45),inset 0 3px 0 rgba(0,0,0,.10),inset 2px 0 0 rgba(255,225,185,.16),inset -2px 0 0 rgba(0,0,0,.22);overflow:hidden}",
    "html.tt-chat .tt-logw{border-radius:9px 9px 0 0;overflow:hidden;box-shadow:0 0 0 2px rgba(22,10,2,.85),0 0 0 3px rgba(255,226,186,.20),0 3px 10px 3px rgba(0,0,0,.38)}",
    "html.tt-chat .tt-logw::after{content:\"\";position:absolute;inset:0;pointer-events:none;z-index:2;border-radius:inherit;box-shadow:inset 0 0 90px rgba(0,0,0,.66),inset 0 -26px 28px -18px rgba(255,255,240,.10),inset 0 -26px 28px -18px rgba(255,255,240,.10),inset 0 1px 0 rgba(255,255,255,.18),inset 0 0 0 1px rgba(0,0,0,.45)}",
    "html.tt-chat .tt-log{color:#F3F1E4;font-size:1.02rem;gap:20px;padding:20px max(16px,3.2%) 28px;background:url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='300'%20height='300'%3E%3Cfilter%20id='n'%20x='0'%20y='0'%20width='100%25'%20height='100%25'%3E%3CfeTurbulence%20type='fractalNoise'%20baseFrequency='.9'%20numOctaves='3'%20seed='3'%20stitchTiles='stitch'/%3E%3CfeColorMatrix%20values='0%200%200%200%201%20%200%200%200%200%201%20%200%200%200%200%201%20%200%200%200%201.1%20-.35'/%3E%3C/filter%3E%3Crect%20width='100%25'%20height='100%25'%20filter='url%28%23n%29'%20opacity='0.12'/%3E%3C/svg%3E\"),linear-gradient(112deg,transparent 0 30%,rgba(255,255,230,.085) 38%,rgba(255,255,230,.02) 52%,transparent 60%),radial-gradient(65% 32% at 15% 8%,rgba(255,255,235,.13),transparent 70%),radial-gradient(120% 95% at 30% 6%,#316049 0,#244C3C 52%,#16301F 100%)}",
    "html.tt-chat .tt-down{z-index:3;inset-inline:auto;left:16px;right:auto;margin:0;bottom:14px;width:38px;height:38px;border:0;background:rgba(17,40,32,.95);color:#F3F1E4;box-shadow:0 3px 10px rgba(0,0,0,.5)}",
    "html.tt-chat .tt-m.me{justify-content:flex-start}",
    "html.tt-chat .tt-m.me .tt-b{background:transparent;color:#F3F1E4;border:2px solid rgba(243,241,228,.55);border-radius:14px 16px 12px 15px/15px 12px 16px 13px;padding:6px 16px;max-width:min(78%,640px);line-height:1.9}",
    "html.tt-chat .tt-m.me:not(:first-child){padding-top:18px;margin-top:2px;border-top:2px dashed rgba(243,241,228,.16)}",
    "html.tt-chat .tt-m.ai{flex-direction:column;align-items:stretch;gap:0;position:relative}",
    "html.tt-chat .tt-m.ai .tt-av{display:none}",
    "html.tt-chat .tt-m.ai .tt-b{max-width:none;width:100%;padding:0;border:0;border-radius:0;background:transparent;color:#F3F1E4}",
    "html.tt-chat .tt-m.ai .tt-cp{align-self:flex-end;margin:2px 0 0;color:#F3F1E4;opacity:.5}",
    "html.tt-chat .tt-m.ai .tt-cp:hover,html.tt-chat .tt-m.ai .tt-cp:focus-visible{opacity:1;background:rgba(243,241,228,.14)}",
    "html.tt-chat .tt-m.err .tt-b{color:#ffb4a9;border:2px dashed #ffb4a9;padding:8px 14px;border-radius:14px}",
    "html.tt-chat .tt-dots i{background:#F3F1E4}",
    "html.tt-chat .tt-inc{color:#E4E2D2;border-top:2px dashed rgba(243,241,228,.25)}",
    "html.tt-chat .tt-empty h2{color:#fff}",
    "html.tt-chat .tt-empty p,html.tt-chat .tt-empty p.tt-price{color:rgba(243,241,228,.78)}",
    "html.tt-chat .tt-md{line-height:2.05;font-size:1.04rem;display:flow-root}",
    "html.tt-chat .tt-md strong{color:#F6D86B;font-weight:800}",
    "html.tt-chat .tt-md em{color:#9FE0C2;font-style:normal}",
    "html.tt-chat .tt-md .tt-h{display:inline-block;margin:.55em 0 .4em;padding-bottom:.1em;font-size:1.22rem;font-weight:800;color:#fff;border-bottom:3px solid #F6D86B}",
    "html.tt-chat .tt-md code{background:rgba(243,241,228,.14);color:#F6D86B}",
    "html.tt-chat .tt-md pre{background:rgba(0,0,0,.28);border-radius:10px;padding:8px 12px;overflow-x:auto}",
    "html.tt-chat .tt-md hr{border-top:2px dashed rgba(243,241,228,.25)}",
    "html.tt-chat .tt-md blockquote{margin:.4em 0 .7em;padding:.1em .9em;border-inline-start:3px solid #9FE0C2;color:#E4E2D2}",
    "html.tt-chat .tt-md li::marker{color:#9FE0C2}",
    "html.tt-chat .tt-md a{color:#9CCBFF}",
    "html.tt-chat .tt-md .tt-tbl th,html.tt-chat .tt-md .tt-tbl td{border-color:rgba(243,241,228,.4)}",
    "html.tt-chat .tt-md .tt-tbl th{background:rgba(243,241,228,.1);color:#F6D86B}",
    "html.tt-chat .tt-rawm{color:#cfe8dc}",
    "html.tt-chat .tt-md .katex-display{overflow-x:auto;overflow-y:hidden;padding:.15em 0;margin:.35em 0 .6em}",
    "html.tt-chat .tt-md .tt-eqline{margin:.2em 0 .55em;font-size:1.14em;font-weight:700;color:#fff;white-space:nowrap}",
    "html.tt-chat .tt-md .tt-eqline.tt-wrapok{white-space:normal}",
    "html.tt-chat .tt-md .tt-dm{margin:.1em 0 .4em}",
    "html.tt-chat .tt-md.has-fig>.tt-fig{float:left;clear:left;width:41%;margin:2px 0 16px}",
    "html.tt-chat .tt-md.has-fig>:not(.tt-fig):not(.tt-tail),html.tt-chat .tt-md.has-fig>.tt-tail>*{margin-left:46%}",
    "@media (max-width:720px){",
    "html.tt-chat .tt-box{width:calc(100% - 12px);margin-top:4px;padding:6px 6px 0;border-radius:12px 12px 0 0}",
    "html.tt-chat .tt-log{padding:14px 12px 22px;gap:16px;font-size:1rem}",
    "html.tt-chat .tt-md.has-fig>.tt-fig{float:none;width:min(100%,330px);margin:6px auto 16px}",
    "html.tt-chat .tt-md.has-fig>:not(.tt-fig):not(.tt-tail),html.tt-chat .tt-md.has-fig>.tt-tail>*{margin-left:0}",
    "}",
    "html.tt-chat .tt-att{padding:6px 14px;background:#6d4524;border-top:0;color:#F3F1E4}",
    "html.tt-chat .tt-att>span{color:#f0e2cc}",
    "html.tt-chat .tt-in{position:relative;gap:10px;padding:25px 6px calc(12px + env(safe-area-inset-bottom,0px));border-top:0;background:transparent}",
    "html.tt-chat .tt-in::before{content:\"\";position:absolute;inset-inline:-6px;top:9px;height:12px;border-radius:3px;background:url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='640'%20height='240'%3E%3Cfilter%20id='n'%20x='0'%20y='0'%20width='100%25'%20height='100%25'%3E%3CfeTurbulence%20type='fractalNoise'%20baseFrequency='.01%20.45'%20numOctaves='3'%20seed='11'%20stitchTiles='stitch'/%3E%3CfeColorMatrix%20values='0%200%200%200%201%20%200%200%200%200%20.84%20%200%200%200%200%20.58%20%200%200%200%201.5%20-.78'/%3E%3C/filter%3E%3Crect%20width='100%25'%20height='100%25'%20filter='url%28%23n%29'%20opacity='0.55'/%3E%3C/svg%3E\"),linear-gradient(#d8a468 0,#b07a43 40%,#8a5a2e 78%,#6f4623 100%);box-shadow:0 2px 3px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,236,205,.5),inset 0 -1px 0 rgba(0,0,0,.28);pointer-events:none}",
    "html.tt-chat .tt-in::after{content:\"\";position:absolute;top:-2px;inset-inline:0;height:28px;pointer-events:none;background:url(\"data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='118'%20height='28'%20viewBox='0%200%20118%2028'%3E%3Cdefs%3E%3Cfilter%20id='b'%3E%3CfeGaussianBlur%20stdDeviation='1.2'/%3E%3C/filter%3E%3C/defs%3E%3Cg%20filter='url%28%23b%29'%20fill='%231a0d03'%20opacity='.4'%3E%3Cellipse%20cx='30'%20cy='19.4'%20rx='25'%20ry='1.9'/%3E%3Cellipse%20cx='88'%20cy='19.4'%20rx='27'%20ry='1.9'/%3E%3C/g%3E%3Cdefs%3E%3ClinearGradient%20id='g1'%20x1='0'%20y1='0'%20x2='0'%20y2='1'%3E%3Cstop%20offset='0'%20stop-color='%23FFF0A0'/%3E%3Cstop%20offset='.4'%20stop-color='%23F7D75E'/%3E%3Cstop%20offset='.8'%20stop-color='%23DDB63C'/%3E%3Cstop%20offset='1'%20stop-color='%23B08F22'/%3E%3C/linearGradient%3E%3C/defs%3E%0A%3Cg%20transform='rotate%28-2%2030%2011.2%29'%3E%3Crect%20x='4.0'%20y='6.299999999999999'%20width='52'%20height='9.8'%20rx='2.70'%20fill='url%28%23g1%29'/%3E%3Crect%20x='6.2'%20y='7.099999999999999'%20width='47.6'%20height='1.1'%20rx='.55'%20fill='%23fff'%20opacity='.65'/%3E%3Crect%20x='52.6'%20y='6.299999999999999'%20width='3.4'%20height='9.8'%20rx='2.70'%20fill='%23000'%20opacity='.10'/%3E%3C/g%3E%3Cdefs%3E%3ClinearGradient%20id='g2'%20x1='0'%20y1='0'%20x2='0'%20y2='1'%3E%3Cstop%20offset='0'%20stop-color='%23FFFFFF'/%3E%3Cstop%20offset='.4'%20stop-color='%23F5F2E7'/%3E%3Cstop%20offset='.8'%20stop-color='%23DCD7C5'/%3E%3Cstop%20offset='1'%20stop-color='%23B9B4A0'/%3E%3C/linearGradient%3E%3C/defs%3E%0A%3Cg%20transform='rotate%281.8%2088%2011.4%29'%3E%3Crect%20x='59.0'%20y='6.5'%20width='58'%20height='9.8'%20rx='2.70'%20fill='url%28%23g2%29'/%3E%3Crect%20x='61.2'%20y='7.3'%20width='53.6'%20height='1.1'%20rx='.55'%20fill='%23fff'%20opacity='.65'/%3E%3Crect%20x='113.6'%20y='6.5'%20width='3.4'%20height='9.8'%20rx='2.70'%20fill='%23000'%20opacity='.10'/%3E%3C/g%3E%3C/svg%3E\") no-repeat right 14px top 0/118px 28px}",
    "html.tt-chat .tt-in textarea{background:rgba(24,14,5,.46);color:#F3F1E4;border:2px solid rgba(243,241,228,.32);box-shadow:inset 0 2px 6px rgba(0,0,0,.4)}",
    "html.tt-chat .tt-in textarea::placeholder{color:rgba(243,241,228,.62)}",
    "html.tt-chat .tt-in textarea:focus{outline:0;border-color:#F6D86B}",
    "html.tt-chat .tt-in .chat-send{background:#F6D86B;color:#3a2a10;box-shadow:0 3px 0 #b8982f}",
    "html.tt-chat .tt-in .chat-send.stop{background:#c0392b;color:#fff;box-shadow:0 3px 0 #8a2a20}",
    "html.tt-chat .tt-in .tt-clip{background:rgba(24,14,5,.4);color:#F3F1E4;border:2px solid rgba(243,241,228,.32)}",
    ".tt-msel{font:inherit;font-size:.78rem;padding:.3rem .5rem;border-radius:.6rem;border:1px solid rgba(0,0,0,.18);background:#fff;color:#1b3a2d;max-width:9.5rem}",
    ".tt-md .tt-ans{margin:1.1em 0 .7em;text-align:center}",
    ".tt-md .tt-ans-in{display:flex;align-items:center;justify-content:center;gap:12px;width:100%}",
    ".tt-md .tt-ans-l{flex:none;color:#F6D86B;font-weight:900;font-size:1.05rem}",
    ".tt-md .tt-ans-v{position:relative;flex:0 1 auto;min-width:2.4em;font-size:1.32rem;font-weight:900;line-height:1.8;color:#fff;padding:0 6px 2px;overflow-wrap:anywhere}",
    ".tt-md .tt-ans.long .tt-ans-v{font-size:1.08rem;font-weight:800;line-height:2}",
    ".tt-md .tt-ans-v strong,.tt-md .tt-ans-v em{color:#fff}",
    ".tt-md .tt-ans-ul{position:absolute;left:-8px;right:-8px;bottom:-12px;width:calc(100% + 16px);height:18px;overflow:visible;pointer-events:none}",
    ".tt-md .tt-ans-tk{flex:none;width:34px;height:34px;overflow:visible}",
    ".tt-ans-an path{stroke-dasharray:100;stroke-dashoffset:100;animation:ttAnsD .45s ease-out .1s forwards}",
    ".tt-ans-an .tt-ans-ul path+path{animation-delay:.3s}",
    ".tt-ans-an .tt-ans-tk path{animation-delay:.55s;animation-duration:.35s}",
    "@keyframes ttAnsD{to{stroke-dashoffset:0}}",
    "@media (prefers-reduced-motion:reduce){.tt-ans-an path{animation:none;stroke-dashoffset:0}}",
    "html.tt-nofx .tt-ans svg g{filter:none}",
    "html.tt-nofx .tt-ans-an path{animation:none;stroke-dashoffset:0}",
  ].join("\n");
  let ttCssOn = false;
  const ttCss = () => {
    if (ttCssOn) return;
    ttCssOn = true;
    const el = document.createElement("style");
    el.id = "ttCss";
    el.textContent = TT_CSS;
    document.head.appendChild(el);
  };

  /* نمایش متنِ پاسخ (Markdown ساده + فرمول‌های ریاضی) بدون innerHTML خام
     live=true: متنِ نیمه‌تمام (در حال استریم) است؛ کدِ باز مانده بسته فرض می‌شود */
  /* خطِ «جواب نهایی: …» در پاسخ معلم: کنارش تیک و زیرش دو خطِ گچی (طرح D)؛ هوش مصنوعی فقط وقتی این خط را می‌نویسد که سؤال یک جوابِ آخرِ مشخص دارد */
  const TT_ANS_RE = /^\s*(?:[\u2705\u2714\u2611]\uFE0F?\s*)?(\*\*|__)?\s*(?:جواب|پاسخ)(?:\s|\u200c)*(?:نهایی|آخر)\s*(\*\*|__)?\s*[:\uFF1A]\s*(\*\*|__)?\s*/;
  const ttAnsLine = (line) => {
    const m = TT_ANS_RE.exec(line);
    if (!m) return null;
    let rest = line.slice(m[0].length);
    if (m[1] && !m[2] && !m[3]) rest = rest.replace(/\s*(\*\*|__)\s*$/, "");   /* «**جواب نهایی: ۶**» */
    rest = rest.replace(/^\s*(\*\*|__)\s*$/, "").trim();
    return rest ? rest : null;
  };
  const ttAnsHtml = (vh, an, long) => '<div class="tt-ans' + (an ? " tt-ans-an" : "") + (long ? " long" : "") + '"><span class="tt-ans-in"><span class="tt-ans-l">جواب:</span><span class="tt-ans-v">' + vh +
    '<svg class="tt-ans-ul" viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true" focusable="false"><g filter="url(#ttRough)" fill="none" stroke="#F6D86B" stroke-width="3.2" stroke-linecap="round"><path pathLength="100" d="M2 5 C30 3 70 4 98 6"/><path pathLength="100" d="M6 13 C34 11 66 12 94 14"/></g></svg></span>' +
    '<svg class="tt-ans-tk" viewBox="0 0 34 34" aria-hidden="true" focusable="false"><g filter="url(#ttRough)" fill="none" stroke="#8EE3B8" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path pathLength="100" d="M5 18 L13 26 L29 7"/></g></svg></span></div>';

  function ttMd(src, live, opt) {
    const bd = !!(opt && opt.board), anim = !!(opt && opt.anim);   /* ویژگی‌های تخته فقط برای معلم */
    const P = "", Q = "", R = "";
    let t = String(src == null ? "" : src).replace(/\r\n?/g, "\n");
    if (bd && /\[\[[ \t]*board\b/i.test(t)) t = t.replace(/\[\[[ \t]*board\b[\s\S]*?(?:\]\]|$)\n?/gi, "");   /* باقیمانده‌ی تخته‌ی آزمایشیِ حذف‌شده: نشان داده نمی‌شود */
    if (bd) t = ttDrawJoin(t, live);
    if (bd) t = t.replace(/^[ \t]*`(\[\[[^\n]*\]\])`[ \t]*$/gm, "$1");   /* خطِ شکل که داخل بک‌تیک آمده */
    /* ۱) بلوک‌های کد (اول از همه تا چیزی داخلشان دستکاری نشود) */
    const codes = [];
    if (live && ((t.match(/^[ \t]*```/gm) || []).length % 2) === 1) t += "\n```";
    t = t.replace(/```[^\n]*\n?([\s\S]*?)```/g, (m, c) => { codes.push(c.replace(/\n$/, "")); return "\n" + P + (codes.length - 1) + P + "\n"; });
    /* ۲) کدِ درون‌خطی */
    const icodes = [];
    t = t.replace(/`([^`\n]+)`/g, (m, c) => { icodes.push(c); return Q + (icodes.length - 1) + Q; });
    /* ۳) فرمول‌ها (\( \) و \[ \] و $…$ و $$…$$ که واقعاً فرمول باشند) */
    if (live) {   /* فرمولِ نیمه‌نوشته نشان داده نمی‌شود (LaTeX خام در متن راست‌به‌چپ به‌هم می‌ریزد) */
      const o1 = t.lastIndexOf("\\["); if (o1 >= 0 && t.indexOf("\\]", o1) < 0) t = t.slice(0, o1);
      const o2 = t.lastIndexOf("\\("); if (o2 >= 0 && t.indexOf("\\)", o2) < 0) t = t.slice(0, o2);
      t = t.replace(/\\$/, "");
    }
    const maths = [];
    t = normalizeMath(t).replace(/\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/g, (m) => { maths.push(m); return R + (maths.length - 1) + R; });
    t = faFix(t);
    const inline = (x) => {
      let h = esc(x);
      h = h.replace(/\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/g, (m, a1, b1) => "<strong>" + (a1 || b1) + "</strong>");
      h = h.replace(/(^|[\s(،؛:])\*([^*\n]+?)\*(?=$|[\s).،؛:!؟?])/g, "$1<em>$2</em>");
      return h;
    };
    const dig = (n) => String(n).replace(/[۰-۹]/g, (c) => "۰۱۲۳۴۵۶۷۸۹".indexOf(c));
    const lines = t.split("\n");
    const out = [];
    let para = [], list = null;
    const li = (it) => "<li>" + it.lines.map(inline).join("<br>") + (it.sub && it.sub.length ? "<" + it.sub[0].t + ">" + it.sub.map((x) => "<li>" + inline(x.c) + "</li>").join("") + "</" + it.sub[0].t + ">" : "") + "</li>";
    const flushP = () => {
      if (!para.length) return;
      if (bd && !live && para.length === 1) { const an = ttAnsLine(para[0]); if (an !== null) { out.push(ttAnsHtml(inline(an), anim, an.replace(/\d+/g, "x").length > 28)); para = []; return; } }   /* جوابِ آخر: طرح D */
      let cls = "";
      if (bd && para.length === 1) {
        const one = para[0].trim(), mm = new RegExp("^" + R + "(\\d+)" + R + "$").exec(one);
        if (mm) { const mt = maths[+mm[1]]; if (mt.indexOf("\\(") === 0) maths[+mm[1]] = "\\[" + mt.slice(2, -2) + "\\]"; cls = ' class="tt-dm"'; }   /* خطی که فقط یک فرمول است، فرمولِ مستقل (قابل کوچک‌شدن) */
        else if (ttIsEq(one.replace(new RegExp(R + "\\d+" + R, "g"), "x"))) cls = ' class="tt-eqline"';
      }
      out.push("<p" + cls + ">" + para.map(inline).join("<br>") + "</p>"); para = [];
    };
    const flushL = () => { if (list) { out.push("<" + list.t + (list.t === "ol" && list.start > 1 ? ' start="' + list.start + '"' : "") + ">" + list.items.map(li).join("") + "</" + list.t + ">"); list = null; } };
    const BUL = /^(\s*)[-*•]\s+(.+)$/, NUM = /^(\s*)(\d+|[۰-۹]+)[.)\-]\s+(.+)$/;
    const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      let m;
      if (/^\s*$/.test(ln)) { flushP(); if (list) list.gap = true; continue; }
      if (bd && ln.indexOf("[[") >= 0 && /^\s*(?:[-*•>]\s*)?`?\[\[/.test(ln)) {   /* خطِ شکلِ تخته */
        if (live) { flushP(); flushL(); continue; }   /* در حال نوشتن: شکل تا ثابت‌شدنِ پاراگراف نشان داده نمی‌شود */
        const fgp = ttFigParse(ln);
        if (fgp) {
          flushP(); flushL();
          if (!fgp.bad) { const fh = ttFigHtml(fgp, !anim); if (fh) out.push(fh); else if (fgp.cap) out.push("<p>" + inline(fgp.cap) + "</p>"); }
          else ttFigWarn(ln, "malformed figure line");
          continue;
        }
      }   /* لیست با خط خالی تمام نمی‌شود؛ اگر آیتم بعدی هم‌نوع بود ادامه می‌یابد */
      if ((m = new RegExp("^\\s*" + P + "(\\d+)" + P + "\\s*$").exec(ln))) { flushP(); flushL(); out.push("<pre><code>" + esc(codes[+m[1]]) + "</code></pre>"); continue; }
      if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(ln) && !BUL.test(ln)) { flushP(); flushL(); out.push("<hr>"); continue; }
      if ((m = /^\s{0,3}(#{1,4})\s+(.+)$/.exec(ln))) { flushP(); flushL(); out.push('<h4 class="tt-h">' + inline(m[2].replace(/\s*#+\s*$/, "")) + "</h4>"); continue; }
      if (ln.indexOf("|") >= 0 && i + 1 < lines.length && SEP.test(lines[i + 1]) && lines[i + 1].indexOf("-") >= 0) {
        flushP(); flushL();
        const head = cells(ln); let j = i + 2; const rows = [];
        while (j < lines.length && lines[j].indexOf("|") >= 0 && !/^\s*$/.test(lines[j])) { rows.push(cells(lines[j])); j++; }
        out.push('<div class="tt-tbl"><table><thead><tr>' + head.map((c) => "<th>" + inline(c) + "</th>").join("") + "</tr></thead><tbody>" +
          rows.map((r) => "<tr>" + head.map((_, k) => "<td>" + inline(r[k] || "") + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>");
        i = j - 1; continue;
      }
      if ((m = /^\s*>\s?(.*)$/.exec(ln))) { flushP(); flushL(); out.push("<blockquote>" + inline(m[1]) + "</blockquote>"); continue; }
      const mb = BUL.exec(ln), mn = mb ? null : NUM.exec(ln);
      if (mb || mn) {
        const indent = (mb ? mb[1] : mn[1]).replace(/\t/g, "    ").length;
        const kind = mb ? "ul" : "ol", text = mb ? mb[2] : mn[3];
        if (list && indent >= 2 && list.items.length) {   /* زیرلیست (یک سطح) */
          const last = list.items[list.items.length - 1];
          (last.sub = last.sub || []).push({ t: kind, c: text });
          list.gap = false; continue;
        }
        flushP();
        if (!list || list.t !== kind) { flushL(); list = { t: kind, items: [], start: mn ? +dig(mn[2]) || 1 : 1 }; }
        list.items.push({ lines: [text] }); list.gap = false;
        continue;
      }
      if (list && /^\s{2,}\S/.test(ln) && !list.gap) { list.items[list.items.length - 1].lines.push(ln.trim()); continue; }   /* ادامه‌ی آیتم با تورفتگی */
      flushL(); para.push(ln);
    }
    flushP(); flushL();
    return out.join("")
      .replace(new RegExp(R + "(\\d+)" + R, "g"), (m, k) => (live ? '<span class="tt-rawm" dir="ltr">' + esc(maths[+k]) + "</span>" : esc(maths[+k])))
      .replace(new RegExp(Q + "(\\d+)" + Q, "g"), (m, k) => "<code>" + esc(icodes[+k]) + "</code>")
      .replace(new RegExp(P + "(\\d+)" + P, "g"), (m, k) => "<code>" + esc(codes[+k]) + "</code>");
  }

  /* در متنِ در حال استریم: تا کجا «پاراگرافِ تمام‌شده» است؟ (مرزِ امن = خط خالی بیرون از کد و فرمولِ باز). فقط از from به بعد بررسی می‌شود */
  function ttSplit(text, from) {
    let pos = from, fence = false, lastCut = from, open = 0, prevItem = false, drawOpen = 0;
    const ITEM = /^\s*(?:[-*•]|\d+[.)\-]|[۰-۹]+[.)\-])\s+\S/;
    while (pos < text.length) {
      let e = text.indexOf("\n", pos);
      const last = e < 0;
      if (last) e = text.length;
      const ln = text.slice(pos, e);
      if (/^[ \t]*```/.test(ln)) { fence = !fence; prevItem = false; }
      else if (!fence) {
        if (drawOpen) { if (ln.indexOf("]]") >= 0 || ++drawOpen > 80) drawOpen = 0; }
        else if (/\[\[\s*(?:draw|رسم|نقاشی)(?![A-Za-z\u0600-\u06FF])/i.test(ln) && ln.indexOf("]]") < 0) drawOpen = 1;
        open += (ln.split("\\[").length - 1) - (ln.split("\\]").length - 1);
        if ((ln.split("$$").length - 1) % 2) open += open > 0 ? -1 : 1;
        if (/^\s*$/.test(ln)) {
          if (open <= 0 && !last && !drawOpen) {
            /* بین دو آیتمِ یک لیست خط خالی باشد، لیست را نشکن (تا شماره‌ها و فاصله‌ها مثلِ رندر کامل شود) */
            const nx = /^(?:[ \t]*\n)*([^\n]*)/.exec(text.slice(e + 1, e + 600));
            const next = nx ? nx[1] : "";
            const hold = prevItem && (!next.trim() || ITEM.test(next) || /^\s{2,}\S/.test(next));
            if (!hold) lastCut = e + 1;
          }
        } else prevItem = ITEM.test(ln) || (prevItem && /^\s{2,}\S/.test(ln));
      }
      pos = e + 1;
    }
    return lastCut;
  }

  const TT_STOP = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/></svg>';
  const TT_SIDE = TT_SVG('<rect x="3" y="4.5" width="18" height="15" rx="3.2"/><path d="M9.5 4.5v15"/>');
  const TT_DOTS = TT_SVG('<path d="M5 12h.01M12 12h.01M19 12h.01"/>', 3.6);

  /* ---------- گفت‌وگوهای معلم روی حساب ----------
     نسخه‌ی اصلی روی سرور است و هر کاربر روی همین دستگاه یک کش جدا دارد. تغییرها کم‌کم به سرور می‌روند و با باز شدن صفحه
     (یا برگشتن به برنامه) تغییرهای دستگاه‌های دیگر گرفته و ادغام می‌شوند. چیزی بدون دکمه‌ی «حذف» پاک نمی‌شود. */
  const TT_BOOK_RE = /^(0|[a-z0-9_-]{1,40})$/;
  /* عنوانِ موقت از روی پیام اول، تا وقتی عنوان هوشمند برسد */
  const ttProv = (t) => {
    t = String(t || "").replace(/\s+/g, " ").trim();
    if (t.length <= 30) return t;
    const c = t.slice(0, 30), i = c.lastIndexOf(" ");
    return (i > 14 ? c.slice(0, i) : c).trim() + "…";
  };
  const ttUid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const TT_FID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const ttCleanMsgs = (a) => (Array.isArray(a) ? a : []).filter((m) => m && (m.r === "u" || m.r === "a") && typeof m.c === "string" && m.c)
    .map((m) => {
      if (m.r === "a") return m.p ? { r: "a", c: m.c.slice(0, 60000), p: 1 } : { r: "a", c: m.c.slice(0, 60000) };
      const f = Array.isArray(m.f) ? m.f.filter((x) => typeof x === "string" && TT_FID.test(x)).slice(0, 5) : [];   /* شناسه‌ی عکس‌های پیوست (خودِ عکس‌ها فقط روی سرورند) */
      return f.length ? { r: "u", c: m.c.slice(0, 60000), f: f } : { r: "u", c: m.c.slice(0, 60000) };
    }).slice(-400);
  const ttCleanChat = (c) => {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !/^[a-z0-9]{4,40}$/.test(c.id)) return null;
    return {
      id: c.id,
      title: typeof c.title === "string" ? c.title.replace(/\s+/g, " ").trim().slice(0, 60) : "",
      ai: !!c.ai, man: !!c.man, seq: 0,
      grade: TT_GRADES.indexOf(c.grade) >= 0 ? c.grade : "",
      subj: typeof c.subj === "string" ? c.subj.slice(0, 40) : "",
      book: typeof c.book === "string" && TT_BOOK_RE.test(c.book) ? c.book : "",
      t: typeof c.t === "number" && isFinite(c.t) ? c.t : 0,
      msgs: ttCleanMsgs(c.msgs),
    };
  };
  const TCS = (() => {
    const PFX = "tutor:c:", LEG2 = "tutor:v2", LEG1 = "tutor:v1";
    const PUSH_CHARS = 50000;
    let rec = null, recKey = "", timer = 0, retryT = 0, tries = 0, flushing = null, again = false, pulling = null, lastPull = 0;
    const who = () => { const s = auth.get(); return s ? String(s.phone || s.email || "u" + s.token.slice(0, 16)) : ""; };
    const sigOf = (c) => {
      let n = 0;
      for (let i = 0; i < c.msgs.length; i++) n += c.msgs[i].c.length + (c.msgs[i].f ? c.msgs[i].f.length * 37 : 0);
      const l = c.msgs[c.msgs.length - 1];
      return [c.t, c.title, c.ai ? 1 : 0, c.man ? 1 : 0, c.grade, c.subj, c.book, c.msgs.length, n, l ? l.r + l.c.length : ""].join("|");
    };
    const plain = (c) => ({ id: c.id, title: c.title, ai: !!c.ai, man: !!c.man, grade: c.grade, subj: c.subj, book: c.book, t: c.t, msgs: c.msgs.slice() });
    const packChat = (c) => {
      let n = 0, i = c.msgs.length;
      while (i > 0 && c.msgs.length - i < 40 && n + c.msgs[i - 1].c.length <= PUSH_CHARS) { n += c.msgs[i - 1].c.length; i--; }
      return { id: c.id, title: c.title, ai: !!c.ai, man: !!c.man, grade: c.grade, subj: c.subj, book: c.book, t: c.t, msgs: c.msgs.slice(i) };
    };
    const blank = () => ({ v: 3, active: "", sel: {}, chats: [], ss: {}, base: {}, gone: {} });
    const mapOf = (o, f) => { const r = {}; if (o && typeof o === "object") Object.keys(o).forEach((k) => { if (/^[a-z0-9]{4,40}$/.test(k) && f(o[k])) r[k] = o[k]; }); return r; };
    const read = (k) => {
      const v = store.get(k, null);
      if (!v || v.v !== 3 || !Array.isArray(v.chats)) return null;
      const seen = {}, r = blank();
      r.active = typeof v.active === "string" ? v.active : "";
      r.sel = v.sel && typeof v.sel === "object" ? v.sel : {};
      r.chats = v.chats.map(ttCleanChat).filter((c) => c && !seen[c.id] && (seen[c.id] = 1));
      r.ss = mapOf(v.ss, (x) => typeof x === "string");
      r.base = mapOf(v.base, (x) => typeof x === "number" && isFinite(x));
      r.gone = mapOf(v.gone, (x) => x === 1);
      return r;
    };
    /* گفت‌وگوهای نسخه‌های قبلی (که برای همه‌ی کاربرانِ این مرورگر مشترک بود) یک بار به اولین کاربرِ واردشده می‌رسد */
    const legacy = () => {
      const v2 = store.get(LEG2, null);
      if (v2 && v2.v === 2 && Array.isArray(v2.chats)) {
        const seen = {};
        return { active: typeof v2.active === "string" ? v2.active : "", sel: v2.sel || {}, chats: v2.chats.map(ttCleanChat).filter((c) => c && !seen[c.id] && (seen[c.id] = 1)).slice(-100) };
      }
      const old = store.get(LEG1, null);
      if (!old || typeof old !== "object") return null;
      const chats = [], ch = old.chats && typeof old.chats === "object" ? old.chats : {}, keys = Object.keys(ch);
      keys.forEach((k, i) => {
        const arr = ttCleanMsgs(ch[k]);
        if (!arr.length) return;
        const j = k.indexOf("|");
        let g = j < 0 ? "" : k.slice(0, j), sj = j < 0 ? k : k.slice(j + 1);
        if (sj === "؟") sj = "";
        if (sj === "هدیه‌های آسمان" && ["هفتم", "هشتم", "نهم"].indexOf(g) >= 0) sj = "دینی";   /* درسِ «هدیه‌های آسمان» در متوسطه‌ی اول حالا «دینی» است */
        const first = arr.filter((m) => m.r === "u")[0];
        const c = ttCleanChat({ id: ttUid() + i, title: ttProv(first ? first.c : ""), grade: g, subj: sj, book: old.useBook === false ? "0" : (typeof old.book === "string" ? old.book : ""), t: Date.now() - (keys.length - i) * 1000, msgs: arr });
        if (c) chats.push(c);
      });
      return chats.length ? { active: "", sel: { grade: old.grade, subject: old.subject, other: old.other, book: old.useBook === false ? "0" : old.book }, chats: chats } : null;
    };
    const write = (r, k) => store.set(k, r);
    const load = () => {
      const u = who();
      if (!u) { rec = null; recKey = ""; return null; }
      if (rec && recKey === PFX + u) return rec;
      recKey = PFX + u;
      rec = read(recKey);
      if (!rec) {
        rec = blank();
        const lg = legacy();
        if (lg) {
          rec.active = lg.active; rec.sel = lg.sel; rec.chats = lg.chats.map(plain);
          if (write(rec, recKey)) { store.del(LEG2); store.del(LEG1); }
        }
      }
      return rec;
    };
    const dirtyOf = (r) => r.chats.filter((c) => c.msgs.length && r.ss[c.id] !== sigOf(c));
    const schedule = (ms) => { clearTimeout(timer); timer = setTimeout(flush, ms == null ? 500 : ms); };
    const retryLater = () => { clearTimeout(retryT); if (tries >= 8) return; retryT = setTimeout(flush, [4000, 10000, 30000, 90000][Math.min(tries++, 3)]); };

    async function drain() {
      for (let guard = 0; guard < 500; guard++) {
        const r = load(), s = auth.get();
        if (!r || !s) return;
        const key = recKey, tk = s.token, gid = Object.keys(r.gone)[0];
        try {
          if (gid) {
            const res = await rpc("tutor_chat_del", { p_token: tk, p_id: gid });
            if (rec !== r) return;
            if (res && res.ok) { delete r.gone[gid]; delete r.ss[gid]; delete r.base[gid]; write(r, key); tries = 0; continue; }
            if (res && res.error === "no_session") return;
            if (res && res.error === "bad_chat") { delete r.gone[gid]; write(r, key); continue; }
            throw new Error("del");
          }
          const c = dirtyOf(r)[0];
          if (!c) { tries = 0; return; }
          const sg = sigOf(c);
          const res = await rpc("tutor_chat_put", { p_token: tk, p_chat: packChat(c) });
          if (rec !== r) return;
          if (res && res.ok) { r.ss[c.id] = sg; r.base[c.id] = res.rev; write(r, key); tries = 0; continue; }
          if (res && res.error === "no_session") return;
          if (res && res.error === "bad_chat") { r.ss[c.id] = sg; write(r, key); continue; }
          throw new Error("put");
        } catch (e) { retryLater(); return; }
      }
    }
    function flush() {
      clearTimeout(timer);
      if (flushing) { again = true; return flushing; }
      flushing = (async () => { try { do { again = false; await drain(); } while (again); } finally { flushing = null; } })();
      return flushing;
    }

    return {
      owner: () => who(),
      /* کش این کاربر: نسخه‌ی مستقلی از گفت‌وگوها (یا خالی اگر کسی وارد نشده) */
      open() {
        const r = load();
        if (!r) return { owner: "", active: "", sel: {}, chats: [] };
        return { owner: who(), active: r.active, sel: r.sel, chats: r.chats.map((c) => ttCleanChat(c)) };
      },
      save(owner, active, sel, chats) {
        const r = load();
        if (!r || who() !== owner) return true;
        r.active = active; r.sel = sel; r.chats = chats.map(plain);
        const okk = write(r, recKey);
        schedule();
        return okk;
      },
      del(owner, c) {
        const r = load();
        if (!r || who() !== owner) return;
        r.chats = r.chats.filter((x) => x.id !== c.id);
        if (c.msgs.length || r.ss[c.id] !== undefined || r.base[c.id] !== undefined) r.gone[c.id] = 1;
        delete r.ss[c.id]; delete r.base[c.id];
        write(r, recKey);
        schedule();
      },
      /* عنوانِ هوشمند وقتی رسید که صفحه بسته شده بود */
      setTitle(owner, id, prov, t) {
        const r = load();
        if (!r || who() !== owner) return;
        const c = r.chats.filter((x) => x.id === id)[0];
        if (!c || c.man || !c.msgs.length || c.title !== prov) return;
        c.title = t; c.ai = true;
        write(r, recKey);
        schedule();
      },
      pending() { const r = load(); return !!r && (Object.keys(r.gone).length > 0 || dirtyOf(r).length > 0); },
      kick() { tries = 0; if (load()) schedule(50); },
      flush,
      wipe() {
        clearTimeout(timer); clearTimeout(retryT);
        rec = null; recKey = ""; tries = 0;
        const hit = (k) => k.indexOf(PFX) === 0 || k === LEG2 || k === LEG1;
        Object.keys(memStore).forEach((k) => { if (hit(k)) delete memStore[k]; });
        try {
          const ks = [];
          for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && hit(k)) ks.push(k); }
          ks.forEach((k) => localStorage.removeItem(k));
        } catch (e) { /* ignore */ }
      },
      /* گرفتن تغییرهای سرور و ادغام با گفت‌وگوهای فعلیِ صفحه.
         view: { chats(): آرایه‌ی گفت‌وگوهای صفحه، skip(): {id:true} گفت‌وگوهایی که الان نباید دست بخورند، done(out, info) } */
      pull(owner, view, force) {
        if (pulling) return pulling;
        if (!force && Date.now() - lastPull < 4000) return Promise.resolve(false);
        const r0 = load(), s = auth.get();
        if (!r0 || !s || who() !== owner) return Promise.resolve(false);
        pulling = (async () => {
          try {
            const known = {};
            view.chats().forEach((c) => { if (r0.base[c.id] !== undefined) known[c.id] = r0.base[c.id]; });
            const res = await rpc("tutor_chats_list", { p_token: s.token, p_known: known });
            lastPull = Date.now();
            if (rec !== r0 || who() !== owner || !res || !res.ok || !Array.isArray(res.chats)) return false;
            const L = view.chats(), skip = view.skip(), by = {}, here = {}, out = [], removed = [], changed = [], added = [];
            res.chats.forEach((x) => { if (x && typeof x.id === "string") by[x.id] = x; });
            L.forEach((c) => {
              here[c.id] = 1;
              const x = by[c.id];
              if (skip[c.id]) { out.push(c); return; }
              if (!x) {
                if (r0.ss[c.id] !== undefined && r0.ss[c.id] === sigOf(c)) { removed.push(c.id); delete r0.ss[c.id]; delete r0.base[c.id]; }   /* در دستگاه دیگری حذف شده */
                else out.push(c);
                return;
              }
              if (x.same) { out.push(c); return; }
              const sv = ttCleanChat(x);
              if (!sv || typeof x.rev !== "number") { out.push(c); return; }
              const dirty = r0.ss[c.id] === undefined || r0.ss[c.id] !== sigOf(c);
              if (!dirty || c.t < sv.t) { r0.ss[c.id] = sigOf(sv); r0.base[c.id] = x.rev; out.push(sv); changed.push(c.id); }
              else { r0.base[c.id] = x.rev; out.push(c); }
            });
            res.chats.forEach((x) => {
              if (!x || x.same || typeof x.id !== "string" || here[x.id] || r0.gone[x.id] || typeof x.rev !== "number") return;
              const sv = ttCleanChat(x);
              if (!sv) return;
              r0.ss[sv.id] = sigOf(sv); r0.base[sv.id] = x.rev; out.push(sv); added.push(sv.id);
            });
            r0.chats = out.map(plain);
            write(r0, recKey);
            view.done(out, { removed: removed, changed: changed, added: added });
            schedule(100);
            return true;
          } catch (e) { return false; } finally { pulling = null; }
        })();
        return pulling;
      },
    };
  })();
  window.addEventListener("authchange", () => TCS.kick());

  function viewTutor(token) {
    setTitle("معلم هوشمند");
    const ok = () => token === routeToken;
    const SIDEKEY = "tutor:side";
    const MAX_CHATS = 300, MAX_MSGS = 400;
    const uid = ttUid;
    const BOOK_RE = TT_BOOK_RE;
    const provTitle = ttProv;
    const saved = TCS.open();
    const owner = saved.owner;
    const sel0 = saved.sel || {};
    const st = {
      grade: TT_GRADES.indexOf(sel0.grade) >= 0 ? sel0.grade : "",
      subject: typeof sel0.subject === "string" ? sel0.subject : "",
      other: typeof sel0.other === "string" ? sel0.other.slice(0, 40) : "",
      model: (() => { const v = store.get("ttModel", ""); return typeof v === "string" && v ? v : "ds-vision"; })(),   /* پیش‌فرض: DeepSeek Flash؛ انتخابِ دیگر فقط برای شماره‌ی ویژه */
      book: typeof sel0.book === "string" && BOOK_RE.test(sel0.book) ? sel0.book : "",   /* "" = اولین کتاب آن درس، "0" = بدون کتاب، یا نام یکی از کتاب‌ها */
      chats: saved.chats,
      active: "",
    };
    const chatById = (id) => { for (let i = 0; i < st.chats.length; i++) if (st.chats[i].id === id) return st.chats[i]; return null; };
    const curChat = () => chatById(st.active);
    const newChatObj = (g, sj, bk) => ({ id: uid(), title: "", ai: false, man: false, seq: 0, grade: g || "", subj: sj || "", book: bk || "", t: Date.now(), msgs: [] });
    /* هر بار که وارد معلم هوشمند می‌شوی، یک گفت‌وگوی تازه باز می‌شود (با پایه و درسِ آخرین گفت‌وگو)؛ گفت‌وگوهای قبلی در فهرستِ کنار می‌مانند.
       اگر همین الان یک گفت‌وگوی خالی هست، همان استفاده می‌شود تا گفت‌وگوی خالیِ تکراری ساخته نشود. */
    {
      const byT = st.chats.slice().sort((x, y) => y.t - x.t);
      const base = byT.filter((c) => c.grade && c.subj)[0] || null;
      let a = byT.filter((c) => !c.msgs.length)[0] || null;
      if (!a) { a = newChatObj(base ? base.grade : "", base ? base.subj : "", base ? base.book : ""); st.chats.push(a); }
      else if (!(a.grade && a.subj) && base) { a.grade = base.grade; a.subj = base.subj; a.book = base.book; }
      a.t = Date.now();
      st.active = a.id;
      if (a.grade && a.subj) { st.grade = a.grade; st.subject = a.subj; st.other = ""; st.book = a.book; }
    }
    const persist = () => {
      st.chats = st.chats.filter((c) => c.id === st.active || c.msgs.length);   /* گفت‌وگوی خالیِ غیرفعال نگه داشته نمی‌شود */
      const trim = (n) => {
        if (st.chats.length <= n) return;
        const keep = {};
        st.chats.slice().sort((x, y) => y.t - x.t).slice(0, n).forEach((c) => { keep[c.id] = 1; });
        keep[st.active] = 1;
        st.chats = st.chats.filter((c) => keep[c.id]);
      };
      trim(MAX_CHATS);
      const pack = () => TCS.save(owner, st.active, { grade: st.grade, subject: st.subject, other: st.other, book: st.book }, st.chats);
      let okk = pack();
      if (!okk) { trim(Math.max(2, Math.floor(st.chats.length / 2))); okk = pack(); }   /* حافظه‌ی مرورگر پر بود: قدیمی‌ترین نسخه‌های این دستگاه کنار می‌روند (روی حساب می‌مانند) */
    };
    loadKatex();   /* فرمول‌ها از همین حالا آماده می‌شوند تا اولین پاسخ معطل نماند */
    document.documentElement.classList.add("tt-page");
    ttCss();
    if ((navigator.hardwareConcurrency || 8) <= 2 || (navigator.deviceMemory || 8) <= 2) document.documentElement.classList.add("tt-nofx");   /* گوشی ضعیف: بدون جلوه‌ی گچِ ناصاف (سبک‌تر) */
    const subjName = () => (st.subject === TT_OTHER ? st.other.trim() : st.subject);
    const hist = () => { const c = curChat(); return c ? c.msgs : []; };

    app.innerHTML =
      '<section class="tt" aria-label="معلم هوشمند">' +
      '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><filter id="ttRough" filterUnits="userSpaceOnUse" x="-40" y="-60" width="380" height="460"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" result="d"/><feTurbulence type="fractalNoise" baseFrequency="1.7" numOctaves="1" seed="9" result="g"/><feColorMatrix in="g" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1.5 1.5" result="m"/><feComposite in="d" in2="m" operator="in"/></filter></svg>' +
      '<div class="tp" id="ttPick" hidden>' +
      '<button class="tt-sb tp-sb" id="ttSb2" type="button" aria-label="فهرست گفت‌وگوها" aria-controls="ttSide" aria-expanded="false" title="گفت‌وگوها">' + TT_SIDE + "</button>" +
      '<button class="tp-back" id="ttBack" type="button" hidden>' + TT_BACK + "<span>بازگشت به گفت‌وگو</span></button>" +
      '<div class="tp-hero"><span class="tt-ic big">' + TT_CAP + '</span><h1 id="ttH">معلم هوشمند</h1><p>پایه و درس را انتخاب کن؛ کتاب درسی خودکار می‌آید و هر چه نفهمیدی بپرس.</p></div>' +
      '<section class="tp-s" id="tpG" aria-label="پایه"></section><section class="tp-s" id="tpS" aria-label="درس" hidden></section><section class="tp-s" id="tpB" aria-label="کتاب" hidden></section>' +
      '<div class="tp-bar" id="tpGo"></div></div>' +
      '<div class="tt-ctx" id="ttCtx" hidden><span class="tt-ic">' + TT_CAP + '</span><div class="tt-ctx-t"><strong id="ttCtxT"></strong><small>' + TT_BOOK + '<span id="ttCtxS"></span></small></div>' +
      '<select class="tt-msel" id="ttMsel" hidden aria-label="مدل معلم" title="مدل معلم"></select>' +
      '<button class="btn ghost small tt-ab" id="ttChg" type="button" aria-label="تغییر پایه و درس" title="تغییر پایه و درس">' + TT_SWAP + "<span>تغییر</span></button>" +
      '<button class="btn ghost small tt-ab" id="ttNew" type="button" aria-label="گفت‌وگوی جدید" title="گفت‌وگوی جدید">' + TT_NEW + "<span>جدید</span></button>" +
      '<button class="tt-sb" id="ttSb1" type="button" aria-label="فهرست گفت‌وگوها" aria-controls="ttSide" aria-expanded="false" title="گفت‌وگوها">' + TT_SIDE + "</button></div>" +
      '<div class="tt-box" id="ttBox" hidden><div class="tt-logw"><div class="tt-log" id="ttLog" role="log" aria-live="polite" aria-relevant="additions" tabindex="0" aria-label="گفت‌وگو با معلم"></div>' +
      '<button class="tt-down" id="ttDown" type="button" aria-label="رفتن به پایین گفت‌وگو" title="رفتن به پایین" hidden>' + TT_SVG('<path d="M12 5v14M6 13l6 6 6-6"/>', 2.4) + "</button></div>" +
      '<div class="tt-att" id="ttAttBox" hidden><div class="tt-ats" id="ttAts"></div><span id="ttAttT">عکس‌ها با فرستادن پیام روی حساب شما ذخیره می‌شود.</span></div>' +
      '<form class="chat-in tt-in" id="ttForm" autocomplete="off"><button class="tt-clip" type="button" id="ttClip" aria-label="پیوست عکس" title="پیوست عکس" hidden>' + TT_IMG + '</button><input type="file" id="ttFile" accept="image/*" multiple hidden><textarea id="ttTa" rows="1" maxlength="2000" dir="auto" enterkeyhint="send" placeholder="سوالت رو بنویس..." aria-label="سؤال شما"></textarea>' +
      '<button class="chat-send" type="submit" id="ttSend" aria-label="ارسال" disabled>' + CI.send + "</button></form></div></section>";

    const $ = (id) => document.getElementById(id);
    const log = $("ttLog"), ta = $("ttTa"), sendBtn = $("ttSend"), box = $("ttBox"), pickEl = $("ttPick");
    const ATT_MAX = 5;
    let busy = false;
    let alive = true;
    let lastFailed = null;
    let atts = [], reading = false;   /* عکس‌های پیوستِ پیامِ در حال نوشتن: {u: عکسِ کوچک‌شده, t: بندانگشتی}؛ فقط در حافظه‌ی همین صفحه تا لحظه‌ی ارسال */
    const toast = (m) => { if (window.__pzToast) window.__pzToast(m); };
    let ctl = null, userStop = false, stopHook = null, autoLeft = 0;
    let mode = curChat().grade && curChat().subj ? "chat" : "pick";   /* گفت‌وگوی فعال پایه و درس دارد: مستقیم به چت؛ وگرنه صفحه‌ی انتخاب */
    let prevSel = null;   /* اگر «تغییر» را بزند و پشیمان شود، به همین انتخاب برمی‌گردد */

    /* چت تمام‌صفحه است (چیدمان با CSS و کلاس tt-chat)؛ این‌جا فقط ارتفاعِ واقعاً دیدنیِ صفحه (با کیبورد موبایل) به CSS داده می‌شود */
    const fit = () => {
      if (!alive) return;
      const vv = window.visualViewport;
      const H = Math.round(vv ? vv.height : window.innerHeight);
      document.documentElement.style.setProperty("--vvh", H + "px");
      document.documentElement.style.setProperty("--vvt", Math.round(vv ? vv.offsetTop : 0) + "px");
      downSync();
    };
    const onResize = () => { fit(); setTop(); ttFitEq(log); };
    window.addEventListener("resize", onResize);
    let ttRo = null;
    if (window.ResizeObserver) {
      let rf = 0;
      ttRo = new ResizeObserver(() => { if (rf) return; rf = requestAnimationFrame(() => { rf = 0; ttFitEq(log); }); });
      ttRo.observe(log);
    }
    if (window.visualViewport) { window.visualViewport.addEventListener("resize", onResize); window.visualViewport.addEventListener("scroll", fit); }

    /* ---------- انتخاب پایه ← درس ← کتاب ---------- */
    let books = [], booksState = 0;   /* 0 در حال بارگیری، 1 آماده، 2 نشد */
    /* اسم کتاب برای نمایش: بدون پایه و برچسب‌های اضافه، با رقم فارسی */
    const cleanName = (t) => faNum(String(t || "").replace(/\s*-?\s*\(?\s*(?:پایه\s*)?(?:هفتم|هشتم|نهم)\s*\)?\s*$/, "").replace(/\s*\(اجرای آزمایشی\)/, "").replace(/\s+/g, " ").trim());
    const TT_TAGS = ["ریاضی و تجربی", "ریاضی فیزیک", "علوم تجربی", "علوم انسانی", "علوم و معارف اسلامی"];
    const bookParts = (b) => {
      const k = b.title.indexOf(" · "), n = cleanName(k < 0 ? b.title : b.title.slice(0, k)), t = k < 0 ? "" : b.title.slice(k + 3).trim();
      /* برچسب رشته فقط وقتی دو کتابِ هم‌نام در یک پایه و درس هست */
      const dup = !!t && books.some((x) => x !== b && x.grade === b.grade && x.subject === b.subject && cleanName(x.title.split(" · ")[0]) === n);
      return { n: n, t: dup ? t : "" };
    };
    const bookRank = (b) => (/کتاب کار/.test(b.title) ? 100 : 0) + (TT_TAGS.indexOf(bookParts(b).t) + 1);
    const booksFor = () => (st.grade ? books.filter((b) => b.grade === st.grade && b.subject === subjName()).sort((a, b) => bookRank(a) - bookRank(b)) : []);
    const curBook = () => {
      if (st.book === "0") return null;
      const l = booksFor();
      return l.find((b) => b.slug === st.book) || l[0] || null;
    };
    /* درس‌های هر پایه: اگر کتابی دارد همان‌ها (به ترتیب آشنا)، وگرنه فهرست ثابت */
    const subjectsOf = (g) => {
      const fixed = TT_SUBJECTS[g] || [];
      const have = [];
      books.forEach((b) => { if (b.grade === g && b.subject && have.indexOf(b.subject) < 0) have.push(b.subject); });
      if (!have.length) return fixed.slice();
      const rank = (x) => { const k = fixed.indexOf(x); return k < 0 ? 999 : k; };
      return have.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
    };
    const hasBook = (g, x) => books.some((b) => b.grade === g && b.subject === x);
    const subjReady = () => !!st.grade && !!st.subject && (st.subject !== TT_OTHER || st.other.trim().length >= 2);
    const seen = { s: false, b: false };   /* هر مرحله فقط بار اول که پیدا می‌شود با انیمیشن می‌آید */

    const renderG = () => {
      $("tpG").innerHTML = '<h2 class="tp-h"><b' + (st.grade ? ' class="ok"' : "") + ">" + (st.grade ? TT_CHECK : "۱") + "</b>پایه‌ی تحصیلی</h2>" +
        TT_GROUPS.map((x) => '<div class="tp-grp"><span class="tp-gl">' + x.t + '</span><div class="tp-grid">' +
          x.g.map((g) => '<button type="button" class="tp-t' + (g === st.grade ? " on" : "") + '" data-g="' + g + '" aria-pressed="' + (g === st.grade) + '">' + g + "</button>").join("") + "</div></div>").join("");
    };
    const renderS = () => {
      const el = $("tpS");
      if (!st.grade) { seen.s = false; el.hidden = true; el.innerHTML = ""; return; }
      el.hidden = false;
      el.classList.toggle("new", !seen.s); seen.s = true;
      let h = '<h2 class="tp-h"><b' + (subjReady() ? ' class="ok"' : "") + ">" + (subjReady() ? TT_CHECK : "۲") + "</b>درس</h2>";
      if (booksState === 0) h += '<div class="tp-chips tp-skel" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
      else {
        h += '<div class="tp-chips" role="group" aria-label="درس">' + subjectsOf(st.grade).map((x) => '<button type="button" class="tp-c' + (x === st.subject ? " on" : "") + '" data-s="' + esc(x) + '" aria-pressed="' + (x === st.subject) + '">' + (hasBook(st.grade, x) ? TT_BOOK : "") + "<span>" + esc(x) + "</span></button>").join("") +
          '<button type="button" class="tp-c more' + (st.subject === TT_OTHER ? " on" : "") + '" data-s="' + TT_OTHER + '" aria-pressed="' + (st.subject === TT_OTHER) + '">' + TT_NEW + "<span>درس دیگر</span></button></div>";
        if (st.subject === TT_OTHER) h += '<label class="tp-oth"><span>اسم درس</span><input id="ttOther" type="text" maxlength="40" placeholder="مثلاً مدار الکتریکی" autocomplete="off" value="' + esc(st.other) + '"></label>';
      }
      el.innerHTML = h;
    };
    const renderB = () => {
      const el = $("tpB");
      if (!subjReady()) { seen.b = false; el.hidden = true; el.innerHTML = ""; return; }
      el.hidden = false;
      el.classList.toggle("new", !seen.b); seen.b = true;
      const l = booksFor(), cur = curBook();
      let h = '<h2 class="tp-h"><b class="ok">' + TT_CHECK + "</b>کتاب درسی</h2>";
      if (!l.length) h += '<p class="tp-none">' + TT_BOOK + "<span>برای این درس کتابی در سایت نیست؛ بدون کتاب هم کمکت می‌کنم.</span></p>";
      else {
        h += '<div class="tp-books" role="radiogroup" aria-label="کتاب درسی">' + l.map((b) => {
          const p = bookParts(b), on = !!cur && cur.slug === b.slug;
          return '<button type="button" role="radio" aria-checked="' + on + '" class="tp-b' + (on ? " on" : "") + '" data-b="' + esc(b.slug) + '"><i class="tp-r"></i><span class="tp-bt"><b>' + esc(p.n) + "</b>" + (p.t ? "<small>" + esc(p.t) + "</small>" : "") + "</span>" + TT_BOOK + "</button>";
        }).join("") + '<button type="button" role="radio" aria-checked="' + !cur + '" class="tp-b none' + (!cur ? " on" : "") + '" data-b="0"><i class="tp-r"></i><span class="tp-bt"><b>بدون کتاب</b><small>فقط گفت‌وگو</small></span></button></div>';
      }
      el.innerHTML = h;
    };
    const renderGo = () => {
      const ready = subjReady();
      const cb = ready ? curBook() : null;
      const has = ready && hist().length > 0;
      $("tpGo").innerHTML = '<span class="tp-sm">' + (ready ? "<b>" + esc((st.grade === "عمومی" ? "" : st.grade + " · ") + subjName()) + "</b><small>" + (cb ? "با کتاب درسی" : "بدون کتاب") + "</small>" : "<b>" + (st.grade ? "حالا درس را انتخاب کن" : "پایه‌ات را انتخاب کن") + "</b>") + "</span>" +
        '<button type="button" class="btn tp-go" id="ttGo"' + (ready ? "" : " disabled") + ">" + (has ? "ادامه‌ی گفت‌وگو" : "شروع گفت‌وگو") + TT_GO + "</button>";
    };
    const renderPick = () => { renderG(); renderS(); renderB(); renderGo(); $("ttBack").hidden = !prevSel; };

    const reduceMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bring = (id) => setTimeout(() => { const el = $(id); if (alive && el && !el.hidden && mode === "pick") { try { el.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "nearest" }); } catch (e) { /* ignore */ } } }, 80);
    const refocus = (attr, v) => { const n = Array.prototype.find.call(pickEl.querySelectorAll("[" + attr + "]"), (x) => x.getAttribute(attr) === v); if (n) { try { n.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } };

    pickEl.addEventListener("click", (e) => {
      const t = e.target.closest ? e.target.closest("button") : null;
      if (!t || !pickEl.contains(t) || t.disabled) return;
      if (t.hasAttribute("data-g")) {
        const g = t.getAttribute("data-g");
        if (g !== st.grade) { st.grade = g; st.subject = ""; st.other = ""; st.book = ""; persist(); }
        renderPick(); refocus("data-g", g); bring("tpS");
      } else if (t.hasAttribute("data-s")) {
        const x = t.getAttribute("data-s");
        st.subject = x; st.book = ""; persist();
        renderS(); renderB(); renderGo();
        if (x === TT_OTHER) { const o = $("ttOther"); if (o) o.focus(); } else { refocus("data-s", x); bring("tpB"); }
      } else if (t.hasAttribute("data-b")) {
        const b = t.getAttribute("data-b");
        st.book = b; persist();
        renderB(); renderGo(); refocus("data-b", b);
      } else if (t.id === "ttGo") startChat();
      else if (t.id === "ttBack") backToChat();
    });
    pickEl.addEventListener("input", (e) => {
      if (e.target && e.target.id === "ttOther") { st.other = e.target.value.slice(0, 40); persist(); renderB(); renderGo(); const so = $("tpS").querySelector(".tp-h b"); if (so) { so.innerHTML = subjReady() ? TT_CHECK : "۲"; so.className = subjReady() ? "ok" : ""; } }
    });

    const phText = () => (curBook() ? "سوالت یا شماره‌ی صفحه رو بنویس..." : "سوالت رو بنویس...");
    const applyCfg = () => {
      const chat = mode === "chat";
      pickEl.hidden = chat; $("ttCtx").hidden = !chat; box.hidden = !chat;
      document.documentElement.classList.toggle("tt-chat", chat);
      if (!chat) { fit(); return; }
      const cb = curBook();
      $("ttCtxT").textContent = (st.grade === "عمومی" ? "" : st.grade + " · ") + (subjName() || "؟");
      $("ttCtxS").textContent = cb ? (() => { const p = bookParts(cb); return p.n + (p.t ? " · " + p.t : ""); })() : (booksState === 0 && st.book !== "0" ? "…" : "بدون کتاب");
      fit();
    };
    /* درسی که از فهرست نیست («درس دیگر») در صفحه‌ی انتخاب با همان نام نمایش داده شود */
    const fitSubject = () => {
      if (st.subject && st.subject !== TT_OTHER && subjectsOf(st.grade).indexOf(st.subject) < 0) { st.other = st.subject.slice(0, 40); st.subject = TT_OTHER; }
    };
    const startChat = () => {
      if (!subjReady()) return;
      mode = "chat"; prevSel = null;
      const c = curChat();
      c.grade = st.grade; c.subj = subjName(); c.book = st.book;   /* پایه، درس و کتابِ همین گفت‌وگو */
      st.subject = c.subj; st.other = "";
      persist(); lastFailed = null; attReset();
      renderLog(); applyCfg(); sync(); clipSync(); renderSide();
      try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
      requestAnimationFrame(fit);
      if (fine.matches) { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    };
    const openPick = () => {
      if (busy) return;
      prevSel = { grade: st.grade, subject: st.subject, other: st.other, book: st.book };
      fitSubject();
      mode = "pick"; seen.s = true; seen.b = true;
      renderPick(); applyCfg(); closeDrawer(true);
      try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
    };
    const backToChat = () => {
      if (!prevSel) return;
      Object.assign(st, prevSel); prevSel = null; mode = "chat";
      persist(); lastFailed = null; renderLog(); applyCfg(); sync(); clipSync(); renderSide();
      requestAnimationFrame(fit);
    };
    rpc("books_list", {}).then((r) => { if (!alive) return; if (Array.isArray(r)) books = r.filter((b) => b && typeof b.slug === "string" && typeof b.grade === "string" && typeof b.subject === "string" && typeof b.title === "string"); booksState = Array.isArray(r) ? 1 : 2; if (mode === "pick" && st.subject === TT_OTHER && st.other && subjectsOf(st.grade).indexOf(st.other.trim()) >= 0) { st.subject = st.other.trim(); st.other = ""; } renderPick(); applyCfg(); if (!hist().length) renderLog(); clipSync(); }).catch(() => { if (!alive) return; booksState = 2; renderPick(); });

    /* یادداشتِ «پاسخ ناقص» با دکمه‌ی ادامه */
    const incNote = (el, msg, withBtn) => {
      const b = el.querySelector(".tt-b");
      const n = document.createElement("div");
      n.className = "tt-inc";
      const sp = document.createElement("span");
      sp.textContent = msg || "پاسخ ناقص ماند.";
      n.appendChild(sp);
      if (withBtn) {
        const bt = document.createElement("button");
        bt.type = "button"; bt.className = "btn ghost small"; bt.textContent = "ادامه بده";
        bt.addEventListener("click", () => submit(false, "ادامه بده"));
        n.appendChild(bt);
      }
      b.appendChild(n);
    };

    /* عکس‌های پیوست روی دیتابیس‌اند. این‌جا فقط برای نمایش، و فقط در حافظه‌ی همین صفحه (blob)، گرفته می‌شوند؛ چیزی در مرورگر ذخیره نمی‌شود. */
    const fcache = new Map();
    const fwait = [];
    let fbusy = 0;
    const fslot = () => new Promise((res) => { const go = () => { if (fbusy < 4) { fbusy++; res(); } else fwait.push(go); }; go(); });
    const fdone = () => { fbusy--; const n = fwait.shift(); if (n) n(); };
    /* نتیجه: آدرس blob، یا "" (دیگر روی سرور نیست)، یا null (اینترنت؛ بعداً دوباره امتحان می‌شود) */
    const fileUrl = (id, thumb) => {
      const k = id + (thumb ? "t" : "f");
      if (fcache.has(k)) return fcache.get(k);
      const pr = (async () => {
        await fslot();
        try {
          const se = auth.get();
          if (!se) return null;
          const res = await fetch(cfg.SUPABASE_URL + "/functions/v1/tutor", {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
            body: JSON.stringify({ token: se.token, action: "file", id: id, thumb: !!thumb }),
          });
          if (res.status === 404) return "";
          if (!res.ok) return null;
          return URL.createObjectURL(await res.blob());
        } catch (e) { return null; } finally { fdone(); }
      })();
      fcache.set(k, pr);
      pr.then((u) => { if (u === null) fcache.delete(k); });
      return pr;
    };
    let lightbox = null;
    const closePic = () => { if (lightbox) { lightbox.remove(); lightbox = null; } document.removeEventListener("keydown", picKey, true); };
    const picKey = (e) => { if (e.key === "Escape" && lightbox) { e.preventDefault(); e.stopPropagation(); closePic(); } };
    const openPic = async (it) => {
      closePic();
      const ov = document.createElement("div");
      ov.className = "tt-lb"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "عکس پیوست‌شده");
      const im = document.createElement("img"); im.alt = "عکس پیوست‌شده";
      const x = document.createElement("button"); x.type = "button"; x.className = "tt-lb-x"; x.setAttribute("aria-label", "بستن"); x.innerHTML = CI.close;
      ov.appendChild(im); ov.appendChild(x);
      document.body.appendChild(ov);
      lightbox = ov;
      document.addEventListener("keydown", picKey, true);
      ov.addEventListener("click", closePic);
      if (it.u) im.src = it.u;
      else { const u = await fileUrl(it.id, false); if (lightbox !== ov) return; if (u) im.src = u; else { closePic(); toast("این عکس دیگر در دسترس نیست."); } }
    };
    const picBox = (items) => {
      const wrap = document.createElement("div");
      wrap.className = "tt-pics";
      items.forEach((it) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "tt-pic-b"; b.setAttribute("aria-label", "دیدن عکس");
        const im = document.createElement("img");
        im.className = "tt-pic"; im.alt = "عکس پیوست‌شده"; im.decoding = "async";
        b.appendChild(im);
        if (it.u) im.src = it.t || it.u;
        else {
          b.classList.add("ld");
          fileUrl(it.id, true).then((u) => {
            if (!alive) return;
            b.classList.remove("ld");
            if (u) im.src = u;
            else { im.remove(); b.classList.add("gone"); b.disabled = true; b.textContent = u === "" ? "عکس دیگر در دسترس نیست" : "عکس بارگیری نشد"; }
          });
        }
        b.addEventListener("click", () => { if (!b.disabled) openPic(it); });
        wrap.appendChild(b);
      });
      return wrap;
    };

    const bubble = (role, text, extra, inc, pics) => {
      const d = document.createElement("div");
      d.className = "tt-m " + (role === "user" ? "me" : "ai") + (extra ? " " + extra : "");
      if (role === "user") {
        const b = document.createElement("div");
        b.className = "tt-b";
        if (pics && pics.length) b.appendChild(picBox(pics));
        b.appendChild(document.createTextNode(text));
        d.appendChild(b);
      } else {
        const av = document.createElement("span");
        av.className = "tt-av";
        av.innerHTML = TT_CAP;
        const b = document.createElement("div");
        b.className = "tt-b tt-md";
        b.innerHTML = ttMd(text, false, TT_BD);
        ttBoardMark(b);
        const cp = document.createElement("button");
        cp.type = "button";
        cp.className = "tt-cp";
        cp.setAttribute("aria-label", "کپی پاسخ");
        cp.title = "کپی";
        cp.innerHTML = TT_COPY;
        d._t = text;
        cp.addEventListener("click", async () => { const r = await copyText(ttFa(ttNoFig(d._t))); if (window.__pzToast) window.__pzToast(r === false ? "کپی نشد" : "کپی شد"); });
        d.appendChild(av); d.appendChild(b); d.appendChild(cp);
        if (text) renderMath(b);
        if (inc) incNote(d, "", inc.btn);
      }
      return d;
    };
    /* صفحه هیچ‌وقت خودش اسکرول نمی‌شود: فقط وقتی پیامی می‌فرستی، پیامِ تو بالای کادر می‌آید (یک بار) و پاسخ زیرش نوشته می‌شود */
    const scrollEnd = () => { log.scrollTop = log.scrollHeight; };
    const scrollToEl = (el) => { log.scrollTop = Math.max(0, el.offsetTop - 10); };
    const downBtn = $("ttDown");
    function downSync() {
      if (!downBtn || !log) return;
      const far = log.scrollHeight - log.scrollTop - log.clientHeight > Math.max(320, log.clientHeight * 0.85);   /* فقط وقتی حدود یک صفحه متن پایین‌تر هست */
      downBtn.hidden = !(far && mode === "chat" && hist().length > 0);
    }
    log.addEventListener("scroll", perFrame(downSync), { passive: true });
    downBtn.addEventListener("click", () => { try { log.scrollTo({ top: log.scrollHeight, behavior: reduceMotion() ? "auto" : "smooth" }); } catch (e) { scrollEnd(); } });
    /* باز کردنِ یک گفت‌وگو: یک‌ضرب می‌رود به آخر؛ چون فرمول‌ها، شکل‌ها و عکس‌ها بعد از چیدن اندازه‌شان عوض می‌شود، تا حدود ۲ ثانیه ته‌ماندن را نگه می‌داریم، مگر اینکه خودت اسکرول کنی */
    let pinRO = null, pinT = 0, pinTs = [], pinEvs = null;
    const pinStop = () => {
      if (pinRO) { try { pinRO.disconnect(); } catch (e) { /* ignore */ } pinRO = null; }
      clearTimeout(pinT); pinTs.forEach(clearTimeout); pinTs = [];
      if (pinEvs) { pinEvs.forEach((ev) => log.removeEventListener(ev, pinStop)); pinEvs = null; }
    };
    function pinEnd() {
      pinStop();
      scrollEnd();
      pinEvs = ["wheel", "touchstart", "pointerdown", "keydown"];
      pinEvs.forEach((ev) => log.addEventListener(ev, pinStop, { passive: true }));
      if (window.ResizeObserver) { pinRO = new ResizeObserver(() => { if (pinRO) scrollEnd(); }); log.querySelectorAll(".tt-m").forEach((n) => pinRO.observe(n)); }
      pinTs = [60, 250, 700, 1400].map((ms) => setTimeout(() => { if (pinEvs) scrollEnd(); }, ms));
      pinT = setTimeout(pinStop, 2200);
    }

    function renderLog() {
      log.innerHTML = "";
      const h = hist();
      if (!h.length) {
        const e = document.createElement("div");
        e.className = "tt-empty";
        e.innerHTML = '<span class="tt-ic big">' + TT_CAP + "</span><h2>از کجا شروع کنیم؟</h2><p class=\"tt-price\">هر سوال = ۲ پولک</p>";
        log.appendChild(e);
        downSync();
        return;
      }
      h.forEach((m, i) => log.appendChild(bubble(m.r === "u" ? "user" : "ai", m.c, "", m.r === "a" && m.p && i === h.length - 1 ? { btn: true } : null, m.r === "u" && m.f ? m.f.map((id) => ({ id: id })) : null)));
      ttFitSoon(log);
      pinEnd(); downSync();
    }

    function autosize() {
      const was = log.scrollHeight - log.scrollTop - log.clientHeight < 4;   /* اگر ته گفت‌وگو بودی، با بلندشدن کادر نوشتن همان‌جا بمان */
      ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 132) + "px";
      if (was) log.scrollTop = log.scrollHeight;
    }
    let sendMode = "";
    function sync() {
      ["ttChg"].forEach((id) => { $(id).disabled = busy; });
      side.classList.toggle("busy", busy);
      $("ttClip").disabled = busy || reading || atts.length >= ATT_MAX;
      $("ttAts").querySelectorAll("button").forEach((b) => { b.disabled = busy; });
      const mode = busy ? "stop" : "send";
      if (mode !== sendMode) {
        sendMode = mode;
        sendBtn.classList.toggle("stop", busy);
        sendBtn.innerHTML = busy ? TT_STOP : CI.send;
        sendBtn.setAttribute("aria-label", busy ? "توقف پاسخ" : "ارسال");
      }
      sendBtn.disabled = busy ? false : (!ta.value.trim() || !subjName());
    }
    const stop = () => { userStop = true; try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ } if (stopHook) stopHook(); };

    const typing = () => {
      const d = document.createElement("div");
      d.className = "tt-m ai typing";
      d.innerHTML = '<span class="tt-av">' + TT_CAP + '</span><div class="tt-b"><span class="tt-dots" role="status" aria-label="معلم در حال نوشتن است"><i></i><i></i><i></i></span></div>';
      return d;
    };

    /* درخواست به معلم. onText(متنِ تا‌اکنون) با رسیدن هر تکه صدا زده می‌شود.
       نتیجه: {reply, left, inc, error?, stopped?}  یا  {error, code?, stopped?} */
    async function ask(history, onText, onFiles, imgs) {
      const M = ttModel(st.model);
      const s = auth.get();
      if (!s) return { error: "نشست شما منقضی شده است. دوباره وارد شوید.", code: "no_session" };
      userStop = false;
      ctl = window.AbortController ? new AbortController() : null;
      const hdr = setTimeout(() => { try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ } }, 75000);
      let res;
      try {
        res = await fetch(cfg.SUPABASE_URL + "/functions/v1/tutor", {
          method: "POST",
          signal: ctl ? ctl.signal : undefined,
          headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
          body: JSON.stringify({
            token: s.token, grade: st.grade === "عمومی" ? "" : st.grade, subject: subjName(), book: curBook() ? curBook().slug : undefined, provider: M.provider, model: M.model, stream: true, chat: st.active,
            images: (M.vision && imgs && imgs.length) ? imgs.map((x) => x.u) : undefined,
            thumbs: (M.vision && imgs && imgs.length) ? imgs.map((x) => x.t) : undefined,
            messages: history.slice(-16).map((m, i, arr) => { const o = { role: m.r === "u" ? "user" : "assistant", content: m.c }; if (m.r === "u" && i === arr.length - 1 && String(m.c).trim() !== "ادامه بده") o.content = m.c + TT_BOARD_RULES + (!(M.vision && imgs && imgs.length) && arr.slice(0, -1).some((x) => x.r === "u" && ((x.f && x.f.length) || x.im)) ? TT_NOIMG : ""); if (m.r === "u" && m.f && m.f.length && i === arr.length - 1) o.files = m.f; return o; })   /* شناسه‌ی عکسِ پیام‌های قبلی فرستاده نمی‌شود؛ فقط برای خودِ آخرین پیام (مثلاً «تلاش دوباره») */,
          }),
        });
      } catch (e) {
        clearTimeout(hdr);
        if (userStop) return { error: "پاسخ متوقف شد.", stopped: true };
        return { error: "اتصال به سرور برقرار نشد. اینترنت‌تان را بررسی کنید و دوباره تلاش کنید." };
      }
      clearTimeout(hdr);
      if (res.ok && /text\/event-stream/i.test(res.headers.get("content-type") || "") && res.body && res.body.getReader) {
        const rd = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "", txt = "", left, left2, err = "", done = false, trunc = false, stall = false;
        const line = (ln) => {
          ln = ln.replace(/\r$/, "");
          if (ln.indexOf("data:") !== 0) return;
          let j; try { j = JSON.parse(ln.slice(5)); } catch (e) { return; }
          if (typeof j.d === "string") { txt += j.d; onText(txt); }
          else if (Array.isArray(j.files)) { if (onFiles) onFiles(j.files); }
          else if (j.done) { done = true; left = j.left; left2 = j.tokens; trunc = !!j.truncated; }
          else if (j.error) err = String(j.error);
        };
        const read = () => new Promise((resolve, reject) => {
          /* اگر ۴۵ ثانیه هیچ چیزی (حتی ضربانِ سرور) نرسد، اتصال مرده است */
          const tm = setTimeout(() => { stall = true; try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ } reject(new Error("stall")); }, 45000);
          rd.read().then((v) => { clearTimeout(tm); resolve(v); }, (e) => { clearTimeout(tm); reject(e); });
        });
        try {
          for (;;) {
            const r = await read();
            if (r.done) break;
            buf += dec.decode(r.value, { stream: true });
            let i;
            while ((i = buf.indexOf("\n")) >= 0) { const ln = buf.slice(0, i); buf = buf.slice(i + 1); line(ln); }
          }
          if (buf) line(buf);
        } catch (e) { if (!err && !done && !userStop) err = stall ? "پاسخ دیر رسید و قطع شد." : "اتصال در میانه‌ی پاسخ قطع شد."; }
        if (txt && done && !err) return { reply: txt, left: left, tokens: left2, inc: trunc };
        if (txt) return { reply: txt, inc: true, error: userStop ? "پاسخ را متوقف کردی." : (err || "پاسخ ناقص ماند."), stopped: userStop };
        if (userStop) return { error: "پاسخ متوقف شد.", stopped: true };
        return { error: err || "پاسخ ناقص بود. دوباره تلاش کنید." };
      }
      let d = null;
      try { d = await res.json(); } catch (e) { /* ignore */ }
      if (d && Array.isArray(d.files) && onFiles) onFiles(d.files);
      if (res.ok && d && d.reply) return { reply: String(d.reply), left: d.left, tokens: d.tokens, inc: false };
      if (res.status === 401 && d && d.code === "no_session") { auth.clear(); }
      return { error: (d && d.error) || "پاسخ دادن ممکن نشد. دوباره تلاش کنید.", code: d && d.code, tokens: d && d.tokens };
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    async function submit(retry, forced) {
      if (busy) return;
      let text;
      if (forced) text = forced;
      else if (retry && lastFailed) text = lastFailed;
      else { text = ta.value.trim(); if (!text || !subjName()) return; }
      lastFailed = null;
      if (!forced && !retry) autoLeft = 1;   /* اگر پاسخ وسط کار قطع شد، یک بار خودکار «ادامه بده» می‌فرستیم */
      const chat = curChat();
      if (!chat) return;
      const key = chat.id;
      const h = chat.msgs;
      const firstMsg = !retry && !forced && !h.length;
      chat.t = Date.now();   /* تازه‌ترین گفت‌وگو بالای فهرست */
      log.querySelectorAll(".tt-m.err").forEach((n) => n.remove());
      log.querySelectorAll(".tt-m").forEach((n) => { if (n.style.minHeight) n.style.minHeight = ""; });   /* جای خالیِ پیام قبلی دیگر لازم نیست */
      log.querySelectorAll(".tt-inc .btn").forEach((n) => n.remove());
      const mine = (!forced && ttModel(st.model).vision && atts.length) ? atts.slice() : [];   /* عکس‌هایی که با همین پیام می‌روند (هنوز روی سرور نیستند) */
      let ub = null;
      if (!retry) {
        if (!h.length) log.innerHTML = "";
        h.push({ r: "u", c: text });
        ub = bubble("user", text, "", null, mine.map((x) => ({ u: x.u, t: x.t })));
        log.appendChild(ub);
        if (!forced) { ta.value = ""; autosize(); }
      } else {
        const ms = log.querySelectorAll(".tt-m.me");
        ub = ms.length ? ms[ms.length - 1] : null;
      }
      const um = h[h.length - 1];   /* پیامِ کاربر که الان جواب می‌گیرد */
      if (mine.length) um.im = 1;   /* این پیام عکس داشته: در پیام‌های بعدی به مدل گفته می‌شود عکس‌های قبلی دیده نمی‌شود */
      if (firstMsg) nameChat(chat, text);   /* همان لحظه‌ی اولین پیام، نام‌گذاری شروع می‌شود (موازی با پاسخ) */
      persist();
      renderSide();
      busy = true; sync();
      const ty = typing();
      log.appendChild(ty);
      /* پیامِ تو یک بار بالای کادر می‌نشیند و پاسخ زیرش نوشته می‌شود؛ از این به بعد کادر خودش جابه‌جا نمی‌شود، هر قدر پاسخ بلند باشد */
      let room = 0;
      if (ub) {
        const cs = getComputedStyle(log);
        const padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0;
        room = Math.max(0, log.clientHeight - padT - padB - ub.offsetHeight - 12);
        ty.style.minHeight = room + "px";
        log.scrollTop = Math.max(0, ub.offsetTop - padT);
      }
      downSync();

      /* نمایش زنده: متنی که از شبکه می‌رسد در صف می‌ماند و هر ~۶۰ میلی‌ثانیه یک (یا اگر صف بلند باشد چند) کلمه‌ی کامل از آن آشکار می‌شود؛ هر کلمه با یک محوشدگیِ نرم (fade) می‌آید.
         پس نه کلمه‌به‌کلمه می‌پرد و نه به سرعتِ تکه‌های شبکه بستگی دارد. پاراگراف‌های تمام‌شده یک بار رندر می‌شوند (فرمول‌ها هم) و فقط پاراگرافِ در حال نوشتن دوباره ساخته می‌شود. */
      const FADE = 0, TICK = 60;   /* هر کلمه همان لحظه که می‌رسد دیده می‌شود (بدون صف و محوشدگی) */
      let live = null, liveB = null, tail = null, cur = "", shown = 0, stableLen = 0, timer = 0, fin = false, ending = false, drainRes = null;
      let chunkLen = 0, lastEnd = 0;
      const marks = [];   /* [{a,b,t}]: نویسه‌های دیدنیِ a تا b در لحظه‌ی t آشکار شدند */
      const tlen = (root) => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n = 0, x; while ((x = w.nextNode())) n += x.nodeValue.length; return n; };
      const settled = (endPos, now) => {
        if (!FADE) return true;
        for (let i = 0; i < marks.length; i++) if (marks[i].b >= endPos) return marks[i].a >= endPos || now - marks[i].t >= FADE;
        return true;
      };
      const fadeWrap = (root, off, now) => {
        const rec = marks.filter((m) => now - m.t < FADE);
        if (!rec.length) return;
        const lo = rec[0].a;
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let n;
        while ((n = w.nextNode())) nodes.push(n);
        let pos = off;
        nodes.forEach((node) => {
          const txt = node.nodeValue, a0 = pos, b0 = pos + txt.length;
          pos = b0;
          if (b0 <= lo) return;
          const frag = document.createDocumentFragment();
          let cursor = 0;
          for (let k = 0; k < rec.length; k++) {
            const r = rec[k];
            if (r.b <= a0 || r.a >= b0) continue;
            const s0 = Math.max(r.a, a0) - a0, e0 = Math.min(r.b, b0) - a0;
            if (s0 > cursor) frag.appendChild(document.createTextNode(txt.slice(cursor, s0)));
            const sp = document.createElement("span");
            sp.className = "tt-fd";
            sp.style.animationDelay = "-" + Math.round(now - r.t) + "ms";
            sp.textContent = txt.slice(s0, e0);
            frag.appendChild(sp);
            cursor = e0;
          }
          if (cursor === 0) return;
          if (cursor < txt.length) frag.appendChild(document.createTextNode(txt.slice(cursor)));
          node.parentNode.replaceChild(frag, node);
        });
      };
      const trimMarks = (total) => {
        if (total > lastEnd) { marks.push({ a: lastEnd, b: total, t: performance.now() }); lastEnd = total; }
        else if (total < lastEnd) {   /* متنِ دیدنی کوتاه شد (مثلاً فرمولِ نیمه‌کاره کنار رفت) */
          lastEnd = total;
          while (marks.length && marks[marks.length - 1].a >= total) marks.pop();
          if (marks.length) marks[marks.length - 1].b = Math.min(marks[marks.length - 1].b, total);
        }
      };
      const render = () => {
        if (!live) return;
        const now = performance.now();
        const v = cur.slice(0, shown);
        const cut = ttSplit(v, stableLen);
        tail.innerHTML = ttMd(v.slice(stableLen), true, TT_BD);
        ttFitEq(tail);
        trimMarks(chunkLen + tlen(tail));   /* کلماتِ این دسته همین حالا ثبت می‌شوند */
        if (cut > stableLen) {
          const tmp = document.createElement("div");
          tmp.innerHTML = ttMd(v.slice(stableLen, cut), false, TT_BD_A);
          const len = tlen(tmp);
          if (settled(chunkLen + len, now)) {   /* پاراگراف وقتی ثابت می‌شود که محوشدگیِ کلماتش تمام شده باشد (تا نپرد) */
            const added = [];
            while (tmp.firstChild) { const nd = tmp.firstChild; added.push(nd); liveB.insertBefore(nd, tail); }
            added.forEach((nd) => { if (nd.nodeType === 1) { renderMath(nd); ttFitSoon(nd); } }); ttBoardMark(liveB);
            chunkLen += len; stableLen = cut;
            tail.innerHTML = ttMd(v.slice(stableLen), true, TT_BD);
            ttFitEq(tail);
            trimMarks(chunkLen + tlen(tail));
          }
        }
        if (FADE) fadeWrap(tail, chunkLen, now);
        while (marks.length > 1 && now - marks[0].t > FADE + 1500) marks.shift();
        downSync();
      };
      const settle = () => { if (drainRes) { const f = drainRes; drainRes = null; f(); } };
      const wordsIn = (a, b) => { let n = 0; for (let i = a; i < b; i++) { const c = cur.charCodeAt(i); if (c === 32 || c === 10 || c === 160) n++; } return n; };
      const isWs = (c) => c === " " || c === "\n" || c === "\t" || c === "\u00a0";
      const advance = () => {
        if (document.hidden) { shown = cur.length; return; }
        const bw = wordsIn(shown, cur.length);
        const want = ending ? Math.max(4, Math.ceil(bw / 5)) : Math.max(1, Math.round(bw / 10));   /* معمولاً کلمه‌به‌کلمه؛ اگر صف بلند شد کمی تندتر تا عقب نماند */
        let i = shown, n = 0;
        while (i < cur.length && n < want) {
          let j = i;
          while (j < cur.length && !isWs(cur.charAt(j))) j++;
          if (j >= cur.length) { if (ending || j - i > 40) { i = cur.length; n++; } break; }   /* کلمه‌ی آخر هنوز کامل نشده */
          while (j < cur.length && isWs(cur.charAt(j))) j++;
          i = j; n++;
        }
        shown = i;
      };
      const tick = () => {
        timer = 0;
        if (fin) return;
        const before = shown;
        advance();
        if (shown !== before) render();
        if (cur.length > shown) timer = setTimeout(tick, TICK); else settle();
      };
      const kick = () => { if (!timer && !fin) timer = setTimeout(tick, TICK); };
      let raf = 0;
      const show = () => { shown = cur.length; if (!raf && !fin) raf = requestAnimationFrame(() => { raf = 0; if (!fin) render(); }); };
      const flushNow = () => { shown = cur.length; settle(); };
      const drain = () => new Promise((res) => {
        if (!live || cur.length <= shown) return res();
        ending = true; drainRes = res; kick();
        setTimeout(flushNow, 4000);   /* اگر به هر دلیل تمام نشد، گیر نکن */
      });
      stopHook = flushNow;
      const finish = (full) => {
        fin = true;
        if (timer) { clearTimeout(timer); timer = 0; }
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (!live) return;
        const rest = full.slice(stableLen);
        if (rest.trim()) {
          const tmp = document.createElement("div");
          tmp.innerHTML = ttMd(rest, false, TT_BD_A);
          const added = [];
          while (tmp.firstChild) { const nd = tmp.firstChild; added.push(nd); liveB.insertBefore(nd, tail); }
          added.forEach((nd) => { if (nd.nodeType === 1) { renderMath(nd); ttFitSoon(nd); } }); ttBoardMark(liveB);
        }
        tail.remove();
        live.classList.remove("streaming");
        live._t = full;
        downSync();
      };
      log.setAttribute("aria-busy", "true");
      log.setAttribute("aria-live", "off");
      let acked = false;
      const r = await ask(h, (t) => {
        if (!alive || !ok() || key !== st.active) return;
        cur = t;
        if (!live) {
          ty.remove();
          live = bubble("ai", "", "in streaming");
          if (room) live.style.minHeight = room + "px";
          liveB = live.querySelector(".tt-b");
          tail = document.createElement("div");
          tail.className = "tt-tail";
          liveB.appendChild(tail);
          log.appendChild(live);
        }
        show();
      }, (ids) => {   /* عکس‌ها روی دیتابیس ذخیره شد: از این به بعد فقط شناسه‌شان با گفت‌وگو می‌ماند */
        if (acked || !alive || !ids.length) return;
        acked = true;
        const f = ids.filter((x) => typeof x === "string" && TT_FID.test(x)).slice(0, 5);
        if (f.length) { um.f = f; persist(); }
        if (mine.length && key === st.active) { atts = []; attDraw(); clipSync(); }
      }, mine);
      /* عکسِ پیوست فقط با همین پیام می‌رود: اگر درخواست تمام شد (حتی اگر سرور رویدادِ «ذخیره شد» نفرستاد) از کادرِ نوشتن پاک می‌شود؛ در خطا برای «تلاش دوباره» می‌ماند */
      if (mine.length && key === st.active && (r.reply || (!r.error && !r.stopped))) { atts = []; attDraw(); clipSync(); }
      if (alive && ok() && live && !r.stopped) { await drain(); if (FADE && alive && ok() && !userStop) await sleep(FADE); } else flushNow();
      stopHook = null;
      if (timer) { clearTimeout(timer); timer = 0; }
      fin = true;
      log.removeAttribute("aria-busy");
      log.setAttribute("aria-live", "polite");
      if (!alive || !ok()) return;
      busy = false;
      ty.remove();
      /* موجودی پولک: سرور بعد از کسر ۲ پولک موجودی تازه را می‌فرستد؛ اگر نفرستاد، از سرور می‌پرسیم */
      if (typeof r.tokens === "number") tkSet(r.tokens);
      else if (!forced) tkSync(true);
      const willAuto = !!(r.reply && r.inc && !r.stopped && !userStop && autoLeft > 0 && key === st.active);
      if (r.reply) {
        chat.msgs.push(r.inc ? { r: "a", c: r.reply, p: 1 } : { r: "a", c: r.reply });
        if (chat.msgs.length > MAX_MSGS) chat.msgs = chat.msgs.slice(-MAX_MSGS);
        chat.t = Date.now();
        persist();
        renderSide();
        if (key === st.active) {
          if (live && live.isConnected) {
            finish(r.reply);
            if (r.inc && !willAuto) incNote(live, ttSafe(r.error), true);
          } else {
            const el = bubble("ai", r.reply, "in", r.inc && !willAuto ? { btn: true } : null);
            if (room) el.style.minHeight = room + "px";
            log.appendChild(el);
            ttFitSoon(el);
            scrollToEl(el);
          }
        }
      } else if (key === st.active) {
        if (live) live.remove();
        lastFailed = text;
        const broke = r.code === "insufficient";
        if (broke) {   /* پولک کافی نبود: پیام برمی‌گردد توی کادر تا بعد از خرید دوباره بفرستد */
          const arr = chat.msgs;
          if (arr.length && arr[arr.length - 1].r === "u") arr.pop();
          if (!arr.length && !chat.man) { chat.title = ""; chat.ai = false; chat.seq++; }   /* پیامی نمانده؛ عنوان هم پاک می‌شود تا با پیام بعدی دوباره ساخته شود */
          persist(); renderSide(); lastFailed = null;
          if (!forced) { ta.value = text; autosize(); }
          renderLog();
        }
        const e = document.createElement("div");
        e.className = "tt-m ai err";
        e.setAttribute("role", "alert");
        e.innerHTML = '<span class="tt-av">!</span><div class="tt-b"></div>';
        e.querySelector(".tt-b").textContent = ttSafe(r.error);
        if (broke) {
          const bb = document.createElement("a");
          bb.className = "btn small"; bb.href = "/tokens"; bb.textContent = "خرید پولک";
          e.querySelector(".tt-b").appendChild(document.createElement("br"));
          e.querySelector(".tt-b").appendChild(bb);
        } else if (r.code !== "limit" && r.code !== "no_session") {
          const rb = document.createElement("button");
          rb.type = "button"; rb.className = "btn ghost small"; rb.textContent = "تلاش دوباره";
          rb.addEventListener("click", () => submit(true));
          e.querySelector(".tt-b").appendChild(document.createElement("br"));
          e.querySelector(".tt-b").appendChild(rb);
        }
        log.appendChild(e);
        downSync();
        if (r.code === "no_session") setTimeout(() => { if (ok()) go("/signup"); }, 1800);
      }
      sync();
      if (willAuto) { autoLeft--; setTimeout(() => { if (alive && ok() && !busy) submit(false, "ادامه بده"); }, 500); }
      else if (fine.matches) { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }

    const fine = window.matchMedia("(pointer: fine)");
    ta.addEventListener("input", () => { autosize(); sync(); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && fine.matches) { e.preventDefault(); if (!busy) submit(); } });
    $("ttForm").addEventListener("submit", (e) => { e.preventDefault(); if (busy) stop(); else submit(); });
    $("ttChg").addEventListener("click", openPick);
    const clipSync = () => {
      const v = !!ttModel(st.model).vision;
      $("ttClip").hidden = !v;
      if (!v && atts.length) attReset();
      ta.placeholder = v && atts.length ? "درباره‌ی عکس بپرس…" : phText();
      sync(); fit();
    };
    const attDraw = () => {
      const bx = $("ttAts");
      bx.textContent = "";
      atts.forEach((it, i) => {
        const w = document.createElement("span");
        w.className = "tt-at";
        const im = document.createElement("img"); im.alt = "عکس پیوست‌شده"; im.src = it.t || it.u;
        const x = document.createElement("button"); x.type = "button"; x.setAttribute("aria-label", "حذف عکس"); x.innerHTML = CI.close; x.disabled = busy;
        x.addEventListener("click", () => { if (busy) return; atts.splice(i, 1); attDraw(); clipSync(); ta.focus(); });
        w.appendChild(im); w.appendChild(x); bx.appendChild(w);
      });
      $("ttAttBox").hidden = !atts.length;
    };
    const attReset = () => { atts = []; attDraw(); ta.placeholder = phText(); };
    /* عکس را کوچک می‌کنیم (حداکثر ۱۲۸۰ پیکسل، JPEG) تا سریع بالا برود، و یک بندانگشتیِ کوچک هم برای نمایش در گفت‌وگو می‌سازیم */
    const readImg = (file) => new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        try {
          let w = im.naturalWidth, h = im.naturalHeight;
          if (!w || !h) throw new Error("size");
          const draw = (max, q0, limit) => {
            const k = Math.min(1, max / Math.max(w, h));
            const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
            const c = document.createElement("canvas");
            c.width = cw; c.height = ch;
            const g = c.getContext("2d");
            g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch); g.drawImage(im, 0, 0, cw, ch);
            let q = q0, out = c.toDataURL("image/jpeg", q);
            while (out.length > limit && q > 0.35) { q -= 0.12; out = c.toDataURL("image/jpeg", q); }
            c.width = c.height = 0;
            return out;
          };
          const u = draw(1280, 0.84, 1600000), t = draw(256, 0.72, 55000);
          URL.revokeObjectURL(url); resolve({ u: u, t: t });
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error("decode")); };
      im.src = url;
    });
    $("ttClip").addEventListener("click", () => { if (!busy && !reading && atts.length < ATT_MAX) $("ttFile").click(); });
    $("ttFile").addEventListener("change", async () => {
      const all = Array.prototype.slice.call($("ttFile").files || []);
      $("ttFile").value = "";
      if (!all.length || busy || reading || !alive) return;
      const isImg = (f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(f.name);
      const imgs = all.filter(isImg);
      if (!imgs.length) { toast("فقط فایل عکس را می‌شود پیوست کرد."); return; }
      const small = imgs.filter((f) => f.size <= 25 * 1024 * 1024);
      if (!small.length) { toast("حجم عکس زیاد است؛ عکس کوچک‌تری انتخاب کنید."); return; }
      reading = true; sync();
      let bad = 0;
      try {
        for (let i = 0; i < small.length && atts.length < ATT_MAX; i++) {
          try {
            const d = await readImg(small[i]);
            if (!alive || !ttModel(st.model).vision) return;
            if (atts.length < ATT_MAX) atts.push(d);
          } catch (e) { bad++; }
        }
      } finally { reading = false; }
      if (!alive) return;
      attDraw();
      if (bad && !atts.length) toast("این عکس باز نشد. یک عکس JPG یا PNG انتخاب کنید.");
      ta.placeholder = atts.length ? "درباره‌ی عکس بپرس…" : phText();
      sync(); fit(); if (fine.matches) { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    });
    /* ---------- نوار کناریِ گفت‌وگوها (چند گفت‌وگوی مستقل) ---------- */
    const NEWT = "گفت‌وگوی جدید";
    const wide = window.matchMedia("(min-width: 1100px)");   /* عریض: نوار همیشه کنار صفحه است؛ باریک: کشویی */
    const hdrEl = document.querySelector(".top");
    const side = document.createElement("aside");
    side.className = "tt-side";
    side.id = "ttSide";
    side.setAttribute("aria-label", "گفت‌وگوها");
    side.innerHTML = '<div class="ts-head"><h2>گفت‌وگوها</h2><button class="ts-x" id="tsX" type="button" aria-label="بستن فهرست">' + CI.close + "</button></div>" +
      '<button class="btn ts-new" id="tsNew" type="button">' + TT_NEW + "<span>" + NEWT + "</span></button>" +
      '<nav class="ts-list" id="tsList" aria-label="فهرست گفت‌وگوها"></nav>';
    const sideOv = document.createElement("div");
    sideOv.className = "ts-ov";
    document.body.appendChild(sideOv);
    document.body.appendChild(side);
    let collapsed = false;   /* فقط در حالت عریض؛ هر بار که وارد می‌شوی باز است (بستنش فقط برای همین دفعه است) */
    let drawer = false;                               /* فقط در حالت باریک */
    let renaming = "", menuEl = null;
    const isOpen = () => (wide.matches ? !collapsed : drawer);
    const sbs = () => [$("ttSb1"), $("ttSb2")];
    const visibleSb = () => sbs().filter((b) => b && b.offsetParent !== null)[0] || null;
    const setTop = () => { side.style.setProperty("--ts-top", (hdrEl ? Math.round(hdrEl.getBoundingClientRect().bottom) : 64) + "px"); };
    function applySide() {
      const open = isOpen();
      side.classList.toggle("on", open);
      sideOv.classList.toggle("on", !wide.matches && drawer);
      document.documentElement.classList.toggle("tt-side-on", wide.matches && !collapsed);
      sbs().forEach((b) => { if (b) b.setAttribute("aria-expanded", String(open)); });
      if ("inert" in side) side.inert = !open;
      setTop();
    }
    function closeDrawer(noFocus) {
      if (wide.matches || !drawer) return;
      drawer = false;
      applySide();
      if (!noFocus) { const b = visibleSb(); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }
    }
    function toggleSide() {
      if (wide.matches) { collapsed = !collapsed; applySide(); fit(); return; }
      drawer = !drawer;
      applySide();
      if (drawer) { try { $("tsNew").focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      else { const b = visibleSb(); if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }
    }
    const subLine = (c) => ((c.grade && c.grade !== "عمومی") ? c.grade + " · " : "") + (c.subj || "");
    const titleOf = (c) => c.title || NEWT;

    function renderSide(flashId) {
      if (!alive || renaming) return;   /* وسط تغییر نام، فهرست دوباره ساخته نمی‌شود */
      const list = $("tsList");
      if (!list) return;
      const sc = list.scrollTop;
      list.textContent = "";
      st.chats.slice().sort((x, y) => y.t - x.t).forEach((c) => {
        const it = document.createElement("div");
        it.className = "ts-it" + (c.id === st.active ? " on" : "");
        it.setAttribute("data-id", c.id);
        const op = document.createElement("button");
        op.type = "button"; op.className = "ts-open";
        if (c.id === st.active) op.setAttribute("aria-current", "true");
        const t = document.createElement("span");
        t.className = "ts-t" + (c.title ? "" : " ts-empty") + (c.id === flashId ? " fresh" : "");
        t.textContent = titleOf(c);
        op.appendChild(t);
        const sl = subLine(c);
        if (sl) { const sm = document.createElement("small"); sm.textContent = sl; op.appendChild(sm); }
        const mo = document.createElement("button");
        mo.type = "button"; mo.className = "ts-more";
        mo.setAttribute("aria-haspopup", "menu");
        mo.setAttribute("aria-label", "گزینه‌های «" + titleOf(c) + "»");
        mo.innerHTML = TT_DOTS;
        it.appendChild(op); it.appendChild(mo);
        list.appendChild(it);
      });
      list.scrollTop = sc;
      side.classList.toggle("busy", busy);
    }

    const closeMenu = () => { if (menuEl) { menuEl.remove(); menuEl = null; } };
    const openChatMenu = (id, anchor, x, y, fromKey) => {
      closeMenu();
      if (!chatById(id)) return;
      menuEl = document.createElement("div");
      menuEl.className = "cmenu" + (fromKey ? " kb" : "");
      menuEl.setAttribute("role", "menu");
      menuEl.setAttribute("aria-label", "گزینه‌های گفت‌وگو");
      menuEl.innerHTML = '<button type="button" role="menuitem" data-a="rn">' + CI.edit + "<span>تغییر نام</span></button>" +
        '<button type="button" role="menuitem" class="dng" data-a="del">' + CI.trash + "<span>حذف</span></button>";
      document.body.appendChild(menuEl);
      const ar = anchor ? anchor.getBoundingClientRect() : null;
      const px = ar ? ar.left : x, py = ar ? ar.bottom + 4 : y;
      const w = menuEl.offsetWidth, h = menuEl.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
      menuEl.style.left = Math.max(8, Math.min(px, vw - w - 8)) + "px";
      menuEl.style.top = Math.max(8, py + h + 8 > vh ? (ar ? ar.top - h - 4 : py - h) : py) + "px";
      const back = () => { if (anchor && anchor.isConnected) { try { anchor.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } };
      menuEl.addEventListener("click", (e) => {
        const bt = e.target.closest ? e.target.closest("button[data-a]") : null;
        if (!bt) return;
        const a = bt.getAttribute("data-a");
        closeMenu();
        if (a === "rn") startRename(id); else delChat(id);
      });
      menuEl.addEventListener("keydown", (e) => {
        const bs = Array.prototype.slice.call(menuEl.querySelectorAll("button")), i = bs.indexOf(document.activeElement);
        if (e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
        else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(); back(); }
      });
      menuEl.querySelector("button").focus({ preventScroll: true });
    };

    function startRename(id) {
      const c = chatById(id);
      const it = c && $("tsList").querySelector('.ts-it[data-id="' + id + '"]');
      if (!it || renaming) return;
      renaming = id;
      const op = it.querySelector(".ts-open");
      const inp = document.createElement("input");
      inp.type = "text"; inp.className = "ts-rn"; inp.maxLength = 60; inp.value = c.title; inp.placeholder = NEWT;
      inp.setAttribute("dir", "auto"); inp.setAttribute("aria-label", "نام گفت‌وگو"); inp.autocomplete = "off";
      op.replaceWith(inp);
      it.classList.add("rn");
      it.querySelector(".ts-more").hidden = true;
      inp.focus(); inp.select();
      let done = false;
      const end = (save) => {
        if (done) return;
        done = true; renaming = "";
        if (save) {
          const v = inp.value.replace(/\s+/g, " ").trim().slice(0, 60), cc = chatById(id);
          if (cc && v && v !== cc.title) { cc.title = v; cc.man = true; cc.ai = false; cc.seq++; persist(); }
        }
        renderSide();
        const nb = $("tsList") && $("tsList").querySelector('.ts-it[data-id="' + id + '"] .ts-open');
        if (nb && document.activeElement === document.body) { try { nb.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); end(true); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(false); }
      });
      inp.addEventListener("blur", () => end(true));
    }

    /* رفتن به یک گفت‌وگو (بدون هیچ شرطی؛ شرط‌ها در صدازننده‌هاست) */
    function activate(id) {
      const c = chatById(id);
      if (!c) return;
      st.active = id; prevSel = null; lastFailed = null; attReset();
      if (c.grade && c.subj) { st.grade = c.grade; st.subject = c.subj; st.other = ""; st.book = c.book; mode = "chat"; }
      else mode = "pick";
      persist(); renderLog(); renderPick(); applyCfg(); sync(); clipSync(); renderSide();
      try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
      requestAnimationFrame(fit);
    }
    const busyToast = () => toast("تا تمام شدن پاسخ صبر کن، یا آن را متوقف کن.");
    const switchTo = (id) => {
      if (id === st.active && mode === "chat") { closeDrawer(); return; }
      if (busy) { busyToast(); return; }
      activate(id);
      closeDrawer(true);
      if (mode === "chat" && fine.matches) { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    };
    const newChat = () => {
      if (busy) { busyToast(); return; }
      const c = curChat();
      if (c && !c.msgs.length && mode === "chat") { closeDrawer(true); if (fine.matches) ta.focus(); return; }   /* همین الان یک گفت‌وگوی خالی باز است */
      const base = c && c.grade && c.subj ? c : null;
      const d = newChatObj(base ? base.grade : "", base ? base.subj : "", base ? base.book : "");
      st.chats.push(d);
      activate(d.id);
      closeDrawer(true);
      if (mode === "chat" && fine.matches) { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    };
    async function delChat(id) {
      const c = chatById(id);
      if (!c) return;
      if (busy && id === st.active) { toast("اول پاسخ را متوقف کن، یا صبر کن تمام شود."); return; }
      const yes = await askConfirm({ title: "حذف گفت‌وگو؟", text: "«" + titleOf(c) + "» برای همیشه پاک می‌شود.", yes: "حذف", danger: true });
      if (!yes || !alive || !ok() || !chatById(id)) return;
      if (busy && id === st.active) return;   /* وسط پرسیدنِ تأیید، پاسخی شروع شده */
      const was = id === st.active;
      const gone = chatById(id);
      st.chats = st.chats.filter((x) => x.id !== id);
      if (gone) TCS.del(owner, gone);
      if (was) {
        const nx = st.chats.slice().sort((x, y) => y.t - x.t)[0];
        if (nx) activate(nx.id);
        else { const d = newChatObj(c.grade, c.subj, c.book); st.chats.push(d); activate(d.id); }
      } else { persist(); renderSide(); }
    }

    /* نام‌گذاری خودکار: همان لحظه‌ی اولین پیام یک درخواست کوتاه می‌رود؛ تا برسد، خودِ پیام (کوتاه‌شده) عنوان است. پولک کم نمی‌شود. */
    async function titleCall(text, grade, subj) {
      const s = auth.get();
      if (!s) return "";
      const c2 = window.AbortController ? new AbortController() : null;
      const tm = setTimeout(() => { try { if (c2) c2.abort(); } catch (e) { /* ignore */ } }, 15000);
      try {
        const res = await fetch(cfg.SUPABASE_URL + "/functions/v1/tutor", {
          method: "POST",
          signal: c2 ? c2.signal : undefined,
          headers: { "Content-Type": "application/json", apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY },
          body: JSON.stringify({ token: s.token, action: "title", text: String(text).slice(0, 400), grade: grade === "عمومی" ? "" : grade, subject: subj }),
        });
        if (!res.ok) return "";
        const d = await res.json();
        return d && typeof d.title === "string" ? d.title : "";
      } catch (e) { return ""; } finally { clearTimeout(tm); }
    }
    function nameChat(chat, text) {
      if (chat.man) return;
      const prov = provTitle(text);
      chat.title = prov; chat.ai = false;
      const seq = ++chat.seq, id = chat.id;
      titleCall(text, chat.grade, chat.subj).then((t) => {
        t = String(t || "").replace(/\s+/g, " ").trim().slice(0, 60);
        if (!t) return;
        if (alive) {
          const c = chatById(id);
          if (!c || c.man || c.seq !== seq || !c.msgs.length) return;
          c.title = t; c.ai = true;
          persist(); renderSide(id);
        } else {   /* صفحه بسته شده: فقط همین عنوان در حافظه به‌روز می‌شود */
          TCS.setTitle(owner, id, prov, t);
        }
      });
    }

    /* رویدادها */
    $("tsList").addEventListener("click", (e) => {
      const t = e.target.closest ? e.target.closest("button") : null;
      const it = t && t.closest(".ts-it");
      if (!t || !it) return;
      const id = it.getAttribute("data-id");
      if (t.classList.contains("ts-open")) switchTo(id);
      else if (t.classList.contains("ts-more")) openChatMenu(id, t, 0, 0, e.detail === 0);
    });
    $("tsList").addEventListener("dblclick", (e) => {
      const t = e.target.closest ? e.target.closest(".ts-open") : null;
      if (t) startRename(t.closest(".ts-it").getAttribute("data-id"));
    });
    $("tsList").addEventListener("contextmenu", (e) => {
      const it = e.target.closest ? e.target.closest(".ts-it") : null;
      if (!it || it.classList.contains("rn")) return;
      e.preventDefault();
      openChatMenu(it.getAttribute("data-id"), null, e.clientX, e.clientY, false);
    });
    $("tsList").addEventListener("scroll", closeMenu, { passive: true });
    $("tsNew").addEventListener("click", newChat);
    $("tsX").addEventListener("click", () => closeDrawer());
    sideOv.addEventListener("click", () => closeDrawer());
    sbs().forEach((b) => b.addEventListener("click", toggleSide));
    $("ttNew").addEventListener("click", newChat);
    const mselSync = () => {
      const el = $("ttMsel"); if (!el) return;
      const on = ttAdmin();
      el.hidden = !on;
      if (!on) return;
      if (!el.options.length) TT_MODELS.forEach((m) => { const o = document.createElement("option"); o.value = m.id; o.textContent = m.label; el.appendChild(o); });
      el.value = ttModel(st.model).id;
    };
    $("ttMsel").addEventListener("change", (e) => { if (!ttAdmin()) return; st.model = e.target.value; try { store.set("ttModel", st.model); } catch (e2) { /* ignore */ } clipSync(); });
    mselSync();
    window.addEventListener("authchange", mselSync);
    const onAgain = () => { if (alive && ok() && !busy) newChat(); };
    window.addEventListener("pz:tutor-again", onAgain);
    const onDocDown = (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); };
    const onDocKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (drawer && !wide.matches && !document.querySelector(".modal")) { e.preventDefault(); closeDrawer(); }
    };
    const onWide = () => { drawer = false; closeMenu(); applySide(); fit(); };
    document.addEventListener("pointerdown", onDocDown, true);
    document.addEventListener("keydown", onDocKey);
    window.addEventListener("resize", closeMenu);
    if (wide.addEventListener) wide.addEventListener("change", onWide); else if (wide.addListener) wide.addListener(onWide);
    $("ttBack").addEventListener("click", backToChat);

    applySide(); renderSide();
    renderPick(); renderLog(); applyCfg(); sync(); autosize(); clipSync();
    requestAnimationFrame(fit);
    setTimeout(fit, 700);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

    /* همگام‌سازی با حساب: همین حالا، و هر بار که به برنامه برمی‌گردیم یا اینترنت وصل می‌شود */
    const mergeFromServer = (out, info) => {
      if (!alive || !ok()) return;
      const prev = st.active;
      st.chats = out;
      const c = curChat();
      if (!c) {   /* گفت‌وگوی بازِ این صفحه در دستگاه دیگری حذف شده */
        const nx = st.chats.slice().sort((x, y) => y.t - x.t)[0];
        if (nx) activate(nx.id);
        else { const d = newChatObj(); st.chats.push(d); activate(d.id); }
        return;
      }
      if (info.changed.indexOf(prev) >= 0) {   /* همین گفت‌وگو در دستگاه دیگری ادامه پیدا کرده */
        if (c.grade && c.subj) { st.grade = c.grade; st.subject = c.subj; st.other = ""; st.book = c.book; if (mode !== "pick") mode = "chat"; }
        renderLog(); renderPick(); applyCfg(); sync(); clipSync();
      }
      persist(); renderSide();
    };
    const pullView = {
      chats: () => st.chats,
      skip: () => { const k = {}; if (busy) k[st.active] = 1; if (renaming) k[renaming] = 1; return k; },
      done: mergeFromServer,
    };
    const doPull = (force) => { if (alive && ok() && !document.hidden) TCS.pull(owner, pullView, force); };
    const onVis = () => doPull(false);
    const onOnline = () => { TCS.kick(); doPull(true); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    window.addEventListener("online", onOnline);
    TCS.kick();
    doPull(true);
    return function () {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
      window.removeEventListener("online", onOnline);
      try { if (ctl) ctl.abort(); } catch (e) { /* ignore */ }
      window.removeEventListener("resize", onResize);
      if (window.visualViewport) { window.visualViewport.removeEventListener("resize", onResize); window.visualViewport.removeEventListener("scroll", fit); }
      pinStop(); window.removeEventListener("pz:tutor-again", onAgain);
      document.documentElement.classList.remove("tt-page", "tt-side-on", "tt-chat", "tt-nofx");
      if (ttRo) { try { ttRo.disconnect(); } catch (e) { /* ignore */ } }
      document.documentElement.style.removeProperty("--vvh"); document.documentElement.style.removeProperty("--vvt");
      closePic();
      fcache.forEach((pr) => { pr.then((u) => { if (u) { try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } } }); });
      fcache.clear();
      document.removeEventListener("pointerdown", onDocDown, true);
      document.removeEventListener("keydown", onDocKey);
      window.removeEventListener("resize", closeMenu);
      if (wide.removeEventListener) wide.removeEventListener("change", onWide); else if (wide.removeListener) wide.removeListener(onWide);
      closeMenu();
      side.remove(); sideOv.remove();
    };
  }

  /* ---------- مسیریابی ---------- */
  let routeToken = 0;
  let cleanup = null;
  let routeCur = "", routePrev = "";
  /* صفحه‌ای که خودش با «عقب/جلو» کنار می‌آید (مثل بخش‌های مدیریت آزمون) true برمی‌گرداند تا صفحه از نو ساخته نشود */
  let navHook = null;
  let first = true;
  /* انیمیشنِ ورودِ محتوا فقط بار اولِ دیدنِ هر بخش (خانه، ساخت آزمون، گروه…) */
  const fxSeen = new Set();
  let fxTimer = 0;
  const fxOff = () => { clearTimeout(fxTimer); app.classList.remove("fx"); };
  app.addEventListener("click", fxOff, true);   /* نه در pointerdown: وسط کلیک نباید چیزی جابه‌جا شود */
  app.addEventListener("keydown", fxOff, true);

  /* کلید مدیریتِ آزمون از حساب کاربر خوانده می‌شود (نه از آدرس): اول حافظه‌ی همین صفحه، بعد آزمون‌های روی این دستگاه، بعد سرور */
  function withSecret(kind, id, query, token) {
    const run = (secret) => {
      if (token !== routeToken) return;
      if (kind === "m") viewManage(id, secret, /(^|&)new=1(&|$)/.test(query), token, { updated: /(^|&)updated=1(&|$)/.test(query), cleared: +((/(^|&)cleared=(\d+)/.exec(query) || [])[2] || 0) });
      else viewEdit(id, secret, token);
    };
    if (memSecrets[id]) { run(memSecrets[id]); return null; }
    const loc = store.localQuizzes().filter((x) => x.id === id)[0];
    if (loc && loc.secret) { run(loc.secret); return null; }
    const s = auth.get();
    if (!s) return viewGate(kind + "/" + id, token);
    setTitle();
    app.innerHTML = '<p class="muted">در حال بارگذاری…</p>';
    const load = () => rpc("quiz_secret", { p_token: s.token, p_id: id }).then((r) => {
      if (token !== routeToken) return;
      if (r && r.ok && r.secret) { memSecrets[id] = r.secret; run(r.secret); }
      else if (r && r.error === "no_session") { auth.clear(); go("/signup?next=" + kind + "/" + encodeURIComponent(id), true); }
      else showError("این آزمون در حساب شما نیست. با حسابی که آزمون را ساخته (یا مالک/مدیر گروه آن هستید) وارد شوید.");
    }).catch((e) => { if (token === routeToken) showError(e.message, load); });
    load();
    return null;
  }

  function route() {
    navHook = null;
    routePrev = routeCur;
    routeCur = location.pathname;
    if (gateOn) closeGate();
    if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
    qtOff();
    const token = ++routeToken;
    const initial = first;
    first = false;

    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) { showSetup(); return; }

    upgradeLegacy();
    const path = location.pathname;
    const query = location.search.replace(/^\?/, "");
    const parts = path.split("/").filter(Boolean).map(safeDecode);
    const okId = (s) => /^[A-Za-z0-9_-]{1,64}$/.test(s || "");

    /* سئو: فقط صفحه‌ی اصلی در گوگل می‌آید؛ بقیه (آزمون‌ها، حساب، گروه‌ها، آدرس نامعتبر) noindex و canonical درست می‌گیرند */
    try {
      const home = parts.length === 0, cn = document.querySelector('link[rel="canonical"]'), rb = document.querySelector('meta[name="robots"]');
      if (cn) cn.setAttribute("href", "https://pazmoonak.com" + (home ? "/" : location.pathname));
      if (rb) rb.setAttribute("content", home ? "index,follow,max-snippet:-1,max-image-preview:large" : "noindex,nofollow");
    } catch (e) { /* ignore */ }

    createGroup = parts[0] === "create" ? ((/(^|&)g=([0-9a-f]{8})(&|$)/.exec(query) || [])[2] || "") : "";

    const kind = parts[0] || "home";
    fxOff();
    if (!fxSeen.has(kind) && !reduceMotion()) {
      fxSeen.add(kind);
      app.classList.add("fx");
      fxTimer = setTimeout(fxOff, 1600);
    }

    if (!initial) window.scrollTo(0, 0);
    const tb = document.getElementById("tkBtn");
    if (tb) { if (parts[0] === "tokens") tb.setAttribute("aria-current", "page"); else tb.removeAttribute("aria-current"); }
    const hb = document.getElementById("homeBtn");
    if (hb) { if (parts.length === 0) hb.setAttribute("aria-current", "page"); else hb.removeAttribute("aria-current"); }

    if (parts[0] === "q") {
      if (!okId(parts[1])) showError("لینک آزمون نامعتبر است.");
      else if (!auth.get()) cleanup = viewGate("q/" + parts[1], token);
      else viewTake(parts[1], token, /(^|&)again=1(&|$)/.test(query));
    } else if (parts[0] === "m" || parts[0] === "edit") {
      if (!okId(parts[1])) showError("لینک مدیریت نامعتبر است.");
      else cleanup = withSecret(parts[0], parts[1], query, token);
    } else if (parts[0] === "gen") {
      if (!/^[0-9a-fA-F-]{36}$/.test(parts[1] || "")) showError("لینک نامعتبر است.");
      else cleanup = auth.get() ? viewGen(parts[1].toLowerCase(), token) : viewGate("gen/" + parts[1], token);
    } else if (parts[0] === "groups") {
      cleanup = auth.get() ? viewGroups(token) : viewGate("groups", token);
    } else if (parts[0] === "g") {
      if (!GROUP_ID_RE.test(parts[1] || "")) showError("لینک گروه نامعتبر است.");
      else cleanup = auth.get() ? viewGroup(parts[1], token) : viewGate("g/" + parts[1], token);
    } else if (parts[0] === "signup") {
      const nx = ((/(^|&)next=([^&]*)/.exec(query) || [])[2] || "");
      /* بعد از ثبت‌نام/ورود همیشه به خانه می‌رود؛ فقط لینک مستقیم یک آزمون (q/…) یا نتایجش (m/…) بعد از ورود باز می‌شود */
      signupNext = /^((q|m)\/[A-Za-z0-9_-]{1,64}|wallet|tokens|support|dane)$/.test(nx) ? nx : "";
      cleanup = viewSignup();
    } else if (parts[0] === "tutor") {
      if (!TUTOR_ON) go("/", true);
      else cleanup = auth.get() ? viewTutor(token) : viewGate("tutor", token);
    } else if (parts[0] === "dane") {
      cleanup = auth.get() ? viewDane(token) : viewGate("dane", token);
    } else if (parts[0] === "taken") {
      if (!okId(parts[1]) || parts.length !== 2 || !auth.get()) go("/", true);
      else viewTaken(parts[1], token);
    } else if (parts[0] === "tokens") {
      cleanup = auth.get() ? viewTokens(token) : viewGate("tokens", token);
    } else if (parts[0] === "wallet") {
      cleanup = auth.get() ? viewWallet(token) : viewGate("wallet", token);
    } else if (parts[0] === "terms") {
      cleanup = viewTerms();
    } else if (parts[0] === "public") {
      cleanup = viewPublic(token);
    } else if (parts[0] === "support") {
      cleanup = !auth.get() ? viewGate("support", token) : isSupAgent() ? viewAdminSupport(token, true) : viewSupport(token);
    } else if (parts[0] === "admin") {
      cleanup = parts[1] === "support" ? viewAdminSupport(token) : viewAdmin(token);
    } else if (parts[0] === "account") {
      cleanup = viewAccount();
    } else if (parts[0] === "create" && !auth.get()) {
      cleanup = viewGate(parts.slice(0, 2).join("/"), token);
    } else if (parts[0] === "create") {
      if (parts[1] === "ai") cleanup = viewAI();
      else if (parts[1] === "files") cleanup = viewFiles();
      else if (ACTIVE_MODES.indexOf(parts[1]) >= 0) cleanup = viewBuild(parts[1], /(^|&)draft=1(&|$)/.test(query));
      else viewChoose();
    } else {
      viewHome();
    }
    rsPaint();
    if (!initial) app.focus({ preventScroll: true });
  }

  /* دکمه‌ی «عقب/جلو» مرورگر (و لینک‌های قدیمی با #) */
  function onNavigate() {
    if (genLockHash !== null) {
      if (curPath() !== genLockHash) { try { history.pushState(null, "", genLockHash); } catch (e) { /* ignore */ } }
      return;
    }
    window.dispatchEvent(new Event("pz:nav"));
    if (navHook) { let done = false; try { done = !!navHook(); } catch (e) { done = false; } if (done) return; }
    route();
  }
  window.addEventListener("popstate", onNavigate);
  window.addEventListener("hashchange", () => { if (/^#\//.test(location.hash)) onNavigate(); });
  /* لینک‌های داخلی بدون بارگذاری دوباره‌ی صفحه باز می‌شوند (تب جدید، Ctrl/⌘ و کلیک وسط همان رفتار عادی مرورگر را دارند) */
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    const h = a.getAttribute("href") || "";
    if (h.charAt(0) !== "/" || h.charAt(1) === "/") return;
    /* صفحه‌های راهنمای ثابت (/azmoon-…) صفحه‌ی جدا هستند، نه مسیر برنامه: با بارگذاری معمولی باز می‌شوند */
    if (/^\/azmoon-[a-z0-9-]+\/?(?:[?#]|$)/.test(h)) return;
    e.preventDefault();
    go(h);
  });
  const menuBtn = document.getElementById("menuBtn");
  if (menuBtn) menuBtn.addEventListener("click", () => { if (menuClose) menuClose(); else openMenu(); });
  window.addEventListener("authchange", () => { if (menuClose) menuClose(true); });
  window.addEventListener("authchange", syncInviteWatch);
  syncAuthBtn();
  route();
  syncInviteWatch();
  validateSession();
  fzSync();
  genSync();
})();
