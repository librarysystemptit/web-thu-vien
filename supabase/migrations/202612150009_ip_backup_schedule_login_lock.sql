-- Bổ sung phần quản trị:
--   1. Nhật ký ghi IP và thiết bị (lấy từ header của request gửi tới Supabase).
--   2. Sao lưu tự động theo lịch bằng pg_cron (gói Free của Supabase không có sao lưu tự động),
--      lưu bản sao lưu trong database, phục hồi từ danh sách; chạy định kỳ việc hủy giữ sách quá hạn, nhắc hạn trả.
--   3. Khóa tạm khi đăng nhập sai nhiều lần.
-- Chạy SAU 202612150008_admin_permissions_reservations.sql. Chạy lại nhiều lần vẫn an toàn.

-- pg_cron có sẵn trên mọi gói Supabase; nếu không bật được thì phần còn lại vẫn chạy, chỉ thiếu lịch tự động
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
exception when others then
  raise notice 'Không bật được pg_cron (%). Hãy bật trong Database > Extensions rồi chạy lại file này.', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- 1. IP và thiết bị trong nhật ký
-- ---------------------------------------------------------------------------
alter table public.activity_logs add column if not exists ip text;
alter table public.activity_logs add column if not exists device text;
alter table public.activity_logs add column if not exists ok boolean not null default true;

create or replace function private.request_ip()
returns text language sql stable
set search_path = pg_catalog
as $$
  select nullif(trim(coalesce(
    h ->> 'cf-connecting-ip',
    h ->> 'x-real-ip',
    split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1))), '')
  from (select nullif(current_setting('request.headers', true), '')::json as h) t
$$;

-- Rút gọn user-agent thành "Trình duyệt / Hệ điều hành"
create or replace function private.request_device()
returns text language sql stable
set search_path = pg_catalog
as $$
  select case when ua is null or ua = '' then null else
    (case
      when ua ~* 'edg/' then 'Edge'
      when ua ~* 'opr/|opera' then 'Opera'
      when ua ~* 'coc_coc|coccoc' then 'Cốc Cốc'
      when ua ~* 'chrome/|crios/' then 'Chrome'
      when ua ~* 'firefox/|fxios/' then 'Firefox'
      when ua ~* 'safari/' then 'Safari'
      else 'Trình duyệt khác' end)
    || ' / ' ||
    (case
      when ua ~* 'iphone|ipad' then 'iOS'
      when ua ~* 'android' then 'Android'
      when ua ~* 'windows' then 'Windows'
      when ua ~* 'mac os x|macintosh' then 'macOS'
      when ua ~* 'linux' then 'Linux'
      else 'Khác' end)
  end
  from (select nullif(current_setting('request.headers', true), '')::json ->> 'user-agent' as ua) t
$$;

create or replace function private.add_log(p_user uuid, p_action text, p_detail text)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.activity_logs (user_id, actor_id, action, detail, ip, device)
  values (p_user, auth.uid(), p_action, coalesce(p_detail, ''), private.request_ip(), private.request_device());
$$;

create or replace function public.activity_log_list(p_limit integer default 300)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  return coalesce((
    select jsonb_agg(row_data order by (row_data ->> 'at') desc)
    from (
      select jsonb_build_object('id', l.id, 'at', l.at, 'action', l.action, 'detail', l.detail,
        'ip', coalesce(l.ip, ''), 'device', coalesce(l.device, ''), 'ok', l.ok,
        'actorName', coalesce(a.full_name, ''), 'actorEmail', coalesce(a.email, ''), 'actorRole', coalesce(a.role, ''),
        'userName', coalesce(u.full_name, ''), 'userEmail', coalesce(u.email, '')) as row_data
      from public.activity_logs l
      left join public.profiles a on a.id = l.actor_id
      left join public.profiles u on u.id = l.user_id
      order by l.at desc
      limit greatest(1, least(coalesce(p_limit, 300), 2000))
    ) t
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Khóa tạm khi đăng nhập sai nhiều lần
--    Supabase Auth tự kiểm tra mật khẩu, nên website báo lại mỗi lần sai cho database đếm.
-- ---------------------------------------------------------------------------
insert into private.setting_meta (key, grp, label, unit, min_value, max_value, default_value, sort) values
  ('login_max_fail',     'D. Tài khoản và thẻ', 'Số lần đăng nhập sai tối đa', 'lần', 3, 10, 5, 5),
  ('login_lock_minutes', 'D. Tài khoản và thẻ', 'Thời gian khóa tạm sau khi sai quá số lần', 'phút', 1, 1440, 15, 6)
on conflict (key) do update set grp = excluded.grp, label = excluded.label, unit = excluded.unit,
  min_value = excluded.min_value, max_value = excluded.max_value, default_value = excluded.default_value, sort = excluded.sort;
insert into public.app_settings (key, value, description)
select key, default_value, label from private.setting_meta where key in ('login_max_fail', 'login_lock_minutes')
on conflict (key) do nothing;

create table if not exists private.login_attempts (
  email text primary key,
  failed integer not null default 0,
  last_failed_at timestamptz,
  locked_until timestamptz
);

create or replace function private.login_state(p_email text)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare a private.login_attempts;
begin
  select * into a from private.login_attempts where email = lower(trim(coalesce(p_email, '')));
  if a.locked_until is not null and a.locked_until > now() then
    return jsonb_build_object('locked', true, 'until', a.locked_until,
      'minutes', ceil(extract(epoch from (a.locked_until - now())) / 60.0));
  end if;
  return jsonb_build_object('locked', false, 'failed', coalesce(a.failed, 0),
    'remaining', private.setting('login_max_fail') - coalesce(a.failed, 0));
end;
$$;

-- Gọi trước khi đăng nhập
create or replace function public.login_check(p_email text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$ select private.login_state(p_email) - 'failed' - 'remaining' $$;

-- Gọi sau khi Supabase Auth báo sai mật khẩu
create or replace function public.login_failed(p_email text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  a private.login_attempts;
  v_user uuid;
  v_max integer := private.setting('login_max_fail')::integer;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return private.login_state(v_email); end if;
  select * into a from private.login_attempts where email = v_email for update;
  if found and a.locked_until is not null and a.locked_until > now() then return private.login_state(v_email); end if;
  insert into private.login_attempts (email, failed, last_failed_at, locked_until) values (v_email, 1, now(), null)
  on conflict (email) do update set
    -- lần sai cũ hơn 1 giờ không còn tính
    failed = case when private.login_attempts.last_failed_at < now() - interval '1 hour' or private.login_attempts.locked_until is not null
                  then 1 else private.login_attempts.failed + 1 end,
    last_failed_at = now(), locked_until = null
  returning * into a;
  select id into v_user from public.profiles where lower(email) = v_email;
  if v_user is not null then
    insert into public.activity_logs (user_id, actor_id, action, detail, ip, device, ok)
    values (v_user, null, 'Đăng nhập sai', 'Lần ' || a.failed || '/' || v_max, private.request_ip(), private.request_device(), false);
  end if;
  if a.failed >= v_max then
    update private.login_attempts set locked_until = now() + make_interval(mins => private.setting('login_lock_minutes')::integer)
    where email = v_email;
    if v_user is not null then
      insert into public.activity_logs (user_id, actor_id, action, detail, ip, device, ok)
      values (v_user, null, 'Khóa tạm đăng nhập', 'Sai mật khẩu ' || v_max || ' lần, khóa ' || private.setting('login_lock_minutes') || ' phút',
              private.request_ip(), private.request_device(), false);
    end if;
  end if;
  return private.login_state(v_email);
end;
$$;

-- Gọi sau khi đăng nhập đúng: đang bị khóa tạm thì website đăng xuất ngay; không thì xóa bộ đếm
create or replace function public.login_succeeded()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_email text; v jsonb;
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập.'; end if;
  select lower(email) into v_email from public.profiles where id = auth.uid();
  v := private.login_state(v_email);
  if (v ->> 'locked')::boolean then return v; end if;
  delete from private.login_attempts where email = v_email;
  return jsonb_build_object('locked', false);
end;
$$;

create or replace function public.admin_login_unlock(p_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.profiles;
begin
  perform private.require_admin();
  select * into v from public.profiles where id = p_id;
  if not found then raise exception 'Không tìm thấy tài khoản.'; end if;
  delete from private.login_attempts where email = lower(v.email);
  perform private.add_log(p_id, 'Mở khóa đăng nhập', v.full_name || ' (' || v.email || ')');
  return private.user_json(p_id);
end;
$$;

-- Danh sách tài khoản: thêm trạng thái khóa tạm đăng nhập
create or replace function private.user_json(p_id uuid)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.full_name, 'email', p.email, 'phone', coalesce(p.phone, ''), 'role', p.role, 'status', p.status,
    'studentCode', coalesce(p.student_code, ''), 'readerType', coalesce(p.reader_type, ''),
    'createdAt', p.created_at, 'mustChangePassword', p.must_change_password, 'deletedAt', p.deleted_at,
    'card', (select jsonb_build_object('id', c.id, 'status', c.status) from public.library_cards c
             where c.user_id = p.id and c.replaced_by is null order by c.requested_at desc limit 1),
    'activeLoans', (select count(*) from public.loans l where l.user_id = p.id and l.status = 'Đang mượn'),
    'lastLogin', (select max(a.at) from public.activity_logs a where a.actor_id = p.id and a.action = 'Đăng nhập'),
    'hasCustomPerms', exists (select 1 from public.user_permissions u where u.user_id = p.id),
    'loginLockedUntil', (select x.locked_until from private.login_attempts x where x.email = lower(p.email) and x.locked_until > now())
  )
  from public.profiles p where p.id = p_id
$$;

-- ---------------------------------------------------------------------------
-- 3. Sao lưu lưu trong database, sao lưu tự động theo lịch
-- ---------------------------------------------------------------------------
create table if not exists private.backups (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('Tự động', 'Thủ công')),
  created_by uuid references public.profiles (id) on delete set null,
  size_bytes integer not null,
  data jsonb not null
);

insert into public.app_settings (key, value, description) values
  ('backup_enabled', 1, 'Bật sao lưu tự động (1 = bật, 0 = tắt)'),
  ('backup_every_days', 1, 'Tần suất sao lưu tự động (1 = hằng ngày, 7 = hằng tuần)'),
  ('backup_hour', 2, 'Giờ chạy sao lưu tự động (giờ Việt Nam, 0–23)'),
  ('backup_keep', 7, 'Số bản sao lưu tự động được giữ lại')
on conflict (key) do nothing;

-- Dữ liệu sao lưu (dùng chung cho sao lưu tay, tự động và tải file)
create or replace function private.backup_data()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'system', 'web-thu-vien', 'exportedAt', now(),
    'titles', coalesce((select jsonb_agg(to_jsonb(t)) from public.titles t), '[]'),
    'copies', coalesce((select jsonb_agg(to_jsonb(c)) from public.copies c), '[]'),
    'loans', coalesce((select jsonb_agg(to_jsonb(l)) from public.loans l), '[]'),
    'renewals', coalesce((select jsonb_agg(to_jsonb(r)) from public.renewals r), '[]'),
    'reservations', coalesce((select jsonb_agg(to_jsonb(r)) from public.reservations r), '[]'),
    'announcements', coalesce((select jsonb_agg(to_jsonb(a)) from public.announcements a), '[]'),
    'libraryCards', coalesce((select jsonb_agg(to_jsonb(c)) from public.library_cards c), '[]'),
    'violations', coalesce((select jsonb_agg(to_jsonb(v)) from public.violations v), '[]'),
    'settings', coalesce((select jsonb_object_agg(key, value) from public.app_settings), '{}'),
    'counts', jsonb_build_object(
      'titles', (select count(*) from public.titles), 'copies', (select count(*) from public.copies),
      'loans', (select count(*) from public.loans), 'announcements', (select count(*) from public.announcements),
      'cards', (select count(*) from public.library_cards), 'violations', (select count(*) from public.violations),
      'reservations', (select count(*) from public.reservations))
  )
$$;

create or replace function private.backup_save(p_kind text)
returns bigint language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v jsonb := private.backup_data(); v_id bigint;
begin
  insert into private.backups (kind, created_by, size_bytes, data)
  values (p_kind, auth.uid(), octet_length(v::text), v) returning id into v_id;
  -- Giữ số bản tự động theo tham số, giữ 10 bản thủ công gần nhất
  delete from private.backups where kind = 'Tự động' and id not in
    (select id from private.backups where kind = 'Tự động' order by created_at desc limit private.setting('backup_keep')::integer);
  delete from private.backups where kind = 'Thủ công' and id not in
    (select id from private.backups where kind = 'Thủ công' order by created_at desc limit 10);
  return v_id;
end;
$$;

-- Lịch chạy: chạy mỗi giờ, tự quyết định có sao lưu không (đủ ngày, đúng giờ Việt Nam)
create or replace function private.backup_tick()
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_last timestamptz; v_hour integer;
begin
  if coalesce(private.setting('backup_enabled'), 0) <> 1 then return; end if;
  v_hour := extract(hour from now() at time zone 'Asia/Ho_Chi_Minh')::integer;
  if v_hour <> private.setting('backup_hour')::integer then return; end if;
  select max(created_at) into v_last from private.backups where kind = 'Tự động';
  if v_last is not null and v_last > now() - make_interval(days => private.setting('backup_every_days')::integer) + interval '2 hours' then return; end if;
  perform private.backup_save('Tự động');
  perform private.add_log(null, 'Sao lưu tự động', 'Bản sao lưu theo lịch');
exception when others then
  insert into public.activity_logs (action, detail, ok) values ('Sao lưu tự động', 'Thất bại: ' || sqlerrm, false);
end;
$$;

-- Việc định kỳ khác: hủy giữ sách quá 48 giờ, nhắc hạn trả, hủy yêu cầu thẻ quá hạn thanh toán, nhắc nộp phạt
create or replace function private.sweep_all()
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.sweep_holds();
  perform private.sweep_pickups();
  perform private.sweep_overdue_fines();
end;
$$;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('thu-vien-sao-luu', 'thu-vien-viec-dinh-ky');
    perform cron.schedule('thu-vien-sao-luu', '5 * * * *', 'select private.backup_tick()');
    perform cron.schedule('thu-vien-viec-dinh-ky', '*/15 * * * *', 'select private.sweep_all()');
  end if;
end $$;

create or replace function public.backup_overview()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'schedule', jsonb_build_object(
      'enabled', private.setting('backup_enabled') = 1, 'everyDays', private.setting('backup_every_days'),
      'hour', private.setting('backup_hour'), 'keep', private.setting('backup_keep'),
      'cron', exists (select 1 from pg_namespace where nspname = 'cron')),
    'lastAuto', (select jsonb_build_object('at', at, 'ok', ok, 'detail', detail) from public.activity_logs
                 where action = 'Sao lưu tự động' order by at desc limit 1),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'at', b.created_at, 'kind', b.kind,
        'by', coalesce(p.full_name, ''), 'size', b.size_bytes, 'counts', b.data -> 'counts') order by b.created_at desc)
      from private.backups b left join public.profiles p on p.id = b.created_by), '[]'::jsonb)
  );
end;
$$;

create or replace function public.backup_schedule_save(p_enabled boolean, p_every_days integer, p_hour integer, p_keep integer)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  if p_every_days not in (1, 7) then raise exception 'Tần suất chỉ chọn hằng ngày hoặc hằng tuần.'; end if;
  if p_hour is null or p_hour < 0 or p_hour > 23 then raise exception 'Giờ chạy phải từ 0 đến 23.'; end if;
  if p_keep is null or p_keep < 1 or p_keep > 30 then raise exception 'Số bản giữ lại phải từ 1 đến 30.'; end if;
  update public.app_settings set value = case key when 'backup_enabled' then case when p_enabled then 1 else 0 end
    when 'backup_every_days' then p_every_days when 'backup_hour' then p_hour else p_keep end
  where key in ('backup_enabled', 'backup_every_days', 'backup_hour', 'backup_keep');
  perform private.add_log(null, 'Cấu hình sao lưu tự động', case when p_enabled
    then (case when p_every_days = 1 then 'Hằng ngày' else 'Hằng tuần' end) || ' lúc ' || p_hour || ':00, giữ ' || p_keep || ' bản'
    else 'Tắt sao lưu tự động' end);
  return public.backup_overview();
end;
$$;

-- Sao lưu ngay: lưu một bản trong database và trả dữ liệu để tải file
create or replace function public.backup_export()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_id bigint;
begin
  perform private.require_admin();
  v_id := private.backup_save('Thủ công');
  perform private.add_log(null, 'Sao lưu dữ liệu', 'Sao lưu thủ công, tải file JSON');
  return (select data from private.backups where id = v_id);
end;
$$;

create or replace function public.backup_get(p_id bigint)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v jsonb;
begin
  perform private.require_admin();
  select data into v from private.backups where id = p_id;
  if v is null then raise exception 'Không tìm thấy bản sao lưu.'; end if;
  return v;
end;
$$;

create or replace function public.backup_delete(p_id bigint)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  delete from private.backups where id = p_id;
  if not found then raise exception 'Không tìm thấy bản sao lưu.'; end if;
  perform private.add_log(null, 'Xóa bản sao lưu', 'Bản #' || p_id);
  return public.backup_overview();
end;
$$;

create or replace function public.backup_restore_saved(p_id bigint, p_password text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v jsonb;
begin
  perform private.require_admin();
  select data into v from private.backups where id = p_id;
  if v is null then raise exception 'Không tìm thấy bản sao lưu.'; end if;
  return public.backup_restore(v, p_password);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Quyền gọi RPC
-- ---------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on private.login_attempts, private.backups from public, anon, authenticated;

revoke all on function public.login_check(text) from public;
revoke all on function public.login_failed(text) from public;
grant execute on function public.login_check(text) to anon, authenticated;
grant execute on function public.login_failed(text) to anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.login_succeeded()', 'public.admin_login_unlock(uuid)', 'public.activity_log_list(integer)',
    'public.backup_overview()', 'public.backup_schedule_save(boolean, integer, integer, integer)',
    'public.backup_export()', 'public.backup_get(bigint)', 'public.backup_delete(bigint)',
    'public.backup_restore_saved(bigint, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
