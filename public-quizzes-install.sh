#!/bin/bash
# Pazmoonak: "آزمون‌های عمومی" (public quizzes). Only the admin account (09129331866) can mark a quiz public.
# Run as root:   bash public-quizzes-install.sh      Safe to run more than once.
# It ADDS two columns to "quizzes" and three functions, and (if needed) adds "public" to the nginx app-routes list.
# Nothing is deleted. If nginx does not pass its test after the change, the old nginx config is restored.
set -u
DB="${PZ_DB:-pazmoonak}"
NG="${PZ_NGINX:-/etc/nginx/sites-available/pazmoonak-front}"
HOST="${PZ_HOST:-pazmoonak.com}"
if [ -z "${PZ_PSQLCMD:-}" ]; then PZ_PSQLCMD="su postgres -c \"psql -q -v ON_ERROR_STOP=1 -At -d $DB\""; fi
[ "$(id -u)" = "0" ] || { echo "ERR: run as root"; exit 1; }
Q() { eval "$PZ_PSQLCMD"; }
echo "[1/3] checking the database"
echo "select 1" | Q >/dev/null 2>&1 || { echo "ERR: cannot reach database $DB"; exit 1; }
for f in is_admin session_uid; do
  [ "$(echo "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='$f'" | Q)" -ge 1 ] || { echo "ERR: function $f is missing"; exit 1; }
done
[ "$(echo "select count(*) from information_schema.columns where table_schema='public' and table_name='quizzes' and column_name in ('id','title','questions','group_id')" | Q)" = "4" ] || { echo "ERR: table quizzes has an unexpected shape; nothing was changed"; exit 1; }
echo "OK"

echo "[2/3] database: public quizzes"
Q <<'PZSQL_END' || { echo "ERR: database change failed (nothing was changed)"; exit 1; }
set client_min_messages = warning;
alter table public.quizzes add column if not exists is_public boolean not null default false;
alter table public.quizzes add column if not exists public_at timestamptz;
create index if not exists quizzes_public_idx on public.quizzes (public_at desc) where is_public;

-- فقط مدیر کل (is_admin) می‌تواند آزمونی را عمومی کند یا از عمومی بردارد. آزمون گروهی عمومی نمی‌شود.
create or replace function public.quiz_set_public(p_token text, p_id text, p_public boolean)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := session_uid(p_token);
  qz  quizzes%rowtype;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'no_session');
  end if;
  if not public.is_admin(uid) then
    raise exception 'forbidden';
  end if;
  select * into qz from quizzes where id = p_id;
  if qz.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_public is true and qz.group_id is not null then
    return jsonb_build_object('ok', false, 'error', 'group_quiz');
  end if;
  update quizzes
     set is_public = coalesce(p_public, false),
         public_at = case when p_public is true then coalesce(public_at, now()) else null end
   where id = p_id;
  return jsonb_build_object('ok', true, 'public', coalesce(p_public, false));
end $$;

-- فهرست آزمون‌های عمومی (برای همه، بدون ورود): فقط شناسه، عنوان و تعداد سؤال؛ هیچ پاسخ یا کلیدی برنمی‌گردد.
create or replace function public.public_quizzes_list(p_limit int default 30, p_offset int default 0)
returns jsonb
language sql security definer set search_path = public stable as $$
  select jsonb_build_object(
    'ok', true,
    'total', (select count(*) from quizzes where is_public and group_id is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'count', jsonb_array_length(t.questions)) order by t.public_at desc nulls last, t.created_at desc)
      from (select id, title, questions, public_at, created_at from quizzes
             where is_public and group_id is null
             order by public_at desc nulls last, created_at desc
             limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) t
    ), '[]'::jsonb));
$$;

-- شناسه‌ی همه‌ی آزمون‌های عمومی (برای نمایش تیک‌ها در «آزمون‌های شما»)
create or replace function public.public_quiz_ids()
returns jsonb
language sql security definer set search_path = public stable as $$
  select coalesce(jsonb_agg(id order by public_at desc nulls last), '[]'::jsonb) from quizzes where is_public and group_id is null;
$$;

revoke all on function public.quiz_set_public(text,text,boolean) from public;
revoke all on function public.public_quizzes_list(int,int) from public;
revoke all on function public.public_quiz_ids() from public;
grant execute on function public.quiz_set_public(text,text,boolean) to anon, authenticated;
grant execute on function public.public_quizzes_list(int,int) to anon, authenticated;
grant execute on function public.public_quiz_ids() to anon, authenticated;
PZSQL_END
echo "select count(*) from quizzes where is_public" | Q | sed 's/^/public quizzes now: /'
echo "notify pgrst, 'reload schema'" | Q >/dev/null 2>&1 || true
echo "OK"

echo "[3/3] nginx: let /public open the app"
if [ ! -f "$NG" ]; then echo "skipped (nginx site file not found: $NG)"
elif ! grep -qE 'location ~ \^/\((create|q)\|' "$NG"; then echo "skipped (no app-routes list in nginx; nothing to change)"
elif grep -qE 'location ~ \^/\([^)]*\|public[|)]|location ~ \^/\(public\|' "$NG"; then echo "already done"
else
  BK="/root/pazmoonak-front.public-bak-$(date +%Y%m%d-%H%M%S)"
  cp -p "$NG" "$BK"
  sed -i -E 's#(location ~ \^/\()(create\|)#\1public|\2#' "$NG"
  if nginx -t >/dev/null 2>&1; then
    systemctl reload nginx 2>/dev/null || nginx -s reload
    echo "OK (backup: $BK)"
  else
    cp -p "$BK" "$NG"; echo "ERR: nginx test failed; the old config was restored. Details:"; nginx -t 2>&1 | tail -5; exit 1
  fi
fi
if command -v curl >/dev/null 2>&1; then
  c=$(curl --noproxy '*' -sk -o /dev/null -m 10 -w "%{http_code}" --resolve "$HOST:443:127.0.0.1" "https://$HOST/public" 2>/dev/null || true)
  echo "check: https://$HOST/public -> ${c:-?}   (200 is right; 404 means nginx has no app-routes rule for /public)"
fi
echo "DONE. Now upload app.js and index.html to GitHub, wait for the green check, then run pz-front."
