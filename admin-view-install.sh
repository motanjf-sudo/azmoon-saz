#!/bin/bash
# Pazmoonak: the admin (09129331866, and anyone in the admins table) can open ANY quiz, even a private group quiz,
# to check that no bad quiz was made. Database only; the site needs no change (admin panel > «باز کردن» already links to /q/<id>).
# How: the one access gate every quiz page uses (quiz_access_ok) gets "or the user is an admin".
#      The old gate is kept as pz_quiz_access_base, so for everyone else nothing changes.
#      On a group quiz the admin is not a member of, answers are NOT saved (only viewing), so the quiz owner never sees
#      the admin in the results, and no score / dane is given for it.
# Run as root:  bash admin-view-install.sh      Safe to run more than once.  Undo: the line printed at the end.
set -u
DB="${PZ_DB:-pazmoonak}"
PHONE="09129331866"
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
PSQL() { if [ -n "${PZ_PSQLCMD:-}" ]; then eval "$PZ_PSQLCMD"; else su postgres -c "PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -At -d $DB"; fi; }
q() { echo "$1" | PSQL; }
BK="/root/admin-view-backup-$(date +%Y%m%d-%H%M%S)"
FAIL=0

echo "[1/5] checking"
q "select 1" >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
N=$(q "select count(*) from pg_proc where proname='quiz_access_ok' and pronamespace='public'::regnamespace")
[ "$N" = "1" ] || { echo "ERR: expected exactly one quiz_access_ok function, found $N. Nothing was changed; send me this output."; exit 1; }
SIG=$(q "select pg_get_function_identity_arguments(p.oid) || ' -> ' || format_type(p.prorettype, null) from pg_proc p where proname='quiz_access_ok' and pronamespace='public'::regnamespace")
case "$SIG" in
  *"text, "*"uuid -> boolean"|*"text,"*"uuid -> boolean") echo "  ok   access gate: quiz_access_ok($SIG)";;
  *) echo "ERR: the access gate looks different than expected ($SIG). Nothing was changed; send me this output."; exit 1;;
esac
[ "$(q "select count(*) from pg_proc where proname='is_admin' and pronamespace='public'::regnamespace and pg_get_function_identity_arguments(oid) like '%uuid'")" = "1" ] \
  || { echo "ERR: is_admin(uuid) not found. Nothing was changed; send me this output."; exit 1; }
[ "$(q "select count(*) from information_schema.tables where table_schema='public' and table_name in ('admins','submissions','users','quizzes')")" = "4" ] \
  || { echo "ERR: a needed table is missing (admins/submissions/users/quizzes). Nothing was changed."; exit 1; }
CT=$(q "select string_agg(column_name||':'||data_type, ',' order by column_name) from information_schema.columns where table_schema='public' and table_name='submissions' and column_name in ('quiz_id','user_id')")
case "$CT" in "quiz_id:text,user_id:uuid") echo "  ok   submissions table";; *) echo "ERR: submissions columns are not as expected ($CT). Nothing was changed."; exit 1;; esac

echo "[2/5] admin number"
WAS=$(q "select count(*) from admins where phone='$PHONE'")
if [ "$WAS" = "1" ]; then echo "  ok   $PHONE is already an admin"; ADDED=0
else q "insert into admins(phone) values ('$PHONE') on conflict do nothing" >/dev/null && echo "  ok   $PHONE added to the admins list"; ADDED=1; fi
U=$(q "select count(*) from users where phone='$PHONE'")
[ "$U" -ge 1 ] 2>/dev/null && echo "  ok   this number has an account on the site" || echo "  note this number has no account on the site yet (it will work after signing up with it)"

echo "[3/5] backup"
mkdir -p "$BK"; chmod 700 "$BK"
PATCHED=$(q "select count(*) from pg_proc where proname='quiz_access_ok' and pronamespace='public'::regnamespace and prosrc like '%pz_quiz_access_base%'")
if [ "$PATCHED" = "1" ]; then
  q "select pg_get_functiondef(oid) from pg_proc where proname='pz_quiz_access_base' and pronamespace='public'::regnamespace" \
    | sed '1s/FUNCTION public\.pz_quiz_access_base(/FUNCTION public.quiz_access_ok(/' > "$BK/quiz_access_ok.sql"
else
  q "select pg_get_functiondef(oid) from pg_proc where proname='quiz_access_ok' and pronamespace='public'::regnamespace" > "$BK/quiz_access_ok.sql"
fi
grep -q "FUNCTION public.quiz_access_ok(" "$BK/quiz_access_ok.sql" || { echo "ERR: backup of the access gate failed. Nothing was changed."; exit 1; }
echo ";" >> "$BK/quiz_access_ok.sql"
cat > "$BK/undo.sh" <<UNDO_END
#!/bin/bash
# puts the access gate back exactly as it was before admin-view-install.sh
PSQL() { su postgres -c "psql -q -v ON_ERROR_STOP=1 -At -d $DB"; }
{ echo "begin;"; echo "drop trigger if exists pz_admin_view_guard on public.submissions;"; echo "drop function if exists public.pz_admin_view_guard();";
  cat "$BK/quiz_access_ok.sql"; echo "drop function if exists public.pz_quiz_access_base(text, uuid);";
  [ "$ADDED" = "1" ] && echo "delete from public.admins where phone = '$PHONE';"; echo "commit;"; } | PSQL && echo "undone"
UNDO_END
chmod 700 "$BK/undo.sh"
echo "  ok   $BK"

echo "[4/5] applying"
PSQL >/dev/null <<'PZSQL_END' || { echo "ERR: the database update failed, nothing was changed (if it says lock timeout, the site was busy: just run it again)"; exit 1; }
begin;
set local lock_timeout = '8s';
do $pz$
declare o oid; def text; args text;
begin
  select p.oid into o from pg_proc p where p.proname = 'quiz_access_ok' and p.pronamespace = 'public'::regnamespace;
  -- keep the current gate (unless it is already our wrapper) under a new name
  if (select prosrc from pg_proc where oid = o) not like '%pz_quiz_access_base%' then
    def := pg_get_functiondef(o);
    def := regexp_replace(def, 'FUNCTION public\.quiz_access_ok\(', 'FUNCTION public.pz_quiz_access_base(');
    if position('FUNCTION public.pz_quiz_access_base(' in def) = 0 then raise exception 'could not copy the access gate'; end if;
    execute def;
  end if;
  args := pg_get_function_arguments(o);
  execute format($f$create or replace function public.quiz_access_ok(%s) returns boolean
    language sql stable security definer set search_path = public as $b$
      select coalesce(public.pz_quiz_access_base($1, $2), false) or coalesce(public.is_admin($2), false)
    $b$$f$, args);
end $pz$;
revoke all on function public.pz_quiz_access_base(text, uuid) from public, anon, authenticated;

-- an admin only VIEWS a group quiz he is not a member of: answers are not saved there
create or replace function public.pz_admin_view_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare blocked boolean := false;
begin
  begin
    blocked := new.user_id is not null and new.quiz_id is not null
               and not coalesce(public.pz_quiz_access_base(new.quiz_id, new.user_id), false)
               and coalesce(public.is_admin(new.user_id), false);
  exception when others then blocked := false;   -- never block a normal submission because of this check
  end;
  if blocked then
    raise exception 'شما به‌عنوان ادمین این آزمون گروهی را فقط برای بررسی می‌بینید؛ پاسخ‌ها ثبت نمی‌شود.';
  end if;
  return new;
end $$;
revoke all on function public.pz_admin_view_guard() from public, anon, authenticated;
drop trigger if exists pz_admin_view_guard on public.submissions;
create trigger pz_admin_view_guard before insert on public.submissions for each row execute function public.pz_admin_view_guard();
commit;
PZSQL_END
echo "  ok   access gate updated"

echo "[5/5] self test (changes nothing)"
ST=$(PSQL 2>&1 <<PZST_END
begin;
do \$t\$
declare adm uuid; gq text; usr uuid; diff int; tot int; msg text := '';
begin
  select id into adm from users where phone = '$PHONE' limit 1;
  -- 1) for normal users the gate answers exactly as before
  select count(*), count(*) filter (where public.quiz_access_ok(q.id, u.id) is distinct from coalesce(public.pz_quiz_access_base(q.id, u.id), false))
    into tot, diff
    from (select id from quizzes order by (group_id is null), random() limit 60) q
    cross join (select id from users u2 where not coalesce(public.is_admin(u2.id), false) order by random() limit 25) u;
  if diff = 0 then raise warning 'ok   normal users: same answer as before (% checks)', tot;
  else raise warning 'FAIL normal users: % of % answers changed', diff, tot; end if;
  -- 2) a group quiz the admin is not a member of
  if adm is null then raise warning 'skip admin checks (no account with this number yet)'; return; end if;
  select id into gq from quizzes where group_id is not null and not coalesce(public.pz_quiz_access_base(id, adm), false) limit 1;
  if gq is null then raise warning 'skip no private group quiz to test with (the admin is in every group, or there is none)'; return; end if;
  if public.quiz_access_ok(gq, adm) then raise warning 'ok   admin can open a private group quiz';
  else raise warning 'FAIL admin still cannot open a private group quiz'; end if;
  select id into usr from users u where not coalesce(public.is_admin(u.id), false) and not coalesce(public.pz_quiz_access_base(gq, u.id), false) limit 1;
  if usr is not null then
    if public.quiz_access_ok(gq, usr) then raise warning 'FAIL a normal non-member can open it'; else raise warning 'ok   a normal non-member still cannot open it'; end if;
  end if;
  -- 3) admin answers on that quiz are not saved
  begin
    insert into submissions(quiz_id, name, answers, score, total, user_id) values (gq, 'test', '[]'::jsonb, 0, 0, adm);
    raise warning 'FAIL admin answers on a private group quiz would be saved';
  exception when others then
    if sqlerrm like '%فقط برای بررسی%' then raise warning 'ok   admin answers there are not saved (view only)';
    else raise warning 'skip save test: %', left(sqlerrm, 120); end if;
  end;
end \$t\$;
rollback;
PZST_END
)
printf '%s\n' "$ST" | sed -n 's/.*WARNING: *//p' | sed 's/^/  /'
printf '%s\n' "$ST" | grep -q "FAIL" && FAIL=1
printf '%s\n' "$ST" | grep -q "WARNING" || { echo "  FAIL self test did not run: $(printf '%s' "$ST" | tail -2)"; FAIL=1; }

echo "Result"
if [ "$FAIL" = "0" ]; then
  echo "DONE. The admin can now open any quiz (admin panel > user > «باز کردن», or the quiz link). No pz-front needed."
else
  echo "PROBLEM: something above failed. Send me this output; you can undo with the line below."
fi
echo "Undo:   bash $BK/undo.sh"
