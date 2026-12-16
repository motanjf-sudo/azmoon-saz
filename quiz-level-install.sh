#!/bin/bash
# Pazmoonak: stores a difficulty level (easy / medium / hard) on quizzes. Database only: nothing on the site changes, no pz-front needed.
# What it does:
#   1. adds one column quizzes.level (empty for every other quiz)
#   2. writes the level of the 253 public quizzes (from the list in this file, by id)
#   3. AI quizzes users already made: copies the level they chose from their AI job (gen_jobs / file_jobs)
#   4. AI quizzes made from now on: a small trigger copies the level when the quiz is ready (if the trigger ever fails, the quiz is still made)
# It never overwrites a level that is already set (PZ_FORCE=1 re-applies the public list only). Quizzes made by hand stay without a level.
# Undo: bash <backup folder>/undo.sh   (the folder is printed at the end)
# Run as root:  bash quiz-level-install.sh      Safe to run more than once.
set -u
DB="${PZ_DB:-pazmoonak}"
FORCE="${PZ_FORCE:-0}"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
case "$FORCE" in 0|1) ;; *) echo "ERR: PZ_FORCE must be 0 or 1"; exit 1;; esac
PSQL() { if [ -n "${PZ_PSQLCMD:-}" ]; then eval "$PZ_PSQLCMD"; else su postgres -c "PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB"; fi; }
BK="/root/quiz-level-backup-$(date +%Y%m%d-%H%M%S)"

echo "[1/5] checking"
echo "select 1" | PSQL >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
MISS=$(PSQL <<'PZCHK_END'
select string_agg(c, ', ') from unnest(array['quizzes.id','quizzes.is_public','quizzes.group_id']) c
 where not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = split_part(c, '.', 1) and column_name = split_part(c, '.', 2));
PZCHK_END
)
[ -z "$MISS" ] || { echo "ERR: the database is missing: $MISS (the public quiz list must be installed first)"; exit 1; }
HAS=$(PSQL <<'PZHAS_END'
select concat_ws(' ',
  case when to_regclass('public.gen_jobs') is not null and exists (select 1 from information_schema.columns where table_schema='public' and table_name='gen_jobs' and column_name='quiz_id')
        and exists (select 1 from information_schema.columns where table_schema='public' and table_name='gen_jobs' and column_name='params') then 'gen' end,
  case when to_regclass('public.file_job_exams') is not null and to_regclass('public.file_jobs') is not null
        and exists (select 1 from information_schema.columns where table_schema='public' and table_name='file_job_exams' and column_name='quiz_id')
        and exists (select 1 from information_schema.columns where table_schema='public' and table_name='file_jobs' and column_name='params') then 'file' end);
PZHAS_END
)
NPUB=$(echo "select count(*) from quizzes where is_public and group_id is null" | PSQL)
echo "OK ($NPUB public quizzes; AI job tables found: ${HAS:-none})"

echo "[2/5] backup + undo script"
mkdir -p "$BK" || { echo "ERR: cannot create $BK"; exit 1; }
if [ "$(echo "select count(*) from information_schema.columns where table_schema='public' and table_name='quizzes' and column_name='level'" | PSQL)" = "1" ]; then
  echo "select id || ',' || level from quizzes where level is not null order by id" | PSQL > "$BK/levels-before.csv"
fi
cat > "$BK/undo.sh" <<PZUNDO_END
#!/bin/bash
# Undo quiz-level-install: removes the two triggers, their functions and the column quizzes.level (all levels are lost).
su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB" <<'PZU_SQL'
begin;
do \$\$ begin
  if to_regclass('public.gen_jobs') is not null then drop trigger if exists pz_quiz_level_gen on public.gen_jobs; end if;
  if to_regclass('public.file_job_exams') is not null then drop trigger if exists pz_quiz_level_file on public.file_job_exams; end if;
end \$\$;
drop function if exists public.pz_quiz_level_gen();
drop function if exists public.pz_quiz_level_file();
alter table public.quizzes drop column if exists level;
commit;
PZU_SQL
echo "undo done"
PZUNDO_END
chmod +x "$BK/undo.sh"
echo "OK ($BK)"

echo "[3/5] public quizzes"
SQL=$(cat <<'PZSQL_END'
set lock_timeout = '15s';
begin;
alter table public.quizzes add column if not exists level text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pz_quizzes_level_chk') then
    alter table public.quizzes add constraint pz_quizzes_level_chk check (level is null or level in ('easy','medium','hard'));
  end if;
end $$;
create temp table pz_lv (id text primary key, level text not null check (level in ('easy','medium','hard'))) on commit drop;
copy pz_lv from stdin with (format text);
022c79df	medium
02cd6bd9	medium
03124979	medium
05b3e298	medium
05c6fe3d	hard
066f3ce7	easy
08085ac5	medium
096c87cc	medium
09af5c87	hard
0a317dca	medium
0c324225	medium
0d2d9d0f	medium
0dd95bef	hard
0ead1d83	medium
0f949229	hard
0fbfa579	hard
138cdf17	easy
13a0067c	easy
14201f73	hard
142a2334	medium
15e1cd26	medium
165be606	medium
167e7980	hard
18929da7	medium
199cbe1f	hard
1ab41351	medium
1d071c7a	medium
1d2277af	hard
1dde0e7f	medium
1e1209dd	hard
1f163645	medium
1f4b5b94	medium
1f4fa79a	medium
2011dd03	medium
21680b6f	medium
22d2b487	hard
248ca5ca	hard
280d9596	easy
28b0bb39	medium
29c38c45	medium
29e6e827	medium
2a270100	easy
2b22258d	medium
2c9e8d91	medium
2d50da4f	easy
2d98f426	hard
2eb063f2	medium
2f616a84	medium
309d6158	hard
3169206e	medium
33ab3774	medium
35684325	medium
379e526d	easy
381c8b74	hard
39ab2d11	medium
3a3b3c5d	medium
3c0a7334	medium
3c641a24	easy
3e0f3553	medium
3f7abf02	medium
3f9dbb53	easy
4178a2ec	medium
418ef2e6	medium
41b4c6ef	hard
4282ba06	medium
42c26393	easy
4305a6ad	hard
43395fe8	medium
455bbb67	hard
45e78f2a	hard
4729a00c	medium
485cbc07	medium
4876bf86	medium
49899f77	medium
499d367d	medium
4baa413b	hard
4cfaebcc	easy
4dfb4adc	medium
4f3f6ed0	medium
4f429603	medium
4fa5214e	medium
4fd3f7b7	hard
504ef304	hard
50a91796	easy
51798a08	medium
51a2c2f4	hard
51b1c743	hard
5334db2f	hard
538cd244	medium
5564624d	hard
5624dc72	hard
575ded1c	hard
5811ab4d	hard
595d394f	medium
59ee8073	medium
5a25a311	medium
5adcbd3b	medium
5b20578a	hard
5cd340a8	medium
5db49ada	hard
5e735de2	easy
5ed56a12	medium
5f62c5a8	medium
61036ad2	hard
615f2ff0	easy
633cf71d	hard
64f78273	medium
65b81f60	easy
66b454e5	easy
67eb3344	medium
6955336c	medium
69f7eb61	medium
6a332996	medium
6a7bba37	medium
6ce2f3b8	easy
6d9d79e9	hard
704d41c5	easy
70d3ecab	medium
72109931	easy
721c74a8	easy
72acbcc6	easy
75c9204e	medium
7744471d	medium
77c6852b	medium
7865f809	easy
78a940ff	hard
791990d0	easy
7a7f8a41	medium
7c49375c	hard
7cce49e8	easy
7d8f690e	medium
7e40df5e	hard
7ecc28a1	easy
7f0f71c3	easy
7f94cf77	medium
7feabcb5	medium
847b5e70	easy
851c84b0	medium
851d2f41	easy
86c8d488	medium
86cf9b02	easy
89197439	hard
894b75cb	medium
8954d242	medium
89fac47c	medium
8a21bd85	easy
8a6f94f4	medium
8f817e28	hard
9098d107	easy
90dbf368	medium
91b48f68	hard
91c9208d	hard
920445fb	easy
93793eb8	medium
9529a904	medium
969c7dcb	medium
96b1d60a	easy
96bc44c5	easy
96ddf0a5	medium
9ab2f47c	medium
9ffe7caa	medium
a1a1fed7	easy
a1ba6caf	medium
a225b7c1	medium
a39f069b	medium
a5091019	medium
a6cd477f	easy
a77f5572	easy
a9b30f97	easy
aa6910cd	medium
aaade42b	hard
ac8d8d1b	medium
ace34b56	hard
ad24053e	hard
ad88d2fd	hard
ad8b7731	easy
af21ebaa	easy
af82c8dd	hard
b232af7e	medium
b69036bb	medium
b769918a	easy
ba52bbb1	easy
bae082b2	easy
bc8107a4	easy
bcbef34d	easy
bd833fd0	easy
bf3507c5	hard
bf4a1ed4	easy
c102d9ce	hard
c2cc63ea	hard
c3031ce4	easy
c384ac3a	hard
c71806be	easy
c79379d1	easy
c86b79eb	medium
c9aadb79	medium
ca88bb08	hard
cbd49e17	hard
cc30f183	medium
cedf73d0	medium
cf231203	medium
cf68ed24	hard
cf699b36	medium
d23689b3	medium
d249189e	medium
d5674072	hard
d579252a	hard
d5cf3d8c	medium
d6aabba8	hard
d9bc43a5	easy
dae1de04	medium
db947e9c	medium
dbc6625d	medium
dc57df57	hard
ddb9738f	easy
ded658e5	hard
dff033ca	medium
e11eef75	hard
e149b289	hard
e1b5e3f0	hard
e215dbed	hard
e25d3071	medium
e25e82d9	medium
e4c8168d	easy
e69402d9	hard
e7f756eb	hard
e8323a99	hard
e8ff57aa	medium
e9171530	medium
e9587933	hard
e99c33dd	hard
ec1a6502	medium
ec7ba8fc	medium
ee55a0bd	easy
eee1c580	hard
ef5113bb	medium
efe8f1e8	medium
f0a0dd02	hard
f0b0afa0	easy
f0dd1d14	hard
f393d8c3	medium
f3ff1b4f	medium
f565cba4	medium
f5b79994	medium
f6e5d53e	easy
f75ac9da	medium
f8b5f8b0	hard
f9b4f944	easy
fa1cbb2b	easy
fc136a98	medium
fd24341e	medium
fdd2674c	medium
ff038c89	easy
\.
with u as (
    update public.quizzes q set level = v.level
      from pz_lv v
     where q.id = v.id and q.is_public and q.group_id is null
       and (q.level is null or '__FORCE__' = '1')
    returning q.id)
select 'public levels written now: ' || count(*) from u;
commit;
PZSQL_END
)
printf '%s\n' "${SQL//__FORCE__/$FORCE}" | PSQL || { echo "ERR: the update failed, nothing was changed (if it says lock timeout, the site was busy: just run it again)"; exit 1; }
echo "OK"

echo "[4/5] AI quizzes of users (old ones + a trigger for new ones)"
if [ -z "${HAS:-}" ]; then
  echo "SKIP (no AI job tables in this database)"
else
case " $HAS " in *" gen "*) PSQL <<'PZGEN_END' || { echo "ERR: AI topic quizzes step failed (public levels are already saved; run again)"; exit 1; }
set lock_timeout = '15s';
begin;
create or replace function public.pz_quiz_level_gen() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  begin
    v := new.params->>'level';
    if v is null or v not in ('easy','medium','hard') then v := 'medium'; end if;
    update quizzes set level = v where id = new.quiz_id and level is null;
  exception when others then
    raise warning 'pz_quiz_level_gen: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.pz_quiz_level_gen() from public;
drop trigger if exists pz_quiz_level_gen on public.gen_jobs;
create trigger pz_quiz_level_gen after update on public.gen_jobs
  for each row when (new.status = 'done' and new.quiz_id is not null and (old.status is distinct from new.status or old.quiz_id is distinct from new.quiz_id))
  execute function public.pz_quiz_level_gen();
with u as (
  update public.quizzes q
     set level = case when g.params->>'level' in ('easy','medium','hard') then g.params->>'level' else 'medium' end
    from public.gen_jobs g
   where g.quiz_id = q.id and g.status = 'done' and q.level is null
  returning q.id)
select 'AI topic quizzes given a level now: ' || count(*) from u;
commit;
PZGEN_END
;; esac
case " $HAS " in *" file "*) PSQL <<'PZFILE_END' || { echo "ERR: AI file quizzes step failed (other levels are already saved; run again)"; exit 1; }
set lock_timeout = '15s';
begin;
create or replace function public.pz_quiz_level_file() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  begin
    select j.params->>'level' into v from file_jobs j where j.id = new.job_id;
    if v is null or v not in ('easy','medium','hard') then v := 'medium'; end if;
    update quizzes set level = v where id = new.quiz_id and level is null;
  exception when others then
    raise warning 'pz_quiz_level_file: %', sqlerrm;
  end;
  return new;
end $$;
revoke all on function public.pz_quiz_level_file() from public;
drop trigger if exists pz_quiz_level_file on public.file_job_exams;
create trigger pz_quiz_level_file after update on public.file_job_exams
  for each row when (new.status = 'ok' and new.quiz_id is not null and (old.status is distinct from new.status or old.quiz_id is distinct from new.quiz_id))
  execute function public.pz_quiz_level_file();
with u as (
  update public.quizzes q
     set level = case when j.params->>'level' in ('easy','medium','hard') then j.params->>'level' else 'medium' end
    from public.file_job_exams e join public.file_jobs j on j.id = e.job_id
   where e.quiz_id = q.id and e.status = 'ok' and q.level is null
  returning q.id)
select 'AI file quizzes given a level now: ' || count(*) from u;
commit;
PZFILE_END
;; esac
echo "OK"
fi

echo "[5/5] check"
PSQL <<'PZVER_END'
select 'public quizzes with a level: ' || count(*) filter (where level is not null) || ' of ' || count(*)
       || '  (easy ' || count(*) filter (where level='easy') || ', medium ' || count(*) filter (where level='medium') || ', hard ' || count(*) filter (where level='hard') || ')'
  from quizzes where is_public and group_id is null;
select 'all quizzes with a level: ' || count(*) filter (where level is not null) || ' of ' || count(*) || ' (quizzes made by hand have none)' from quizzes;
PZVER_END
# self-test of the triggers inside a transaction that is always rolled back (nothing is saved)
ST=$(PSQL 2>&1 <<'PZST_END'
begin;
do $$
declare u uuid; j uuid; lv text;
begin
  select id into u from users limit 1;
  if u is null then raise warning 'skip   self-test: no users yet'; return; end if;
  if to_regclass('public.gen_jobs') is not null and exists (select 1 from pg_trigger where tgname = 'pz_quiz_level_gen' and not tgisinternal) then
    begin
      insert into quizzes(id, title, questions, admin_hash) values ('pzlvt001', 't', '[]', 'x');
      insert into gen_jobs(user_id, status, params, q_count, unit) values (u, 'running', '{"level":"hard"}', 1, 1) returning id into j;
      update gen_jobs set status = 'done', quiz_id = 'pzlvt001' where id = j;
      select level into lv from quizzes where id = 'pzlvt001';
      if lv = 'hard' then raise warning 'ok     a new AI topic quiz gets its level'; else raise warning 'FAIL   a new AI topic quiz did not get its level (got %)', coalesce(lv, 'empty'); end if;
    exception when others then raise warning 'skip   topic self-test could not run here: %', sqlerrm;
    end;
  end if;
  if to_regclass('public.file_job_exams') is not null and exists (select 1 from pg_trigger where tgname = 'pz_quiz_level_file' and not tgisinternal) then
    begin
      insert into quizzes(id, title, questions, admin_hash) values ('pzlvt002', 't', '[]', 'x');
      insert into file_jobs(user_id, status, params, n_exams) values (u, 'running', '{"level":"easy"}', 1) returning id into j;
      insert into file_job_exams(job_id, n, status, q_count, calls) values (j, 0, 'run', 1, '[]');
      update file_job_exams set status = 'ok', quiz_id = 'pzlvt002' where job_id = j and n = 0;
      select level into lv from quizzes where id = 'pzlvt002';
      if lv = 'easy' then raise warning 'ok     a new AI file quiz gets its level'; else raise warning 'FAIL   a new AI file quiz did not get its level (got %)', coalesce(lv, 'empty'); end if;
    exception when others then raise warning 'skip   file self-test could not run here: %', sqlerrm;
    end;
  end if;
end $$;
rollback;
PZST_END
)
echo "$ST" | sed -n 's/^WARNING: *//p' | sed 's/^/  /'
echo "Result"
if echo "$ST" | grep -q "FAIL"; then echo "PROBLEM: a self-test failed (see above). Levels are saved; send me this output."; else echo "DONE. Levels are stored. Nothing changed on the site (no pz-front needed)."; fi
echo "Undo:   bash $BK/undo.sh"
