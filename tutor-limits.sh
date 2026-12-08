#!/bin/bash
# Pazmoonak: raise the tutor chat limits on the account (database).
#   per chat: 40 -> 400 messages, 9000 -> 60000 characters per message, 120 KB -> 1.5 MB
#   per user: 100 -> 300 chats
# Only replaces the two functions tutor_chats_list and tutor_chat_put. Does not touch data, secrets or settings.
# Run as root:  bash tutor-limits.sh      Safe to run more than once.
set -u
DB="${PZ_DB:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
PSQL() { su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB"; }

echo "[1/3] checking database"
echo "select 1" | PSQL >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
echo "select 1 from public.tutor_chats limit 1" | PSQL >/dev/null 2>&1 || { echo "ERR: table tutor_chats not found (run tutor-install.sh first)"; exit 1; }
echo "OK"

echo "[2/3] updating the two functions"
cat > "$T/m.sql" <<'PZSQL_END'
begin;
create or replace function public.tutor_chats_list(p_token text, p_known jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare uid uuid := session_uid(p_token); kn jsonb := case when jsonb_typeof(p_known) = 'object' then p_known else '{}'::jsonb end;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  return jsonb_build_object('ok', true, 'chats', coalesce((
    select jsonb_agg(
      case when jsonb_typeof(kn -> c.id) = 'number' and (kn ->> c.id) = c.rev::text
        then jsonb_build_object('id', c.id, 'rev', c.rev, 'same', true)
        else jsonb_build_object('id', c.id, 'rev', c.rev, 'title', c.title, 'ai', c.ai, 'man', c.man, 'grade', c.grade, 'subj', c.subj, 'book', c.book, 't', c.t, 'msgs', c.msgs)
      end order by c.t desc, c.id)
    from (select * from tutor_chats where user_id = uid order by t desc, id limit 300) c), '[]'::jsonb));
end $$;

create or replace function public.tutor_chat_put(p_token text, p_chat jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := session_uid(p_token);
  cid text; ttl text; gr text; sj text; bk text; tt numeric; rv bigint;
  src jsonb; arr jsonb := '[]'::jsonb; el jsonb; rl text; ct text; nowms numeric := extract(epoch from now()) * 1000;
  fl jsonb; fx jsonb;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if p_chat is null or jsonb_typeof(p_chat) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_chat'); end if;
  cid := case when jsonb_typeof(p_chat -> 'id') = 'string' then p_chat ->> 'id' end;
  if cid is null or cid !~ '^[a-z0-9]{4,40}$' then return jsonb_build_object('ok', false, 'error', 'bad_chat'); end if;
  ttl := left(btrim(regexp_replace(case when jsonb_typeof(p_chat -> 'title') = 'string' then p_chat ->> 'title' else '' end, '\s+', ' ', 'g')), 60);
  gr  := left(case when jsonb_typeof(p_chat -> 'grade') = 'string' then p_chat ->> 'grade' else '' end, 40);
  sj  := left(case when jsonb_typeof(p_chat -> 'subj') = 'string' then p_chat ->> 'subj' else '' end, 40);
  bk  := case when jsonb_typeof(p_chat -> 'book') = 'string' and (p_chat ->> 'book') ~ '^(0|[a-z0-9_-]{1,40})$' then p_chat ->> 'book' else '' end;
  tt  := case when jsonb_typeof(p_chat -> 't') = 'number' then (p_chat ->> 't')::numeric else 0 end;
  tt  := greatest(0, least(floor(tt), nowms + 86400000));
  src := case when jsonb_typeof(p_chat -> 'msgs') = 'array' then p_chat -> 'msgs' else '[]'::jsonb end;
  if jsonb_array_length(src) > 400 then return jsonb_build_object('ok', false, 'error', 'bad_chat'); end if;
  for el in select e from jsonb_array_elements(src) e loop
    continue when jsonb_typeof(el) <> 'object';
    rl := case when jsonb_typeof(el -> 'r') = 'string' then el ->> 'r' end;
    ct := case when jsonb_typeof(el -> 'c') = 'string' then left(el ->> 'c', 60000) end;
    continue when rl is null or rl not in ('u', 'a') or ct is null or ct = '';
    fl := '[]'::jsonb;
    if rl = 'u' and jsonb_typeof(el -> 'f') = 'array' then
      for fx in select x from jsonb_array_elements(el -> 'f') x loop
        if jsonb_typeof(fx) = 'string' and (fx #>> '{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and jsonb_array_length(fl) < 5 then fl := fl || jsonb_build_array(fx); end if;
      end loop;
    end if;
    arr := arr || jsonb_build_array(case
      when rl = 'a' and (el -> 'p') in ('true'::jsonb, '1'::jsonb) then jsonb_build_object('r', 'a', 'c', ct, 'p', 1)
      when rl = 'u' and jsonb_array_length(fl) > 0 then jsonb_build_object('r', 'u', 'c', ct, 'f', fl)
      else jsonb_build_object('r', rl, 'c', ct) end);
  end loop;
  /* تا ۴۰۰ پیامِ آخر؛ و اگر از حد مجازِ حجم بزرگ‌تر بود، قدیمی‌ترین پیام‌ها کنار می‌روند */
  while jsonb_array_length(arr) > 400 or (jsonb_array_length(arr) > 1 and octet_length(arr::text) > 1500000) loop
    arr := arr - 0;
  end loop;
  insert into tutor_chats as c (user_id, id, title, ai, man, grade, subj, book, t, msgs, rev)
  values (uid, cid, ttl, coalesce((p_chat ->> 'ai') = 'true', false), coalesce((p_chat ->> 'man') = 'true', false), gr, sj, bk, tt::bigint, arr, nextval('public.tutor_chats_rev_seq'))
  on conflict (user_id, id) do update set title = excluded.title, ai = excluded.ai, man = excluded.man, grade = excluded.grade, subj = excluded.subj,
    book = excluded.book, t = excluded.t, msgs = excluded.msgs, rev = excluded.rev
  returning c.rev into rv;
  /* بیش از ۳۰۰ گفت‌وگو: قدیمی‌ترین‌ها (به‌جز همین یکی) پاک می‌شوند */
  with gone as (
    delete from tutor_chats d where d.user_id = uid and d.id <> cid and d.id in (
      select x.id from tutor_chats x where x.user_id = uid order by x.t desc, x.id limit 100000 offset 300) returning d.id)
  delete from tutor_files f using gone g where f.user_id = uid and f.chat_id = g.id;
  return jsonb_build_object('ok', true, 'rev', rv);
end $$;

revoke all on function public.tutor_chats_list(text, jsonb) from public;
revoke all on function public.tutor_chat_put(text, jsonb) from public;
grant execute on function public.tutor_chats_list(text, jsonb) to anon, authenticated;
grant execute on function public.tutor_chat_put(text, jsonb) to anon, authenticated;
commit;
PZSQL_END
chmod 644 "$T/m.sql"
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB -f $T/m.sql" >/dev/null 2>"$T/err" || { echo "ERR: database update failed:"; cat "$T/err"; exit 1; }
echo "OK"

echo "[3/3] checking"
r=$(echo "select public.tutor_chats_list('x')::text" | PSQL 2>/dev/null)
case "$r" in *no_session*) echo "OK";; *) echo "ERR: tutor_chats_list did not answer as expected: $r"; exit 1;; esac
r=$(echo "select pg_get_functiondef('public.tutor_chat_put(text,jsonb)'::regprocedure) like '%60000%' and pg_get_functiondef('public.tutor_chat_put(text,jsonb)'::regprocedure) like '%> 400 or%'" | PSQL 2>/dev/null)
[ "$r" = "t" ] && echo "OK" || { echo "ERR: new limits not found in tutor_chat_put"; exit 1; }
if command -v curl >/dev/null 2>&1; then
  b=$(curl -s -m 10 -X POST -H 'content-type: application/json' -d '{"p_token":"x","p_known":{}}' "$API/rest/v1/rpc/tutor_chats_list")
  case "$b" in *no_session*) echo "API OK";; *) echo "WARN: API answer unexpected: $b";; esac
fi
echo "DONE: tutor chat limits raised."
