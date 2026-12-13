#!/bin/bash
# Pazmoonak: public quizzes, part 2
#   1) search in public quizzes: pz_norm() + public_quizzes_list(limit, offset, q)   (پایه = پایهٔ = پایه‌ی، ي=ی، ك=ک، …)
#   2) adds the ready-made public quizzes from public-seed.json to the admin account (09129331866), marked «عمومی»
# Run as root:  bash public-seed-install.sh        Safe to run more than once:
#   - a quiz that already exists is not duplicated; if its questions changed and nobody has taken it yet, it is updated
#   - a quiz the admin made non-public stays non-public
#   - nothing is deleted
set -u
DB="${PZ_DB:-pazmoonak}"
REPO="${PZ_REPO:-motanjf-sudo/azmoon-saz}"
SEED="${PZ_SEED_FILE:-}"
GEN="${PZ_BANK_GEN:-/opt/pazmoonak/bank-gen.js}"
WEB="${PZ_WEB:-/var/www/pazmoonak}"
API="${PZ_API:-http://127.0.0.1:8787}"
RESTART="${PZ_RESTART:-systemctl restart pazmoonak}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
Q() { eval "$PZ_PSQLCMD"; }
[ -n "${PZ_TEST:-}" ] || [ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
T=$(mktemp -d); chmod 755 "$T"; trap 'rm -rf "$T"' EXIT

echo "[1/4] checking"
NODE=$(command -v node || true); [ -n "$NODE" ] || { echo "ERR: node is not installed"; exit 1; }
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
[ "$(echo "select count(*) from information_schema.columns where table_schema='public' and table_name='quizzes' and column_name in ('is_public','public_at','creator_id','admin_hash')" | Q)" = "4" ] \
  || { echo "ERR: quizzes table has no is_public column. Run public-quizzes-install.sh first. Nothing was changed."; exit 1; }
[ "$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='validate_questions'" | Q)" -ge 1 ] || { echo "ERR: function validate_questions is missing"; exit 1; }
[ "$(echo "select count(*) from users where phone='09129331866'" | Q)" = "1" ] || { echo "ERR: the admin account 09129331866 was not found. Sign in once with it, then run this again."; exit 1; }
echo "OK"

echo "[2/4] search in public quizzes"
cat > "$T/search.sql" <<'PZSQL_END'
-- جستجو در آزمون‌های عمومی. pz_norm شکل‌های مختلف نوشتن فارسی را یکی می‌کند:
-- ي/ی، ك/ک، ة/ۀ/ه، أ/إ/آ/ا، ؤ/و، اعراب و همزه‌ی روی حرف (پایهٔ = پایه)، کشیده، نیم‌فاصله (پایه‌ی = پایه ی)، رقم فارسی/عربی = لاتین، حروف بزرگ/کوچک لاتین.
create or replace function public.pz_norm(t text)
returns text
language sql immutable parallel safe set search_path = public as $$
  select trim(regexp_replace(
           regexp_replace(
             lower(translate(coalesce(t, ''),
               'يكةۀأإآؤ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹' || chr(8204) || chr(8205) || chr(1600) || chr(8207) || chr(8206),
               'یکههاااو' || '01234567890123456789' || ' ')),
             '[ً-ٰٟ]', '', 'g'),
           '[\s_\-–—،,.:؛;!?؟()«»"'']+', ' ', 'g'));
$$;

-- فهرست آزمون‌های عمومی + جستجو (p_q): هر کلمه‌ی جستجو باید در عنوان یا توضیح آزمون باشد.
drop function if exists public.public_quizzes_list(int, int);
create or replace function public.public_quizzes_list(p_limit int default 30, p_offset int default 0, p_q text default null)
returns jsonb
language sql security definer set search_path = public stable as $$
  with w as (
    select array_remove(regexp_split_to_array(public.pz_norm(left(coalesce(p_q, ''), 100)), ' '), '') as words
  ), m as (
    select q.id, q.title, q.questions, q.public_at, q.created_at
    from quizzes q, w
    where q.is_public and q.group_id is null
      and not exists (
        select 1 from unnest(w.words) x
        where position(x in public.pz_norm(q.title || ' ' || coalesce(to_jsonb(q)->>'description', ''))) = 0)
  )
  select jsonb_build_object(
    'ok', true,
    'total', (select count(*) from m),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'count', jsonb_array_length(t.questions)) order by t.public_at desc nulls last, t.created_at desc, t.id)
      from (select * from m
             order by public_at desc nulls last, created_at desc, id
             limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) t
    ), '[]'::jsonb));
$$;
revoke all on function public.public_quizzes_list(int, int, text) from public;
grant execute on function public.public_quizzes_list(int, int, text) to anon, authenticated;
PZSQL_END
chmod 644 "$T/search.sql"
Q < "$T/search.sql" >/dev/null || { echo "ERR: installing the search function failed (see above)"; exit 1; }
echo "notify pgrst, 'reload schema'" | Q >/dev/null 2>&1 || true
[ "$(echo "select (public_quizzes_list(1,0,'پايهٔ')->>'ok')" | Q)" = "true" ] || { echo "ERR: the search function does not answer"; exit 1; }
# the site service remembers each function's parameters; restart it so it sees the new search parameter (p_q)
$RESTART || echo "  WARN: could not restart the site service; run: systemctl restart pazmoonak"
ok=""
for i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 2
  r=$(curl -s -X POST -H 'content-type: application/json' -d '{"p_limit":1,"p_offset":0,"p_q":"test"}' "$API/rest/v1/rpc/public_quizzes_list" 2>/dev/null)
  case "$r" in *'"ok"'*) ok=1; break;; esac
done
[ -n "$ok" ] && echo "OK search answers through the site" || echo "  WARN: the site did not answer the search yet: $(echo "$r" | head -c 160)"
echo "OK"

echo "[3/4] ready-made public quizzes"
if [ -z "$SEED" ]; then
  SEED="$T/public-seed.json"
  wget -q -T 40 -t 3 -O "$SEED" "https://raw.githubusercontent.com/$REPO/main/public-seed.json" || { echo "ERR: could not download public-seed.json from GitHub (upload it first)"; exit 1; }
fi
[ -s "$SEED" ] || { echo "ERR: seed file is empty: $SEED"; exit 1; }
cat > "$T/mk.js" <<'PZJS_END'
const fs = require("fs");
const list = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
if (!Array.isArray(list) || !list.length) { console.error("seed file has no quizzes"); process.exit(1); }
const tag = "$pzq$";
const lit = (s) => { s = String(s); if (s.includes(tag)) { console.error("bad text"); process.exit(1); } return tag + s + tag; };
let sql = `create or replace function pg_temp.pz_seed_one(p_id text, p_title text, p_desc text, p_q jsonb, p_ord int)
returns text language plpgsql as $f$
declare adm uuid; sec text; ex record;
begin
  select id into adm from users where phone = '09129331866';
  if adm is null then raise exception 'admin account not found'; end if;
  perform validate_questions(p_q);
  select id, creator_id, questions, title, description into ex from quizzes where id = p_id;
  if not found then
    sec := replace(gen_random_uuid()::text, '-', '');
    insert into quizzes(id, title, description, questions, admin_hash, creator_id, is_public, public_at)
    values (p_id, p_title, p_desc, p_q, encode(sha256(convert_to(sec, 'utf8')), 'hex'), adm, true, now() - make_interval(secs => p_ord));
    insert into user_quizzes(user_id, quiz_id, secret) values (adm, p_id, sec)
    on conflict (user_id, quiz_id) do update set secret = excluded.secret;
    return 'added';
  elsif ex.creator_id is distinct from adm then
    return 'skipped';
  elsif ex.questions = p_q then
    if ex.title is distinct from p_title or ex.description is distinct from p_desc then
      update quizzes set title = p_title, description = p_desc where id = p_id;
    end if;
    return 'unchanged';
  elsif translate(ex.questions::text, E'\\u2066\\u2067\\u2068\\u2069', '') = translate(p_q::text, E'\\u2066\\u2067\\u2068\\u2069', '') then
    -- only the invisible direction marks differ (display fix for sums like "9 - 5"): the answers stay exactly the same, so results are not affected
    update quizzes set questions = p_q where id = p_id;
    return 'fixed';
  elsif exists (select 1 from submissions where quiz_id = p_id) then
    return 'kept';
  else
    update quizzes set title = p_title, description = p_desc, questions = p_q where id = p_id;
    return 'updated';
  end if;
end $f$;
create temp table pz_seed_res(r text);
`;
list.forEach((z, i) => {
  if (!/^[0-9a-f]{8}$/.test(z.id) || !z.title || !Array.isArray(z.questions)) { console.error("bad quiz in seed file: " + (z.slug || i)); process.exit(1); }
  sql += `insert into pz_seed_res select pg_temp.pz_seed_one(${lit(z.id)}, ${lit(z.title)}, ${lit(z.description || "")}, ${lit(JSON.stringify(z.questions))}::jsonb, ${i});\n`;
});
sql += `select r || ': ' || count(*) from pz_seed_res group by r order by r;\n`;
process.stdout.write("begin;\n" + sql + "commit;\n");
PZJS_END
"$NODE" "$T/mk.js" "$SEED" > "$T/seed.sql" || { echo "ERR: the seed file is not valid"; exit 1; }
chmod 644 "$T/seed.sql"
OUT=$(Q < "$T/seed.sql" 2>&1) || { echo "ERR: adding the quizzes failed; nothing was changed. Details:"; echo "$OUT" | tail -5; exit 1; }
echo "$OUT" | grep -E '^(added|updated|fixed|unchanged|kept|skipped):' | sed 's/^/  /'
echo "  (added = new, updated = questions corrected, fixed = how sums are shown, unchanged = already there, kept = has results so not changed, skipped = that id belongs to another quiz)"
echo "  public quizzes now: $(echo "select count(*) from quizzes where is_public and group_id is null" | Q)"

echo "[4/4] pages for Google (/bank)"
if [ -f "$GEN" ]; then
  PZ_WEB="$WEB" PZ_DB="$DB" PZ_PSQLCMD="$PZ_PSQLCMD" "$NODE" "$GEN" || echo "  WARN: the page generator failed (see above); cron will try again in 10 minutes"
else
  echo "  bank-install.sh is not installed yet; run it to make these quizzes visible to Google"
fi
echo
echo "Done ✅  See them at https://pazmoonak.com/public"
