#!/bin/bash
# Pazmoonak: new dane rates + the 60% rule.
#   Rates per right answer (easy / medium / hard): true-false 1/1/2, multiple choice 1/2/3, essay 2/3/5.
#   A quiz attempt gives dane only if at least 60% of its questions are right (pz_cfg dane_min_pct).
#   Below 60% nothing is paid and nothing is used up: a later attempt that reaches 60% pays those questions.
# Changes only 3 functions (pz_dane_award, dane_last, dane_me), adds 1 column (pz_dane_log.low) and 1 setting.
# Dane already earned is not touched. Needs first: dane-install.sh. Run as root:  bash dane-rate-install.sh   Safe to run more than once.
set -u
DB="${PZ_DB:-pazmoonak}"
[ "$(id -u)" = "0" ] || [ -n "${PZ_PSQLCMD:-}" ] || { echo "ERR: run as root"; exit 1; }
PSQL() { if [ -n "${PZ_PSQLCMD:-}" ]; then eval "$PZ_PSQLCMD"; else su postgres -c "PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB"; fi; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
BK="${PZ_BK:-/root/dane-rate-backup-$(date +%Y%m%d-%H%M%S)}"
FAIL=0

echo "[1/4] checking"
echo "select 1" | PSQL >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
N=$(echo "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('pz_dane_award','dane_last','dane_me','pz_dane_qkey','pz_dane_day','pz_dane_cap')" | PSQL)
[ "$N" = "6" ] || { echo "ERR: dane is not installed yet (run dane-install.sh first)"; exit 1; }
[ "$(echo "select to_regclass('public.pz_dane_log') is not null and to_regclass('public.pz_dane_q') is not null" | PSQL)" = "t" ] || { echo "ERR: dane tables are missing (run dane-install.sh first)"; exit 1; }
echo "OK"

echo "[2/4] backup + undo script"
mkdir -p "$BK" || { echo "ERR: cannot create $BK"; exit 1; }
{
  echo "begin;"
  echo "select pg_get_functiondef('public.pz_dane_award(bigint)'::regprocedure) || ';'" | PSQL
  echo "select pg_get_functiondef('public.dane_last(text,text)'::regprocedure) || ';'" | PSQL
  echo "select pg_get_functiondef('public.dane_me(text)'::regprocedure) || ';'" | PSQL
  echo "delete from public.pz_cfg where k = 'dane_min_pct';"
  echo "commit;"
} > "$BK/old-functions.sql" || { echo "ERR: backup failed"; exit 1; }
grep -q "pz_dane_award" "$BK/old-functions.sql" && grep -q "dane_last" "$BK/old-functions.sql" || { echo "ERR: backup is incomplete, nothing was changed"; exit 1; }
cat > "$BK/undo.sh" <<PZUNDO_END
#!/bin/bash
# Undo dane-rate-install: puts back the old rates and removes the 60% rule (dane earned in the meantime stays).
cd "\$(dirname "\$0")"
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB" < old-functions.sql && echo "undo done"
PZUNDO_END
chmod +x "$BK/undo.sh"
echo "OK ($BK)"

echo "[3/4] updating database"
cat > "$T/rate.sql" <<'PZRATE_SQL_END'
set client_min_messages = warning;
set lock_timeout = '15s';
begin;
insert into public.pz_cfg(k, v) values ('dane_min_pct', '60') on conflict (k) do nothing;
alter table public.pz_dane_log add column if not exists low boolean not null default false;

create or replace function public.pz_dane_minpct() returns int
language plpgsql stable set search_path = public as $$
declare c int;
begin
  begin select v::int into c from pz_cfg where k = 'dane_min_pct'; exception when others then c := null; end;
  return least(greatest(coalesce(c, 60), 0), 100);
end $$;

-- the award: gives dane for every right, not-yet-paid question, but only when at least dane_min_pct% of the quiz is right
create or replace function public.pz_dane_award(p_sub bigint) returns int
language plpgsql security definer set search_path = public as $$
declare
  s record; z record; qs jsonb; n int; i int; qq jsonb; typ text; ok boolean; k text; pts int; lv int;
  d record; dday date; cap int; v_today int; v_rem int; amt int := 0; nnew int := 0; nold int := 0; ncap int := 0; v_first boolean;
  nok int := 0; okv boolean[] := '{}'; v_low boolean := false;
begin
  select id, quiz_id, user_id, answers, marks into s from submissions where id = p_sub;
  if s.id is null or s.user_id is null then return 0; end if;
  select id, title, questions, level, dane_keys into z from quizzes where id = s.quiz_id;
  if z.id is null or z.level is null or z.dane_keys is null or cardinality(z.dane_keys) = 0 then return 0; end if;
  qs := z.questions;
  if jsonb_typeof(qs) <> 'array' then return 0; end if;
  n := jsonb_array_length(qs);
  lv := case z.level when 'easy' then 1 when 'medium' then 2 when 'hard' then 3 else 0 end;
  if lv = 0 or n = 0 then return 0; end if;
  -- which answers are right (essays count only after they are marked right)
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
    ok := coalesce(ok, false);
    okv := okv || ok;
    if ok then nok := nok + 1; end if;
  end loop;
  v_low := nok * 100 < pz_dane_minpct() * n;
  dday := pz_dane_day();
  cap := pz_dane_cap();
  insert into pz_dane(user_id) values (s.user_id) on conflict (user_id) do nothing;
  select * into d from pz_dane where user_id = s.user_id for update;
  v_today := case when d.day is not distinct from dday then d.today else 0 end;
  v_rem := greatest(cap - v_today, 0);
  if not v_low then
    for i in 0..n-1 loop
      if not okv[i + 1] then continue; end if;
      qq := qs->i;
      typ := coalesce(qq->>'type', 'mcq');
      k := pz_dane_qkey(qq);
      if not (k = any(z.dane_keys)) then continue; end if;          -- a question added or changed by hand
      if exists (select 1 from pz_dane_q where user_id = s.user_id and quiz_id = s.quiz_id and qkey = k) then nold := nold + 1; continue; end if;
      pts := case typ
               when 'tf'    then (array[1, 1, 2])[lv]
               when 'essay' then (array[2, 3, 5])[lv]
               else              (array[1, 2, 3])[lv]
             end;
      if pts > v_rem then ncap := ncap + 1; continue; end if;         -- over today's cap: not paid, stays earnable later
      insert into pz_dane_q(user_id, quiz_id, qkey, sub_id, pts) values (s.user_id, s.quiz_id, k, s.id, pts) on conflict do nothing;
      if found then amt := amt + pts; v_rem := v_rem - pts; nnew := nnew + 1; else nold := nold + 1; end if;
    end loop;
  end if;
  update pz_dane set bal = bal + amt, day = dday, today = v_today + amt, updated_at = now() where user_id = s.user_id;
  v_first := not exists (select 1 from pz_dane_log where sub_id = s.id);
  if v_first or amt > 0 or ncap > 0 then
    insert into pz_dane_log(user_id, quiz_id, sub_id, title, level, amount, n_new, n_old, n_cap, low)
    values (s.user_id, s.quiz_id, s.id, left(z.title, 200), z.level, amt, nnew, nold, ncap, v_low);
  elsif not v_low then
    update pz_dane_log set low = false where id = (select max(id) from pz_dane_log where sub_id = s.id) and low;
  end if;
  return amt;
end $$;

-- what the latest submission of this user on this quiz earned (for the card on the result page)
create or replace function public.dane_last(p_token text, p_quiz text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid; z record; s record; dday date; d record; amt int; nnew int; nold int; ncap int; pend boolean := false; ess boolean; v_low boolean;
begin
  uid := session_uid(p_token);
  if uid is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  select id, questions, level, dane_keys into z from quizzes where id = p_quiz;
  if z.id is null or z.level is null or z.dane_keys is null or cardinality(z.dane_keys) = 0 then return jsonb_build_object('ok', true, 'eligible', false); end if;
  select id, graded_at into s from submissions where quiz_id = p_quiz and user_id = uid order by id desc limit 1;
  if s.id is null then return jsonb_build_object('ok', true, 'eligible', false); end if;
  select coalesce(sum(amount), 0), coalesce(sum(n_new), 0) into amt, nnew from pz_dane_log where sub_id = s.id;
  select n_old into nold from pz_dane_log where sub_id = s.id order by id limit 1;
  select n_cap, low into ncap, v_low from pz_dane_log where sub_id = s.id order by id desc limit 1;
  ess := jsonb_typeof(z.questions) = 'array' and exists (select 1 from jsonb_array_elements(z.questions) x where x->>'type' = 'essay');
  pend := ess and s.graded_at is null;
  dday := pz_dane_day();
  select * into d from pz_dane where user_id = uid;
  return jsonb_build_object('ok', true, 'eligible', true, 'level', z.level,
    'earned', amt, 'n_new', nnew, 'n_old', coalesce(nold, 0), 'n_cap', coalesce(ncap, 0), 'essay_pending', pend,
    'low', coalesce(v_low, false), 'min_pct', pz_dane_minpct(),
    'bal', coalesce(d.bal, 0), 'today', case when d.day is not distinct from dday then coalesce(d.today, 0) else 0 end, 'cap', pz_dane_cap());
end $$;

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
    'min_pct', pz_dane_minpct(),
    'reset_hour', case when h between 0 and 23 then h else 0 end,
    'hist', coalesce((select jsonb_agg(jsonb_build_object('quiz', l.quiz_id, 'title', l.title, 'level', l.level, 'amount', l.amount, 'n', l.n_new, 'at', l.created_at) order by l.id desc)
                      from (select * from pz_dane_log where user_id = uid and amount > 0 order by id desc limit 20) l), '[]'::jsonb));
end $$;

revoke all on function public.pz_dane_minpct(), public.pz_dane_award(bigint), public.dane_me(text), public.dane_last(text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.pz_dane_award(bigint), public.pz_dane_minpct() from anon;
    grant execute on function public.dane_me(text), public.dane_last(text, text) to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.pz_dane_award(bigint), public.pz_dane_minpct() from authenticated;
    grant execute on function public.dane_me(text), public.dane_last(text, text) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.dane_me(text), public.dane_last(text, text) to service_role;
  end if;
end $$;
commit;
PZRATE_SQL_END
PSQL < "$T/rate.sql" >/dev/null || { echo "ERR: the database update failed, nothing was changed (if it says lock timeout, the site was busy: just run it again)"; exit 1; }
echo "OK (minimum: $(echo "select v from pz_cfg where k='dane_min_pct'" | PSQL)%)"

echo "[4/4] self test (inside a transaction that is always rolled back: nothing is saved)"
ST=$(PSQL 2>&1 <<'PZST_END'
begin;
do $$
declare u uuid; tok text := repeat('7', 64); b0 int; r jsonb; v_sub bigint;
  qz text := '[{"type":"mcq","text":"r1","options":["a","b"],"correct":1},{"type":"mcq","text":"r2","options":["a","b"],"correct":1},{"type":"tf","text":"r3","options":["درست","نادرست"],"correct":0},{"type":"tf","text":"r4","options":["درست","نادرست"],"correct":0},{"type":"essay","text":"r5","options":[]}]';
  bal_ int;
begin
  select id into u from users limit 1;
  if u is null then raise warning 'skip   no users yet'; return; end if;
  begin
    insert into user_sessions(token_hash, user_id, expires_at) values (encode(sha256(convert_to(tok, 'utf8')), 'hex'), u, now() + interval '1 hour');
    insert into pz_dane(user_id) values (u) on conflict (user_id) do nothing;
    update pz_dane set day = pz_dane_day(), today = 0 where user_id = u;   -- a fresh day for the test (rolled back)
    insert into quizzes(id, title, questions, admin_hash, level) values ('pzdrt001', 'test', qz::jsonb, 'x', 'hard');
    b0 := (select bal from pz_dane where user_id = u);
    -- 2 of 5 right = 40%: nothing
    insert into submissions(quiz_id, name, answers, score, total, user_id) values ('pzdrt001', 't', '[1,0,0,1,"x"]', 2, 5, u) returning id into v_sub;
    bal_ := (select bal from pz_dane where user_id = u) - b0;
    r := dane_last(tok, 'pzdrt001');
    if bal_ = 0 and (r->>'low') = 'true' and (r->>'min_pct') = '60' then raise warning 'ok     below 60%% (2 of 5): no dane, the card is told why';
    else raise warning 'FAIL   below 60%%: got % dane, dane_last %', bal_, r; end if;
    -- 3 of 5 right = 60%: hard mcq 3 + hard mcq 3 + hard tf 2 = 8
    insert into submissions(quiz_id, name, answers, score, total, user_id) values ('pzdrt001', 't', '[1,1,0,1,"x"]', 3, 5, u) returning id into v_sub;
    bal_ := (select bal from pz_dane where user_id = u) - b0;
    r := dane_last(tok, 'pzdrt001');
    if bal_ = 8 and (r->>'low') = 'false' and (r->>'earned') = '8' then raise warning 'ok     exactly 60%% pays, with the new rates (hard: multiple choice 3 + 3, true/false 2)';
    else raise warning 'FAIL   at 60%%: expected 8, got % (%)', bal_, r; end if;
    -- essay marked right later: hard essay 5
    update submissions set marks = '[null,null,null,null,true]', graded_at = now() where id = v_sub;
    bal_ := (select bal from pz_dane where user_id = u) - b0;
    if bal_ = 13 then raise warning 'ok     a right essay adds 5 after grading (hard)';
    else raise warning 'FAIL   essay: expected 13, got %', bal_; end if;
    -- medium and easy rates
    insert into quizzes(id, title, questions, admin_hash, level) values ('pzdrt002', 'test', replace(qz, '"r', '"m')::jsonb, 'x', 'medium');
    insert into submissions(quiz_id, name, answers, score, total, user_id) values ('pzdrt002', 't', '[1,1,0,0,"x"]', 4, 5, u) returning id into v_sub;
    update submissions set marks = '[null,null,null,null,true]', graded_at = now() where id = v_sub;
    bal_ := (select bal from pz_dane where user_id = u) - b0;
    if bal_ = 13 + 2 + 2 + 1 + 1 + 3 then raise warning 'ok     medium: multiple choice 2, true/false 1, essay 3';
    else raise warning 'FAIL   medium: expected 22, got %', bal_; end if;
    insert into quizzes(id, title, questions, admin_hash, level) values ('pzdrt003', 'test', replace(qz, '"r', '"e')::jsonb, 'x', 'easy');
    insert into submissions(quiz_id, name, answers, score, total, user_id) values ('pzdrt003', 't', '[1,1,0,0,"x"]', 4, 5, u) returning id into v_sub;
    update submissions set marks = '[null,null,null,null,true]', graded_at = now() where id = v_sub;
    bal_ := (select bal from pz_dane where user_id = u) - b0;
    if bal_ = 22 + 1 + 1 + 1 + 1 + 2 then raise warning 'ok     easy: multiple choice 1, true/false 1, essay 2';
    else raise warning 'FAIL   easy: expected 28, got %', bal_; end if;
    -- a quiz that only becomes 60% after its essay is marked right
    insert into quizzes(id, title, questions, admin_hash, level) values ('pzdrt004', 'test', replace(qz, '"r', '"w')::jsonb, 'x', 'hard');
    insert into submissions(quiz_id, name, answers, score, total, user_id) values ('pzdrt004', 't', '[1,1,1,1,"x"]', 2, 5, u) returning id into v_sub;
    r := dane_last(tok, 'pzdrt004');
    bal_ := (select bal from pz_dane where user_id = u) - b0;
    if bal_ = 28 and (r->>'essay_pending') = 'true' then raise warning 'ok     40%% before grading: nothing yet, card says essay is being graded';
    else raise warning 'FAIL   before grading: got %, %', bal_, r; end if;
    update submissions set marks = '[null,null,null,null,true]', graded_at = now() where id = v_sub;
    r := dane_last(tok, 'pzdrt004');
    bal_ := (select bal from pz_dane where user_id = u) - b0;
    if bal_ = 28 + 3 + 3 + 5 and (r->>'low') = 'false' then raise warning 'ok     after the essay is marked right (60%%): pays 11';
    else raise warning 'FAIL   after grading: expected 39, got % (%)', bal_, r; end if;
    r := dane_me(tok);
    if (r->>'ok') = 'true' and (r->>'min_pct') = '60' then raise warning 'ok     the dane page gets the 60%% rule';
    else raise warning 'FAIL   dane_me returned %', r; end if;
  exception when others then raise warning 'skip   self test could not run here: %', sqlerrm;
  end;
end $$;
rollback;
PZST_END
)
printf '%s\n' "$ST" | sed -n 's/^WARNING: *//p' | sed 's/^/  /'
printf '%s\n' "$ST" | grep -q "FAIL\|skip   self test" && FAIL=1

echo "Result"
if [ "$FAIL" = "0" ]; then
  echo "DONE. Now run pz-front and press Ctrl+Shift+R in the browser."
else
  echo "PROBLEM: something above failed. Send me this output. Undo:  bash $BK/undo.sh"
fi
echo "Undo (old rates, no 60% rule):  bash $BK/undo.sh"
