-- Vi phạm và tiền phạt lưu trên Supabase (docs/quy-tac.md mục 8).
-- Thủ thư ghi nhận vi phạm, xác nhận nộp phạt; bạn đọc xem vi phạm của mình và báo đã chuyển khoản.
-- Chạy SAU 202612140001_library_cards.sql. Chạy lại nhiều lần vẫn an toàn.

-- ---------------------------------------------------------------------------
-- 1. Tham số
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('fine_per_day', 1000, 'Tiền phạt trả trễ mỗi cuốn mỗi ngày (đồng)'),
  ('late_as_lost_days', 30, 'Trễ quá số ngày này thì xử lý như mất sách'),
  ('max_strikes', 3, 'Số lỗi tối đa trước khi khóa quyền mượn'),
  ('strike_valid_months', 12, 'Thời gian hiệu lực của mỗi lỗi (tháng)'),
  ('fine_pay_days', 3, 'Số ngày phải nộp phạt kể từ ngày thông báo')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Bảng
-- ---------------------------------------------------------------------------
create sequence if not exists public.violation_no_seq;

create table if not exists public.violations (
  id text primary key default ('VP' || lpad(nextval('public.violation_no_seq')::text, 4, '0')),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in ('Trả trễ', 'Hỏng nhẹ', 'Hỏng nặng', 'Mất sách')),
  book_title text not null,
  book_price integer not null default 0 check (book_price >= 0),
  days_late integer not null default 0 check (days_late >= 0),
  damage_pct integer not null default 0 check (damage_pct between 0 and 100),
  strike boolean not null default false,
  strike_cleared_at timestamptz,
  fine_amount integer not null default 0 check (fine_amount >= 0),
  fine_status text not null default 'Chưa nộp' check (fine_status in ('Chưa nộp', 'Đã nộp')),
  pay_due_at timestamptz,
  reported_at timestamptz,
  paid_at timestamptz,
  paid_method text check (paid_method in ('Tiền mặt', 'Chuyển khoản QR')),
  confirmed_by uuid references public.profiles (id) on delete set null,
  note text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists violations_user_created on public.violations (user_id, created_at desc);

alter table public.violations enable row level security;
revoke all on public.violations from anon, authenticated;
grant select on public.violations to authenticated;
drop policy if exists "violations_read_own_or_staff" on public.violations;
create policy "violations_read_own_or_staff" on public.violations for select to authenticated
  using (user_id = auth.uid() or public.current_user_is_staff());

-- ---------------------------------------------------------------------------
-- 3. Hàm nội bộ
-- ---------------------------------------------------------------------------
-- Số lỗi còn hiệu lực: lỗi trả trễ, chưa được thủ thư xử lý, chưa quá 12 tháng
create or replace function private.strike_count(p_user uuid)
returns integer language sql stable security definer
set search_path = pg_catalog, public
as $$
  select count(*)::integer from public.violations
  where user_id = p_user and strike and strike_cleared_at is null
    and created_at > now() - make_interval(months => private.setting('strike_valid_months')::integer)
$$;

create or replace function private.violation_json(p_id text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', v.id,
    'userId', v.user_id,
    'reader', jsonb_build_object('name', p.full_name, 'email', p.email, 'studentCode', coalesce(p.student_code, '')),
    'type', v.type,
    'bookTitle', v.book_title,
    'bookPrice', v.book_price,
    'daysLate', v.days_late,
    'damagePct', v.damage_pct,
    'strike', v.strike,
    'counted', v.strike and v.strike_cleared_at is null
      and v.created_at > now() - make_interval(months => private.setting('strike_valid_months')::integer),
    'strikeExpiresAt', case when v.strike
      then v.created_at + make_interval(months => private.setting('strike_valid_months')::integer) end,
    'strikeClearedAt', v.strike_cleared_at,
    'fineAmount', v.fine_amount,
    'fineStatus', v.fine_status,
    'payDueAt', v.pay_due_at,
    'payOverdue', v.fine_status = 'Chưa nộp' and v.fine_amount > 0 and v.pay_due_at < now(),
    'reportedAt', v.reported_at,
    'paidAt', v.paid_at,
    'paidMethod', v.paid_method,
    'note', v.note,
    'createdAt', v.created_at,
    'transferCode', v.id || ' ' || upper(split_part(coalesce(p.email, ''), '@', 1))
  )
  from public.violations v
  join public.profiles p on p.id = v.user_id
  where v.id = p_id
$$;

-- Thẻ đang dùng của bạn đọc (Hoạt động hoặc Đã khóa)
create or replace function private.live_card(p_user uuid)
returns public.library_cards language sql stable security definer
set search_path = pg_catalog, public
as $$
  select * from public.library_cards
  where user_id = p_user and replaced_by is null and status in ('Hoạt động', 'Đã khóa')
  order by requested_at desc limit 1
$$;

-- Khóa quyền mượn (giữ nguyên thẻ, chỉ đổi trạng thái) khi đủ lỗi hoặc quá hạn nộp phạt
create or replace function private.lock_card_for(p_user uuid, p_reason text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c public.library_cards;
begin
  c := private.live_card(p_user);
  if c.id is null or c.status <> 'Hoạt động' then return; end if;
  update public.library_cards
  set status = 'Đã khóa', lock_reason = p_reason, locked_at = now(), updated_at = now()
  where id = c.id;
  perform private.add_log(p_user, 'Khóa thẻ', 'Thẻ ' || c.id || '. Lý do: ' || p_reason);
  perform private.add_notice(p_user, 'Thẻ ' || c.id || ' đã bị khóa quyền mượn. Lý do: ' || p_reason ||
    '. Bạn vẫn đăng nhập và tra cứu được.');
end;
$$;

-- Khoản phạt quá hạn nộp thì khóa quyền mượn (quy-tac.md mục 8)
create or replace function private.sweep_overdue_fines()
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare r record;
begin
  for r in
    select distinct user_id from public.violations
    where fine_status = 'Chưa nộp' and fine_amount > 0 and pay_due_at < now()
  loop
    perform private.lock_card_for(r.user_id, 'Quá hạn nộp phạt');
  end loop;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. RPC cho bạn đọc
-- ---------------------------------------------------------------------------
create or replace function public.violation_my()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := auth.uid();
  c public.library_cards;
begin
  if v_user is null then raise exception 'Vui lòng đăng nhập.'; end if;
  perform private.sweep_overdue_fines();
  c := private.live_card(v_user);
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(private.violation_json(id) order by created_at desc)
                       from public.violations where user_id = v_user), '[]'::jsonb),
    'strikes', private.strike_count(v_user),
    'maxStrikes', private.setting('max_strikes'),
    'strikeValidMonths', private.setting('strike_valid_months'),
    'finePayDays', private.setting('fine_pay_days'),
    'unpaidTotal', coalesce((select sum(fine_amount) from public.violations
                             where user_id = v_user and fine_status = 'Chưa nộp'), 0),
    'card', case when c.id is null then null else jsonb_build_object(
      'id', c.id, 'status', c.status, 'lockReason', coalesce(c.lock_reason, '')) end
  );
end;
$$;

-- Bạn đọc báo đã chuyển khoản; thủ thư kiểm tra tài khoản rồi mới xác nhận "Đã nộp"
create or replace function public.violation_report_paid(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.violations;
begin
  select * into v from public.violations where id = p_id for update;
  if not found or v.user_id <> auth.uid() then raise exception 'Không tìm thấy khoản phạt %.', p_id; end if;
  if v.fine_status <> 'Chưa nộp' or v.fine_amount = 0 then raise exception 'Khoản phạt này không cần nộp thêm.'; end if;
  update public.violations set reported_at = now() where id = p_id;
  perform private.add_log(v.user_id, 'Báo đã chuyển khoản', 'Khoản phạt ' || p_id || ', ' || private.fmt_money(v.fine_amount));
  return private.violation_json(p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. RPC cho thủ thư
-- ---------------------------------------------------------------------------
create or replace function public.violation_list()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  perform private.sweep_overdue_fines();
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(private.violation_json(id) order by created_at desc)
                       from public.violations), '[]'::jsonb),
    'readers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'email', p.email,
        'studentCode', coalesce(p.student_code, ''),
        'cardId', c.id, 'cardStatus', c.status, 'lockReason', coalesce(c.lock_reason, ''),
        'strikes', private.strike_count(p.id),
        'unpaid', coalesce((select sum(fine_amount) from public.violations x
                            where x.user_id = p.id and x.fine_status = 'Chưa nộp'), 0)
      ) order by p.full_name)
      from public.profiles p
      left join lateral (select * from private.live_card(p.id)) c on true
      where p.role = 'bandoc'), '[]'::jsonb),
    'settings', jsonb_build_object(
      'finePerDay', private.setting('fine_per_day'),
      'lateAsLostDays', private.setting('late_as_lost_days'),
      'maxStrikes', private.setting('max_strikes'),
      'strikeValidMonths', private.setting('strike_valid_months'),
      'finePayDays', private.setting('fine_pay_days'))
  );
end;
$$;

-- Ghi nhận vi phạm, tự tính tiền phạt theo quy-tac.md mục 8
create or replace function public.violation_create(
  p_user uuid, p_type text, p_book_title text, p_book_price integer,
  p_days_late integer default 0, p_damage_pct integer default 0, p_note text default '')
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_title text := nullif(trim(p_book_title), '');
  v_price integer := coalesce(p_book_price, 0);
  v_days integer := coalesce(p_days_late, 0);
  v_pct integer := coalesce(p_damage_pct, 0);
  v_fine integer;
  v_strike boolean := false;
  v_note text := coalesce(trim(p_note), '');
  v_max integer := private.setting('max_strikes')::integer;
  v_strikes integer;
  v_id text;
begin
  perform private.require_staff();
  if not exists (select 1 from public.profiles where id = p_user and role = 'bandoc') then
    raise exception 'Vui lòng chọn bạn đọc.';
  end if;
  if v_title is null then raise exception 'Vui lòng nhập tên sách.'; end if;
  if v_price <= 0 then raise exception 'Vui lòng nhập giá bìa của sách.'; end if;

  if p_type = 'Trả trễ' then
    if v_days < 1 then raise exception 'Số ngày trễ phải từ 1 trở lên.'; end if;
    v_strike := true;
    if v_days > private.setting('late_as_lost_days') then
      v_fine := v_price;
      v_note := trim(v_note || ' Trễ quá ' || private.setting('late_as_lost_days') || ' ngày, xử lý như mất sách.');
    else
      v_fine := least(v_days * private.setting('fine_per_day')::integer, v_price);
    end if;
    v_pct := 0;
  elsif p_type = 'Hỏng nhẹ' then
    if v_pct not in (30, 40, 50) then raise exception 'Hỏng nhẹ phạt 30%%, 40%% hoặc 50%% giá bìa.'; end if;
    v_fine := round(v_price * v_pct / 100.0);
    v_days := 0;
  elsif p_type in ('Hỏng nặng', 'Mất sách') then
    v_pct := 100; v_fine := v_price; v_days := 0;
  else
    raise exception 'Loại vi phạm không hợp lệ.';
  end if;

  insert into public.violations (user_id, type, book_title, book_price, days_late, damage_pct, strike,
    fine_amount, fine_status, pay_due_at, note, created_by)
  values (p_user, p_type, v_title, v_price, v_days, v_pct, v_strike,
    v_fine, case when v_fine > 0 then 'Chưa nộp' else 'Đã nộp' end,
    case when v_fine > 0 then (date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh')
      + make_interval(days => private.setting('fine_pay_days')::integer) + interval '23 hours 59 minutes')
      at time zone 'Asia/Ho_Chi_Minh' end,
    v_note, auth.uid())
  returning id into v_id;

  v_strikes := private.strike_count(p_user);
  perform private.add_log(p_user, 'Ghi nhận vi phạm', v_id || ': ' || p_type || ' - ' || v_title ||
    ', phạt ' || private.fmt_money(v_fine));
  perform private.add_notice(p_user, 'Bạn bị ghi nhận vi phạm "' || p_type || '" với sách "' || v_title || '"' ||
    case when v_strike then ' (số lỗi ' || v_strikes || '/' || v_max || ')' else '' end ||
    case when v_fine > 0 then '. Tiền phạt ' || private.fmt_money(v_fine) || ', hạn nộp ' ||
      private.fmt_date((select pay_due_at from public.violations where id = v_id)) || '.' else '.' end);
  if v_strike and v_strikes >= v_max then
    perform private.lock_card_for(p_user, 'Đủ ' || v_max || ' lỗi trả sách trễ hạn');
  end if;
  return private.violation_json(v_id);
end;
$$;

-- Thủ thư xác nhận đã nhận tiền (tiền mặt tại quầy hoặc chuyển khoản QR)
create or replace function public.violation_confirm_paid(p_id text, p_method text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.violations;
  c public.library_cards;
begin
  perform private.require_staff();
  if p_method not in ('Tiền mặt', 'Chuyển khoản QR') then raise exception 'Vui lòng chọn hình thức nộp.'; end if;
  select * into v from public.violations where id = p_id for update;
  if not found then raise exception 'Không tìm thấy khoản phạt %.', p_id; end if;
  if v.fine_status = 'Đã nộp' then raise exception 'Khoản phạt này đã được xác nhận trước đó.'; end if;
  update public.violations
  set fine_status = 'Đã nộp', paid_at = now(), paid_method = p_method, confirmed_by = auth.uid()
  where id = p_id;
  perform private.add_log(v.user_id, 'Xác nhận nộp phạt', p_id || ', ' || private.fmt_money(v.fine_amount) || ' (' || p_method || ')');
  perform private.add_notice(v.user_id, 'Thư viện đã nhận ' || private.fmt_money(v.fine_amount) ||
    ' tiền phạt cho khoản ' || p_id || ' (' || p_method || ').');

  -- Khóa vì quá hạn nộp phạt thì tự mở khi đã nộp hết
  c := private.live_card(v.user_id);
  if c.id is not null and c.status = 'Đã khóa' and c.lock_reason = 'Quá hạn nộp phạt'
     and private.strike_count(v.user_id) < private.setting('max_strikes')
     and not exists (select 1 from public.violations where user_id = v.user_id and fine_status = 'Chưa nộp'
                     and fine_amount > 0 and pay_due_at < now()) then
    update public.library_cards set status = 'Hoạt động', lock_reason = null, locked_at = null, updated_at = now()
    where id = c.id;
    perform private.add_log(v.user_id, 'Mở khóa thẻ', 'Thẻ ' || c.id || ' sau khi nộp đủ phạt');
    perform private.add_notice(v.user_id, 'Thẻ ' || c.id || ' đã được mở khóa. Bạn có thể mượn sách trở lại.');
  end if;
  return private.violation_json(p_id);
end;
$$;

-- Thủ thư xử lý xong: số lỗi về 0 và mở khóa quyền mượn (quy-tac.md mục 8)
create or replace function public.violation_clear_strikes(p_user uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  c public.library_cards;
  n integer;
begin
  perform private.require_staff();
  if exists (select 1 from public.violations where user_id = p_user and fine_status = 'Chưa nộp' and fine_amount > 0) then
    raise exception 'Bạn đọc còn khoản phạt chưa nộp. Hãy xác nhận nộp phạt trước.';
  end if;
  update public.violations set strike_cleared_at = now()
  where user_id = p_user and strike and strike_cleared_at is null;
  get diagnostics n = row_count;
  c := private.live_card(p_user);
  if c.id is not null and c.status = 'Đã khóa' then
    update public.library_cards
    set status = case when c.expires_at is not null and c.expires_at < now() then 'Hết hạn' else 'Hoạt động' end,
        lock_reason = null, locked_at = null, updated_at = now()
    where id = c.id;
  end if;
  perform private.add_log(p_user, 'Xử lý vi phạm', 'Đặt lại số lỗi về 0 (' || n || ' lỗi) và mở khóa quyền mượn');
  perform private.add_notice(p_user, 'Thủ thư đã xử lý vi phạm của bạn: số lỗi về 0/' ||
    private.setting('max_strikes') || ', quyền mượn đã được mở lại.');
  return jsonb_build_object('cleared', n);
end;
$$;

revoke all on function public.violation_my() from public, anon;
revoke all on function public.violation_report_paid(text) from public, anon;
revoke all on function public.violation_list() from public, anon;
revoke all on function public.violation_create(uuid, text, text, integer, integer, integer, text) from public, anon;
revoke all on function public.violation_confirm_paid(text, text) from public, anon;
revoke all on function public.violation_clear_strikes(uuid) from public, anon;
grant execute on function public.violation_my() to authenticated;
grant execute on function public.violation_report_paid(text) to authenticated;
grant execute on function public.violation_list() to authenticated;
grant execute on function public.violation_create(uuid, text, text, integer, integer, integer, text) to authenticated;
grant execute on function public.violation_confirm_paid(text, text) to authenticated;
grant execute on function public.violation_clear_strikes(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Dữ liệu demo: Phạm Văn C (c.pv) đã đủ 3 lỗi trả trễ nên thẻ bị khóa
--    (khớp với supabase/seed/demo_accounts.sql). Chỉ thêm khi tài khoản có sẵn và chưa có vi phạm.
-- ---------------------------------------------------------------------------
do $$
declare v_user uuid;
begin
  select id into v_user from public.profiles where email = 'c.pv@student.school.edu.vn';
  if v_user is null or exists (select 1 from public.violations where user_id = v_user) then return; end if;
  insert into public.violations (user_id, type, book_title, book_price, days_late, strike, fine_amount,
    fine_status, pay_due_at, paid_at, paid_method, created_at) values
    (v_user, 'Trả trễ', 'Giáo trình Kinh tế vi mô', 85000, 4, true, 4000, 'Đã nộp',
      now() - interval '197 days', now() - interval '199 days', 'Tiền mặt', now() - interval '200 days'),
    (v_user, 'Trả trễ', 'Nhập môn công nghệ phần mềm', 120000, 6, true, 6000, 'Đã nộp',
      now() - interval '117 days', now() - interval '118 days', 'Chuyển khoản QR', now() - interval '120 days'),
    (v_user, 'Trả trễ', 'Cấu trúc dữ liệu và giải thuật', 95000, 15, true, 15000, 'Chưa nộp',
      date_trunc('day', now()) + interval '2 days 23 hours 59 minutes', null, null, now() - interval '1 day');
end;
$$;
