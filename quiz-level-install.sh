#!/bin/bash
# Pazmoonak: stores a difficulty level (easy / medium / hard) for the 253 public quizzes. Database only: nothing on the site changes.
# What it does: adds one column quizzes.level (empty for every other quiz), then writes the level of each public quiz by its id.
# It touches only public quizzes (is_public, not in a group). It never overwrites a level that is already set (use PZ_FORCE=1 to overwrite).
# Undo: bash <backup folder>/undo.sh   (drops the column; the folder is printed at the end)
# Run as root:  bash quiz-level-install.sh      Safe to run more than once.
set -u
DB="${PZ_DB:-pazmoonak}"
FORCE="${PZ_FORCE:-0}"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
PSQL() { if [ -n "${PZ_PSQLCMD:-}" ]; then eval "$PZ_PSQLCMD"; else su postgres -c "PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB"; fi; }
BK="/root/quiz-level-backup-$(date +%Y%m%d-%H%M%S)"

echo "[1/4] checking"
echo "select 1" | PSQL >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
MISS=$(PSQL <<'PZCHK_END'
select string_agg(c, ', ') from unnest(array['quizzes.id','quizzes.is_public','quizzes.group_id']) c
 where not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = split_part(c, '.', 1) and column_name = split_part(c, '.', 2));
PZCHK_END
)
[ -z "$MISS" ] || { echo "ERR: the database is missing: $MISS (the public quiz list must be installed first)"; exit 1; }
NPUB=$(echo "select count(*) from quizzes where is_public and group_id is null" | PSQL)
echo "OK ($NPUB public quizzes in the database)"

echo "[2/4] backup + undo script"
mkdir -p "$BK" || { echo "ERR: cannot create $BK"; exit 1; }
if [ "$(echo "select count(*) from information_schema.columns where table_schema='public' and table_name='quizzes' and column_name='level'" | PSQL)" = "1" ]; then
  echo "select id || ',' || level from quizzes where level is not null order by id" | PSQL > "$BK/levels-before.csv"
fi
cat > "$BK/undo.sh" <<PZUNDO_END
#!/bin/bash
# Undo quiz-level-install: removes the column quizzes.level (all levels are lost; levels-before.csv in this folder lists those that existed before).
echo "alter table public.quizzes drop column if exists level" | su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB"
PZUNDO_END
chmod +x "$BK/undo.sh"
echo "OK ($BK)"

echo "[3/4] writing levels"
SQL=$(cat <<'PZSQL_END'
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
select 'levels written now: ' || count(*) from u;
commit;
PZSQL_END
)
case "$FORCE" in 0|1) ;; *) echo "ERR: PZ_FORCE must be 0 or 1"; exit 1;; esac
printf '%s\n' "${SQL//__FORCE__/$FORCE}" | PSQL || { echo "ERR: the update failed, nothing was changed"; exit 1; }
echo "OK"

echo "[4/4] check"
PSQL <<'PZVER_END'
select 'public quizzes with a level: ' || count(*) filter (where level is not null) || ' of ' || count(*)
       || '  (easy ' || count(*) filter (where level='easy') || ', medium ' || count(*) filter (where level='medium') || ', hard ' || count(*) filter (where level='hard') || ')'
  from quizzes where is_public and group_id is null;
select 'public quizzes without a level (new ones, not in the list): ' || count(*) from quizzes where is_public and group_id is null and level is null;
PZVER_END
echo "Result"
echo "DONE. Levels are stored. Nothing changed on the site (no pz-front needed)."
echo "Undo:   bash $BK/undo.sh"
