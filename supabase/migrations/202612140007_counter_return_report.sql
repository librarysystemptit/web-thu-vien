-- Phần thủ thư còn thiếu: mượn tại quầy, nhận sách trả (tự tính trễ hạn và tiền phạt), báo cáo tháng,
-- sửa đầu sách (chặn trùng ISBN), nhắc hạn trả trước 3 ngày.
-- Quy tắc: docs/quy-tac.md mục 4, 5, 8, 10, 11. Chạy SAU 202612140006_library_catalog_loans.sql. Chạy lại nhiều lần vẫn an toàn.

alter table public.loans add column if not exists reminded_at timestamptz;
alter table public.loans add column if not exists return_condition text;
alter table public.loans add column if not exists received_by uuid references public.profiles (id) on delete set null;
alter table public.violations add column if not exists loan_id text references public.loans (id) on delete set null;

insert into public.app_settings (key, value, description) values
  ('remind_days_before', 3, 'Nhắc hạn trả trước số ngày này'),
  ('damage_light_min', 30, 'Phạt hỏng nhẹ thấp nhất (% giá bìa)'),
  ('damage_light_max', 50, 'Phạt hỏng nhẹ cao nhất (% giá bìa)')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Nhắc hạn trả và báo quá hạn (chạy kèm mỗi lần mở trang mượn trả, thay cho lịch chạy tự động)
-- ---------------------------------------------------------------------------
create or replace function private.sweep_due_reminders()
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare r record; n integer := 0;
begin
  for r in
    update public.loans l set reminded_at = now()
    from public.copies c, public.titles t
    where c.barcode = l.barcode and t.id = c.title_id
      and l.status = 'Đang mượn' and l.reminded_at is null and l.due_date > now()
      and l.due_date <= now() + make_interval(days => private.setting('remind_days_before')::integer)
    returning l.user_id, l.id, l.due_date, t.title
  loop
    perform private.add_notice(r.user_id, 'Nhắc hạn trả: sách "' || r.title || '" (phiếu ' || r.id || ') đến hạn ngày ' ||
      private.fmt_date(r.due_date) || '. Hãy trả hoặc gia hạn trước 23:59 ngày hạn.');
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- sweep_holds được gọi ở mọi RPC mượn trả: thêm bước nhắc hạn vào đây
create or replace function private.sweep_holds()
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare r record; n integer := 0;
begin
  for r in
    update public.loans set status = 'Đã hủy',
      cancel_reason = 'Quá ' || private.setting('hold_hours') || ' giờ không nhận sách'
    where status in ('Chờ duyệt', 'Đã duyệt') and hold_until < now()
    returning id, user_id, barcode
  loop
    update public.copies set status = 'Có sẵn' where barcode = r.barcode and status = 'Đã giữ';
    perform private.add_notice(r.user_id, 'Yêu cầu mượn ' || r.id || ' đã tự hủy vì quá ' ||
      private.setting('hold_hours') || ' giờ không đến nhận sách.');
    n := n + 1;
  end loop;
  perform private.sweep_due_reminders();
  return n;
end;
$$;

-- Số ngày trễ theo ngày lịch (giờ Việt Nam): trả sau 23:59 ngày hạn là trễ
create or replace function private.days_late(p_due timestamptz, p_at timestamptz)
returns integer language sql immutable
set search_path = pg_catalog
as $$
  select greatest(0, ((p_at at time zone 'Asia/Ho_Chi_Minh')::date - (p_due at time zone 'Asia/Ho_Chi_Minh')::date))
$$;

create or replace function private.pay_due()
returns timestamptz language sql stable security definer
set search_path = pg_catalog, public
as $$
  select (date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh')
          + make_interval(days => private.setting('fine_pay_days')::integer) + interval '23 hours 59 minutes')
         at time zone 'Asia/Ho_Chi_Minh'
$$;

-- Tìm bạn đọc theo mã thẻ, mã sinh viên/giảng viên hoặc email
create or replace function private.find_reader(p_code text)
returns uuid language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    (select c.user_id from public.library_cards c where upper(c.id) = upper(trim(p_code)) and c.user_id is not null limit 1),
    (select p.id from public.profiles p where p.role = 'bandoc'
       and (lower(p.email) = lower(trim(p_code)) or upper(coalesce(p.student_code, '')) = upper(trim(p_code))) limit 1)
  )
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Mượn tại quầy (quy-tac.md mục 4)
-- ---------------------------------------------------------------------------
create or replace function public.counter_lookup(p_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid;
  p public.profiles;
  c public.library_cards;
  v_blocks text[] := '{}';
  v_flags text[];
  v_active integer;
begin
  perform private.require_staff();
  perform private.sweep_holds();
  if nullif(trim(p_code), '') is null then raise exception 'Vui lòng nhập mã thẻ, mã sinh viên hoặc email.'; end if;
  v_user := private.find_reader(p_code);
  if v_user is null then raise exception 'Không tìm thấy bạn đọc với mã "%".', trim(p_code); end if;
  select * into p from public.profiles where id = v_user;

  c := private.live_card(v_user);
  if c.id is null then
    select * into c from public.library_cards where user_id = v_user and replaced_by is null order by requested_at desc limit 1;
    v_blocks := v_blocks || case
      when c.id is null then 'Bạn đọc chưa có thẻ thư viện'
      when c.status = 'Chờ duyệt' then 'Thẻ đang chờ duyệt'
      when c.status in ('Chờ thanh toán', 'Chờ nhận thẻ') then 'Thẻ chưa thanh toán phí, chưa kích hoạt'
      else 'Thẻ đã hết hạn' end;
  elsif c.expires_at is not null and c.expires_at < now() then
    v_blocks := v_blocks || 'Thẻ đã hết hạn'::text;
  end if;
  if p.status <> 'Hoạt động' then v_blocks := v_blocks || ('Tài khoản đang ở trạng thái ' || p.status); end if;

  v_flags := private.reader_flags(v_user);
  if exists (select 1 from public.loans where user_id = v_user and status = 'Đang mượn' and due_date < now()) then
    v_flags := v_flags || 'Đang có sách quá hạn chưa trả'::text;
  end if;
  select count(*) into v_active from public.loans where user_id = v_user and status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn');

  return jsonb_build_object(
    'reader', jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email,
                                 'studentCode', coalesce(p.student_code, ''), 'readerType', coalesce(p.reader_type, '')),
    'card', case when c.id is null then null else jsonb_build_object('id', c.id, 'status', c.status,
                 'expiresAt', c.expires_at, 'lockReason', coalesce(c.lock_reason, '')) end,
    'blocks', to_jsonb(v_blocks || v_flags),
    'strikes', private.strike_count(v_user),
    'activeCount', v_active,
    'maxBooks', private.setting('max_books'),
    'held', coalesce((select jsonb_agg(private.loan_json(id) order by requested_at) from public.loans
                      where user_id = v_user and status in ('Chờ duyệt', 'Đã duyệt')), '[]'::jsonb),
    'borrowing', coalesce((select jsonb_agg(private.loan_json(id) order by due_date) from public.loans
                           where user_id = v_user and status = 'Đang mượn'), '[]'::jsonb)
  );
end;
$$;

-- Quét nhiều mã vạch một lần; cuốn nào lỗi thì báo riêng, các cuốn còn lại vẫn mượn được
drop function if exists public.counter_borrow(text, text[]);
create or replace function public.counter_borrow(p_code text, p_barcodes jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  info jsonb;
  v_user uuid;
  v_code text;
  v_copy public.copies;
  v_held public.loans;
  v_title text;
  v_active integer;
  v_max integer := private.setting('max_books')::integer;
  v_due timestamptz := private.end_of_day(now() + make_interval(days => private.setting('loan_days')::integer));
  v_results jsonb := '[]'::jsonb;
  v_ok integer := 0;
  v_seen text[] := '{}';
  v_id text;
begin
  perform private.require_staff();
  info := public.counter_lookup(p_code);
  if jsonb_array_length(info->'blocks') > 0 then
    raise exception 'Bạn đọc chưa đủ điều kiện mượn: %.', (select string_agg(x, '; ') from jsonb_array_elements_text(info->'blocks') x);
  end if;
  v_user := (info->'reader'->>'id')::uuid;
  if jsonb_typeof(p_barcodes) is distinct from 'array' or jsonb_array_length(p_barcodes) = 0 then raise exception 'Vui lòng quét ít nhất một mã sách.'; end if;
  select count(*) into v_active from public.loans where user_id = v_user and status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn');

  for v_code in select jsonb_array_elements_text(p_barcodes) loop
    v_code := upper(trim(v_code));
    continue when v_code = '';
    if v_code = any(v_seen) then
      v_results := v_results || jsonb_build_object('barcode', v_code, 'ok', false, 'msg', 'Mã sách bị quét trùng');
      continue;
    end if;
    v_seen := v_seen || v_code;
    select * into v_copy from public.copies where upper(barcode) = v_code for update;
    if not found then
      v_results := v_results || jsonb_build_object('barcode', v_code, 'ok', false, 'msg', 'Không tìm thấy bản sách');
      continue;
    end if;
    select title into v_title from public.titles where id = v_copy.title_id;
    -- Bản đang giữ cho chính bạn đọc này: hợp lệ, đóng yêu cầu tương ứng
    select * into v_held from public.loans where barcode = v_copy.barcode and user_id = v_user
      and status in ('Chờ duyệt', 'Đã duyệt') order by requested_at desc limit 1;
    if v_held.id is not null then
      update public.loans set status = 'Đang mượn', approved_at = coalesce(approved_at, now()), processed_by = coalesce(processed_by, auth.uid()),
        borrow_date = now(), due_date = v_due, handed_by = auth.uid() where id = v_held.id;
      update public.copies set status = 'Đang mượn' where barcode = v_copy.barcode;
      v_results := v_results || jsonb_build_object('barcode', v_copy.barcode, 'title', v_title, 'ok', true, 'loanId', v_held.id,
                                                   'msg', 'Giao sách đã giữ theo yêu cầu ' || v_held.id);
      v_ok := v_ok + 1;
      v_held := null;
      continue;
    end if;
    if v_copy.status <> 'Có sẵn' then
      v_results := v_results || jsonb_build_object('barcode', v_copy.barcode, 'title', v_title, 'ok', false,
        'msg', case v_copy.status when 'Đã giữ' then 'Đang giữ cho bạn đọc khác' else 'Bản sách đang ở trạng thái "' || v_copy.status || '"' end);
      continue;
    end if;
    if v_active >= v_max then
      v_results := v_results || jsonb_build_object('barcode', v_copy.barcode, 'title', v_title, 'ok', false,
        'msg', 'Vượt giới hạn ' || v_max || ' cuốn');
      continue;
    end if;
    insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, processed_by, borrow_date, due_date, handed_by)
    values (v_user, v_copy.barcode, 'Đang mượn', 'quầy', now(), now(), auth.uid(), now(), v_due, auth.uid())
    returning id into v_id;
    update public.copies set status = 'Đang mượn' where barcode = v_copy.barcode;
    v_active := v_active + 1;
    v_ok := v_ok + 1;
    v_results := v_results || jsonb_build_object('barcode', v_copy.barcode, 'title', v_title, 'ok', true, 'loanId', v_id, 'msg', 'Đã mượn');
  end loop;

  if v_ok > 0 then
    perform private.add_log(v_user, 'Mượn tại quầy', v_ok || ' cuốn, hạn trả ' || private.fmt_date(v_due));
    perform private.add_notice(v_user, 'Bạn đã mượn ' || v_ok || ' cuốn tại quầy. Hạn trả ' || private.fmt_date(v_due) || '.');
  end if;
  return jsonb_build_object('ok', v_ok, 'dueDate', v_due, 'results', v_results);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Nhận sách trả (quy-tac.md mục 5, 8)
-- ---------------------------------------------------------------------------
create or replace function public.return_lookup(p_barcode text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare l public.loans; v_price integer; v_days integer;
begin
  perform private.require_staff();
  select * into l from public.loans where upper(barcode) = upper(trim(p_barcode)) and status = 'Đang mượn' limit 1;
  if not found then raise exception 'Bản sách % không có phiếu đang mượn.', upper(trim(p_barcode)); end if;
  select t.price into v_price from public.copies c join public.titles t on t.id = c.title_id where c.barcode = l.barcode;
  v_days := private.days_late(l.due_date, now());
  return private.loan_json(l.id) || jsonb_build_object(
    'price', v_price, 'daysLate', v_days,
    'lateFine', case when v_days = 0 then 0
                     when v_days > private.setting('late_as_lost_days') then v_price
                     else least(v_days * private.setting('fine_per_day')::integer, v_price) end,
    'lateAsLost', v_days > private.setting('late_as_lost_days'),
    'strikes', private.strike_count(l.user_id),
    'maxStrikes', private.setting('max_strikes'),
    'finePerDay', private.setting('fine_per_day'),
    'lateAsLostDays', private.setting('late_as_lost_days'),
    'damageMin', private.setting('damage_light_min'),
    'damageMax', private.setting('damage_light_max')
  );
end;
$$;

-- p_items: [{ "barcode": "BC0001", "condition": "Tốt" | "Hỏng nhẹ" | "Hỏng nặng" | "Mất", "pct": 30|40|50 }]
-- Mỗi lần trả có sách trễ chỉ ghi 1 lỗi cho mỗi bạn đọc (trả nhiều cuốn trễ cùng lần vẫn là 1 lỗi).
create or replace function public.loan_return(p_items jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  it jsonb;
  l public.loans;
  v_title text;
  v_price integer;
  v_cond text;
  v_pct integer;
  v_days integer;
  v_fine integer;
  v_lost_days integer := private.setting('late_as_lost_days')::integer;
  v_max integer := private.setting('max_strikes')::integer;
  v_struck uuid[] := '{}';
  v_users uuid[] := '{}';
  v_results jsonb := '[]'::jsonb;
  v_vio jsonb;
  v_new_status text;
  v_vid text;
  u uuid;
  v_strikes integer;
begin
  perform private.require_staff();
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Chưa có sách nào để trả.'; end if;

  for it in select * from jsonb_array_elements(p_items) loop
    select * into l from public.loans where upper(barcode) = upper(trim(it->>'barcode')) and status = 'Đang mượn' for update;
    if not found then
      v_results := v_results || jsonb_build_object('barcode', upper(trim(it->>'barcode')), 'ok', false, 'msg', 'Không có phiếu đang mượn');
      continue;
    end if;
    v_cond := coalesce(it->>'condition', 'Tốt');
    if v_cond not in ('Tốt', 'Hỏng nhẹ', 'Hỏng nặng', 'Mất') then raise exception 'Tình trạng sách không hợp lệ: %.', v_cond; end if;
    v_pct := coalesce((it->>'pct')::integer, 0);
    if v_cond = 'Hỏng nhẹ' and (v_pct < private.setting('damage_light_min') or v_pct > private.setting('damage_light_max')) then
      raise exception '%', format('Hỏng nhẹ phạt từ %s%% đến %s%% giá bìa.', private.setting('damage_light_min'), private.setting('damage_light_max'));
    end if;
    select t.title, t.price into v_title, v_price from public.copies c join public.titles t on t.id = c.title_id where c.barcode = l.barcode;
    v_days := private.days_late(l.due_date, now());
    v_vio := '[]'::jsonb;

    -- Trả trễ: 1.000đ x ngày, không vượt giá bìa; trễ quá 30 ngày xử lý như mất (100% giá bìa)
    if v_days > 0 then
      v_fine := case when v_days > v_lost_days then v_price else least(v_days * private.setting('fine_per_day')::integer, v_price) end;
      insert into public.violations (user_id, loan_id, type, book_title, book_price, days_late, strike, fine_amount, fine_status, pay_due_at, note, created_by)
      values (l.user_id, l.id, 'Trả trễ', v_title, v_price, v_days, not (l.user_id = any(v_struck)), v_fine,
              case when v_fine > 0 then 'Chưa nộp' else 'Đã nộp' end, case when v_fine > 0 then private.pay_due() end,
              case when v_days > v_lost_days then 'Trễ quá ' || v_lost_days || ' ngày, xử lý như mất sách.'
                   when l.user_id = any(v_struck) then 'Trả cùng lần với cuốn trễ khác: không tính thêm lỗi.' else '' end,
              auth.uid())
      returning id into v_vid;
      v_vio := v_vio || jsonb_build_object('id', v_vid, 'type', 'Trả trễ', 'fine', v_fine, 'days', v_days);
      if not (l.user_id = any(v_struck)) then v_struck := v_struck || l.user_id; end if;
    end if;
    -- Hỏng hoặc mất: không tính lỗi
    if v_cond <> 'Tốt' then
      v_fine := case when v_cond = 'Hỏng nhẹ' then round(v_price * v_pct / 100.0) else v_price end;
      insert into public.violations (user_id, loan_id, type, book_title, book_price, damage_pct, strike, fine_amount, fine_status, pay_due_at, created_by)
      values (l.user_id, l.id, case when v_cond = 'Mất' then 'Mất sách' else v_cond end, v_title, v_price,
              case when v_cond = 'Hỏng nhẹ' then v_pct else 100 end, false, v_fine,
              case when v_fine > 0 then 'Chưa nộp' else 'Đã nộp' end, case when v_fine > 0 then private.pay_due() end, auth.uid())
      returning id into v_vid;
      v_vio := v_vio || jsonb_build_object('id', v_vid, 'type', case when v_cond = 'Mất' then 'Mất sách' else v_cond end, 'fine', v_fine);
    end if;

    v_new_status := case v_cond when 'Hỏng nặng' then 'Hỏng' when 'Mất' then 'Mất' else 'Có sẵn' end;
    update public.loans set status = 'Đã trả', returned_at = now(), return_condition = v_cond || case when v_cond = 'Hỏng nhẹ' then ' ' || v_pct || '%' else '' end,
      received_by = auth.uid() where id = l.id;
    update public.copies set status = v_new_status where barcode = l.barcode;
    if not (l.user_id = any(v_users)) then v_users := v_users || l.user_id; end if;
    perform private.add_log(l.user_id, 'Nhận sách trả', l.id || ' (' || l.barcode || '): ' || v_cond ||
      case when v_days > 0 then ', trễ ' || v_days || ' ngày' else '' end);
    v_results := v_results || jsonb_build_object('barcode', l.barcode, 'title', v_title, 'ok', true, 'loanId', l.id,
      'daysLate', v_days, 'condition', v_cond, 'copyStatus', (select status from public.copies where barcode = l.barcode), 'violations', v_vio);
  end loop;

  -- Thông báo và tự khóa khi đủ 3 lỗi
  foreach u in array v_users loop
    v_strikes := private.strike_count(u);
    perform private.add_notice(u, 'Thư viện đã nhận sách bạn trả' ||
      coalesce((select '. Phát sinh ' || count(*) || ' khoản phạt, tổng ' || private.fmt_money(sum(fine_amount)) ||
                ', hạn nộp ' || private.fmt_date(min(pay_due_at))
                from public.violations where user_id = u and created_at > now() - interval '5 seconds' and fine_amount > 0
                having count(*) > 0), '') ||
      case when u = any(v_struck) then ' (số lỗi ' || v_strikes || '/' || v_max || ')' else '' end || '.');
    if u = any(v_struck) and v_strikes >= v_max then
      perform private.lock_card_for(u, 'Đủ ' || v_max || ' lỗi trả sách trễ hạn');
    end if;
  end loop;

  return jsonb_build_object('results', v_results,
    'locked', coalesce((select jsonb_agg(p.full_name) from unnest(v_struck) s(uid) join public.profiles p on p.id = s.uid
                        where private.strike_count(s.uid) >= v_max), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Báo cáo tháng của thủ thư (quy-tac.md mục 11)
-- ---------------------------------------------------------------------------
create or replace function public.report_month(p_month date)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_from timestamptz := (date_trunc('month', p_month)::timestamp) at time zone 'Asia/Ho_Chi_Minh';
  v_to timestamptz := ((date_trunc('month', p_month) + interval '1 month')::timestamp) at time zone 'Asia/Ho_Chi_Minh';
begin
  perform private.require_staff();
  perform private.sweep_holds();
  return jsonb_build_object(
    'month', to_char(p_month, 'MM/YYYY'),
    'loans', jsonb_build_object(
      'requestsOnline', (select count(*) from public.loans where source = 'online' and requested_at >= v_from and requested_at < v_to),
      'autoApproved', (select count(*) from public.loans where auto_approved and requested_at >= v_from and requested_at < v_to),
      'flagged', (select count(*) from public.loans where source = 'online' and not auto_approved and requested_at >= v_from and requested_at < v_to),
      'rejected', (select count(*) from public.loans where status = 'Từ chối' and requested_at >= v_from and requested_at < v_to),
      'cancelled', (select count(*) from public.loans where status = 'Đã hủy' and requested_at >= v_from and requested_at < v_to),
      'borrowed', (select count(*) from public.loans where borrow_date >= v_from and borrow_date < v_to),
      'borrowedCounter', (select count(*) from public.loans where source = 'quầy' and borrow_date >= v_from and borrow_date < v_to),
      'returned', (select count(*) from public.loans where returned_at >= v_from and returned_at < v_to),
      'returnedLate', (select count(*) from public.loans where returned_at >= v_from and returned_at < v_to and private.days_late(due_date, returned_at) > 0),
      'overdueNow', (select count(*) from public.loans where status = 'Đang mượn' and due_date < now())),
    'renewals', jsonb_build_object(
      'total', (select count(*) from public.renewals where requested_at >= v_from and requested_at < v_to),
      'auto', (select count(*) from public.renewals where auto_approved and requested_at >= v_from and requested_at < v_to),
      'approvedByStaff', (select count(*) from public.renewals where not auto_approved and status = 'Đã duyệt' and requested_at >= v_from and requested_at < v_to),
      'rejected', (select count(*) from public.renewals where status = 'Từ chối' and requested_at >= v_from and requested_at < v_to)),
    'violations', coalesce((select jsonb_agg(jsonb_build_object('type', type, 'count', n, 'fine', s) order by type) from (
        select type, count(*) n, sum(fine_amount) s from public.violations where created_at >= v_from and created_at < v_to group by type) x), '[]'::jsonb),
    'finesIssued', (select coalesce(sum(fine_amount), 0) from public.violations where created_at >= v_from and created_at < v_to),
    'finesCollected', (select coalesce(sum(fine_amount), 0) from public.violations where paid_at >= v_from and paid_at < v_to),
    'finesUnpaidNow', (select coalesce(sum(fine_amount), 0) from public.violations where fine_status = 'Chưa nộp'),
    'weekly', coalesce((select jsonb_agg(jsonb_build_object('week', w, 'from', f, 'count', n, 'fine', s, 'strikes', k) order by f) from (
        select to_char(date_trunc('week', created_at at time zone 'Asia/Ho_Chi_Minh'), 'IW') w,
               to_char(date_trunc('week', created_at at time zone 'Asia/Ho_Chi_Minh'), 'DD/MM') f,
               count(*) n, sum(fine_amount) s, count(*) filter (where strike) k
        from public.violations where created_at >= v_from and created_at < v_to group by 1, 2) x), '[]'::jsonb),
    'cards', jsonb_build_object(
      'issued', (select count(*) from public.library_cards where issued_at >= v_from and issued_at < v_to),
      'autoApproved', (select count(*) from public.library_cards where auto_approved and requested_at >= v_from and requested_at < v_to),
      'atCounter', (select count(*) from public.library_cards where at_counter and issued_at >= v_from and issued_at < v_to),
      'locked', (select count(*) from public.library_cards where status = 'Đã khóa' and replaced_by is null)),
    'newTitles', (select count(*) from public.titles where created_at >= v_from and created_at < v_to),
    'newCopies', (select count(*) from public.copies where created_at >= v_from and created_at < v_to),
    'announcements', (select count(*) from public.announcements where created_at >= v_from and created_at < v_to),
    'topTitles', coalesce((select jsonb_agg(jsonb_build_object('title', title, 'count', n) order by n desc, title) from (
        select t.title, count(*) n from public.loans l join public.copies c on c.barcode = l.barcode join public.titles t on t.id = c.title_id
        where l.borrow_date >= v_from and l.borrow_date < v_to group by t.title order by n desc, t.title limit 5) x), '[]'::jsonb),
    'generatedAt', now()
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Đầu sách: sửa thông tin, chặn trùng ISBN
-- ---------------------------------------------------------------------------
create or replace function private.check_isbn(p_isbn text, p_except text)
returns void language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_id text;
begin
  if nullif(replace(trim(coalesce(p_isbn, '')), '-', ''), '') is null then return; end if;
  select id into v_id from public.titles
  where replace(isbn, '-', '') = replace(trim(p_isbn), '-', '') and id <> coalesce(p_except, '') limit 1;
  if v_id is not null then raise exception 'ISBN % đã có ở đầu sách %.', trim(p_isbn), v_id; end if;
end;
$$;
revoke all on function private.check_isbn(text, text) from public, anon, authenticated;

create or replace function public.title_create(
  p_title text, p_authors text, p_publisher text, p_year integer, p_isbn text, p_category text,
  p_price integer, p_summary text, p_digital_url text, p_copies integer, p_shelf text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_id text; i integer;
begin
  perform private.require_staff();
  if nullif(trim(p_title), '') is null then raise exception 'Vui lòng nhập tên đầu sách.'; end if;
  perform private.check_isbn(p_isbn, null);
  if coalesce(p_copies, 0) < 0 or coalesce(p_copies, 0) > 50 then raise exception 'Số bản sách từ 0 đến 50.'; end if;
  if coalesce(p_copies, 0) = 0 and nullif(trim(p_digital_url), '') is null then
    raise exception 'Đầu sách in cần ít nhất 1 bản sách (hoặc nhập đường dẫn tài liệu số).';
  end if;
  insert into public.titles (title, authors, publisher, year, isbn, category, price, summary, digital_url)
  values (trim(p_title),
          coalesce((select array_agg(trim(a)) from unnest(string_to_array(coalesce(p_authors, ''), ',')) a where trim(a) <> ''), '{}'),
          coalesce(trim(p_publisher), ''), p_year, coalesce(trim(p_isbn), ''), coalesce(nullif(trim(p_category), ''), 'Khác'),
          greatest(coalesce(p_price, 0), 0), coalesce(trim(p_summary), ''), nullif(trim(p_digital_url), ''))
  returning id into v_id;
  for i in 1 .. coalesce(p_copies, 0) loop
    insert into public.copies (title_id, shelf) values (v_id, coalesce(trim(p_shelf), ''));
  end loop;
  perform private.add_log(null, 'Thêm đầu sách', v_id || ': ' || trim(p_title) || ' (' || coalesce(p_copies, 0) || ' bản)');
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.title_update(
  p_id text, p_title text, p_authors text, p_publisher text, p_year integer, p_isbn text, p_category text,
  p_price integer, p_summary text, p_digital_url text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  if not exists (select 1 from public.titles where id = p_id) then raise exception 'Không tìm thấy đầu sách %.', p_id; end if;
  if nullif(trim(p_title), '') is null then raise exception 'Vui lòng nhập tên đầu sách.'; end if;
  perform private.check_isbn(p_isbn, p_id);
  update public.titles set
    title = trim(p_title),
    authors = coalesce((select array_agg(trim(a)) from unnest(string_to_array(coalesce(p_authors, ''), ',')) a where trim(a) <> ''), '{}'),
    publisher = coalesce(trim(p_publisher), ''), year = p_year, isbn = coalesce(trim(p_isbn), ''),
    category = coalesce(nullif(trim(p_category), ''), 'Khác'), price = greatest(coalesce(p_price, 0), 0),
    summary = coalesce(trim(p_summary), ''), digital_url = nullif(trim(p_digital_url), '')
  where id = p_id;
  perform private.add_log(null, 'Sửa đầu sách', p_id || ': ' || trim(p_title));
  return jsonb_build_object('id', p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Quyền gọi RPC
-- ---------------------------------------------------------------------------
revoke all on function public.counter_lookup(text) from public, anon;
revoke all on function public.counter_borrow(text, jsonb) from public, anon;
revoke all on function public.return_lookup(text) from public, anon;
revoke all on function public.loan_return(jsonb) from public, anon;
revoke all on function public.report_month(date) from public, anon;
revoke all on function public.title_update(text, text, text, text, integer, text, text, integer, text, text) from public, anon;
grant execute on function public.counter_lookup(text) to authenticated;
grant execute on function public.counter_borrow(text, jsonb) to authenticated;
grant execute on function public.return_lookup(text) to authenticated;
grant execute on function public.loan_return(jsonb) to authenticated;
grant execute on function public.report_month(date) to authenticated;
grant execute on function public.title_update(text, text, text, text, integer, text, text, integer, text, text) to authenticated;
