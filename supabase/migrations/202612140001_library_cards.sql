-- Thẻ thư viện, thông báo, nhật ký hoạt động và tham số thẻ lưu trên Supabase
-- (thay cho localStorage) để mọi trình duyệt, mọi máy dùng chung một dữ liệu.
-- Chạy SAU 202612050001_accounts_auth.sql. Chạy lại nhiều lần vẫn an toàn.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 1. Tham số
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  key text primary key,
  value numeric not null,
  description text
);

insert into public.app_settings (key, value, description) values
  ('card_fee', 20000, 'Phí làm thẻ (đồng)'),
  ('card_reissue_fee', 20000, 'Phí cấp lại thẻ (đồng)'),
  ('card_pickup_days', 7, 'Số ngày để đến quầy nhận thẻ sau khi được duyệt'),
  ('card_valid_days', 365, 'Thời hạn dùng thẻ (ngày)')
on conflict (key) do nothing;

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to authenticated;
drop policy if exists "app_settings_read" on public.app_settings;
create policy "app_settings_read" on public.app_settings for select to authenticated using (true);

-- ---------------------------------------------------------------------------
-- 2. Bảng
-- ---------------------------------------------------------------------------
create sequence if not exists public.library_card_no_seq;

create table if not exists public.library_cards (
  id text primary key default ('TH' || lpad(nextval('public.library_card_no_seq')::text, 4, '0')),
  user_id uuid references public.profiles (id) on delete set null,
  holder_name text not null,
  holder_email text,
  holder_phone text,
  student_code text,
  reader_type text,
  status text not null
    check (status in ('Chờ duyệt', 'Chờ nhận thẻ', 'Hoạt động', 'Hết hạn', 'Đã khóa')),
  requested_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz,
  expires_at timestamptz,
  fee integer not null default 0 check (fee >= 0),
  fee_paid_at timestamptz,
  at_counter boolean not null default false,
  reissue_of text references public.library_cards (id) on delete set null,
  replaced_by text,
  lock_reason text,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists library_cards_user_requested
  on public.library_cards (user_id, requested_at desc);

-- Mỗi tài khoản chỉ có một thẻ còn hiệu lực hoặc đang xử lý
create unique index if not exists library_cards_one_live_per_user
  on public.library_cards (user_id)
  where user_id is not null and replaced_by is null
    and status in ('Chờ duyệt', 'Chờ nhận thẻ', 'Hoạt động', 'Đã khóa');

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_created on public.notifications (user_id, created_at desc);

create table if not exists public.activity_logs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references public.profiles (id) on delete set null,   -- người liên quan
  actor_id uuid references public.profiles (id) on delete set null,  -- người thực hiện
  action text not null,
  detail text not null default ''
);
create index if not exists activity_logs_at on public.activity_logs (at desc);

-- ---------------------------------------------------------------------------
-- 3. Quyền đọc (ghi chỉ qua các hàm RPC bên dưới)
-- ---------------------------------------------------------------------------
create or replace function public.current_user_is_staff()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
set row_security = off
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and p.role in ('thuthu', 'admin')
      and p.status = 'Hoạt động'
  );
$$;
revoke all on function public.current_user_is_staff() from public, anon;
grant execute on function public.current_user_is_staff() to authenticated;

alter table public.library_cards enable row level security;
revoke all on public.library_cards from anon, authenticated;
grant select on public.library_cards to authenticated;
drop policy if exists "library_cards_read_own_or_staff" on public.library_cards;
create policy "library_cards_read_own_or_staff" on public.library_cards for select to authenticated
  using (user_id = (select auth.uid()) or public.current_user_is_staff());

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (is_read) on public.notifications to authenticated;
drop policy if exists "notifications_read_own" on public.notifications;
create policy "notifications_read_own" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "notifications_mark_read_own" on public.notifications;
create policy "notifications_mark_read_own" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.activity_logs enable row level security;
revoke all on public.activity_logs from anon, authenticated;
grant select on public.activity_logs to authenticated;
drop policy if exists "activity_logs_read_staff" on public.activity_logs;
create policy "activity_logs_read_staff" on public.activity_logs for select to authenticated
  using (public.current_user_is_staff());

-- ---------------------------------------------------------------------------
-- 4. Hàm nội bộ
-- ---------------------------------------------------------------------------
create or replace function private.setting(p_key text)
returns numeric language sql stable security definer
set search_path = pg_catalog, public
as $$ select value from public.app_settings where key = p_key $$;

create or replace function private.settings_json()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'cardFee', private.setting('card_fee'),
    'cardReissueFee', private.setting('card_reissue_fee'),
    'cardPickupDays', private.setting('card_pickup_days'),
    'cardValidDays', private.setting('card_valid_days')
  )
$$;

create or replace function private.fmt_money(p_amount numeric)
returns text language sql immutable
set search_path = pg_catalog
as $$ select replace(to_char(coalesce(p_amount, 0), 'FM999,999,999,990'), ',', '.') || 'đ' $$;

create or replace function private.fmt_date(p_at timestamptz)
returns text language sql stable
set search_path = pg_catalog
as $$ select to_char(p_at at time zone 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY') $$;

create or replace function private.add_log(p_user uuid, p_action text, p_detail text)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.activity_logs (user_id, actor_id, action, detail)
  values (p_user, auth.uid(), p_action, coalesce(p_detail, ''));
$$;

create or replace function private.add_notice(p_user uuid, p_message text)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.notifications (user_id, message)
  select p_user, p_message where p_user is not null;
$$;

create or replace function private.card_json(p_id text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', c.id,
    'userId', c.user_id,
    'status', c.status,
    'holder', jsonb_build_object(
      'userId', c.user_id,
      'name', coalesce(p.full_name, c.holder_name),
      'email', coalesce(p.email, c.holder_email, ''),
      'phone', coalesce(p.phone, c.holder_phone, ''),
      'readerType', coalesce(p.reader_type, c.reader_type, ''),
      'studentCode', coalesce(p.student_code, c.student_code, '')
    ),
    'requestedAt', c.requested_at,
    'approvedAt', c.approved_at,
    'issuedAt', c.issued_at,
    'expiresAt', c.expires_at,
    'fee', c.fee,
    'feePaidAt', c.fee_paid_at,
    'atCounter', c.at_counter,
    'reissueOf', c.reissue_of,
    'replacedBy', c.replaced_by,
    'lockReason', coalesce(c.lock_reason, ''),
    'lockedAt', c.locked_at
  )
  from public.library_cards c
  left join public.profiles p on p.id = c.user_id
  where c.id = p_id
$$;

-- Yêu cầu "Chờ nhận thẻ" quá hạn nhận thì tự hủy (quy-tac.md mục 9)
create or replace function private.sweep_pickups()
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_days integer := private.setting('card_pickup_days')::integer;
  r record;
  n integer := 0;
begin
  for r in
    delete from public.library_cards
    where status = 'Chờ nhận thẻ'
      and approved_at < now() - make_interval(days => v_days)
    returning id, user_id
  loop
    perform private.add_log(r.user_id, 'Hủy yêu cầu thẻ', 'Quá ' || v_days || ' ngày không nhận thẻ ' || r.id);
    perform private.add_notice(r.user_id, 'Yêu cầu thẻ ' || r.id || ' đã bị hủy vì quá ' || v_days ||
      ' ngày chưa nhận. Bạn có thể đăng ký lại.');
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function private.require_staff()
returns void language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.current_user_is_staff() then
    raise exception 'Chỉ thủ thư mới thực hiện được thao tác này.';
  end if;
end;
$$;

create or replace function private.card_for_update(p_id text)
returns public.library_cards language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.library_cards;
begin
  select * into v from public.library_cards where id = p_id for update;
  if not found then raise exception 'Không tìm thấy thẻ %.', p_id; end if;
  return v;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. RPC cho bạn đọc
-- ---------------------------------------------------------------------------
create or replace function public.card_my()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id text;
begin
  if v_uid is null then raise exception 'Vui lòng đăng nhập.'; end if;
  perform private.sweep_pickups();
  select id into v_id from public.library_cards
  where user_id = v_uid
  order by (replaced_by is null) desc, requested_at desc, id desc
  limit 1;
  return jsonb_build_object(
    'card', case when v_id is null then null else private.card_json(v_id) end,
    'settings', private.settings_json()
  );
end;
$$;

create or replace function public.card_request(
  p_name text, p_phone text, p_student_code text, p_reader_type text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_status text;
  v_id text;
begin
  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.role <> 'bandoc' then
    raise exception 'Vui lòng đăng nhập bằng tài khoản bạn đọc.';
  end if;
  if v_profile.status <> 'Hoạt động' then
    raise exception 'Tài khoản chưa ở trạng thái Hoạt động nên chưa đăng ký thẻ được.';
  end if;
  perform private.sweep_pickups();

  select status into v_status from public.library_cards
  where user_id = v_uid
  order by (replaced_by is null) desc, requested_at desc
  limit 1;
  if v_status is not null then
    raise exception '%', case
      when v_status in ('Chờ duyệt', 'Chờ nhận thẻ') then 'Yêu cầu của bạn đang được xử lý, không thể gửi thêm.'
      when v_status = 'Hoạt động' then 'Bạn đã có thẻ thư viện.'
      else 'Bạn đã có thẻ thư viện. Vui lòng liên hệ thủ thư nếu cần cấp lại.'
    end;
  end if;

  insert into public.library_cards (user_id, holder_name, holder_email, holder_phone, student_code, reader_type, status, fee)
  values (
    v_uid,
    coalesce(nullif(trim(p_name), ''), v_profile.full_name),
    v_profile.email,
    nullif(trim(p_phone), ''),
    nullif(trim(p_student_code), ''),
    nullif(trim(p_reader_type), ''),
    'Chờ duyệt',
    private.setting('card_fee')::integer
  )
  returning id into v_id;

  perform private.add_log(v_uid, 'Đăng ký thẻ thư viện', 'Gửi yêu cầu ' || v_id);
  return private.card_json(v_id);
end;
$$;

-- Ghi nhật ký cho thao tác bạn đọc tự làm (sửa hồ sơ, đổi mật khẩu)
create or replace function public.log_my_activity(p_action text, p_detail text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập.'; end if;
  if p_action not in ('Cập nhật hồ sơ', 'Đổi mật khẩu') then
    raise exception 'Hành động không hợp lệ.';
  end if;
  perform private.add_log(auth.uid(), p_action, left(coalesce(p_detail, ''), 200));
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. RPC cho thủ thư
-- ---------------------------------------------------------------------------
create or replace function public.card_list()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_swept integer;
  v_cards jsonb;
begin
  perform private.require_staff();
  v_swept := private.sweep_pickups();
  select coalesce(jsonb_agg(private.card_json(c.id) order by c.requested_at desc), '[]'::jsonb)
    into v_cards
  from public.library_cards c;
  return jsonb_build_object('cards', v_cards, 'swept', v_swept, 'settings', private.settings_json());
end;
$$;

create or replace function public.card_approve(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.library_cards;
  v_days integer := private.setting('card_pickup_days')::integer;
begin
  perform private.require_staff();
  v := private.card_for_update(p_id);
  if v.status <> 'Chờ duyệt' then raise exception 'Chỉ duyệt được yêu cầu đang ở trạng thái Chờ duyệt.'; end if;
  update public.library_cards
  set status = 'Chờ nhận thẻ', approved_at = now(), approved_by = auth.uid(), updated_at = now()
  where id = p_id;
  perform private.add_log(v.user_id, 'Duyệt yêu cầu thẻ', 'Thẻ ' || p_id);
  perform private.add_notice(v.user_id, 'Yêu cầu thẻ ' || p_id || ' đã được duyệt. Hãy đến quầy trong ' || v_days ||
    ' ngày, mang giấy tờ tùy thân và nộp phí ' || private.fmt_money(v.fee) || '.');
  return private.card_json(p_id);
end;
$$;

create or replace function public.card_reject(p_id text, p_reason text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.library_cards;
  v_reason text := nullif(trim(p_reason), '');
begin
  perform private.require_staff();
  if v_reason is null then raise exception 'Vui lòng nhập lý do từ chối.'; end if;
  v := private.card_for_update(p_id);
  if v.status not in ('Chờ duyệt', 'Chờ nhận thẻ') then raise exception 'Chỉ từ chối được yêu cầu chưa nhận thẻ.'; end if;
  delete from public.library_cards where id = p_id;
  perform private.add_log(v.user_id, 'Từ chối yêu cầu thẻ', 'Thẻ ' || p_id || '. Lý do: ' || v_reason);
  perform private.add_notice(v.user_id, 'Yêu cầu thẻ ' || p_id || ' bị từ chối. Lý do: ' || v_reason || '. Bạn có thể đăng ký lại.');
end;
$$;

create or replace function public.card_confirm_pickup(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.library_cards;
  v_expires timestamptz := now() + make_interval(days => private.setting('card_valid_days')::integer);
begin
  perform private.require_staff();
  v := private.card_for_update(p_id);
  if v.status <> 'Chờ nhận thẻ' then raise exception 'Chỉ kích hoạt được thẻ đang ở trạng thái Chờ nhận thẻ.'; end if;
  update public.library_cards
  set status = 'Hoạt động', issued_at = now(), expires_at = v_expires, fee_paid_at = now(), updated_at = now()
  where id = p_id;
  perform private.add_log(v.user_id, 'Kích hoạt thẻ', 'Thẻ ' || p_id || ', đã thu ' || private.fmt_money(v.fee));
  perform private.add_notice(v.user_id, 'Thẻ ' || p_id || ' đã được kích hoạt, hạn dùng đến ' ||
    private.fmt_date(v_expires) || '. Bạn có thể mượn sách.');
  return private.card_json(p_id);
end;
$$;

create or replace function public.card_lock(p_id text, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.library_cards;
  v_reason text := nullif(trim(p_reason), '');
begin
  perform private.require_staff();
  if v_reason is null then raise exception 'Vui lòng nhập lý do khóa.'; end if;
  v := private.card_for_update(p_id);
  if v.status <> 'Hoạt động' then raise exception 'Chỉ khóa được thẻ đang Hoạt động.'; end if;
  update public.library_cards
  set status = 'Đã khóa', lock_reason = v_reason, locked_at = now(), updated_at = now()
  where id = p_id;
  perform private.add_log(v.user_id, 'Khóa thẻ', 'Thẻ ' || p_id || '. Lý do: ' || v_reason);
  perform private.add_notice(v.user_id, 'Thẻ ' || p_id || ' đã bị khóa quyền mượn. Lý do: ' || v_reason ||
    '. Vui lòng liên hệ thủ thư.');
  return private.card_json(p_id);
end;
$$;

create or replace function public.card_unlock(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.library_cards;
  v_expired boolean;
begin
  perform private.require_staff();
  v := private.card_for_update(p_id);
  if v.status <> 'Đã khóa' then raise exception 'Thẻ này không bị khóa.'; end if;
  v_expired := v.expires_at is not null and v.expires_at < now();
  update public.library_cards
  set status = case when v_expired then 'Hết hạn' else 'Hoạt động' end,
      lock_reason = null, locked_at = null, updated_at = now()
  where id = p_id;
  perform private.add_log(v.user_id, 'Mở khóa thẻ', 'Thẻ ' || p_id);
  perform private.add_notice(v.user_id, 'Thẻ ' || p_id || ' đã được mở khóa' ||
    case when v_expired then ', nhưng đã hết hạn dùng nên cần cấp lại.' else '. Bạn có thể mượn sách trở lại.' end);
  return private.card_json(p_id);
end;
$$;

create or replace function public.card_reissue(p_id text, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.library_cards;
  v_reason text := nullif(trim(p_reason), '');
  v_fee integer := coalesce(private.setting('card_reissue_fee'), private.setting('card_fee'))::integer;
  v_expires timestamptz := now() + make_interval(days => private.setting('card_valid_days')::integer);
  v_new text;
begin
  perform private.require_staff();
  if v_reason is null then raise exception 'Vui lòng chọn hoặc nhập lý do cấp lại.'; end if;
  v := private.card_for_update(p_id);
  if v.status not in ('Hoạt động', 'Đã khóa', 'Hết hạn') or v.replaced_by is not null then
    raise exception 'Chỉ cấp lại cho thẻ đã được kích hoạt trước đó.';
  end if;

  -- Đưa thẻ cũ về Hết hạn trước để không vướng ràng buộc "một thẻ còn hiệu lực"
  update public.library_cards set status = 'Hết hạn', updated_at = now() where id = p_id;
  insert into public.library_cards (
    user_id, holder_name, holder_email, holder_phone, student_code, reader_type, status,
    requested_at, approved_at, approved_by, issued_at, expires_at, fee, fee_paid_at, at_counter, reissue_of
  ) values (
    v.user_id, v.holder_name, v.holder_email, v.holder_phone, v.student_code, v.reader_type, 'Hoạt động',
    now(), now(), auth.uid(), now(), v_expires, v_fee, now(), true, p_id
  ) returning id into v_new;
  update public.library_cards set replaced_by = v_new where id = p_id;

  perform private.add_log(v.user_id, 'Cấp lại thẻ', p_id || ' -> ' || v_new || '. Lý do: ' || v_reason ||
    '. Đã thu ' || private.fmt_money(v_fee));
  perform private.add_notice(v.user_id, 'Thẻ ' || p_id || ' đã được cấp lại thành ' || v_new ||
    ' (hạn dùng đến ' || private.fmt_date(v_expires) || ').');
  return private.card_json(v_new);
end;
$$;

create or replace function public.card_register_counter(
  p_name text, p_phone text, p_email text, p_student_code text, p_reader_type text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_code text := nullif(trim(p_student_code), '');
  v_email text := nullif(lower(trim(p_email)), '');
  v_dup record;
  v_account uuid;
  v_fee integer := private.setting('card_fee')::integer;
  v_expires timestamptz := now() + make_interval(days => private.setting('card_valid_days')::integer);
  v_id text;
begin
  perform private.require_staff();
  if nullif(trim(p_name), '') is null then raise exception 'Vui lòng nhập họ và tên.'; end if;
  if v_code is null then raise exception 'Vui lòng nhập mã sinh viên hoặc giảng viên.'; end if;

  select c.id, c.status into v_dup
  from public.library_cards c
  left join public.profiles p on p.id = c.user_id
  where c.replaced_by is null
    and c.status in ('Chờ duyệt', 'Chờ nhận thẻ', 'Hoạt động', 'Đã khóa')
    and lower(coalesce(p.student_code, c.student_code, '')) = lower(v_code)
  limit 1;
  if found then
    raise exception 'Mã % đã có thẻ % (%). Hãy xử lý thẻ đó thay vì tạo mới.', v_code, v_dup.id, v_dup.status;
  end if;

  -- Nếu email trùng một tài khoản bạn đọc thì gắn thẻ vào tài khoản đó
  if v_email is not null then
    select id into v_account from public.profiles where lower(email) = v_email and role = 'bandoc';
    if v_account is not null and exists (
      select 1 from public.library_cards
      where user_id = v_account and replaced_by is null
        and status in ('Chờ duyệt', 'Chờ nhận thẻ', 'Hoạt động', 'Đã khóa')
    ) then
      raise exception 'Tài khoản email % đã có thẻ hoặc đang có yêu cầu thẻ.', v_email;
    end if;
  end if;

  insert into public.library_cards (
    user_id, holder_name, holder_email, holder_phone, student_code, reader_type, status,
    requested_at, approved_at, approved_by, issued_at, expires_at, fee, fee_paid_at, at_counter
  ) values (
    v_account, trim(p_name), v_email, nullif(trim(p_phone), ''), v_code, nullif(trim(p_reader_type), ''), 'Hoạt động',
    now(), now(), auth.uid(), now(), v_expires, v_fee, now(), true
  ) returning id into v_id;

  perform private.add_log(v_account, 'Đăng ký thẻ tại quầy', 'Thẻ ' || v_id || ' cho ' || trim(p_name) ||
    ' (' || v_code || '). Đã thu ' || private.fmt_money(v_fee));
  perform private.add_notice(v_account, 'Thẻ ' || v_id || ' đã được cấp tại quầy, hạn dùng đến ' ||
    private.fmt_date(v_expires) || '.');
  return private.card_json(v_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Quyền gọi RPC
-- ---------------------------------------------------------------------------
revoke all on function public.card_my() from public, anon;
revoke all on function public.card_request(text, text, text, text) from public, anon;
revoke all on function public.log_my_activity(text, text) from public, anon;
revoke all on function public.card_list() from public, anon;
revoke all on function public.card_approve(text) from public, anon;
revoke all on function public.card_reject(text, text) from public, anon;
revoke all on function public.card_confirm_pickup(text) from public, anon;
revoke all on function public.card_lock(text, text) from public, anon;
revoke all on function public.card_unlock(text) from public, anon;
revoke all on function public.card_reissue(text, text) from public, anon;
revoke all on function public.card_register_counter(text, text, text, text, text) from public, anon;

grant execute on function public.card_my() to authenticated;
grant execute on function public.card_request(text, text, text, text) to authenticated;
grant execute on function public.log_my_activity(text, text) to authenticated;
grant execute on function public.card_list() to authenticated;
grant execute on function public.card_approve(text) to authenticated;
grant execute on function public.card_reject(text, text) to authenticated;
grant execute on function public.card_confirm_pickup(text) to authenticated;
grant execute on function public.card_lock(text, text) to authenticated;
grant execute on function public.card_unlock(text) to authenticated;
grant execute on function public.card_reissue(text, text) to authenticated;
grant execute on function public.card_register_counter(text, text, text, text, text) to authenticated;
