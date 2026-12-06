#!/bin/bash
# Pazmoonak: adds a function that counts created quizzes (total / today / last 7 days) for the admin panel.
# Run as root:   bash admin-quizcount-install.sh      Safe to run more than once. It only ADDS one function; nothing else is changed.
set -u
DB="${PZ_DB:-pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
Q() { eval "$PZ_PSQLCMD"; }
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
for f in is_admin session_uid; do
  [ "$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)" -ge 1 ] || { echo "ERR: function $f is missing"; exit 1; }
done
Q <<'PZSQL_END' || { echo "ERR: database change failed (nothing was changed)"; exit 1; }
set client_min_messages = warning;
create or replace function public.admin_quiz_stats(p_token text)
returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  uid uuid := session_uid(p_token);
  day0 timestamptz := date_trunc('day', now() at time zone 'Asia/Tehran') at time zone 'Asia/Tehran';
begin
  if not public.is_admin(uid) then
    raise exception 'forbidden';
  end if;
  return (select jsonb_build_object(
    'ok', true,
    'total', count(*),
    'today', count(*) filter (where created_at >= day0),
    'week',  count(*) filter (where created_at >= now() - interval '7 days')) from quizzes);
end $$;
revoke all on function public.admin_quiz_stats(text) from public;
grant execute on function public.admin_quiz_stats(text) to anon, authenticated;
PZSQL_END
echo "select count(*) from quizzes" | Q | sed 's/^/quizzes in database now: /'
# let PostgREST see the new function
echo "notify pgrst, 'reload schema'" | Q >/dev/null 2>&1 || true
echo "DONE. Now upload the new app.js and run pz-front."
