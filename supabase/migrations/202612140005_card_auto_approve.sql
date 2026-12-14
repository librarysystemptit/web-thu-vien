-- Thẻ thư viện: hệ thống tự duyệt yêu cầu đăng ký online và thanh toán phí bằng QR (giả lập cho bản demo).
--   Bạn đọc gửi yêu cầu -> hệ thống tự kiểm tra:
--     đạt  -> "Chờ thanh toán" (tự duyệt), bạn đọc thanh toán QR -> "Hoạt động" ngay (thẻ điện tử có mã QR)
--     vướng -> "Chờ duyệt" kèm lý do, thủ thư xem và duyệt (-> "Chờ thanh toán") hoặc từ chối
--   Thủ thư chỉ còn: yêu cầu bị hệ thống đánh dấu, đăng ký tại quầy, thu phí tiền mặt tại quầy.
-- Bản demo không có cổng thanh toán: nút "Thanh toán" gọi card_pay_demo để giả lập ngân hàng báo đã nhận tiền.
-- Hệ thống thật thay card_pay_demo bằng webhook của dịch vụ báo biến động số dư (SePay, Casso...).
-- Chạy SAU 202612140001_library_cards.sql. Chạy lại nhiều lần vẫn an toàn.

-- ---------------------------------------------------------------------------
-- 1. Cột và trạng thái mới
-- ---------------------------------------------------------------------------
alter table public.library_cards add column if not exists review_note text;
alter table public.library_cards add column if not exists auto_approved boolean not null default false;
alter table public.library_cards add column if not exists paid_method text;

do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.library_cards'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table public.library_cards drop constraint %I', c);
  end loop;
end;
$$;
alter table public.library_cards add constraint library_cards_status_check
  check (status in ('Chờ duyệt', 'Chờ thanh toán', 'Chờ nhận thẻ', 'Hoạt động', 'Hết hạn', 'Đã khóa'));

drop index if exists public.library_cards_one_live_per_user;
create unique index library_cards_one_live_per_user
  on public.library_cards (user_id)
  where user_id is not null and replaced_by is null
    and status in ('Chờ duyệt', 'Chờ thanh toán', 'Chờ nhận thẻ', 'Hoạt động', 'Đã khóa');

update public.app_settings set description = 'Số ngày để thanh toán phí (hoặc nhận thẻ) sau khi yêu cầu được duyệt'
where key = 'card_pickup_days';

-- ---------------------------------------------------------------------------
-- 2. Hàm nội bộ
-- ---------------------------------------------------------------------------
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
    'paidMethod', c.paid_method,
    'atCounter', c.at_counter,
    'autoApproved', c.auto_approved,
    'reviewNote', coalesce(c.review_note, ''),
    'reissueOf', c.reissue_of,
    'replacedBy', c.replaced_by,
    'lockReason', coalesce(c.lock_reason, ''),
    'lockedAt', c.locked_at,
    'payUntil', case when c.status in ('Chờ thanh toán', 'Chờ nhận thẻ') and c.approved_at is not null
      then c.approved_at + make_interval(days => private.setting('card_pickup_days')::integer) end
  )
  from public.library_cards c
  left join public.profiles p on p.id = c.user_id
  where c.id = p_id
$$;

-- Quá hạn thanh toán (hoặc nhận thẻ) thì tự hủy yêu cầu (quy-tac.md mục 9)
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
    where status in ('Chờ thanh toán', 'Chờ nhận thẻ')
      and approved_at < now() - make_interval(days => v_days)
    returning id, user_id
  loop
    perform private.add_log(r.user_id, 'Hủy yêu cầu thẻ', 'Quá ' || v_days || ' ngày chưa thanh toán phí thẻ ' || r.id);
    perform private.add_notice(r.user_id, 'Yêu cầu thẻ ' || r.id || ' đã bị hủy vì quá ' || v_days ||
      ' ngày chưa thanh toán phí. Bạn có thể đăng ký lại.');
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Các điểm hệ thống tự kiểm tra. Trả về danh sách lý do cần thủ thư xem; rỗng nghĩa là tự duyệt được.
create or replace function private.card_review_reasons(p_user uuid, p_code text, p_type text, p_email text)
returns text[] language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v text[] := '{}';
  v_email text := lower(coalesce(p_email, ''));
begin
  if exists (
    select 1 from public.profiles p
    where p.id <> p_user and p.role = 'bandoc' and lower(coalesce(p.student_code, '')) = lower(p_code)
  ) or exists (
    select 1 from public.library_cards c
    where coalesce(c.user_id, '00000000-0000-0000-0000-000000000000'::uuid) <> p_user
      and c.replaced_by is null and c.status in ('Chờ duyệt', 'Chờ thanh toán', 'Chờ nhận thẻ', 'Hoạt động', 'Đã khóa')
      and lower(coalesce(c.student_code, '')) = lower(p_code)
  ) then
    v := v || ('Mã ' || p_code || ' trùng với bạn đọc khác');
  end if;

  -- Sinh viên dùng email @student.school.edu.vn, giảng viên dùng email @school.edu.vn
  if p_type = 'Sinh viên' and v_email not like '%@student.school.edu.vn' then
    v := v || 'Đăng ký là sinh viên nhưng email không phải email sinh viên của trường'::text;
  elsif p_type = 'Giảng viên' and v_email not like '%@school.edu.vn' then
    v := v || 'Đăng ký là giảng viên nhưng email không phải email cán bộ của trường'::text;
  elsif p_type not in ('Sinh viên', 'Giảng viên') then
    v := v || 'Loại bạn đọc không hợp lệ'::text;
  end if;
  return v;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. RPC cho bạn đọc
-- ---------------------------------------------------------------------------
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
  v_code text := nullif(trim(p_student_code), '');
  v_type text := nullif(trim(p_reader_type), '');
  v_reasons text[];
  v_fee integer := private.setting('card_fee')::integer;
  v_days integer := private.setting('card_pickup_days')::integer;
  v_id text;
begin
  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.role <> 'bandoc' then
    raise exception 'Vui lòng đăng nhập bằng tài khoản bạn đọc.';
  end if;
  if v_profile.status <> 'Hoạt động' then
    raise exception 'Tài khoản chưa ở trạng thái Hoạt động nên chưa đăng ký thẻ được.';
  end if;
  if v_code is null then raise exception 'Vui lòng nhập mã sinh viên hoặc mã giảng viên.'; end if;
  perform private.sweep_pickups();

  select status into v_status from public.library_cards
  where user_id = v_uid
  order by (replaced_by is null) desc, requested_at desc
  limit 1;
  if v_status is not null then
    raise exception '%', case
      when v_status in ('Chờ duyệt', 'Chờ thanh toán', 'Chờ nhận thẻ') then 'Yêu cầu của bạn đang được xử lý, không thể gửi thêm.'
      when v_status = 'Hoạt động' then 'Bạn đã có thẻ thư viện.'
      else 'Bạn đã có thẻ thư viện. Vui lòng liên hệ thủ thư nếu cần cấp lại.'
    end;
  end if;

  v_reasons := private.card_review_reasons(v_uid, v_code, v_type, v_profile.email);

  insert into public.library_cards (user_id, holder_name, holder_email, holder_phone, student_code, reader_type,
    status, fee, approved_at, auto_approved, review_note)
  values (
    v_uid,
    coalesce(nullif(trim(p_name), ''), v_profile.full_name),
    v_profile.email,
    nullif(trim(p_phone), ''),
    v_code,
    v_type,
    case when cardinality(v_reasons) = 0 then 'Chờ thanh toán' else 'Chờ duyệt' end,
    v_fee,
    case when cardinality(v_reasons) = 0 then now() end,
    cardinality(v_reasons) = 0,
    nullif(array_to_string(v_reasons, '; '), '')
  )
  returning id into v_id;

  perform private.add_log(v_uid, 'Đăng ký thẻ thư viện', 'Gửi yêu cầu ' || v_id);
  if cardinality(v_reasons) = 0 then
    perform private.add_log(v_uid, 'Hệ thống tự duyệt yêu cầu thẻ', 'Thẻ ' || v_id || ' đạt mọi điều kiện kiểm tra');
    perform private.add_notice(v_uid, 'Yêu cầu thẻ ' || v_id || ' đã được hệ thống duyệt tự động. Hãy thanh toán phí ' ||
      private.fmt_money(v_fee) || ' trong ' || v_days || ' ngày để kích hoạt thẻ.');
  else
    perform private.add_log(v_uid, 'Chuyển thủ thư duyệt thẻ', 'Thẻ ' || v_id || ': ' || array_to_string(v_reasons, '; '));
    perform private.add_notice(v_uid, 'Yêu cầu thẻ ' || v_id || ' cần thủ thư kiểm tra thêm (' ||
      array_to_string(v_reasons, '; ') || '). Bạn sẽ nhận thông báo khi có kết quả.');
  end if;
  return private.card_json(v_id);
end;
$$;

-- Giả lập ngân hàng báo đã nhận phí (bản demo). Thẻ kích hoạt ngay.
create or replace function public.card_pay_demo(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.library_cards;
  v_expires timestamptz := now() + make_interval(days => private.setting('card_valid_days')::integer);
begin
  perform private.sweep_pickups();
  select * into v from public.library_cards where id = p_id for update;
  if not found or v.user_id is distinct from auth.uid() then raise exception 'Không tìm thấy thẻ %.', p_id; end if;
  if v.status <> 'Chờ thanh toán' then raise exception 'Thẻ này không ở trạng thái Chờ thanh toán.'; end if;
  update public.library_cards
  set status = 'Hoạt động', issued_at = now(), expires_at = v_expires, fee_paid_at = now(),
      paid_method = 'Chuyển khoản QR (giả lập)', updated_at = now()
  where id = p_id;
  perform private.add_log(v.user_id, 'Thanh toán phí thẻ', 'Thẻ ' || p_id || ', ' || private.fmt_money(v.fee) ||
    ' chuyển khoản QR (giả lập), hệ thống tự kích hoạt');
  perform private.add_notice(v.user_id, 'Đã nhận ' || private.fmt_money(v.fee) || ' phí làm thẻ. Thẻ ' || p_id ||
    ' đã được kích hoạt, hạn dùng đến ' || private.fmt_date(v_expires) || '. Bạn có thể mượn sách.');
  return private.card_json(p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. RPC cho thủ thư
-- ---------------------------------------------------------------------------
-- Duyệt yêu cầu bị hệ thống đánh dấu: Chờ duyệt -> Chờ thanh toán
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
  set status = 'Chờ thanh toán', approved_at = now(), approved_by = auth.uid(), updated_at = now()
  where id = p_id;
  perform private.add_log(v.user_id, 'Duyệt yêu cầu thẻ', 'Thẻ ' || p_id || coalesce(' (đã kiểm tra: ' || v.review_note || ')', ''));
  perform private.add_notice(v.user_id, 'Thủ thư đã duyệt yêu cầu thẻ ' || p_id || '. Hãy thanh toán phí ' ||
    private.fmt_money(v.fee) || ' bằng QR trên trang Thẻ thư viện hoặc nộp tại quầy trong ' || v_days || ' ngày.');
  return private.card_json(p_id);
end;
$$;

-- Thu phí tiền mặt tại quầy: Chờ thanh toán (hoặc Chờ nhận thẻ cũ) -> Hoạt động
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
  if v.status not in ('Chờ thanh toán', 'Chờ nhận thẻ') then
    raise exception 'Chỉ thu phí được cho thẻ đang Chờ thanh toán.';
  end if;
  update public.library_cards
  set status = 'Hoạt động', issued_at = now(), expires_at = v_expires, fee_paid_at = now(),
      paid_method = 'Tiền mặt tại quầy', updated_at = now()
  where id = p_id;
  perform private.add_log(v.user_id, 'Kích hoạt thẻ', 'Thẻ ' || p_id || ', đã thu ' || private.fmt_money(v.fee) || ' tiền mặt tại quầy');
  perform private.add_notice(v.user_id, 'Thẻ ' || p_id || ' đã được kích hoạt, hạn dùng đến ' ||
    private.fmt_date(v_expires) || '. Bạn có thể mượn sách.');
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
  if v.status not in ('Chờ duyệt', 'Chờ thanh toán', 'Chờ nhận thẻ') then
    raise exception 'Chỉ từ chối được yêu cầu chưa kích hoạt.';
  end if;
  delete from public.library_cards where id = p_id;
  perform private.add_log(v.user_id, 'Từ chối yêu cầu thẻ', 'Thẻ ' || p_id || '. Lý do: ' || v_reason);
  perform private.add_notice(v.user_id, 'Yêu cầu thẻ ' || p_id || ' bị từ chối. Lý do: ' || v_reason || '. Bạn có thể đăng ký lại.');
end;
$$;

-- Đăng ký tại quầy: thêm "Chờ thanh toán" vào kiểm tra trùng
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
    and c.status in ('Chờ duyệt', 'Chờ thanh toán', 'Chờ nhận thẻ', 'Hoạt động', 'Đã khóa')
    and lower(coalesce(p.student_code, c.student_code, '')) = lower(v_code)
  limit 1;
  if found then
    raise exception 'Mã % đã có thẻ % (%). Hãy xử lý thẻ đó thay vì tạo mới.', v_code, v_dup.id, v_dup.status;
  end if;

  if v_email is not null then
    select id into v_account from public.profiles where lower(email) = v_email and role = 'bandoc';
    if v_account is not null and exists (
      select 1 from public.library_cards
      where user_id = v_account and replaced_by is null
        and status in ('Chờ duyệt', 'Chờ thanh toán', 'Chờ nhận thẻ', 'Hoạt động', 'Đã khóa')
    ) then
      raise exception 'Tài khoản email % đã có thẻ hoặc đang có yêu cầu thẻ.', v_email;
    end if;
  end if;

  insert into public.library_cards (
    user_id, holder_name, holder_email, holder_phone, student_code, reader_type, status,
    requested_at, approved_at, approved_by, issued_at, expires_at, fee, fee_paid_at, paid_method, at_counter
  ) values (
    v_account, trim(p_name), v_email, nullif(trim(p_phone), ''), v_code, nullif(trim(p_reader_type), ''), 'Hoạt động',
    now(), now(), auth.uid(), now(), v_expires, v_fee, now(), 'Tiền mặt tại quầy', true
  ) returning id into v_id;

  perform private.add_log(v_account, 'Đăng ký thẻ tại quầy', 'Thẻ ' || v_id || ' cho ' || trim(p_name) ||
    ' (' || v_code || '). Đã thu ' || private.fmt_money(v_fee));
  perform private.add_notice(v_account, 'Thẻ ' || v_id || ' đã được cấp tại quầy, hạn dùng đến ' ||
    private.fmt_date(v_expires) || '.');
  return private.card_json(v_id);
end;
$$;

revoke all on function public.card_pay_demo(text) from public, anon;
grant execute on function public.card_pay_demo(text) to authenticated;

-- Yêu cầu "Chờ duyệt" gửi trước khi có chức năng tự duyệt (ví dụ thẻ demo của Đỗ Văn E) vẫn do thủ thư duyệt
update public.library_cards set review_note = 'Yêu cầu gửi trước khi có chức năng tự duyệt'
where status = 'Chờ duyệt' and review_note is null;

-- ---------------------------------------------------------------------------
-- 5. Nộp phạt bằng QR cũng tự xác nhận (cùng cơ chế giả lập với phí thẻ).
--    Cần 202612140004_violations.sql chạy trước. Thủ thư chỉ còn xác nhận tiền mặt tại quầy.
-- ---------------------------------------------------------------------------
create or replace function public.violation_pay_demo(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v public.violations;
  c public.library_cards;
begin
  select * into v from public.violations where id = p_id for update;
  if not found or v.user_id <> auth.uid() then raise exception 'Không tìm thấy khoản phạt %.', p_id; end if;
  if v.fine_status <> 'Chưa nộp' or v.fine_amount = 0 then raise exception 'Khoản phạt này không cần nộp thêm.'; end if;
  update public.violations
  set fine_status = 'Đã nộp', paid_at = now(), paid_method = 'Chuyển khoản QR', reported_at = coalesce(reported_at, now())
  where id = p_id;
  perform private.add_log(v.user_id, 'Thanh toán phạt', p_id || ', ' || private.fmt_money(v.fine_amount) ||
    ' chuyển khoản QR (giả lập), hệ thống tự xác nhận');
  perform private.add_notice(v.user_id, 'Đã nhận ' || private.fmt_money(v.fine_amount) || ' tiền phạt cho khoản ' || p_id || '.');

  c := private.live_card(v.user_id);
  if c.id is not null and c.status = 'Đã khóa' and c.lock_reason = 'Quá hạn nộp phạt'
     and private.strike_count(v.user_id) < private.setting('max_strikes')
     and not exists (select 1 from public.violations where user_id = v.user_id and fine_status = 'Chưa nộp'
                     and fine_amount > 0 and pay_due_at < now()) then
    update public.library_cards set status = 'Hoạt động', lock_reason = null, locked_at = null, updated_at = now()
    where id = c.id;
    perform private.add_log(v.user_id, 'Mở khóa thẻ', 'Thẻ ' || c.id || ' sau khi nộp đủ phạt (tự động)');
    perform private.add_notice(v.user_id, 'Thẻ ' || c.id || ' đã được mở khóa. Bạn có thể mượn sách trở lại.');
  end if;
  return private.violation_json(p_id);
end;
$$;

revoke all on function public.violation_pay_demo(text) from public, anon;
grant execute on function public.violation_pay_demo(text) to authenticated;
