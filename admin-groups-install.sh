#!/bin/bash
# Pazmoonak: «گروه‌ها» in the admin panel - the admin sees every group: owner, members (with their role), number of members, and the quizzes in it.
# Run as root:   bash admin-groups-install.sh        Safe to run more than once.
# Order: run this FIRST, then pz-front (the new app.js is already on GitHub).
# It only ADDS two read-only functions that answer nobody but the admin. No table, row or existing function is changed. Group chats are NOT shown.
# Undo: bash <backup folder>/undo.sh   (the folder is printed at the end)
set -u
DB="${PZ_DB:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
if [ -z "${PZ_SKIP_ROOT:-}" ]; then [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }; fi
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
Q() { eval "$PZ_PSQLCMD"; }
BK="${PZ_BK:-/root/admin-groups-backup-$(date +%Y%m%d-%H%M%S)}"

echo "[1/5] checking database"
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
need() { echo "select $2 from $1 limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table $1 is not as expected (needs: $2). Nothing was changed; send me this output."; exit 1; }; }
need quiz_groups "id, owner_id, name, created_at"
need group_members "group_id, user_id, role, joined_at"
need quizzes "id, title, questions, group_id, creator_id, created_at"
need users "id, name, phone, email"
need submissions "quiz_id"
for f in session_uid is_admin; do
  n=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)
  [ "$n" -ge 1 ] 2>/dev/null || { echo "ERR: function $f not found. Nothing was changed."; exit 1; }
done
echo "OK"

echo "[2/5] undo script"
mkdir -p "$BK" || { echo "ERR: cannot create $BK"; exit 1; }
cat > "$BK/undo.sh" <<PZUNDO_END
#!/bin/bash
# Undo admin-groups-install: removes its two functions (the admin panel then simply hides the «گروه‌ها» part).
su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB" <<'PZU_SQL'
begin;
drop function if exists public.admin_groups(text, text, int, int);
drop function if exists public.admin_group(text, text);
commit;
PZU_SQL
echo "undo done"
PZUNDO_END
chmod 700 "$BK/undo.sh"
echo "OK $BK"

echo "[3/5] updating database"
cat > "$T/ag.sql" <<'PZSQL_END'
set client_min_messages = warning;
begin;
-- فهرست گروه‌ها برای مدیر سایت: نام، مالک، تعداد اعضا (با مالک)، تعداد آزمون‌ها. جستجو در نام گروه و نام/شماره/ایمیل مالک.
create or replace function public.admin_groups(p_token text, p_q text default null, p_limit int default 25, p_offset int default 0)
returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  uid uuid := public.session_uid(p_token);
  q text := nullif(btrim(coalesce(p_q, '')), '');
  pat text;
  lim int := least(greatest(coalesce(p_limit, 25), 1), 100);
  off int := greatest(coalesce(p_offset, 0), 0);
begin
  if not coalesce(public.is_admin(uid), false) then
    raise exception 'forbidden';
  end if;
  if q is not null then
    pat := '%' || replace(replace(replace(left(q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return jsonb_build_object(
    'ok', true,
    'stats', jsonb_build_object(
      'groups',  (select count(*) from quiz_groups),
      'people',  (select count(*) from (select owner_id from quiz_groups union select user_id from group_members) z),
      'quizzes', (select count(*) from quizzes where group_id is not null)),
    'total', (select count(*) from quiz_groups g left join users u on u.id = g.owner_id
              where pat is null or g.name ilike pat or u.name ilike pat or u.phone like pat or u.email ilike pat),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'created_at', t.created_at,
        'owner', t.oname, 'phone', t.phone, 'email', t.email,
        'members', 1 + (select count(*) from group_members m where m.group_id = t.id and m.user_id <> t.owner_id),
        'quizzes', (select count(*) from quizzes z where z.group_id = t.id)
      ) order by t.created_at desc, t.id) from (
        select g.id, g.name, g.created_at, g.owner_id, u.name as oname, u.phone, u.email
        from quiz_groups g left join users u on u.id = g.owner_id
        where pat is null or g.name ilike pat or u.name ilike pat or u.phone like pat or u.email ilike pat
        order by g.created_at desc, g.id
        limit lim offset off) t), '[]'::jsonb));
end $$;

-- یک گروه: همه‌ی اعضا (مالک، مدیرها، عضوها) و همه‌ی آزمون‌هایش. گفت‌وگوی گروه فرستاده نمی‌شود.
create or replace function public.admin_group(p_token text, p_group text)
returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare
  uid uuid := public.session_uid(p_token);
  g record;
begin
  if not coalesce(public.is_admin(uid), false) then
    raise exception 'forbidden';
  end if;
  select x.id, x.name, x.owner_id, x.created_at into g from quiz_groups x where x.id = p_group;
  if g.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  return jsonb_build_object(
    'ok', true, 'id', g.id, 'name', g.name, 'created_at', g.created_at,
    'members', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'role', x.role, 'phone', x.phone, 'email', x.email, 'at', x.at) order by x.ord, x.at, x.uid) from (
        select 0 as ord, u.id as uid, u.name, 'owner'::text as role, u.phone, u.email, g.created_at as at from users u where u.id = g.owner_id
        union all
        select case when m.role = 'manager' then 1 else 2 end, u.id, u.name, m.role, u.phone, u.email, m.joined_at
        from group_members m join users u on u.id = m.user_id where m.group_id = g.id and m.user_id <> g.owner_id) x), '[]'::jsonb),
    'quizzes', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'created_at', q.created_at,
        'by', (select u.name from users u where u.id = q.creator_id),
        'questions', case when jsonb_typeof(q.questions) = 'array' then jsonb_array_length(q.questions) else 0 end,
        'participants', (select count(*) from submissions s where s.quiz_id = q.id)) order by q.created_at desc, q.id)
        from quizzes q where q.group_id = g.id), '[]'::jsonb));
end $$;

revoke all on function public.admin_groups(text, text, int, int) from public;
revoke all on function public.admin_group(text, text) from public;
grant execute on function public.admin_groups(text, text, int, int) to anon, authenticated;
grant execute on function public.admin_group(text, text) to anon, authenticated;
commit;
PZSQL_END
Q < "$T/ag.sql" || { echo "ERR: database step failed (it runs as one transaction, nothing was half-applied)."; exit 1; }
echo "notify pgrst, 'reload schema'" | Q >/dev/null 2>&1 || true
echo "OK"

echo "[4/5] self-test (temporary data that is rolled back; real data is not touched)"
P=0; N=0
say() { N=$((N+1)); if [ "$1" = 1 ]; then P=$((P+1)); echo "OK $2"; else echo "PROBLEM $2"; fi; }
cat > "$T/t.sql" <<'PZT_END'
begin;
do $$
declare adm uuid; a uuid; tok text := repeat('ab', 32); r jsonb; n0 int; n1 int;
begin
  select id into adm from users where public.is_admin(id) order by created_at limit 1;
  if adm is null then raise warning 'SKIP no admin account'; return; end if;
  select id into a from users where id <> adm order by created_at limit 1;
  insert into user_sessions(token_hash, user_id, expires_at) values (encode(sha256(convert_to(tok, 'utf8')), 'hex'), adm, now() + interval '5 minutes');
  select count(*) into n0 from quiz_groups;
  insert into quiz_groups(id, owner_id, name) values ('pztstgrp', adm, 'گروه 100%_تست');
  if a is not null then insert into group_members(group_id, user_id, role) values ('pztstgrp', a, 'manager'); end if;
  insert into quizzes(id, title, questions, admin_hash, group_id, creator_id) values ('pzagq001', 'تست', '[{"text":"a","type":"tf","options":["درست","نادرست"],"correct":0}]', repeat('0', 64), 'pztstgrp', adm);
  r := public.admin_groups(tok, null, 100, 0);
  if (r->'stats'->>'groups')::int <> n0 + 1 or (r->>'total')::int <> n0 + 1 then raise exception 'count %', r->'stats'; end if;
  r := public.admin_groups(tok, '100%_', 25, 0);
  if (r->>'total')::int <> 1 or r->'rows'->0->>'id' <> 'pztstgrp' or (r->'rows'->0->>'quizzes')::int <> 1 then raise exception 'search %', r; end if;
  n1 := 1 + (a is not null)::int;
  if (r->'rows'->0->>'members')::int <> n1 then raise exception 'members %', r; end if;
  r := public.admin_group(tok, 'pztstgrp');
  if jsonb_array_length(r->'members') <> n1 or r->'members'->0->>'role' <> 'owner' or r->'quizzes'->0->>'id' <> 'pzagq001' or (r->'quizzes'->0->>'questions')::int <> 1 then raise exception 'one %', r; end if;
  if (public.admin_group(tok, 'nope')->>'ok')::boolean then raise exception 'not found'; end if;
  if a is not null then
    update user_sessions set user_id = a where token_hash = encode(sha256(convert_to(tok, 'utf8')), 'hex');
    if not public.is_admin(a) then
      begin r := public.admin_groups(tok); raise exception 'LEAK1'; exception when others then if sqlerrm <> 'forbidden' then raise; end if; end;
      begin r := public.admin_group(tok, 'pztstgrp'); raise exception 'LEAK2'; exception when others then if sqlerrm <> 'forbidden' then raise; end if; end;
    end if;
  end if;
  raise warning 'SELFTEST_OK';
end $$;
rollback;
PZT_END
OUT=$(Q < "$T/t.sql" 2>&1)
case "$OUT" in
  *SELFTEST_OK*) say 1 "groups, members, quizzes and search are right; a normal user is refused" ;;
  *"SKIP no admin"*) say 1 "self-test skipped (the admin number has no account yet)" ;;
  *) say 0 "self-test: $(printf '%s' "$OUT" | tail -3)" ;;
esac
[ "$(echo "select (select count(*) from quiz_groups where id='pztstgrp') + (select count(*) from quizzes where id='pzagq001')" | Q)" = "0" ]; say $((1-$?)) "temporary data removed"

echo "[5/5] checking through the site"
call() { curl -s -m 8 -X POST -H 'content-type: application/json' -d "$2" "$API/rest/v1/rpc/$1"; }
r=$(call admin_groups '{"p_token":"not-a-real-token"}'); case "$r" in *forbidden*) say 1 "groups list: closed to visitors" ;; *) say 0 "groups list answer was: $(printf '%s' "$r" | head -c 200)" ;; esac
r=$(call admin_group '{"p_token":"not-a-real-token","p_group":"aaaaaaaa"}'); case "$r" in *forbidden*) say 1 "one group: closed to visitors" ;; *) say 0 "one group answer was: $(printf '%s' "$r" | head -c 200)" ;; esac
echo "select format('groups on the site now: %s  |  quizzes in groups: %s', (select count(*) from quiz_groups), (select count(*) from quizzes where group_id is not null))" | Q
echo "RESULT $P/$N"
[ "$P" = "$N" ] && echo "DONE - now run pz-front" || echo "Something is wrong; send me this output."
echo "Undo if ever needed: bash $BK/undo.sh"
