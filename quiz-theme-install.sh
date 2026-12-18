#!/bin/bash
# Pazmoonak: quiz look (background colour, question text colour, answer text colour, button colour) chosen by the quiz creator.
# Run as root:   bash quiz-theme-install.sh        Safe to run more than once.
# Order: run this FIRST, then pz-front (the new app.js is already on GitHub).
# It only ADDS: one nullable column quizzes.theme (empty = the normal look, nothing changes for existing quizzes)
# and three small functions. No existing function or row is changed.
# Undo: bash <backup folder>/undo.sh   (the folder is printed at the end)
set -u
DB="${PZ_DB:-pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
if [ -z "${PZ_SKIP_ROOT:-}" ]; then [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }; fi
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
Q() { eval "$PZ_PSQLCMD"; }
BK="${PZ_BK:-/root/quiz-theme-backup-$(date +%Y%m%d-%H%M%S)}"

echo "[1/6] checking database"
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
echo "select id, admin_hash from quizzes limit 0" | Q >/dev/null 2>&1 || { echo "ERR: table quizzes (id, admin_hash) not found"; exit 1; }
echo "OK"

echo "[2/6] backup + undo script"
mkdir -p "$BK" || { echo "ERR: cannot create $BK"; exit 1; }
if [ "$(echo "select count(*) from information_schema.columns where table_schema='public' and table_name='quizzes' and column_name='theme'" | Q)" = "1" ]; then
  echo "select id || ' ' || theme::text from quizzes where theme is not null order by id" | Q > "$BK/themes-before.txt"
fi
cat > "$BK/undo.sh" <<PZUNDO_END
#!/bin/bash
# Undo quiz-theme-install: removes the three functions and the column quizzes.theme (saved looks are lost; quizzes go back to the normal look).
su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB" <<'PZU_SQL'
begin;
drop function if exists public.set_quiz_theme(text, text, jsonb);
drop function if exists public.quiz_theme(text);
drop function if exists public.pz_theme_clean(jsonb);
alter table public.quizzes drop constraint if exists quizzes_theme_chk;
alter table public.quizzes drop column if exists theme;
commit;
PZU_SQL
$RESTART
echo "undo done (the site shows every quiz with the normal look)"
PZUNDO_END
chmod +x "$BK/undo.sh"
echo "OK $BK"

cat > "$T/theme.sql" <<'PZSQL_END'
-- پازمونک: ظاهر آزمون (رنگ پس‌زمینه، متن سؤال، متن گزینه‌ها، دکمه‌ها). چندبار اجرا کردنش بی‌خطر است.
set client_min_messages = warning;
begin;

-- خالی (null) = ظاهر همیشگی سایت
alter table public.quizzes add column if not exists theme jsonb;
alter table public.quizzes drop constraint if exists quizzes_theme_chk;
alter table public.quizzes add constraint quizzes_theme_chk check (theme is null or (jsonb_typeof(theme) = 'object' and length(theme::text) <= 300));

-- فقط کلیدها و مقدارهای مجاز: bg = یکی از پس‌زمینه‌های آماده یا رنگ #rrggbb ؛ q و a و btn = رنگ #rrggbb
create or replace function public.pz_theme_clean(t jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  r record;
  v text;
  o jsonb := '{}'::jsonb;
begin
  if t is null or jsonb_typeof(t) = 'null' then return null; end if;
  if jsonb_typeof(t) <> 'object' then raise exception 'ظاهر آزمون نامعتبر است'; end if;
  for r in select key, value from jsonb_each(t) loop
    if r.key not in ('bg', 'q', 'a', 'btn') then raise exception 'ظاهر آزمون نامعتبر است'; end if;
    if jsonb_typeof(r.value) <> 'string' then raise exception 'ظاهر آزمون نامعتبر است'; end if;
    v := lower(r.value #>> '{}');
    if r.key = 'bg' and v in ('sky', 'lilac', 'peach', 'mint', 'night') then
      o := o || jsonb_build_object(r.key, v);
    elsif v ~ '^#[0-9a-f]{6}$' then
      o := o || jsonb_build_object(r.key, v);
    else
      raise exception 'رنگ انتخاب‌شده نامعتبر است';
    end if;
  end loop;
  if o = '{}'::jsonb then return null; end if;
  return o;
end $$;

-- خواندن ظاهر یک آزمون (فقط چند رنگ است؛ چیز محرمانه‌ای ندارد)
create or replace function public.quiz_theme(p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t jsonb;
begin
  select theme into t from quizzes where id = p_id;
  return jsonb_build_object('theme', t);
end $$;

-- ثبت ظاهر (با کلید مدیریت آزمون)؛ p_theme خالی = برگشت به ظاهر همیشگی
create or replace function public.set_quiz_theme(p_id text, p_secret text, p_theme jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  q quizzes%rowtype;
  t jsonb;
begin
  select * into q from quizzes where id = p_id;
  if q.id is null or q.admin_hash <> encode(sha256(convert_to(coalesce(p_secret, ''), 'utf8')), 'hex') then
    raise exception 'دسترسی نامعتبر';
  end if;
  t := public.pz_theme_clean(p_theme);
  update quizzes set theme = t where id = p_id;
  return jsonb_build_object('theme', t);
end $$;

revoke all on function public.pz_theme_clean(jsonb) from public;
revoke all on function public.quiz_theme(text) from public;
revoke all on function public.set_quiz_theme(text, text, jsonb) from public;
grant execute on function public.quiz_theme(text) to anon, authenticated;
grant execute on function public.set_quiz_theme(text, text, jsonb) to anon, authenticated;
commit;
PZSQL_END

echo "[3/6] updating database"
Q < "$T/theme.sql" 2>&1 | grep -v NOTICE
if [ "${PIPESTATUS[0]}" != "0" ]; then echo "ERR: database step failed (it runs as one transaction, nothing was half-applied)."; exit 1; fi
echo "OK"

echo "[4/6] self-test inside the database (on a temporary quiz that is rolled back, real quizzes are not touched)"
cat > "$T/test.sql" <<'PZTEST_END'
set client_min_messages = warning;
begin;
insert into quizzes(id, title, questions, admin_hash) values ('pzqtt001', 't', '[]', encode(sha256(convert_to('s3cret', 'utf8')), 'hex'));
do $$
declare r jsonb; bad int := 0;
begin
  r := public.set_quiz_theme('pzqtt001', 's3cret', '{"bg":"Night","q":"#FDE68A","a":"#E0E7FF","btn":"#F59E0B"}');
  if r <> '{"theme":{"bg":"night","q":"#fde68a","a":"#e0e7ff","btn":"#f59e0b"}}'::jsonb then raise exception 'T1 %', r; end if;
  if public.quiz_theme('pzqtt001') <> r then raise exception 'T2'; end if;
  r := public.set_quiz_theme('pzqtt001', 's3cret', '{"bg":"#123abc"}');
  if r->'theme' <> '{"bg":"#123abc"}'::jsonb then raise exception 'T3 %', r; end if;
  r := public.set_quiz_theme('pzqtt001', 's3cret', null);
  if r <> '{"theme":null}'::jsonb then raise exception 'T4 %', r; end if;
  r := public.set_quiz_theme('pzqtt001', 's3cret', '{}');
  if r <> '{"theme":null}'::jsonb then raise exception 'T5 %', r; end if;
  begin perform public.set_quiz_theme('pzqtt001', 'wrong', '{"bg":"sky"}'); exception when others then bad := bad + 1; end;
  begin perform public.set_quiz_theme('pzqtt001', 's3cret', '{"bg":"red;}body{x"}'); exception when others then bad := bad + 1; end;
  begin perform public.set_quiz_theme('pzqtt001', 's3cret', '{"q":"#12345"}'); exception when others then bad := bad + 1; end;
  begin perform public.set_quiz_theme('pzqtt001', 's3cret', '{"zz":"#123456"}'); exception when others then bad := bad + 1; end;
  begin perform public.set_quiz_theme('pzqtt001', 's3cret', '{"q":123}'); exception when others then bad := bad + 1; end;
  begin perform public.set_quiz_theme('pzqtt001', 's3cret', '[1]'); exception when others then bad := bad + 1; end;
  begin perform public.set_quiz_theme('nonexist', 's3cret', '{"bg":"sky"}'); exception when others then bad := bad + 1; end;
  if bad <> 7 then raise exception 'T6 rejected only % of 7', bad; end if;
  if public.quiz_theme('pzqtt001') <> '{"theme":null}'::jsonb then raise exception 'T7'; end if;
  if public.quiz_theme('nonexist') <> '{"theme":null}'::jsonb then raise exception 'T8'; end if;
  raise warning 'SELFTEST_OK';
end $$;
rollback;
PZTEST_END
OUTT=$(Q < "$T/test.sql" 2>&1)
if echo "$OUTT" | grep -q SELFTEST_OK; then echo "OK all checks passed"; else echo "ERR self-test failed:"; echo "$OUTT" | tail -5; echo "The database part is installed but something is wrong; run  bash $BK/undo.sh  and send me this output."; exit 1; fi
LEFT=$(echo "select count(*) from quizzes where id = 'pzqtt001'" | Q)
[ "$LEFT" = "0" ] && echo "OK temporary quiz removed" || echo "PROBLEM: temporary quiz pzqtt001 is still there"

echo "[5/6] restarting service"
$RESTART
ok=0; for i in 1 2 3 4 5 6 7 8 9 10; do if curl -fsS -m 3 "$API/healthz" >/dev/null 2>&1; then ok=1; break; fi; sleep 2; done
[ "$ok" = "1" ] && echo "OK site service is up" || { echo "ERR: service did not come up"; exit 1; }

echo "[6/6] checking through the site API"
call() { curl -s -m 8 -X POST -H 'content-type: application/json' -d "$2" "$API/rest/v1/rpc/$1"; }
for f in quiz_theme set_quiz_theme pz_theme_clean; do
  n=$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)
  [ "$n" = "1" ] && echo "OK function $f" || echo "PROBLEM: function $f has $n versions"
done
r=$(call quiz_theme '{"p_id":"zzzzzzzz"}')
echo "$r" | grep -q '"theme"' && echo "OK quiz_theme answers: $r" || echo "PROBLEM: quiz_theme answer was: $r"
r=$(call set_quiz_theme '{"p_id":"zzzzzzzz","p_secret":"x","p_theme":{"bg":"sky"}}')
echo "$r" | grep -q 'دسترسی نامعتبر' && echo "OK set_quiz_theme refuses a wrong key" || echo "PROBLEM: set_quiz_theme answer was: $r"
echo "select format('quizzes: %s, with a saved look: %s', count(*), count(theme)) from quizzes" | Q
echo "DONE - now run pz-front. Undo if ever needed: bash $BK/undo.sh"
