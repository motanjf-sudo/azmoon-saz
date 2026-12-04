#!/bin/bash
# Pazmoonak: descriptive (essay) quizzes, graded by hand by the quiz creator.
# Run as root:   bash essay-install.sh        Safe to run more than once.
# Order: run this FIRST, then upload the new app.js to GitHub and run pz-front.
#
# What it does (it only ADDS; no existing quiz, result or function body is rewritten):
#   - submissions: 3 new nullable columns (sid, marks, graded_at). Old rows keep working.
#   - validate_questions(jsonb): the current function is kept as validate_questions_base and a thin wrapper takes its
#     place. Quizzes WITHOUT essay questions go straight to the old function; only {"type":"essay","text":...} lists
#     are checked by the wrapper (essay questions cannot be mixed with the other types).
#   - 5 new functions: essay_submit, essay_mine, essay_list, essay_grade, essay_notices.
set -u
DB="${PZ_DB:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
Q() { eval "$PZ_PSQLCMD"; }

echo "[1/5] checking database"
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
echo "select quiz_id, name, answers, score, total, user_id, created_at from submissions limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table submissions not as expected"; exit 1; }
echo "select id, title, questions, admin_hash, duration_min from quizzes limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table quizzes not as expected"; exit 1; }
echo "select 1 from quiz_runs limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table quiz_runs not found (is timer-install.sh installed?)"; exit 1; }
for f in session_uid quiz_access_ok validate_questions; do
  n=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)
  [ "$n" -ge 1 ] 2>/dev/null || { echo "ERR: function $f not found"; exit 1; }
done
# validate_questions must be a single function taking one jsonb and returning void (the wrapper has to look the same)
VN=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='validate_questions'" | Q)
[ "$VN" = "1" ] || { echo "ERR: validate_questions has $VN versions; expected exactly 1"; exit 1; }
VR=$(echo "select pg_get_function_result('public.validate_questions(jsonb)'::regprocedure)" | Q 2>/dev/null)
[ "$VR" = "void" ] || { echo "ERR: validate_questions is not (jsonb) returning void (found: ${VR:-none}); nothing was changed"; exit 1; }
echo "OK"

cat > "$T/essay.sql" <<'PZSQL_END'
-- پازمونک: آزمون تشریحی (تصحیح دستی توسط سازنده). چندبار اجرا کردنش بی‌خطر است.
set client_min_messages = warning;
begin;

-- ---------- ستون‌های تازه روی پاسخ‌ها ----------
alter table public.submissions add column if not exists sid uuid default gen_random_uuid();
update public.submissions set sid = gen_random_uuid() where sid is null;
create unique index if not exists submissions_sid_key on public.submissions(sid);
alter table public.submissions add column if not exists marks jsonb;
alter table public.submissions add column if not exists graded_at timestamptz;
create index if not exists submissions_graded_idx on public.submissions(user_id, graded_at) where graded_at is not null;

-- ---------- اعتبارسنجی سؤال‌ها: فقط سؤال تشریحی را خودمان بررسی می‌کنیم، بقیه به تابع قبلی می‌رود ----------
do $$
declare
  c text;
begin
  select obj_description('public.validate_questions(jsonb)'::regprocedure, 'pg_proc') into c;
  if coalesce(c, '') <> 'pz-essay-wrapper' then
    -- تابع اصلی (تازه یا دوباره ساخته‌شده) را به‌عنوان «پایه» نگه می‌داریم
    if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = 'validate_questions_base') then
      drop function public.validate_questions_base(jsonb);
    end if;
    alter function public.validate_questions(jsonb) rename to validate_questions_base;
  end if;
end $$;

create or replace function public.validate_questions(p jsonb) returns void
language plpgsql as $$
declare
  e jsonb;
  n int := 0;
  ne int := 0;
  t text;
begin
  if p is not null and jsonb_typeof(p) = 'array' then
    for e in select x from jsonb_array_elements(p) x loop
      n := n + 1;
      if jsonb_typeof(e) = 'object' and e->>'type' = 'essay' then ne := ne + 1; end if;
    end loop;
  end if;
  if ne = 0 then
    perform public.validate_questions_base(p);
    return;
  end if;
  if ne <> n then
    raise exception 'سؤال تشریحی را نمی‌شود با سؤال تستی یا درست/نادرست در یک آزمون ترکیب کرد.';
  end if;
  if n > 100 then
    raise exception 'حداکثر ۱۰۰ سؤال مجاز است.';
  end if;
  for e in select x from jsonb_array_elements(p) x loop
    if jsonb_typeof(e->'text') <> 'string' then raise exception 'متن سؤال نامعتبر است.'; end if;
    t := trim(e->>'text');
    if char_length(t) = 0 then raise exception 'متن سؤال نباید خالی باشد.'; end if;
    if char_length(t) > 1500 then raise exception 'متن یکی از سؤال‌ها خیلی بلند است.'; end if;
  end loop;
end $$;
comment on function public.validate_questions(jsonb) is 'pz-essay-wrapper';

-- ---------- ثبت پاسخ آزمون تشریحی (نمره‌ای حساب نمی‌شود) ----------
create or replace function public.essay_submit(p_id text, p_name text, p_answers jsonb, p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
  qs jsonb;
  n int;
  dur int;
  st timestamptz;
  i int;
  a jsonb;
  clean jsonb := '[]'::jsonb;
  s text;
  filled int := 0;
begin
  uid := public.session_uid(p_token);
  if uid is null then
    raise exception 'نشست شما معتبر نیست؛ دوباره وارد شوید.';
  end if;
  select questions, duration_min into qs, dur from quizzes where id = p_id;
  if qs is null then raise exception 'آزمون پیدا نشد'; end if;
  n := jsonb_array_length(qs);
  if n = 0 or exists (select 1 from jsonb_array_elements(qs) x where x->>'type' is distinct from 'essay') then
    raise exception 'این آزمون تشریحی نیست.';
  end if;
  if not public.quiz_access_ok(p_id, uid) then
    raise exception 'این آزمون مخصوص اعضای یک گروه است.';
  end if;
  if p_name is null or char_length(trim(p_name)) = 0 then raise exception 'نام لازم است'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) <> n then
    raise exception 'پاسخ‌ها نامعتبر است';
  end if;
  for i in 0..n-1 loop
    a := p_answers->i;
    s := case when jsonb_typeof(a) = 'string' then a #>> '{}' else '' end;
    if char_length(s) > 8000 then raise exception 'پاسخ یکی از سؤال‌ها خیلی بلند است (حداکثر ۸۰۰۰ نویسه).'; end if;
    if char_length(trim(s)) > 0 then filled := filled + 1; end if;
    clean := clean || to_jsonb(s);
  end loop;
  if filled = 0 then raise exception 'حداقل به یک سؤال پاسخ بدهید.'; end if;
  if (select count(*) from submissions where user_id = uid and created_at > now() - interval '10 minutes') >= 40 then
    raise exception 'تعداد ارسال پاسخ‌ها زیاد است. چند دقیقه بعد دوباره تلاش کنید.';
  end if;
  if dur is not null then
    select started_at into st from quiz_runs where quiz_id = p_id and user_id = uid;
    if st is null then
      raise exception 'این آزمون زمان‌دار است؛ اول «شروع آزمون» را بزنید.';
    end if;
    if now() > st + make_interval(secs => dur * 60 + 60) then
      delete from quiz_runs where quiz_id = p_id and user_id = uid;
      raise exception 'زمان آزمون تمام شده بود و پاسخ‌ها ثبت نشد. می‌توانید دوباره شروع کنید.';
    end if;
  end if;
  insert into submissions(quiz_id, name, answers, score, total, user_id)
  values (p_id, left(trim(p_name), 100), clean, 0, n, uid);
  delete from quiz_runs where quiz_id = p_id and user_id = uid;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- ---------- پاسخ‌ها و وضعیت تصحیحِ خود شرکت‌کننده ----------
create or replace function public.essay_mine(p_id text, p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
  qs jsonb;
begin
  uid := public.session_uid(p_token);
  if uid is null then
    raise exception 'نشست شما معتبر نیست؛ دوباره وارد شوید.';
  end if;
  select questions into qs from quizzes where id = p_id;
  if qs is null then raise exception 'آزمون پیدا نشد'; end if;
  return jsonb_build_object(
    'essay', jsonb_array_length(qs) > 0 and not exists (select 1 from jsonb_array_elements(qs) x where x->>'type' is distinct from 'essay'),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('text', x->'text') order by o), '[]'::jsonb) from jsonb_array_elements(qs) with ordinality t(x, o)),
    'submissions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sid', sid, 'answers', answers, 'marks', marks, 'graded_at', graded_at, 'created_at', created_at
      ) order by created_at desc)
      from submissions where quiz_id = p_id and user_id = uid
    ), '[]'::jsonb)
  );
end $$;

-- ---------- سازنده: فهرست پاسخ‌ها برای تصحیح (با کلید مدیریت) ----------
create or replace function public.essay_list(p_id text, p_secret text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  q quizzes%rowtype;
begin
  select * into q from quizzes where id = p_id;
  if q.id is null or q.admin_hash <> encode(sha256(convert_to(coalesce(p_secret,''), 'utf8')), 'hex') then
    raise exception 'دسترسی نامعتبر';
  end if;
  return jsonb_build_object(
    'questions', q.questions,
    'submissions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sid', sid, 'name', name, 'answers', answers, 'marks', marks, 'graded_at', graded_at, 'created_at', created_at
      ) order by (graded_at is not null), created_at desc)
      from submissions where quiz_id = p_id
    ), '[]'::jsonb)
  );
end $$;

-- ---------- سازنده: ثبت تصحیح یک شرکت‌کننده؛ p_marks آرایه‌ی true/false برای هر سؤال ----------
create or replace function public.essay_grade(p_id text, p_secret text, p_sid uuid, p_marks jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  q quizzes%rowtype;
  n int;
  i int;
  m jsonb;
  complete boolean := true;
  fixed jsonb := '[]'::jsonb;
  hit int;
begin
  select * into q from quizzes where id = p_id;
  if q.id is null or q.admin_hash <> encode(sha256(convert_to(coalesce(p_secret,''), 'utf8')), 'hex') then
    raise exception 'دسترسی نامعتبر';
  end if;
  n := jsonb_array_length(q.questions);
  if p_marks is null or jsonb_typeof(p_marks) <> 'array' or jsonb_array_length(p_marks) <> n then
    raise exception 'نتیجه‌ی تصحیح نامعتبر است';
  end if;
  for i in 0..n-1 loop
    m := p_marks->i;
    if jsonb_typeof(m) = 'boolean' then fixed := fixed || m;
    else fixed := fixed || 'null'::jsonb; complete := false; end if;
  end loop;
  update submissions
     set marks = fixed, graded_at = case when complete then now() else null end
   where quiz_id = p_id and sid = p_sid;
  get diagnostics hit = row_count;
  if hit = 0 then raise exception 'پاسخ پیدا نشد'; end if;
  return jsonb_build_object('graded', complete);
end $$;

-- ---------- شرکت‌کننده: آزمون‌هایی که تازه تصحیح شده‌اند (برای اعلان) ----------
create or replace function public.essay_notices(p_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
begin
  uid := public.session_uid(p_token);
  if uid is null then
    raise exception 'نشست شما معتبر نیست؛ دوباره وارد شوید.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('quiz_id', quiz_id, 'title', title, 'sid', sid, 'graded_at', graded_at) order by graded_at desc)
    from (
      select s.quiz_id, z.title, s.sid, s.graded_at
        from submissions s join quizzes z on z.id = s.quiz_id
       where s.user_id = uid and s.graded_at is not null and s.graded_at > now() - interval '7 days'
       order by s.graded_at desc
       limit 10
    ) r
  ), '[]'::jsonb);
end $$;

revoke all on function public.essay_submit(text,text,jsonb,text) from public;
revoke all on function public.essay_mine(text,text) from public;
revoke all on function public.essay_list(text,text) from public;
revoke all on function public.essay_grade(text,text,uuid,jsonb) from public;
revoke all on function public.essay_notices(text) from public;
grant execute on function public.essay_submit(text,text,jsonb,text) to anon, authenticated;
grant execute on function public.essay_mine(text,text) to anon, authenticated;
grant execute on function public.essay_list(text,text) to anon, authenticated;
grant execute on function public.essay_grade(text,text,uuid,jsonb) to anon, authenticated;
grant execute on function public.essay_notices(text) to anon, authenticated;
commit;
PZSQL_END

echo "[2/5] updating database"
Q < "$T/essay.sql" 2>&1 | grep -v NOTICE
if [ "${PIPESTATUS[0]}" != "0" ]; then echo "ERR: database step failed (it runs as one transaction, nothing was half-applied)."; exit 1; fi
echo "OK"

echo "[3/5] restarting service"
$RESTART
sleep 3
curl -fsS "$API/healthz" >/dev/null 2>&1 && echo "OK site service is up" || { echo "ERR: service did not come up"; exit 1; }

echo "[4/5] checking"
for f in essay_submit essay_mine essay_list essay_grade essay_notices validate_questions validate_questions_base; do
  n=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)
  [ "$n" = "1" ] && echo "OK function $f" || echo "PROBLEM: function $f has $n versions"
done
# the old kinds of quiz must still pass the old checks; an essay list must pass; a mixed list must be refused
echo "select public.validate_questions('[{\"type\":\"mcq\",\"text\":\"x\",\"options\":[\"a\",\"b\"],\"correct\":0}]'::jsonb)" | Q >/dev/null 2>&1 && echo "OK test quiz still accepted" || echo "PROBLEM: a normal test quiz was refused"
echo "select public.validate_questions('[{\"type\":\"essay\",\"text\":\"x\"}]'::jsonb)" | Q >/dev/null 2>&1 && echo "OK essay quiz accepted" || echo "PROBLEM: an essay quiz was refused"
echo "select public.validate_questions('[{\"type\":\"essay\",\"text\":\"x\"},{\"type\":\"tf\",\"text\":\"y\",\"options\":[\"درست\",\"نادرست\"],\"correct\":0}]'::jsonb)" | Q >/dev/null 2>&1 && echo "PROBLEM: a mixed list was accepted" || echo "OK mixed list refused"
echo "select format('submissions: %s, quizzes: %s', (select count(*) from submissions), (select count(*) from quizzes))" | Q

echo "[5/5] done"
echo "DONE - now upload the new app.js to GitHub and run pz-front"
