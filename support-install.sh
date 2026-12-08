#!/bin/bash
# Pazmoonak: support chat (user <-> support team). Adds ONE table (support_msgs) and 7 functions. Nothing existing is changed.
# Run as root:   bash support-install.sh      Safe to run more than once.
set -u
DB="${PZ_DB:-pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
Q() { eval "$PZ_PSQLCMD"; }
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
for f in is_admin session_uid; do
  [ "$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)" -ge 1 ] || { echo "ERR: function $f is missing"; exit 1; }
done
for c in id name phone email; do
  [ "$(echo "select count(*) from information_schema.columns where table_schema='public' and table_name='users' and column_name='$c'" | Q)" -ge 1 ] || { echo "ERR: users.$c is missing"; exit 1; }
done
Q <<'PZSQL_END' || { echo "ERR: database change failed (nothing was changed)"; exit 1; }
set client_min_messages = warning;

create table if not exists public.support_msgs (
  id         bigserial primary key,
  uid        uuid not null references public.users(id) on delete cascade,
  from_admin boolean not null default false,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  seen       boolean not null default false      -- seen by the other side
);
create index if not exists support_msgs_uid_id on public.support_msgs (uid, id);
create index if not exists support_msgs_unseen on public.support_msgs (from_admin, seen) where not seen;
alter table public.support_msgs enable row level security;
revoke all on table public.support_msgs from public, anon, authenticated;
revoke all on sequence public.support_msgs_id_seq from public, anon, authenticated;

-- who may answer support messages: admins, and the phone numbers listed here
create or replace function public.support_agent(p_uid uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select p_uid is not null and (public.is_admin(p_uid) or exists (
    select 1 from users where id = p_uid
      and right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) in ('9129331866')))
$$;
revoke all on function public.support_agent(uuid) from public;

-- user: read my conversation (only messages after p_after); marks support replies as seen
create or replace function public.support_list(p_token text, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := session_uid(p_token); r jsonb;
begin
  if me is null then raise exception 'نشست شما معتبر نیست؛ دوباره وارد شوید.'; end if;
  update support_msgs set seen = true where support_msgs.uid = me and from_admin and not seen;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'a', s.from_admin, 'b', s.body, 't', s.created_at) order by s.id), '[]'::jsonb)
    into r from (select * from support_msgs m where m.uid = me and m.id > coalesce(p_after, 0) order by m.id desc limit 200) s;
  return jsonb_build_object('ok', true, 'msgs', r);
end $$;

-- user: send a message
create or replace function public.support_send(p_token text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := session_uid(p_token); b text := btrim(coalesce(p_body, '')); nid bigint; ts timestamptz;
begin
  if me is null then raise exception 'نشست شما معتبر نیست؛ دوباره وارد شوید.'; end if;
  if char_length(b) < 1 or char_length(b) > 1000 then raise exception 'پیام نباید خالی یا بیش از ۱۰۰۰ نویسه باشد.'; end if;
  if (select count(*) from support_msgs m where m.uid = me and not m.from_admin and m.created_at > now() - interval '10 minutes') >= 15
     or (select count(*) from support_msgs m where m.uid = me and not m.from_admin and m.created_at > now() - interval '1 day') >= 150 then
    raise exception 'تعداد پیام‌ها زیاد است؛ کمی بعد دوباره امتحان کنید.';
  end if;
  insert into support_msgs (uid, from_admin, body) values (me, false, b) returning id, created_at into nid, ts;
  return jsonb_build_object('ok', true, 'id', nid, 't', ts);
end $$;

-- user: number of unread support replies (for the menu badge)
create or replace function public.support_unread(p_token text)
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare me uuid := session_uid(p_token);
begin
  if me is null then return jsonb_build_object('ok', true, 'n', 0); end if;
  return jsonb_build_object('ok', true, 'n', (select count(*) from support_msgs m where m.uid = me and m.from_admin and not m.seen));
end $$;

-- admin: conversations list (newest first) + total unread
create or replace function public.admin_support_threads(p_token text, p_limit int default 60)
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare me uuid := session_uid(p_token); rows jsonb;
begin
  if not public.support_agent(me) then raise exception 'forbidden'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('uid', t.uid, 'name', u.name, 'phone', u.phone, 'email', u.email,
           'last', m.body, 't', m.created_at, 'a', m.from_admin, 'un', t.un) order by t.mid desc), '[]'::jsonb)
    into rows
    from (select s.uid, max(s.id) mid, count(*) filter (where not s.from_admin and not s.seen) un
            from support_msgs s group by s.uid order by max(s.id) desc limit greatest(1, least(coalesce(p_limit, 60), 200))) t
    join support_msgs m on m.id = t.mid
    left join users u on u.id = t.uid;
  return jsonb_build_object('ok', true, 'rows', rows,
    'unread', (select count(*) from support_msgs where not from_admin and not seen));
end $$;

-- admin: one conversation (messages after p_after); marks the user's messages as seen
create or replace function public.admin_support_thread(p_token text, p_uid uuid, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := session_uid(p_token); r jsonb;
begin
  if not public.support_agent(me) then raise exception 'forbidden'; end if;
  update support_msgs set seen = true where support_msgs.uid = p_uid and not from_admin and not seen;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'a', s.from_admin, 'b', s.body, 't', s.created_at) order by s.id), '[]'::jsonb)
    into r from (select * from support_msgs m where m.uid = p_uid and m.id > coalesce(p_after, 0) order by m.id desc limit 300) s;
  return jsonb_build_object('ok', true, 'msgs', r);
end $$;

-- admin: reply
create or replace function public.admin_support_reply(p_token text, p_uid uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := session_uid(p_token); b text := btrim(coalesce(p_body, '')); nid bigint; ts timestamptz;
begin
  if not public.support_agent(me) then raise exception 'forbidden'; end if;
  if char_length(b) < 1 or char_length(b) > 1000 then raise exception 'پیام نباید خالی یا بیش از ۱۰۰۰ نویسه باشد.'; end if;
  if not exists (select 1 from users where id = p_uid) then raise exception 'کاربر پیدا نشد.'; end if;
  update support_msgs set seen = true where support_msgs.uid = p_uid and not from_admin and not seen;
  insert into support_msgs (uid, from_admin, body) values (p_uid, true, b) returning id, created_at into nid, ts;
  return jsonb_build_object('ok', true, 'id', nid, 't', ts);
end $$;

do $g$
declare f text;
begin
  foreach f in array array[
    'support_list(text,bigint)','support_send(text,text)','support_unread(text)',
    'admin_support_threads(text,int)','admin_support_thread(text,uuid,bigint)','admin_support_reply(text,uuid,text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $g$;
PZSQL_END
echo "select 'support messages in database now: ' || count(*) from support_msgs" | Q
echo "notify pgrst, 'reload schema'" | Q >/dev/null 2>&1 || true
echo "DONE. Now upload the new app.js and index.html and run pz-front."
