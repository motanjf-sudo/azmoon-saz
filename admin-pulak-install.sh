#!/bin/bash
# Pazmoonak: admin view of quiz makers + pulak fixes
#   1) admin only: for each quiz of a user, shows whether it was made with AI (from a topic / from a file) or by hand,
#      and a list of only the users who have made at least one quiz (admin_user_quizzes2, admin_creators)
#   2) pulak fixes:
#      - a refund of the smart tutor no longer disappears into a running "make quiz" job (it goes straight back to the user)
#      - cancelling a file job at the same moment as the background check can no longer refund the same pulaks twice
#      - an AI request that answers late (after its job was put back in the queue or closed) no longer refunds pulaks a second time
# Run as root:   bash admin-pulak-install.sh        Safe to run more than once. Does not touch users, balances, secrets or settings.
# Then upload the new app.js + index.html to GitHub and run pz-front.
# Undo: the old functions are saved in the backup folder printed below (functions.sql) and the old tutor.js next to it.
set -u
DB="${PZ_DB:-pazmoonak}"
APP="${PZ_APP:-/opt/pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
Q() { eval "$PZ_PSQLCMD"; }
[ -n "${PZ_TEST:-}" ] || [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
T=$(mktemp -d); chmod 755 "$T"; trap 'rm -rf "$T"' EXIT
BK="${PZ_BACKUP:-/root/admin-pulak-backup-$(date +%Y%m%d-%H%M%S)}"; mkdir -p "$BK"

echo "[1/5] checking"
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
has() { [ "$(echo "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$1'" | Q)" -ge 1 ]; }
tbl() { [ "$(echo "select to_regclass('public.$1') is not null" | Q)" = "t" ]; }
for t in users quizzes submissions token_log gen_jobs file_jobs file_job_exams; do tbl "$t" || { echo "ERR: table $t is missing. Nothing was changed."; exit 1; }; done
for f in is_admin session_uid admin_user_quizzes ai_refund_orig gen_settle gen_release gen_maintain fj_cancel_waiting fj_refund; do has "$f" || { echo "ERR: function $f is missing. Nothing was changed."; exit 1; }; done
echo "OK"

echo "[2/5] backing up the current functions -> $BK"
echo "select string_agg(pg_get_functiondef(p.oid), E';\n\n') || ';' from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('ai_refund','gen_settle','gen_release','gen_maintain','fj_cancel_waiting')" | Q > "$BK/functions.sql"
[ -s "$BK/functions.sql" ] || { echo "ERR: backup failed. Nothing was changed."; exit 1; }
echo "OK"

echo "[3/5] updating database"
cat > "$T/m.sql" <<'PZSQL_END'
set client_min_messages = warning;
begin;

-- ======================= admin: how each quiz was made =======================
create index if not exists gen_jobs_quiz_idx on public.gen_jobs(quiz_id) where quiz_id is not null;
create index if not exists file_job_exams_quiz_idx on public.file_job_exams(quiz_id) where quiz_id is not null;
create index if not exists quizzes_creator_idx on public.quizzes(creator_id, created_at desc) where creator_id is not null;

-- 'ai' = made with AI from a topic, 'file' = made with AI from a file, 'manual' = made by hand
create or replace function public.pz_quiz_src(p_id text)
returns text
language sql security definer set search_path = public stable as $$
  select case
    when exists (select 1 from gen_jobs g where g.quiz_id = p_id) then 'ai'
    when exists (select 1 from file_job_exams e where e.quiz_id = p_id) then 'file'
    else 'manual' end;
$$;
revoke all on function public.pz_quiz_src(text) from public;

create or replace function public.admin_user_quizzes2(p_token text, p_user text)
returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare uid uuid := session_uid(p_token); target uuid; u users%rowtype;
begin
  if not public.is_admin(uid) then raise exception 'forbidden'; end if;
  if p_user is null or p_user !~ '^[0-9a-f-]{36}$' then raise exception 'کاربر نامعتبر است.'; end if;
  target := p_user::uuid;
  select * into u from users where id = target;
  if u.id is null then raise exception 'کاربر پیدا نشد.'; end if;
  return (
    with s as (
      select q.id, q.title, q.created_at, jsonb_array_length(q.questions) as qn, q.group_id, coalesce((to_jsonb(q)->>'is_public')::boolean, false) as is_public, public.pz_quiz_src(q.id) as src
        from quizzes q where q.creator_id = target
    )
    select jsonb_build_object(
      'ok', true,
      'user', jsonb_build_object('name', u.name, 'phone', u.phone, 'email', u.email, 'tokens', u.tokens, 'created_at', u.created_at),
      'total', (select count(*) from s),
      'counts', (select jsonb_build_object('ai', count(*) filter (where src = 'ai'), 'file', count(*) filter (where src = 'file'),
                                           'manual', count(*) filter (where src = 'manual')) from s),
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'id', x.id, 'title', x.title, 'created_at', x.created_at, 'questions', x.qn, 'src', x.src, 'public', x.is_public,
          'participants', (select count(*) from submissions b where b.quiz_id = x.id),
          'group_name', (select g.name from quiz_groups g where g.id = x.group_id)) order by x.created_at desc)
        from (select * from s order by created_at desc limit 300) x), '[]'::jsonb))
  );
end $$;
revoke all on function public.admin_user_quizzes2(text, text) from public;
grant execute on function public.admin_user_quizzes2(text, text) to anon, authenticated;

-- only the users who have made at least one quiz; the most recent maker first
create or replace function public.admin_creators(p_token text, p_q text default null, p_limit int default 25, p_offset int default 0)
returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  uid uuid := session_uid(p_token);
  q text := nullif(btrim(coalesce(p_q, '')), '');
  pat text;
  lim int := least(greatest(coalesce(p_limit, 25), 1), 100);
  off int := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.is_admin(uid) then raise exception 'forbidden'; end if;
  if q is not null then
    q := left(q, 80);
    pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return (
    with s as (
      select q2.creator_id as u, q2.created_at, public.pz_quiz_src(q2.id) as src from quizzes q2 where q2.creator_id is not null
    ), c as (
      select s.u, count(*) as n, count(*) filter (where src = 'ai') as ai, count(*) filter (where src = 'file') as fl,
             count(*) filter (where src = 'manual') as mn, max(s.created_at) as last_at
        from s group by s.u
    ), f as (
      select c.*, us.name, us.phone, us.email, us.tokens from c join users us on us.id = c.u
       where q is null or us.name ilike pat or us.phone like pat or us.email ilike pat
    )
    select jsonb_build_object(
      'ok', true,
      'stats', (select jsonb_build_object('creators', count(*), 'quizzes', coalesce(sum(n), 0), 'ai', coalesce(sum(ai), 0),
                                          'file', coalesce(sum(fl), 0), 'manual', coalesce(sum(mn), 0)) from c),
      'total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', t.u::text, 'name', t.name, 'phone', t.phone, 'email', t.email, 'tokens', t.tokens,
                 'quizzes', t.n, 'ai', t.ai, 'file', t.fl, 'manual', t.mn, 'last_at', t.last_at) order by t.last_at desc, t.u)
        from (select * from f order by last_at desc, u limit lim offset off) t), '[]'::jsonb))
  );
end $$;
revoke all on function public.admin_creators(text, text, int, int) from public;
grant execute on function public.admin_creators(text, text, int, int) to anon, authenticated;

-- ======================= pulak fixes =======================
-- money of AI requests that may still answer after their job was put back in the queue or closed:
-- that money is already counted in the job (or already given back), so a late refund must not pay it a second time
alter table public.gen_jobs add column if not exists late int not null default 0;
alter table public.gen_jobs add column if not exists late_at timestamptz;

create or replace function public.gen_settle(p_job uuid, p_keep int)
returns int
language plpgsql security definer set search_path = public as $$
declare j gen_jobs; tot int; back int; bal int;
begin
  select * into j from gen_jobs where id = p_job for update;
  if not found then return 0; end if;
  tot := j.held + j.inflight;
  back := greatest(0, tot - greatest(coalesce(p_keep, 0), 0));
  if back > 0 then
    update users set tokens = tokens + back where id = j.user_id returning tokens into bal;
    if found then insert into token_log(user_id, delta, balance, reason, note) values (j.user_id, back, bal, 'refund', 'gen'); end if;
  end if;
  update gen_jobs set returned = returned + tot, held = 0, inflight = 0,
    late = case when j.inflight > 0 then late + j.inflight else late end,
    late_at = case when j.inflight > 0 then now() else late_at end,
    updated_at = now() where id = p_job;
  return back;
end $$;
revoke all on function public.gen_settle(uuid, int) from public;

create or replace function public.gen_release(p_job uuid, p_err text, p_wait int default 20)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare jb gen_jobs;
begin
  select * into jb from gen_jobs where id = p_job for update;
  if not found or jb.status <> 'running' then return jsonb_build_object('ok', false, 'error', 'not_running'); end if;
  if jb.attempts >= 3 then return public.gen_fail(p_job, p_err); end if;
  update gen_jobs set status = 'queued', held = held + inflight, inflight = 0, tok_hash = null, lease_until = null,
    late = case when inflight > 0 then late + inflight else late end, late_at = case when inflight > 0 then now() else late_at end,
    not_before = now() + make_interval(secs => greatest(1, least(coalesce(p_wait, 20), 600))), err = left(p_err, 300), updated_at = now() where id = p_job;
  return jsonb_build_object('ok', true, 'retry', true);
end $$;

create or replace function public.gen_maintain(p_before timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare jr record; a int := 0; b int := 0; c int;
begin
  for jr in select id, attempts from gen_jobs where status = 'running' and (lease_until < now() or lease_until is null or updated_at < p_before) loop
    if jr.attempts >= 3 then
      perform public.gen_fail(jr.id, 'ساخت آزمون انجام نشد؛ پولک شما برگشت.'); b := b + 1;
    else
      -- a request may still be running inside the server (and give its refund back later): wait a few minutes before trying again
      update gen_jobs set status = 'queued', not_before = now() + case when inflight > 0 then interval '4 minutes' else interval '0' end,
        late = case when inflight > 0 then late + inflight else late end, late_at = case when inflight > 0 then now() else late_at end,
        held = held + inflight, inflight = 0, tok_hash = null, lease_until = null, updated_at = now() where id = jr.id;
      a := a + 1;
    end if;
  end loop;
  for jr in select id from gen_jobs where status = 'queued' and (attempts >= 3 or created_at < now() - interval '24 hours') loop
    perform public.gen_fail(jr.id, 'ساخت آزمون انجام نشد؛ پولک شما برگشت.'); b := b + 1;
  end loop;
  update gen_jobs set late = 0, late_at = null where late > 0 and late_at < now() - interval '30 minutes';
  delete from gen_jobs where status in ('done', 'failed') and finished_at < now() - interval '60 days';
  get diagnostics c = row_count;
  return jsonb_build_object('requeued', a, 'failed', b, 'deleted', c);
end $$;

-- a refund from the server: first a late answer of a request already counted (nothing more is paid), then a request of the
-- running job (the pulaks go back to the job, which settles once at the end); anything else goes straight back to the user
create or replace function public.ai_refund(p_uid uuid, p_amount int)
returns integer
language plpgsql security definer set search_path = public as $$
declare j gen_jobs; d int; rest int;
begin
  if p_uid is null or p_amount is null or p_amount < 1 or p_amount > 1000 then return public.ai_refund_orig(p_uid, p_amount); end if;
  rest := p_amount;
  for j in select * from gen_jobs where user_id = p_uid and late > 0 and late_at > now() - interval '20 minutes' order by late_at for update loop
    exit when rest <= 0;
    d := least(rest, j.late);
    update gen_jobs set late = late - d where id = j.id;
    rest := rest - d;
  end loop;
  if rest > 0 then
    select * into j from gen_jobs where user_id = p_uid and status = 'running' and inflight > 0 order by started_at limit 1 for update;
    if found then
      d := least(rest, j.inflight);
      update gen_jobs set held = held + d, inflight = inflight - d, updated_at = now() where id = j.id;
      rest := rest - d;
    end if;
  end if;
  if rest > 0 then return public.ai_refund_orig(p_uid, rest); end if;
  return (select tokens from users where id = p_uid);
end $$;

-- give back the pulaks of exams that have not started yet. The rows are locked first, so a cancel and the
-- background check running at the same moment cannot both refund the same exams.
create or replace function public.fj_cancel_waiting(p_job uuid)
returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid; back int;
begin
  select user_id into uid from file_jobs where id = p_job;
  select coalesce(sum(s.charged), 0) into back
    from (select charged from file_job_exams where job_id = p_job and status = 'wait' for update) s;
  update file_job_exams set status = 'cancelled', charged = 0 where job_id = p_job and status = 'wait';
  if back > 0 then perform fj_refund(uid, back); end if;
  return back;
end $$;

revoke all on function public.ai_refund(uuid, int), public.gen_release(uuid, text, int), public.gen_maintain(timestamptz), public.fj_cancel_waiting(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.ai_refund(uuid, int), public.ai_refund_orig(uuid, int), public.gen_settle(uuid, int), public.gen_release(uuid, text, int),
      public.gen_maintain(timestamptz), public.fj_cancel_waiting(uuid), public.pz_quiz_src(text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.ai_refund(uuid, int), public.ai_refund_orig(uuid, int), public.gen_settle(uuid, int), public.gen_release(uuid, text, int),
      public.gen_maintain(timestamptz), public.fj_cancel_waiting(uuid), public.pz_quiz_src(text) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ai_refund(uuid, int), public.ai_refund_orig(uuid, int), public.gen_release(uuid, text, int), public.gen_maintain(timestamptz) to service_role;
  end if;
end $$;

commit;
PZSQL_END
chmod 644 "$T/m.sql"
Q < "$T/m.sql" >/dev/null || { echo "ERR: database step failed (it runs as one transaction, nothing was half-applied)."; exit 1; }
echo "OK"

echo "[4/5] smart tutor refund"
TJ="$APP/fn/tutor.js"
if [ -f "$TJ" ]; then
  OLD='rpc("ai_refund", { p_uid: u, p_amount: COST })'
  NEW='rpc("ai_refund_orig", { p_uid: u, p_amount: COST })'
  n=$(grep -cF "$OLD" "$TJ" || true)
  if [ "$n" = "1" ]; then
    cp -f "$TJ" "$BK/tutor.js"
    cp -f "$TJ" "$T/tutor.js"
    sed -i 's/rpc("ai_refund", { p_uid: u, p_amount: COST })/rpc("ai_refund_orig", { p_uid: u, p_amount: COST })/' "$T/tutor.js"
    if [ "$(grep -cF "$NEW" "$T/tutor.js")" = "1" ] && node --check "$T/tutor.js" 2>/dev/null; then
      cat "$T/tutor.js" > "$TJ.new" && chown --reference="$TJ" "$TJ.new" && chmod --reference="$TJ" "$TJ.new" && mv -f "$TJ.new" "$TJ"
      echo "OK tutor refunds go straight back to the user"
    else
      echo "WARN: could not patch tutor.js safely; it was left as it was"
    fi
  elif [ "$(grep -cF "$NEW" "$TJ" || true)" = "1" ]; then
    echo "OK already done"
  else
    echo "WARN: tutor.js looks different than expected; it was left as it was"
  fi
else
  echo "WARN: $TJ not found; skipped"
fi

echo "[5/5] restarting and checking"
$RESTART || echo "WARN: could not restart the site service; run: systemctl restart pazmoonak"
ok=""
for i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 2
  r=$(curl -s -X POST -H 'content-type: application/json' -d '{"p_token":"x","p_q":null,"p_limit":1,"p_offset":0}' "$API/rest/v1/rpc/admin_creators" 2>/dev/null)
  case "$r" in *forbidden*) ok=1; break;; esac
done
[ -n "$ok" ] && echo "OK admin_creators answers (and refuses non-admins)" || echo "WARN admin_creators answered: $(echo "$r" | head -c 160)"
r=$(curl -s -X POST -H 'content-type: application/json' -d '{"p_token":"x","p_user":"00000000-0000-0000-0000-000000000000"}' "$API/rest/v1/rpc/admin_user_quizzes2" 2>/dev/null)
case "$r" in *forbidden*) echo "OK admin_user_quizzes2 answers (and refuses non-admins)";; *) echo "WARN admin_user_quizzes2 answered: $(echo "$r" | head -c 160)";; esac
echo "select format('quiz makers: %s  quizzes: %s  (AI from topic %s, AI from file %s, by hand %s)', count(distinct creator_id), count(*),
  count(*) filter (where public.pz_quiz_src(id) = 'ai'), count(*) filter (where public.pz_quiz_src(id) = 'file'), count(*) filter (where public.pz_quiz_src(id) = 'manual'))
  from quizzes where creator_id is not null" | Q
echo "Backup: $BK"
echo "DONE - now upload the new app.js and index.html to GitHub and run pz-front"
