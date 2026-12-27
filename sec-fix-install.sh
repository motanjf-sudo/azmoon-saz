#!/bin/bash
# Pazmoonak: security update (Dec 2026). Run as root:   bash sec-fix-install.sh       Safe to run more than once.
# Database: stricter permission checks in two functions, limits on what one account can store, fewer functions reachable from outside.
# API program: limits on sign-in codes, request sizes and free helper calls; the server's own key works only on the server itself.
# Backs up first, tests, and goes back by itself if something fails. Never prints any key.
set -u
APP="${PZ_APP:-/opt/pazmoonak}"; DB="${PZ_DB:-pazmoonak}"; SVC="${PZ_SERVICE:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"; RESTART="${PZ_RESTART:-systemctl restart $SVC}"
[ "$(id -u)" = 0 ] || { echo "ERR: run as root"; exit 1; }
PSQL() { su postgres -c "PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB"; }
health() { for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do curl -fsS -m 4 "$API/healthz" 2>/dev/null | grep -q '"ok":true' && return 0; sleep 1.5; done; return 1; }
for c in node curl; do command -v $c >/dev/null 2>&1 || { echo "ERR: $c not found"; exit 1; }; done
[ -f "$APP/server.js" ] || { echo "ERR: $APP/server.js not found"; exit 1; }
echo "select 1" | PSQL >/dev/null 2>&1 || { echo "ERR: database $DB not reachable"; exit 1; }
MISS=$(echo "select string_agg(x, ' ') from unnest(array['group_member_remove','essay_mine','quiz_secret','session_uid','sf_put','fj_put','tutor_chat_put']) x where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x)" | PSQL)
[ -z "$MISS" ] || { echo "ERR: these functions are missing: $MISS - nothing was changed"; exit 1; }
health || { echo "ERR: the API is not healthy before the change - nothing was changed"; exit 1; }

BK=/root/sec-fix-backup-$(date +%Y%m%d-%H%M%S); mkdir -p "$BK/fn"; chmod 700 "$BK"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
echo "[1/5] backup: $BK"
cp -p "$APP/server.js" "$BK/server.js"; for f in tutor filefocus; do [ -f "$APP/fn/$f.js" ] && cp -p "$APP/fn/$f.js" "$BK/fn/$f.js"; done
echo "select pg_get_functiondef(p.oid) || ';' from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('group_member_remove', 'essay_mine')" | PSQL > "$BK/functions-before.sql"
[ "$(grep -c 'CREATE OR REPLACE FUNCTION' "$BK/functions-before.sql")" = 2 ] || { echo "ERR: backup of the functions failed - nothing was changed"; exit 1; }
cat > "$BK/undo.sh" <<UNDO
#!/bin/bash
# puts everything back exactly as it was before sec-fix-install.sh
{ echo 'begin;'; cat "$BK/functions-before.sql"; cat <<'SQL'
drop trigger if exists pz_a0_clean_answers on submissions; drop trigger if exists pz_lim_quiz on quizzes;
drop trigger if exists pz_lim_file on stored_files; drop trigger if exists pz_lim_part on stored_file_parts;
drop trigger if exists pz_lim_text on file_job_texts; drop trigger if exists pz_lim_image on file_job_images; drop trigger if exists pz_lim_chat on tutor_chats;
drop function if exists pz_clean_answers(), pz_lim_quiz(), pz_lim_file(), pz_lim_part(), pz_lim_text(), pz_lim_image(), pz_lim_chat(), pz_quota(text, text, int);
drop table if exists pz_quota_use;
do \$x\$ declare f text; begin foreach f in array array['pz_norm(text)','validate_questions(jsonb)','pz_gen_cost(integer,integer,integer)','token_price(integer)'] loop
  if to_regprocedure('public.' || f) is not null then execute 'grant execute on function public.' || f || ' to anon'; end if; end loop; end \$x\$;
commit;
SQL
} | su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" >/dev/null && echo "database: old version is back"
cat "$BK/server.js" > "$APP/server.js"; for f in tutor filefocus; do [ -f "$BK/fn/\$f.js" ] && cat "$BK/fn/\$f.js" > "$APP/fn/\$f.js"; done
$RESTART; echo "program: old version is back"
UNDO
chmod 700 "$BK/undo.sh"

echo "[2/5] database"
cat > "$W/fix.sql" <<'PZ_SQL'
begin;
set local lock_timeout = '10s';
-- 1 + 2) two functions are corrected inside their current text, so nothing else in them changes
do $do$
declare d text; o text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'group_member_remove';
  if position('me is null or' in d) = 0 then
    o := d; d := regexp_replace(d, 'if me not in \(''owner'', ''manager''\)', 'if me is null or me not in (''owner'', ''manager'')');
    if d = o then raise exception 'PZ: group_member_remove looks different from what was expected'; end if;
    execute d;
  end if;
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'essay_mine';
  if position('pz-sec' in d) = 0 then
    o := d;
    d := regexp_replace(d, '(if qs is null then raise exception ''[^'']*''; end if;)',
      E'\\1\n  /* pz-sec */\n  if not exists (select 1 from submissions where quiz_id = p_id and user_id = uid) then\n    return jsonb_build_object(''essay'', public.quiz_access_ok(p_id, uid) and exists (select 1 from jsonb_array_elements(qs) x where x->>''type'' = ''essay''), ''questions'', ''[]''::jsonb, ''submissions'', ''[]''::jsonb);\n  end if;');
    if d = o then raise exception 'PZ: essay_mine looks different from what was expected'; end if;
    execute d;
  end if;
end $do$;

-- 3) limits. They sit on the tables, so every way of writing passes through them. All are far above what the site itself sends.
create or replace function public.pz_clean_answers() returns trigger language plpgsql security definer set search_path = public as $f$
declare qs jsonb; n int; i int; q jsonb; a jsonb; r jsonb := '[]'::jsonb;
begin
  select questions into qs from quizzes where id = new.quiz_id;
  if qs is null or jsonb_typeof(qs) <> 'array' then return new; end if;
  n := jsonb_array_length(qs);
  for i in 0..n - 1 loop
    q := qs->i;
    a := case when jsonb_typeof(new.answers) = 'array' then new.answers->i else null end;
    if q->>'type' = 'essay' then
      r := r || to_jsonb(case when jsonb_typeof(a) = 'string' then left(a #>> '{}', 8000) else '' end);
    elsif jsonb_typeof(a) = 'number' and (a #>> '{}') ~ '^[0-9]{1,3}$' then r := r || a;
    else r := r || 'null'::jsonb;
    end if;
  end loop;
  new.answers := r;
  return new;
end $f$;
drop trigger if exists pz_a0_clean_answers on submissions;
create trigger pz_a0_clean_answers before insert on submissions for each row execute function pz_clean_answers();

create or replace function public.pz_lim_quiz() returns trigger language plpgsql security definer set search_path = public as $f$
begin
  if octet_length(new.questions::text) > 2000000 then raise exception 'حجم سؤال‌های آزمون بیش از حد مجاز است.'; end if;
  return new;
end $f$;
drop trigger if exists pz_lim_quiz on quizzes;
create trigger pz_lim_quiz before insert or update of questions on quizzes for each row execute function pz_lim_quiz();

create or replace function public.pz_lim_file() returns trigger language plpgsql security definer set search_path = public as $f$
declare c int; mb numeric; allmb numeric;
begin
  if new.size > 110000000 then raise exception 'حجم فایل بیشتر از حد مجاز است.'; end if;
  if new.parts > new.size / 100000 + 1 then raise exception 'فایل نامعتبر است.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('pz-sf:' || new.user_id::text, 0));
  delete from stored_files where user_id = new.user_id and not complete and created_at < now() - interval '6 hours'
     and not exists (select 1 from quiz_files q where q.file_id = stored_files.id);
  select count(*), coalesce(sum(size), 0) / 1048576 into c, mb from stored_files where user_id = new.user_id and created_at > now() - interval '24 hours';
  if c >= 200 or mb + new.size / 1048576 > 3072 then raise exception 'امروز فایل‌های زیادی فرستاده‌اید. فردا دوباره تلاش کنید.'; end if;
  select coalesce(sum(size), 0) / 1048576 into allmb from stored_files where created_at > now() - interval '24 hours';
  if allmb + new.size / 1048576 > 20480 then raise exception 'فضای ارسال فایل امروز پر شده است. کمی بعد دوباره تلاش کنید.'; end if;
  return new;
end $f$;
drop trigger if exists pz_lim_file on stored_files;
create trigger pz_lim_file before insert on stored_files for each row execute function pz_lim_file();

create or replace function public.pz_lim_part() returns trigger language plpgsql security definer set search_path = public as $f$
declare sz bigint; have bigint;
begin
  select size into sz from stored_files where id = new.file_id;
  select coalesce(sum(octet_length(data)), 0) into have from stored_file_parts where file_id = new.file_id and part <> new.part;
  if sz is null or have + octet_length(new.data) > sz then raise exception 'حجم فایل با چیزی که اعلام شده نمی‌خواند.'; end if;
  return new;
end $f$;
drop trigger if exists pz_lim_part on stored_file_parts;
create trigger pz_lim_part before insert or update of data on stored_file_parts for each row execute function pz_lim_part();

create or replace function public.pz_lim_text() returns trigger language plpgsql security definer set search_path = public as $f$
begin
  if (select count(*) from file_job_texts where job_id = new.job_id) >= 600
     or (select coalesce(sum(char_length(body)), 0) from file_job_texts where job_id = new.job_id and n = new.n and call_i = new.call_i and part <> new.part) + char_length(new.body) > 150000 then
    raise exception 'متن فرستاده‌شده بیش از حد مجاز است.';
  end if;
  return new;
end $f$;
drop trigger if exists pz_lim_text on file_job_texts;
create trigger pz_lim_text before insert or update of body on file_job_texts for each row execute function pz_lim_text();

create or replace function public.pz_lim_image() returns trigger language plpgsql security definer set search_path = public as $f$
begin
  if (select count(*) from file_job_images where job_id = new.job_id) >= 100
     or (select count(*) from file_job_images where job_id = new.job_id and n = new.n and call_i = new.call_i) >= 24 then
    raise exception 'تعداد تصویرها بیش از حد مجاز است.';
  end if;
  return new;
end $f$;
drop trigger if exists pz_lim_image on file_job_images;
create trigger pz_lim_image before insert on file_job_images for each row execute function pz_lim_image();

create or replace function public.pz_lim_chat() returns trigger language plpgsql security definer set search_path = public as $f$
begin
  if (select coalesce(sum(pg_column_size(msgs)), 0) from tutor_chats where user_id = new.user_id and id <> new.id) + octet_length(new.msgs::text) > 60000000 then
    raise exception 'فضای گفت‌وگوهای شما پر شده است. چند گفت‌وگوی قدیمی را پاک کنید.';
  end if;
  return new;
end $f$;
drop trigger if exists pz_lim_chat on tutor_chats;
create trigger pz_lim_chat before insert or update of msgs on tutor_chats for each row execute function pz_lim_chat();

-- daily counter for free AI helpers (only the server program may call it)
create table if not exists public.pz_quota_use (
  user_id uuid not null references public.users(id) on delete cascade, kind text not null, day date not null, n int not null default 0,
  primary key (user_id, kind, day));
alter table public.pz_quota_use enable row level security;
revoke all on table public.pz_quota_use from public, anon, authenticated;
create or replace function public.pz_quota(p_token text, p_kind text, p_limit int) returns jsonb language plpgsql security definer set search_path = public as $f$
declare uid uuid := session_uid(p_token); d date := (now() at time zone 'Asia/Tehran')::date; c int;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  insert into pz_quota_use(user_id, kind, day, n) values (uid, left(p_kind, 20), d, 1)
    on conflict (user_id, kind, day) do update set n = pz_quota_use.n + 1 where pz_quota_use.n < greatest(1, p_limit) returning n into c;
  if random() < 0.02 then delete from pz_quota_use where day < d - 7; end if;
  if c is null then return jsonb_build_object('ok', false, 'error', 'limit'); end if;
  return jsonb_build_object('ok', true, 'n', c);
end $f$;

-- 4) who may call what
do $do$ declare f text; begin
  foreach f in array array['pz_norm(text)', 'validate_questions(jsonb)', 'pz_gen_cost(integer,integer,integer)', 'token_price(integer)',
    'pz_clean_answers()', 'pz_lim_quiz()', 'pz_lim_file()', 'pz_lim_part()', 'pz_lim_text()', 'pz_lim_image()', 'pz_lim_chat()', 'pz_quota(text,text,integer)'] loop
    if to_regprocedure('public.' || f) is not null then
      execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
      execute 'grant execute on function public.' || f || ' to service_role';
    end if;
  end loop;
end $do$;

-- self-test: everything below is thrown away
do $do$
declare o uuid; s uuid; m uuid; g text := 'pzsecte1'; q text := 'pzsecte2'; t1 text := repeat('a1', 32); t2 text := repeat('b2', 32); r jsonb; hit boolean; f uuid;
begin
  begin
    insert into users(phone, name) values ('09000000901', 'pz test a') returning id into o;
    insert into users(phone, name) values ('09000000902', 'pz test b') returning id into s;
    insert into users(phone, name) values ('09000000903', 'pz test c') returning id into m;
    insert into user_sessions(token_hash, user_id, expires_at) values (encode(sha256(convert_to(t1, 'utf8')), 'hex'), o, now() + interval '1 hour'), (encode(sha256(convert_to(t2, 'utf8')), 'hex'), s, now() + interval '1 hour');
    insert into quiz_groups(id, owner_id, name) values (g, o, 'pz test');
    insert into group_members(group_id, user_id) values (g, m);
    insert into quizzes(id, title, questions, admin_hash, creator_id, group_id) values (q, 't', '[{"type":"mcq","text":"PZQ","options":["a","b"],"correct":1},{"type":"essay","text":"PZE"}]', repeat('0', 64), o, g);
    hit := false; begin perform group_member_remove(t2, g, m::text); exception when others then hit := true; end;
    if not hit or not exists (select 1 from group_members where group_id = g and user_id = m) then raise exception 'PZ test 1'; end if;
    if essay_mine(q, t2)::text like '%PZ%' then raise exception 'PZ test 2'; end if;
    insert into submissions(quiz_id, name, answers, score, total, user_id) values (q, 'x', '[1, "PZA", {"junk": 1}]', 1, 2, o);
    if (select answers from submissions where quiz_id = q) <> '[1, "PZA"]'::jsonb then raise exception 'PZ test 3'; end if;
    r := essay_mine(q, t1);
    if r::text not like '%PZQ%' or r::text not like '%PZA%' or r->>'essay' <> 'true' then raise exception 'PZ test 4'; end if;
    r := group_member_remove(t1, g, m::text);
    if r->>'ok' <> 'true' or exists (select 1 from group_members where group_id = g and user_id = m) then raise exception 'PZ test 5'; end if;
    r := sf_begin(t1, 'a.txt', 'text/plain', 6, 1); f := (r->>'id')::uuid;
    if (sf_put(t1, f::text, 0, encode('abcdef', 'base64'))->>'complete') <> 'true' then raise exception 'PZ test 6'; end if;
    if (pz_quota(t1, 'test', 1)->>'ok') <> 'true' or (pz_quota(t1, 'test', 1)->>'ok') <> 'false' then raise exception 'PZ test 7'; end if;
    raise exception 'PZ_TEST_OK';
  exception when others then
    if sqlerrm <> 'PZ_TEST_OK' then raise; end if;
  end;
end $do$;
commit;
PZ_SQL
if ! PSQL < "$W/fix.sql" 2>"$W/err"; then echo "ERR: the database step failed; nothing was changed:"; grep -v '^$' "$W/err" | head -5; exit 1; fi
echo "  OK (tested, 7 limits + 2 corrected functions)"

echo "[3/5] program"
# do the visitors' real addresses reach the program? If not, per-address limits would hit everybody together, so they stay off.
NG=$(nginx -T 2>/dev/null); REALIP=0
echo "$NG" | grep -qE '^\s*proxy_set_header\s+X-Real-IP\s+\$(remote_addr|realip_remote_addr)\s*;' && REALIP=1
LOGS=$(ls /var/log/nginx/*access*.log 2>/dev/null); NL=0; NIP=0
if [ -n "$LOGS" ]; then NL=$(tail -q -n 4000 $LOGS | wc -l); NIP=$(tail -q -n 4000 $LOGS | awk '{print $1}' | sort -u | wc -l); [ "$NL" -gt 800 ] && [ "$NIP" -lt 6 ] && REALIP=0; fi
echo "  visitors' addresses: $([ $REALIP = 1 ] && echo "real (good)" || echo "NOT seen by the program; the per-address SMS limit stays off")   ($NIP different in the last $NL log lines)"
cat > "$W/patch.js" <<'PZ_JS'
const fs = require('fs'), [, , app, out, realip] = process.argv;
const put = (s, a, b, what) => { const n = s.split(a).length - 1; if (n !== 1) { console.log('ERR: cannot find the right place for: ' + what + ' (' + n + ')'); process.exit(2); } return s.replace(a, () => b); };
let s = fs.readFileSync(app + '/server.js', 'utf8');
if (!s.includes('PZ-SECFIX')) {
  s = put(s, "function isService(req) {\n", "function isService(req) {\n  /* PZ-SECFIX: the server's own programs talk to this port directly; anything that came through nginx is from the internet */\n  if (req.headers['x-real-ip'] || req.headers['x-forwarded-for']) return false;\n", 'service key');
  s = put(s, "function readBody(req) {\n  return new Promise((resolve, reject) => {\n", "function readBody(req, max = MAX_BODY) {\n  return new Promise((resolve, reject) => {\n    if (Number(req.headers['content-length'] || 0) > max) { req.resume(); setTimeout(() => req.destroy(), 3000).unref(); reject(Object.assign(new Error('too large'), { status: 413 })); return; }\n", 'body size 1');
  s = put(s, "if (size > MAX_BODY) {", "if (size > max) {", 'body size 2');
  s = put(s, "      const buf = await readBody(req);\n      let args = {};", "      const buf = await readBody(req, isService(req) || BIG_RPC.has(m[1]) ? MAX_BODY : 3 * 1024 * 1024);\n      let args = {};", 'body size 3');
  s = put(s, "      const buf = req.method === 'GET' ? Buffer.alloc(0) : await readBody(req);\n", "      const buf = req.method === 'GET' ? Buffer.alloc(0) : await readBody(req, FN_MAX[m[1]] || 256 * 1024);\n      const isSend = m[1] === 'auth-otp' && /\"(send|email_send|link_send)\"/.test(buf.toString('utf8'));\n      if (isSend) {\n        const why = codeRefused(clientIp(req));\n        if (why) return send(res, 429, { ok: false, error: 'limit', message: 'تعداد درخواست‌های کد زیاد بوده است. کمی بعد دوباره تلاش کنید.', retry_in: why });\n        res.on('finish', () => { if (res.statusCode === 200) winHit('all', 0, DAY); });\n      }\n", 'code limit');
  s = put(s, "    if (p === '/healthz') {\n      await pool.query('select 1');\n", "    if (p === '/healthz') {\n      if (Date.now() - healthAt > 2000) { await pool.query('select 1'); healthAt = Date.now(); }\n", 'health');
  s = put(s, "function send(res, status, obj, extra) {", `/* PZ-SECFIX: sign-in codes cost money: limits per address and for the whole site; and the largest request each function may get */
const DAY = 24 * 3600 * 1000, WIN = new Map();
const CODE_IP = ${realip === '1'}, CODE_IP_10MIN = Number(process.env.CODE_IP_10MIN || 60), CODE_IP_DAY = Number(process.env.CODE_IP_DAY || 250), CODE_ALL_DAY = Number(process.env.CODE_ALL_DAY || 4000);
let healthAt = 0, allWarned = 0;
/* one more in this window; returns the seconds to wait if the limit (0 = only count) was already reached */
function winHit(key, limit, ms, peek) {
  const now = Date.now(); let e = WIN.get(key);
  if (!e || now > e.end) { e = { n: 0, end: now + ms }; if (!peek) WIN.set(key, e); }
  if (limit && e.n >= limit) return Math.max(1, Math.ceil((e.end - now) / 1000));
  if (!peek) e.n++;
  return 0;
}
function codeRefused(ip) {
  let w = winHit('all', CODE_ALL_DAY, DAY, true);
  if (w) { if (Date.now() - allWarned > 600000) { allWarned = Date.now(); console.error('PZ-SECFIX: the daily limit of sign-in codes was reached'); } return Math.min(w, 3600); }
  if (!CODE_IP || !ip || /^(127\\.|::1|::ffff:127\\.)/.test(ip)) return 0;
  w = winHit('m:' + ip, CODE_IP_10MIN, 600000);
  return w || Math.min(winHit('d:' + ip, CODE_IP_DAY, DAY), 3600);
}
setInterval(() => { const now = Date.now(); for (const [k, e] of WIN) if (now > e.end) WIN.delete(k); }, 300000).unref();
const BIG_RPC = new Set(['fj_put_image', 'tutor_chat_put']);
const FN_MAX = { tutor: MAX_BODY, filefocus: 4 * 1024 * 1024, 'auth-otp': 16 * 1024, pay: 16 * 1024 };

function send(res, status, obj, extra) {`, 'limits block');
}
s = s.replace(/const CODE_IP = (true|false),/, 'const CODE_IP = ' + (realip === '1') + ',');
fs.writeFileSync(out + '/server.js', s);
let f;
if (fs.existsSync(app + '/fn/filefocus.js')) {
  f = fs.readFileSync(app + '/fn/filefocus.js', 'utf8');
  if (!f.includes('PZ-SECFIX')) f = put(f, '  if (!allowed(token)) return json({ error: "limit" }, 429);\n', `  if (!allowed(token)) return json({ error: "limit" }, 429);
  /* PZ-SECFIX: this helper is free for the user, so there is a daily limit per account */
  try {
    const qr = await fetch(\`\${SB_URL}/rest/v1/rpc/pz_quota\`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: \`Bearer \${SB_KEY}\` }, body: JSON.stringify({ p_token: token, p_kind: "filefocus", p_limit: 80 }) });
    const qj = qr.ok ? await qr.json() : null;
    if (qj && qj.ok === false) return json({ error: qj.error === "limit" ? "limit" : "no_session" }, qj.error === "limit" ? 429 : 401);
  } catch (e) { console.error("filefocus quota", String(e).slice(0, 120)); }
`, 'filefocus limit');
  fs.writeFileSync(out + '/filefocus.js', f);
}
if (fs.existsSync(app + '/fn/tutor.js')) {
  f = fs.readFileSync(app + '/fn/tutor.js', 'utf8');
  if (!f.includes('PZ-SECFIX')) {
    const re = /  const isCont = (lastMsg === "[^"]+" && msgs\.length >= 2 && msgs\[msgs\.length - 2\]\.role === "assistant");\n/;
    if (!re.test(f)) { console.log('ERR: cannot find the right place for: tutor continue'); process.exit(2); }
    f = f.replace(re, (_, c) => `  const isCont = ${c} && contFree(tokenHash);   /* PZ-SECFIX */\n`);
    f = put(f, '    payUid = typeof rs.uid === "string" ? rs.uid : null;\n', '    payUid = typeof rs.uid === "string" ? rs.uid : null;\n    contPaid(tokenHash);\n', 'tutor paid');
    f = put(f, 'const TITLE_PER_HOUR = 40;\n', `/* PZ-SECFIX: "continue" is free up to 3 times after each paid question (it finishes an answer that was cut off) */
const contMap = new Map(), CONT_N = 3, CONT_MS = 24 * 3600 * 1000;
function contPaid(h) { contMap.set(h, { n: CONT_N, t: Date.now() }); if (contMap.size > 5000) for (const [k, v] of contMap) if (Date.now() - v.t > CONT_MS) contMap.delete(k); }
function contFree(h) {
  let e = contMap.get(h);
  if (!e && process.uptime() * 1000 < CONT_MS) { contPaid(h); e = contMap.get(h); }
  if (!e || Date.now() - e.t > CONT_MS || e.n <= 0) return false;
  e.n--; return true;
}
const TITLE_PER_HOUR = 40;
`, 'tutor block');
  }
  fs.writeFileSync(out + '/tutor.js', f);
}
console.log('patched');
PZ_JS
back() { echo "  going back to the old version ..."; bash "$BK/undo.sh"; health && echo "  the old version is running" || echo "  ERR: the API does not answer; run: journalctl -u $SVC -n 40"; }
if ! node "$W/patch.js" "$APP" "$W" "$REALIP"; then back; exit 1; fi
for f in server filefocus tutor; do [ ! -f "$W/$f.js" ] || node --check "$W/$f.js" || { echo "ERR: syntax ($f)"; back; exit 1; }; done
cat "$W/server.js" > "$APP/server.js"; for f in filefocus tutor; do [ -f "$W/$f.js" ] && cat "$W/$f.js" > "$APP/fn/$f.js"; done
$RESTART; health || { echo "ERR: the API did not start"; back; exit 1; }
echo "  OK (restarted and healthy)"

echo "[4/5] checks through the API"
N=0; T=0; t() { T=$((T+1)); if [ "$2" = 1 ]; then N=$((N+1)); echo "  ok   $1"; else echo "  FAIL $1"; fi; }
code() { curl -s -m 15 -o "$W/o" -w '%{http_code}' -X POST -H 'content-type: application/json' "$@"; }
R=$API/rest/v1/rpc
c=$(code -d '{"p_limit":1}' $R/public_quizzes_list); t "public quizzes still open" $([ "$c" = 200 ] && echo 1 || echo 0)
c=$(code -d "{\"p_token\":\"$(printf 'e%.0s' $(seq 64))\"}" $R/account_quizzes); t "accounts answer normally" $([ "$c" = 200 ] && grep -q no_session "$W/o" && echo 1 || echo 0)
c=$(code -d '{"t":"x"}' $R/pz_norm); t "internal function closed" $([ "$c" = 401 ] && echo 1 || echo 0)
head -c 4000000 /dev/zero | tr '\0' 'x' > "$W/big"; c=$(code --data-binary "@$W/big" $R/my_tokens); t "oversized request refused" $([ "$c" = 413 ] && echo 1 || echo 0)
c=$(code -d '{"action":"me","token":"x"}' $API/functions/v1/auth-otp); t "sign-in program answers" $([ "$c" = 200 ] && echo 1 || echo 0)
c=$(code -d '{"action":"x"}' $API/functions/v1/pay); t "payment program answers" $([ "$c" = 401 ] && echo 1 || echo 0)
A=1; for s in pazmoonak-files pazmoonak-gen pazmoonak-grade; do systemctl cat $s >/dev/null 2>&1 || continue; systemctl is-active --quiet $s || A=0; done; t "background workers are running" $A
if [ $N != $T ]; then echo "RESULT $N/$T"; back; exit 1; fi
echo "[5/5] RESULT $N/$T"
echo
echo "DONE - now run pz-front"
echo "Undo if ever needed: bash $BK/undo.sh"
