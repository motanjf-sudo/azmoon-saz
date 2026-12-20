#!/bin/bash
# Pazmoonak: «آزمون‌هایی که دادم» - each signed-in user sees the quizzes they took (home page tab + a page per quiz).
# Run as root:   bash taken-install.sh        Safe to run more than once.
# Order: run this FIRST, then pz-front (the new app.js is already on GitHub).
# It only ADDS one index on submissions and four small read-only functions. No table, row or existing function is changed.
# Undo: bash <backup folder>/undo.sh   (the folder is printed at the end)
set -u
DB="${PZ_DB:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
if [ -z "${PZ_SKIP_ROOT:-}" ]; then [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }; fi
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
Q() { eval "$PZ_PSQLCMD"; }
BK="${PZ_BK:-/root/taken-backup-$(date +%Y%m%d-%H%M%S)}"

echo "[1/6] checking database"
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
echo "select quiz_id, user_id, answers, score, total, created_at, graded_at, marks, sid from submissions limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table submissions is not as expected"; exit 1; }
echo "select id, title, questions, group_id, max_attempts from quizzes limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table quizzes is not as expected (max_attempts missing? run attempts-install.sh first)"; exit 1; }
echo "select id, name from quiz_groups limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table quiz_groups not found"; exit 1; }
for f in session_uid quiz_access_ok pz_auto_marks; do
  n=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)
  [ "$n" -ge 1 ] 2>/dev/null || { echo "ERR: function $f not found"; exit 1; }
done
echo "OK"

echo "[2/6] backup + undo script"
mkdir -p "$BK" || { echo "ERR: cannot create $BK"; exit 1; }
cat > "$BK/undo.sh" <<PZUNDO_END
#!/bin/bash
# Undo taken-install: removes the two site functions, the internal schema pz_taken_internal (only this feature's two helpers) and the index (the home page simply stops showing the «شرکت‌کرده‌ها» tab).
su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB" <<'PZU_SQL'
begin;
drop function if exists public.my_taken_one(text, text);
drop function if exists public.my_taken(text);
drop schema if exists pz_taken_internal cascade;
drop index if exists public.submissions_user_created_idx;
commit;
PZU_SQL
$RESTART
echo "undo done"
PZUNDO_END
chmod +x "$BK/undo.sh"
echo "OK $BK"

cat > "$T/taken.sql" <<'PZSQL_END'
-- پازمونک: «آزمون‌هایی که دادم» برای هر کاربر. چندبار اجرا کردنش بی‌خطر است. هیچ جدول یا تابع قبلی را تغییر نمی‌دهد.
set client_min_messages = warning;
begin;

-- برای پیدا کردن سریع پاسخ‌های یک نفر
create index if not exists submissions_user_created_idx on public.submissions (user_id, created_at desc);

-- تابع‌های داخلی در طرح جدا، تا از راه سایت (‎/rpc/…‎) صدا زده نشوند
create schema if not exists pz_taken_internal;
revoke all on schema pz_taken_internal from public;
drop function if exists public.pz_taken_one(text, uuid);
drop function if exists public.pz_taken_list(uuid);

-- فهرست آزمون‌هایی که کاربر در آن‌ها شرکت کرده (هر آزمون یک ردیف، آخرین شرکت؛ حداکثر ۳۰۰ آزمون)
create or replace function pz_taken_internal.taken_list(p_uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', q.id,
      'title', q.title,
      'at', m.created_at,
      'n', m.cnt,
      'essay', e.essay,
      'graded', m.graded_at is not null,
      'score', case
                 when not e.essay then m.score
                 when m.graded_at is not null then
                   (select count(*) from jsonb_array_elements(public.pz_auto_marks(e.qs, m.answers)) v where v = 'true'::jsonb)
                   + (select count(*) from jsonb_array_elements(case when jsonb_typeof(m.marks) = 'array' then m.marks else '[]'::jsonb end) v where v = 'true'::jsonb)
                 else null end,
      'total', coalesce(m.total, jsonb_array_length(e.qs)),
      'auto_ok', case when e.essay then (select count(*) from jsonb_array_elements(public.pz_auto_marks(e.qs, m.answers)) v where v = 'true'::jsonb) else null end,
      'auto_tot', case when e.essay then (select count(*) from jsonb_array_elements(e.qs) x where coalesce(x->>'type', 'mcq') <> 'essay') else null end
    ) order by m.created_at desc), '[]'::jsonb)
  from (
    select s.quiz_id, s.created_at, s.score, s.total, s.answers, s.marks, s.graded_at, s.cnt
    from (
      select x.*, row_number() over (partition by x.quiz_id order by x.created_at desc, x.sid) as rn,
             count(*) over (partition by x.quiz_id) as cnt
      from submissions x
      where x.user_id = p_uid
    ) s
    where s.rn = 1
    order by s.created_at desc
    limit 300
  ) m
  join quizzes q on q.id = m.quiz_id
  cross join lateral (
    select case when jsonb_typeof(q.questions) = 'array' then q.questions else '[]'::jsonb end as qs
  ) z
  cross join lateral (
    select z.qs as qs, exists (select 1 from jsonb_array_elements(z.qs) x where x->>'type' = 'essay') as essay
  ) e
$$;

-- آخرین شرکت کاربر در یک آزمون: پاسخ‌ها، نمره یا وضعیت تصحیح، و اینکه می‌تواند دوباره شرکت کند یا نه
-- پاسخ درستِ سؤال‌های تستی فقط برای آزمون‌های بدون سؤال تشریحی فرستاده می‌شود (همان چیزی که بعد از ثبت آزمون هم نشان داده می‌شود)
create or replace function pz_taken_internal.taken_one(p_id text, p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  q quizzes%rowtype;
  qs jsonb;
  s record;
  c int;
  essay boolean;
  mx int;
begin
  select * into q from quizzes where id = p_id;
  if q.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select count(*) into c from submissions where quiz_id = p_id and user_id = p_uid;
  if c = 0 then return jsonb_build_object('ok', false, 'error', 'none'); end if;
  select answers, score, total, marks, graded_at, created_at into s
    from submissions where quiz_id = p_id and user_id = p_uid
    order by created_at desc, sid limit 1;
  qs := case when jsonb_typeof(q.questions) = 'array' then q.questions else '[]'::jsonb end;
  essay := exists (select 1 from jsonb_array_elements(qs) x where x->>'type' = 'essay');
  mx := q.max_attempts;
  return jsonb_build_object(
    'ok', true,
    'id', q.id,
    'title', q.title,
    'group_name', (select g.name from quiz_groups g where g.id = q.group_id),
    'at', s.created_at,
    'n', c,
    'essay', essay,
    'questions', (select coalesce(jsonb_agg(jsonb_build_object(
        'type', coalesce(x->>'type', 'mcq'),
        'text', x->'text',
        'options', case when x->>'type' = 'essay' then null else x->'options' end,
        'correct', case when essay or x->>'type' = 'essay' then null else x->'correct' end
      ) order by o), '[]'::jsonb) from jsonb_array_elements(qs) with ordinality t(x, o)),
    'answers', s.answers,
    'score', s.score,
    'total', s.total,
    'marks', s.marks,
    'graded', s.graded_at is not null,
    'auto', public.pz_auto_marks(qs, s.answers),
    'max', mx,
    'can_again', (mx is null or c < mx),
    'access', coalesce(public.quiz_access_ok(p_id, p_uid), false)
  );
end $$;

-- همان دو تابع، با نشست کاربر (این‌ها را سایت صدا می‌زند)
create or replace function public.my_taken(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  uid := public.session_uid(p_token);
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  return jsonb_build_object('ok', true, 'items', pz_taken_internal.taken_list(uid));
end $$;

create or replace function public.my_taken_one(p_id text, p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  uid := public.session_uid(p_token);
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  return pz_taken_internal.taken_one(p_id, uid);
end $$;

revoke all on function pz_taken_internal.taken_list(uuid) from public, anon, authenticated;
revoke all on function pz_taken_internal.taken_one(text, uuid) from public, anon, authenticated;
revoke all on function public.my_taken(text) from public, anon, authenticated;
revoke all on function public.my_taken_one(text, text) from public, anon, authenticated;
grant execute on function public.my_taken(text) to anon, authenticated;
grant execute on function public.my_taken_one(text, text) to anon, authenticated;
commit;
PZSQL_END

echo "[3/6] updating database"
Q < "$T/taken.sql" 2>&1 | grep -v NOTICE
if [ "${PIPESTATUS[0]}" != "0" ]; then echo "ERR: database step failed (it runs as one transaction, nothing was half-applied)."; exit 1; fi
echo "OK"

echo "[4/6] self-test inside the database (temporary quizzes and answers that are rolled back; real data is not touched)"
cat > "$T/test.sql" <<'PZTEST_END'
set client_min_messages = warning;
begin;
do $$
declare
  u1 uuid; u2 uuid; r jsonb; it jsonb; l jsonb; bad int := 0; far timestamptz := now() + interval '50 years';
  h text := encode(sha256(convert_to('s3cret', 'utf8')), 'hex');
begin
  select id into u1 from users order by id limit 1;
  select id into u2 from users where id <> u1 order by id limit 1;
  if u1 is null or u2 is null then raise warning 'SELFTEST_SKIP (need 2 users)'; return; end if;
  insert into quizzes(id, title, questions, admin_hash) values
    ('pztkA001', 'تست الف', '[{"text":"a","type":"mcq","options":["1","2","3"],"correct":0},{"text":"b","type":"tf","options":["درست","نادرست"],"correct":1},{"text":"c","type":"mcq","options":["x","y"],"correct":0}]', h),
    ('pztkB001', 'تست ب', '[{"text":"a","type":"mcq","options":["1","2"],"correct":1},{"text":"e","type":"essay","options":[]}]', h),
    ('pztkC001', 'تست ج', '[{"text":"e1","type":"essay","options":[]},{"text":"e2","type":"essay","options":[]}]', h);
  insert into submissions(quiz_id, name, answers, score, total, user_id, created_at) values
    ('pztkA001', 'u1', '[0,0,1]', 1, 3, u1, far - interval '5 min'),
    ('pztkA001', 'u1', '[0,1,1]', 2, 3, u1, far - interval '1 min'),
    ('pztkB001', 'u1', '[1,"متن"]', 1, 2, u1, far - interval '3 min'),
    ('pztkC001', 'u1', '["x","y"]', 0, 2, u1, far - interval '4 min'),
    ('pztkA001', 'u2', '[0,1,0]', 3, 3, u2, far - interval '2 min');
  update submissions set marks = '[true,false]', graded_at = now() where quiz_id = 'pztkC001' and user_id = u1;

  -- list
  r := pz_taken_internal.taken_list(u1);
  select jsonb_agg(x) into l from jsonb_array_elements(r) x where x->>'id' like 'pztk%';
  if jsonb_array_length(l) <> 3 then raise exception 'L1 %', l; end if;
  if (select string_agg(x->>'id', ',') from jsonb_array_elements(l) x) <> 'pztkA001,pztkB001,pztkC001' then raise exception 'L2 order %', l; end if;
  it := l->0;
  if (it->>'n')::int <> 2 or (it->>'score')::int <> 2 or (it->>'total')::int <> 3 or (it->>'essay')::boolean then raise exception 'L3 %', it; end if;
  it := l->1;
  if not (it->>'essay')::boolean or (it->>'graded')::boolean or it->'score' <> 'null'::jsonb or (it->>'auto_ok')::int <> 1 or (it->>'auto_tot')::int <> 1 then raise exception 'L4 %', it; end if;
  it := l->2;
  if not (it->>'graded')::boolean or (it->>'score')::int <> 1 or (it->>'total')::int <> 2 or (it->>'auto_tot')::int <> 0 then raise exception 'L5 %', it; end if;
  update submissions set marks = '[null,true]', graded_at = now() where quiz_id = 'pztkB001' and user_id = u1;
  select x into it from jsonb_array_elements(pz_taken_internal.taken_list(u1)) x where x->>'id' = 'pztkB001';
  if not (it->>'graded')::boolean or (it->>'score')::int <> 2 then raise exception 'L6 %', it; end if;
  select jsonb_agg(x) into l from jsonb_array_elements(pz_taken_internal.taken_list(u2)) x where x->>'id' like 'pztk%';
  if jsonb_array_length(l) <> 1 or l->0->>'id' <> 'pztkA001' or (l->0->>'score')::int <> 3 or (l->0->>'n')::int <> 1 then raise exception 'L7 other user %', l; end if;

  -- one
  r := pz_taken_internal.taken_one('pztkA001', u1);
  if not (r->>'ok')::boolean or r->'answers' <> '[0,1,1]'::jsonb or (r->>'n')::int <> 2 or (r->>'score')::int <> 2 then raise exception 'O1 %', r; end if;
  if r->'questions'->0->'correct' <> '0'::jsonb or r->'questions'->1->'correct' <> '1'::jsonb or r->'questions'->1->>'type' <> 'tf' then raise exception 'O2 %', r->'questions'; end if;
  if not (r->>'can_again')::boolean or r->'max' <> 'null'::jsonb or not (r->>'access')::boolean then raise exception 'O3 %', r; end if;
  update quizzes set max_attempts = 2 where id = 'pztkA001';
  r := pz_taken_internal.taken_one('pztkA001', u1);
  if (r->>'can_again')::boolean or (r->>'max')::int <> 2 then raise exception 'O4 %', r; end if;
  if not (pz_taken_internal.taken_one('pztkA001', u2)->>'can_again')::boolean then raise exception 'O5'; end if;
  r := pz_taken_internal.taken_one('pztkB001', u1);
  if r->'questions'->0->'correct' <> 'null'::jsonb or r->'questions'->1->'options' <> 'null'::jsonb or r->'auto' <> '[true,null]'::jsonb or r->'marks' <> '[null,true]'::jsonb or not (r->>'graded')::boolean then raise exception 'O6 %', r; end if;
  if pz_taken_internal.taken_one('pztkC001', u2) <> '{"ok":false,"error":"none"}'::jsonb then raise exception 'O7'; end if;
  if pz_taken_internal.taken_one('pztkZZZZ', u1) <> '{"ok":false,"error":"not_found"}'::jsonb then raise exception 'O8'; end if;
  if public.my_taken('not-a-real-token') <> '{"ok":false,"error":"no_session"}'::jsonb then raise exception 'S1'; end if;
  if public.my_taken_one('pztkA001', 'not-a-real-token') <> '{"ok":false,"error":"no_session"}'::jsonb then raise exception 'S2'; end if;
  -- deleted quiz disappears
  delete from quizzes where id = 'pztkC001';
  if exists (select 1 from jsonb_array_elements(pz_taken_internal.taken_list(u1)) x where x->>'id' = 'pztkC001') then raise exception 'D1'; end if;
  raise warning 'SELFTEST_OK';
end $$;
rollback;
PZTEST_END
OUTT=$(Q < "$T/test.sql" 2>&1)
if echo "$OUTT" | grep -q SELFTEST_OK; then echo "OK all checks passed"
elif echo "$OUTT" | grep -q SELFTEST_SKIP; then echo "OK (self-test skipped: fewer than 2 users)"
else echo "ERR self-test failed:"; echo "$OUTT" | tail -5; echo "Run  bash $BK/undo.sh  and send me this output."; exit 1; fi
LEFT=$(echo "select count(*) from quizzes where id like 'pztk%'" | Q)
[ "$LEFT" = "0" ] && echo "OK temporary quizzes removed" || echo "PROBLEM: temporary quizzes pztk... are still there"

echo "[5/6] restarting service"
$RESTART
ok=0; for i in 1 2 3 4 5 6 7 8 9 10; do if curl -fsS -m 3 "$API/healthz" >/dev/null 2>&1; then ok=1; break; fi; sleep 2; done
[ "$ok" = "1" ] && echo "OK site service is up" || { echo "ERR: service did not come up"; exit 1; }

echo "[6/6] checking through the site API"
call() { curl -s -m 8 -X POST -H 'content-type: application/json' -d "$2" "$API/rest/v1/rpc/$1"; }
for f in public.my_taken public.my_taken_one pz_taken_internal.taken_list pz_taken_internal.taken_one; do
  n=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname||'.'||p.proname='$f'" | Q)
  [ "$n" = "1" ] && echo "OK function $f" || echo "PROBLEM: function $f has $n versions"
done
r=$(call my_taken '{"p_token":"not-a-real-token"}')
echo "$r" | grep -q 'no_session' && echo "OK my_taken answers: $r" || echo "PROBLEM: my_taken answer was: $r"
r=$(call my_taken_one '{"p_id":"zzzzzzzz","p_token":"not-a-real-token"}')
echo "$r" | grep -q 'no_session' && echo "OK my_taken_one answers: $r" || echo "PROBLEM: my_taken_one answer was: $r"
r=$(call taken_list '{"p_uid":"00000000-0000-0000-0000-000000000000"}')
echo "$r" | grep -q '^\[' && echo "PROBLEM: internal list is reachable from the site: $r" || echo "OK internal functions are not reachable from the site"
echo "select format('users who took at least one quiz while signed in: %s', count(distinct user_id)) from submissions where user_id is not null" | Q
echo "DONE - now run pz-front. Undo if ever needed: bash $BK/undo.sh"
