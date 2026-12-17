#!/bin/bash
# Pazmoonak: «دانه» (seeds). Earned only by answering correctly; never bought, never turned into pulak or money.
# What it changes (database only): 3 new tables (pz_dane, pz_dane_q, pz_dane_log), 1 column (quizzes.dane_keys),
# 3 triggers (after a submission is saved, after essay answers are marked, when a quiz gets its level) and 2 functions the site calls
# (dane_me, dane_last). If the dane step ever fails, the submission or the grading still goes through.
# The site part (result card, menu row, /dane page) comes with pz-front.
# Needs first: quiz-level-install.sh (quizzes.level). Run as root:  bash dane-install.sh      Safe to run more than once.
set -u
DB="${PZ_DB:-pazmoonak}"
ENVF="${PZ_ENV:-/etc/pazmoonak/env}"
PORTV=$(grep -m1 "^PORT=" "$ENVF" 2>/dev/null | cut -d= -f2- | tr -d "\"' ")
API="${PZ_API:-http://127.0.0.1:${PORTV:-8787}}"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
PSQL() { if [ -n "${PZ_PSQLCMD:-}" ]; then eval "$PZ_PSQLCMD"; else su postgres -c "PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB"; fi; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
BK="/root/dane-backup-$(date +%Y%m%d-%H%M%S)"
FAIL=0

echo "[1/5] checking"
echo "select 1" | PSQL >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
MISS=$(PSQL <<'PZCHK_END'
select string_agg(x, ', ') from (
  select 'function ' || f x from unnest(array['session_uid']) f
    where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f)
  union all select 'table ' || t from unnest(array['users','quizzes','submissions','user_sessions']) t where to_regclass('public.' || t) is null
  union all select 'column ' || c from unnest(array['quizzes.level','quizzes.questions','quizzes.title','submissions.user_id','submissions.answers','submissions.marks','submissions.graded_at','users.id']) c
    where not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = split_part(c, '.', 1) and column_name = split_part(c, '.', 2))
) s;
PZCHK_END
)
if [ -n "$MISS" ]; then
  echo "ERR: the database is missing: $MISS"
  case "$MISS" in *quizzes.level*) echo "(run quiz-level-install.sh first)";; esac
  exit 1
fi
echo "OK"

echo "[2/5] backup + undo script"
mkdir -p "$BK" || { echo "ERR: cannot create $BK"; exit 1; }
cat > "$BK/undo.sh" <<PZUNDO_END
#!/bin/bash
# Undo dane-install: saves every balance and history line to CSV files in this folder, then removes dane from the database.
cd "\$(dirname "\$0")"
P() { su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB"; }
if [ "\$(echo "select to_regclass('public.pz_dane') is not null" | P)" = "t" ]; then
  echo "copy (select * from pz_dane) to stdout with csv header" | P > dane-balances.csv
  echo "copy (select * from pz_dane_log) to stdout with csv header" | P > dane-history.csv
  echo "copy (select * from pz_dane_q) to stdout with csv header" | P > dane-paid-questions.csv
fi
P <<'PZU_SQL'
begin;
drop trigger if exists pz_dane_sub_ins on public.submissions;
drop trigger if exists pz_dane_sub_marks on public.submissions;
drop trigger if exists pz_dane_quiz_keys on public.quizzes;
drop function if exists public.dane_me(text);
drop function if exists public.dane_last(text, text);
drop function if exists public.pz_dane_on_sub();
drop function if exists public.pz_dane_award(bigint);
drop function if exists public.pz_dane_quiz_keys();
drop function if exists public.pz_dane_cap();
drop function if exists public.pz_dane_day();
drop function if exists public.pz_dane_keys(jsonb);
drop function if exists public.pz_dane_qkey(jsonb);
drop table if exists public.pz_dane_log, public.pz_dane_q, public.pz_dane;
alter table public.quizzes drop column if exists dane_keys;
delete from public.pz_cfg where k in ('dane_cap', 'dane_reset_hour');
commit;
PZU_SQL
echo "undo done (balances saved in \$(pwd))"
PZUNDO_END
chmod +x "$BK/undo.sh"
echo "OK ($BK)"

echo "[3/5] updating database"
cat > "$T/dane.sql" <<'PZDANE_SQL_END'
-- Pazmoonak: «دانه» — a second unit that is only earned by answering correctly (never bought, never turned into money or pulak).
-- Earned once per question (first correct answer), only on quizzes that have a level (public + AI quizzes),
-- only for the questions the quiz had when it got its level (questions typed by hand later earn nothing).
-- Points = type (true/false 1, multiple choice 2, essay 4) x level (easy 1, medium 2, hard 3). Daily cap (pz_cfg dane_cap, 150), day starts 00:00 Tehran.
-- Safe to run more than once.
set client_min_messages = warning;
set lock_timeout = '15s';
begin;

create table if not exists public.pz_cfg (k text primary key, v text not null);
insert into public.pz_cfg(k, v) values ('dane_cap', '150'), ('dane_reset_hour', '0') on conflict (k) do nothing;

alter table public.quizzes add column if not exists dane_keys text[];

create table if not exists public.pz_dane (
  user_id uuid primary key references public.users(id) on delete cascade,
  bal int not null default 0 check (bal >= 0),
  day date,
  today int not null default 0 check (today >= 0),
  updated_at timestamptz not null default now()
);
create table if not exists public.pz_dane_q (
  user_id uuid not null references public.users(id) on delete cascade,
  quiz_id text not null references public.quizzes(id) on delete cascade,
  qkey text not null,
  sub_id bigint,
  pts int not null,
  created_at timestamptz not null default now(),
  primary key (user_id, quiz_id, qkey)
);
create table if not exists public.pz_dane_log (
  id bigserial primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  quiz_id text not null,
  sub_id bigint,
  title text,
  level text,
  amount int not null default 0,
  n_new int not null default 0,
  n_old int not null default 0,
  n_cap int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists pz_dane_log_user_idx on public.pz_dane_log(user_id, id desc);
create index if not exists pz_dane_log_sub_idx on public.pz_dane_log(sub_id);

alter table public.pz_cfg enable row level security;
alter table public.pz_dane enable row level security;
alter table public.pz_dane_q enable row level security;
alter table public.pz_dane_log enable row level security;
revoke all on table public.pz_cfg, public.pz_dane, public.pz_dane_q, public.pz_dane_log from public;
revoke all on sequence public.pz_dane_log_id_seq from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.pz_cfg, public.pz_dane, public.pz_dane_q, public.pz_dane_log from anon;
    revoke all on sequence public.pz_dane_log_id_seq from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table public.pz_cfg, public.pz_dane, public.pz_dane_q, public.pz_dane_log from authenticated;
    revoke all on sequence public.pz_dane_log_id_seq from authenticated;
  end if;
end $$;

-- ---------- helpers ----------
-- one question -> a stable key (type + text + options); a question changed later gets another key and earns nothing
create or replace function public.pz_dane_qkey(q jsonb) returns text
language sql immutable as $$
  select md5(coalesce(q->>'type', 'mcq') || '|' || coalesce(q->>'text', '') || '|' || coalesce((q->'options')::text, ''));
$$;
create or replace function public.pz_dane_keys(qs jsonb) returns text[]
language sql immutable as $$
  select case when jsonb_typeof(qs) = 'array' then coalesce((select array_agg(public.pz_dane_qkey(x)) from jsonb_array_elements(qs) x), '{}'::text[]) else '{}'::text[] end;
$$;
-- today's date in the dane calendar (a new day starts at 00:00 Tehran time)
create or replace function public.pz_dane_day() returns date
language plpgsql stable set search_path = public as $$
declare h int;
begin
  begin select v::int into h from pz_cfg where k = 'dane_reset_hour'; exception when others then h := null; end;
  if h is null or h < 0 or h > 23 then h := 0; end if;
  return ((now() at time zone 'Asia/Tehran') - make_interval(hours => h))::date;
end $$;
create or replace function public.pz_dane_cap() returns int
language plpgsql stable set search_path = public as $$
declare c int;
begin
  begin select v::int into c from pz_cfg where k = 'dane_cap'; exception when others then c := null; end;
  return greatest(coalesce(c, 150), 0);
end $$;

-- when a quiz gets its level (public list or a finished AI quiz), remember which questions it had: only those earn dane
create or replace function public.pz_dane_quiz_keys() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if new.level is not null and new.dane_keys is null then
      new.dane_keys := pz_dane_keys(new.questions);
    end if;
  exception when others then
    raise warning 'pz_dane_quiz_keys: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists pz_dane_quiz_keys on public.quizzes;
create trigger pz_dane_quiz_keys before insert or update of level on public.quizzes
  for each row execute function public.pz_dane_quiz_keys();
update public.quizzes set dane_keys = public.pz_dane_keys(questions) where level is not null and dane_keys is null;

-- ---------- the award: looks at one submission and gives dane for every correct, not-yet-paid question (respecting the daily cap) ----------
create or replace function public.pz_dane_award(p_sub bigint) returns int
language plpgsql security definer set search_path = public as $$
declare
  s record; z record; qs jsonb; n int; i int; qq jsonb; typ text; ok boolean; k text; pts int; mult int;
  d record; dday date; cap int; v_today int; v_rem int; amt int := 0; nnew int := 0; nold int := 0; ncap int := 0; v_first boolean;
begin
  select id, quiz_id, user_id, answers, marks into s from submissions where id = p_sub;
  if s.id is null or s.user_id is null then return 0; end if;
  select id, title, questions, level, dane_keys into z from quizzes where id = s.quiz_id;
  if z.id is null or z.level is null or z.dane_keys is null or cardinality(z.dane_keys) = 0 then return 0; end if;
  qs := z.questions;
  if jsonb_typeof(qs) <> 'array' then return 0; end if;
  n := jsonb_array_length(qs);
  mult := case z.level when 'easy' then 1 when 'medium' then 2 when 'hard' then 3 else 0 end;
  if mult = 0 or n = 0 then return 0; end if;
  dday := pz_dane_day();
  cap := pz_dane_cap();
  insert into pz_dane(user_id) values (s.user_id) on conflict (user_id) do nothing;
  select * into d from pz_dane where user_id = s.user_id for update;
  v_today := case when d.day is not distinct from dday then d.today else 0 end;
  v_rem := greatest(cap - v_today, 0);
  for i in 0..n-1 loop
    qq := qs->i;
    typ := coalesce(qq->>'type', 'mcq');
    if typ = 'essay' then
      ok := jsonb_typeof(s.marks) = 'array' and (s.marks->i) = 'true'::jsonb;
    else
      ok := jsonb_typeof(s.answers) = 'array' and jsonb_typeof(s.answers->i) = 'number'
            and (s.answers->>i) ~ '^[0-9]+$' and (qq->>'correct') ~ '^[0-9]+$'
            and (s.answers->>i)::int = (qq->>'correct')::int;
    end if;
    if not coalesce(ok, false) then continue; end if;
    k := pz_dane_qkey(qq);
    if not (k = any(z.dane_keys)) then continue; end if;          -- a question added or changed by hand
    if exists (select 1 from pz_dane_q where user_id = s.user_id and quiz_id = s.quiz_id and qkey = k) then nold := nold + 1; continue; end if;
    pts := (case typ when 'tf' then 1 when 'essay' then 4 else 2 end) * mult;
    if pts > v_rem then ncap := ncap + 1; continue; end if;           -- over today's cap: not paid, stays earnable later
    insert into pz_dane_q(user_id, quiz_id, qkey, sub_id, pts) values (s.user_id, s.quiz_id, k, s.id, pts) on conflict do nothing;
    if found then amt := amt + pts; v_rem := v_rem - pts; nnew := nnew + 1; else nold := nold + 1; end if;
  end loop;
  update pz_dane set bal = bal + amt, day = dday, today = v_today + amt, updated_at = now() where user_id = s.user_id;
  v_first := not exists (select 1 from pz_dane_log where sub_id = s.id);
  if v_first or amt > 0 or ncap > 0 then
    insert into pz_dane_log(user_id, quiz_id, sub_id, title, level, amount, n_new, n_old, n_cap)
    values (s.user_id, s.quiz_id, s.id, left(z.title, 200), z.level, amt, nnew, nold, ncap);
  end if;
  return amt;
end $$;

-- after a submission is saved, and after essay answers are marked (by the AI or by the creator)
create or replace function public.pz_dane_on_sub() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform pz_dane_award(new.id);
  exception when others then
    raise warning 'pz_dane_award: %', sqlerrm;                     -- never stops the submission or the grading
  end;
  return new;
end $$;
drop trigger if exists pz_dane_sub_ins on public.submissions;
create trigger pz_dane_sub_ins after insert on public.submissions for each row execute function public.pz_dane_on_sub();
drop trigger if exists pz_dane_sub_marks on public.submissions;
create trigger pz_dane_sub_marks after update of marks on public.submissions
  for each row when (new.marks is distinct from old.marks) execute function public.pz_dane_on_sub();

-- ---------- for the site ----------
create or replace function public.dane_me(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid; d record; dday date; h int;
begin
  uid := session_uid(p_token);
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  dday := pz_dane_day();
  select * into d from pz_dane where user_id = uid;
  begin select v::int into h from pz_cfg where k = 'dane_reset_hour'; exception when others then h := null; end;
  return jsonb_build_object('ok', true,
    'bal', coalesce(d.bal, 0),
    'today', case when d.day is not distinct from dday then coalesce(d.today, 0) else 0 end,
    'cap', pz_dane_cap(),
    'reset_hour', case when h between 0 and 23 then h else 0 end,
    'hist', coalesce((select jsonb_agg(jsonb_build_object('quiz', l.quiz_id, 'title', l.title, 'level', l.level, 'amount', l.amount, 'n', l.n_new, 'at', l.created_at) order by l.id desc)
                      from (select * from pz_dane_log where user_id = uid and amount > 0 order by id desc limit 20) l), '[]'::jsonb));
end $$;

-- what the latest submission of this user on this quiz earned (for the card on the result page)
create or replace function public.dane_last(p_token text, p_quiz text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid; z record; s record; dday date; d record; amt int; nnew int; nold int; ncap int; pend boolean := false; ess boolean;
begin
  uid := session_uid(p_token);
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select id, questions, level, dane_keys into z from quizzes where id = p_quiz;
  if z.id is null or z.level is null or z.dane_keys is null or cardinality(z.dane_keys) = 0 then return jsonb_build_object('ok', true, 'eligible', false); end if;
  select id, graded_at into s from submissions where quiz_id = p_quiz and user_id = uid order by id desc limit 1;
  if s.id is null then return jsonb_build_object('ok', true, 'eligible', false); end if;
  select coalesce(sum(amount), 0), coalesce(sum(n_new), 0) into amt, nnew from pz_dane_log where sub_id = s.id;
  select n_old into nold from pz_dane_log where sub_id = s.id order by id limit 1;
  select n_cap into ncap from pz_dane_log where sub_id = s.id order by id desc limit 1;
  ess := jsonb_typeof(z.questions) = 'array' and exists (select 1 from jsonb_array_elements(z.questions) x where x->>'type' = 'essay');
  pend := ess and s.graded_at is null;
  dday := pz_dane_day();
  select * into d from pz_dane where user_id = uid;
  return jsonb_build_object('ok', true, 'eligible', true, 'level', z.level,
    'earned', amt, 'n_new', nnew, 'n_old', coalesce(nold, 0), 'n_cap', coalesce(ncap, 0), 'essay_pending', pend,
    'bal', coalesce(d.bal, 0), 'today', case when d.day is not distinct from dday then coalesce(d.today, 0) else 0 end, 'cap', pz_dane_cap());
end $$;

-- ---------- permissions: the site may call only dane_me and dane_last ----------
revoke all on function public.pz_dane_qkey(jsonb), public.pz_dane_keys(jsonb), public.pz_dane_day(), public.pz_dane_cap(),
  public.pz_dane_quiz_keys(), public.pz_dane_award(bigint), public.pz_dane_on_sub(), public.dane_me(text), public.dane_last(text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.pz_dane_award(bigint), public.pz_dane_on_sub(), public.pz_dane_quiz_keys() from anon;
    grant execute on function public.dane_me(text), public.dane_last(text, text) to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.pz_dane_award(bigint), public.pz_dane_on_sub(), public.pz_dane_quiz_keys() from authenticated;
    grant execute on function public.dane_me(text), public.dane_last(text, text) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.dane_me(text), public.dane_last(text, text) to service_role;
  end if;
end $$;
commit;
PZDANE_SQL_END
PSQL < "$T/dane.sql" >/dev/null || { echo "ERR: the database update failed, nothing was changed (if it says lock timeout, the site was busy: just run it again)"; exit 1; }
N=$(echo "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('dane_me','dane_last','pz_dane_award','pz_dane_on_sub','pz_dane_quiz_keys')" | PSQL)
[ "$N" = "5" ] || { echo "ERR: not every function was created ($N of 5)"; exit 1; }
N=$(echo "select count(*) from pg_trigger where not tgisinternal and tgname in ('pz_dane_sub_ins','pz_dane_sub_marks','pz_dane_quiz_keys')" | PSQL)
[ "$N" = "3" ] || { echo "ERR: not every trigger was created ($N of 3)"; exit 1; }
echo "OK ($(echo "select count(*) from quizzes where dane_keys is not null" | PSQL) quizzes give dane)"

echo "[4/5] self test (inside a transaction that is always rolled back: nothing is saved)"
ST=$(PSQL 2>&1 <<'PZST_END'
begin;
do $$
declare u uuid; tok text := repeat('7', 64); b0 int; b1 int; r jsonb; v_sub bigint;
begin
  select id into u from users limit 1;
  if u is null then raise warning 'skip   no users yet'; return; end if;
  begin
    insert into user_sessions(token_hash, user_id, expires_at) values (encode(sha256(convert_to(tok, 'utf8')), 'hex'), u, now() + interval '1 hour');
    insert into quizzes(id, title, questions, admin_hash, level) values ('pzdnt001', 'test',
      '[{"type":"mcq","text":"t1","options":["a","b"],"correct":1},{"type":"tf","text":"t2","options":["درست","نادرست"],"correct":0},{"type":"essay","text":"t3","options":[]}]', 'x', 'medium');
    if (select cardinality(dane_keys) from quizzes where id = 'pzdnt001') = 3 then raise warning 'ok     a quiz with a level remembers its questions';
    else raise warning 'FAIL   quiz keys were not stored'; end if;
    b0 := coalesce((select bal from pz_dane where user_id = u), 0);
    insert into submissions(quiz_id, name, answers, score, total, user_id) values ('pzdnt001', 'test', '[1,0,"x"]', 2, 3, u) returning id into v_sub;
    b1 := coalesce((select bal from pz_dane where user_id = u), 0);
    if b1 - b0 = 6 then raise warning 'ok     right answers give dane (multiple choice 4 + true/false 2)';
    else raise warning 'FAIL   expected 6 dane, got %', b1 - b0; end if;
    r := dane_last(tok, 'pzdnt001');
    if (r->>'earned') = '6' and (r->>'essay_pending') = 'true' then raise warning 'ok     the result card gets: 6 dane, essay still to grade';
    else raise warning 'FAIL   dane_last returned %', r; end if;
    update submissions set marks = '[null,null,true]', graded_at = now() where id = v_sub;
    if coalesce((select bal from pz_dane where user_id = u), 0) - b0 = 14 then raise warning 'ok     a right essay adds dane after grading (+8)';
    else raise warning 'FAIL   essay dane missing'; end if;
    insert into submissions(quiz_id, name, answers, score, total, user_id) values ('pzdnt001', 'test', '[1,0,"x"]', 2, 3, u);
    if coalesce((select bal from pz_dane where user_id = u), 0) - b0 = 14 then raise warning 'ok     the same question never pays twice';
    else raise warning 'FAIL   a question paid twice'; end if;
    r := dane_me(tok);
    if (r->>'ok') = 'true' and (r->>'cap') is not null then raise warning 'ok     the dane page data works';
    else raise warning 'FAIL   dane_me returned %', r; end if;
  exception when others then raise warning 'skip   self test could not run here: %', sqlerrm;
  end;
end $$;
rollback;
PZST_END
)
printf '%s\n' "$ST" | sed -n 's/^WARNING: *//p' | sed 's/^/  /'
printf '%s\n' "$ST" | grep -q "FAIL" && FAIL=1

echo "[5/5] checking what the site can call"
get() { grep -m1 "^$1=" "$ENVF" 2>/dev/null | cut -d= -f2- | sed 's/^"//; s/"$//; s/^'"'"'//; s/'"'"'$//'; }
AK=$(get SUPABASE_ANON_KEY)
[ -n "$AK" ] || AK=$(sed -n 's/.*SUPABASE_ANON_KEY[" ]*[:=][ ]*["\x27]\([^"\x27]*\)["\x27].*/\1/p' "${PZ_WEB:-/var/www/pazmoonak}/config.js" 2>/dev/null | head -1)
call() { curl -sS -m 20 -o "$T/r.out" -w "%{http_code}" -X POST "$API/rest/v1/rpc/$2" -H "Content-Type: application/json" -H "apikey: $1" -H "Authorization: Bearer $1" -d "$3" 2>/dev/null | tr -d '\n'; echo " $(head -c 160 "$T/r.out" 2>/dev/null)"; }
if [ -z "$AK" ]; then
  echo "  skip the site's public key was not found; site checks not run"
elif ! curl -fsS -m 8 "$API/healthz" >/dev/null 2>&1; then
  echo "  skip the API does not answer at $API (site checks not run)"
else
  R=$(call "$AK" dane_me '{"p_token":"x"}'); case "$R" in 200*no_session*) echo "  ok   the site can call dane_me (login is checked)";; *) echo "  FAIL the site cannot call dane_me: $R"; FAIL=1;; esac
  R=$(call "$AK" dane_last '{"p_token":"x","p_quiz":"x"}'); case "$R" in 200*no_session*) echo "  ok   the site can call dane_last (login is checked)";; *) echo "  FAIL the site cannot call dane_last: $R"; FAIL=1;; esac
  R=$(call "$AK" pz_dane_award '{"p_sub":1}'); case "$R" in 2*) echo "  FAIL the public key can call the award function (must not): $R"; FAIL=1;; *) echo "  ok   the public key cannot give dane by itself";; esac
fi

echo "Result"
if [ "$FAIL" = "0" ]; then
  echo "DONE. Now run pz-front (the site files are already on GitHub) and press Ctrl+Shift+R in the browser."
else
  echo "PROBLEM: something above failed. Dane is installed but send me this output; you can undo with the line below."
fi
echo "Daily limit (now $(echo "select v from pz_cfg where k='dane_cap'" | PSQL)): su postgres -c \"psql -d $DB -c \\\"update pz_cfg set v='200' where k='dane_cap'\\\"\""
echo "Undo:   bash $BK/undo.sh"
