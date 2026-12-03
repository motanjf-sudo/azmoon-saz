#!/bin/bash
# Pazmoonak: attempt limit per participant (set by the quiz creator).
# Run as root:   bash attempts-install.sh        Safe to run more than once.
# Order: run this FIRST, then upload the new app.js to GitHub and run pz-front.
# It only ADDS: one nullable column (null = unlimited, nothing changes for existing quizzes),
# one guard trigger on submissions, and three small functions. No existing function is replaced.
set -u
DB="${PZ_DB:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
Q() { eval "$PZ_PSQLCMD"; }

echo "[1/4] checking database"
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
echo "select 1 from quizzes limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table quizzes not found"; exit 1; }
echo "select user_id, quiz_id from submissions limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table submissions not as expected"; exit 1; }
echo "select public.session_uid('x')" | Q >/dev/null 2>&1 || { echo "ERR: function session_uid not found"; exit 1; }
echo "OK"

cat > "$T/attempts.sql" <<'PZSQL_END'
-- پازمونک: محدودیت تعداد دفعات شرکت برای هر نفر. چندبار اجرا کردنش بی‌خطر است.
set client_min_messages = warning;
begin;

-- خالی (null) = بدون محدودیت؛ وگرنه ۱ تا ۱۰
alter table public.quizzes add column if not exists max_attempts int;
alter table public.quizzes drop constraint if exists quizzes_max_attempts_chk;
alter table public.quizzes add constraint quizzes_max_attempts_chk check (max_attempts is null or max_attempts between 1 and 10);

-- نگهبان در خود دیتابیس: هر راهی که پاسخ ثبت کند، از سقف رد نمی‌شود
create or replace function public.pz_attempts_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m int;
  n int;
begin
  if new.user_id is null then return new; end if;
  select max_attempts into m from quizzes where id = new.quiz_id;
  if m is null then return new; end if;
  -- دو ارسال هم‌زمان از یک نفر پشت سر هم بررسی شوند
  perform pg_advisory_xact_lock(hashtextextended(new.quiz_id || ':' || new.user_id::text, 0));
  select count(*) into n from submissions where quiz_id = new.quiz_id and user_id = new.user_id;
  if n >= m then
    raise exception 'ATTEMPTS_EXHAUSTED: شما دیگر نمی‌توانید در این آزمون شرکت کنید.';
  end if;
  return new;
end $$;

drop trigger if exists pz_attempts_guard on public.submissions;
create trigger pz_attempts_guard before insert on public.submissions
  for each row execute function public.pz_attempts_guard();

-- وضعیت شرکت‌کننده: سقف و تعداد دفعاتی که تا حالا شرکت کرده
create or replace function public.quiz_attempts(p_id text, p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
  m int;
  n int := 0;
begin
  uid := public.session_uid(p_token);
  if uid is null then
    raise exception 'نشست شما معتبر نیست؛ دوباره وارد شوید.';
  end if;
  select max_attempts into m from quizzes where id = p_id;
  if m is not null then
    select count(*) into n from submissions where quiz_id = p_id and user_id = uid;
  end if;
  return jsonb_build_object('max', m, 'used', n);
end $$;

-- تنظیمات آزمون برای سازنده (با کلید مدیریت)
create or replace function public.quiz_settings(p_id text, p_secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  q quizzes%rowtype;
begin
  select * into q from quizzes where id = p_id;
  if q.id is null or q.admin_hash <> encode(sha256(convert_to(coalesce(p_secret,''), 'utf8')), 'hex') then
    raise exception 'دسترسی نامعتبر';
  end if;
  return jsonb_build_object('max_attempts', q.max_attempts);
end $$;

-- تعیین سقف دفعات (با کلید مدیریت)؛ p_max خالی = بدون محدودیت
create or replace function public.set_quiz_attempts(p_id text, p_secret text, p_max int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  q quizzes%rowtype;
begin
  select * into q from quizzes where id = p_id;
  if q.id is null or q.admin_hash <> encode(sha256(convert_to(coalesce(p_secret,''), 'utf8')), 'hex') then
    raise exception 'دسترسی نامعتبر';
  end if;
  if p_max is not null and (p_max < 1 or p_max > 10) then
    raise exception 'تعداد دفعات باید بین ۱ تا ۱۰ باشد';
  end if;
  update quizzes set max_attempts = p_max where id = p_id;
  return jsonb_build_object('max_attempts', p_max);
end $$;

revoke all on function public.pz_attempts_guard() from public;
revoke all on function public.quiz_attempts(text,text) from public;
revoke all on function public.quiz_settings(text,text) from public;
revoke all on function public.set_quiz_attempts(text,text,int) from public;
grant execute on function public.quiz_attempts(text,text) to anon, authenticated;
grant execute on function public.quiz_settings(text,text) to anon, authenticated;
grant execute on function public.set_quiz_attempts(text,text,int) to anon, authenticated;
commit;
PZSQL_END

echo "[2/4] updating database"
Q < "$T/attempts.sql" 2>&1 | grep -v NOTICE
if [ "${PIPESTATUS[0]}" != "0" ]; then echo "ERR: database step failed (it runs as one transaction, nothing was half-applied)."; exit 1; fi
echo "OK"

echo "[3/4] restarting service"
$RESTART
sleep 3
curl -fsS "$API/healthz" >/dev/null 2>&1 && echo "OK site service is up" || { echo "ERR: service did not come up"; exit 1; }

echo "[4/4] checking"
call() { curl -s -X POST -H 'content-type: application/json' -d "$2" "$API/rest/v1/rpc/$1"; }
for f in quiz_attempts quiz_settings set_quiz_attempts; do
  n=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)
  [ "$n" = "1" ] && echo "OK function $f" || echo "PROBLEM: function $f has $n versions"
done
echo "select case when exists(select 1 from pg_trigger where tgname='pz_attempts_guard' and not tgisinternal) then 'OK guard trigger' else 'PROBLEM: guard trigger missing' end" | Q
r=$(call quiz_settings '{"p_id":"zzzzzzzz","p_secret":"x"}'); [ -n "$r" ] && echo "OK quiz_settings answers" || echo "WARN quiz_settings gave no answer"
echo "select format('quizzes: %s, with a limit: %s', count(*), count(max_attempts)) from quizzes" | Q
echo "DONE - now upload the new app.js to GitHub and run pz-front"
