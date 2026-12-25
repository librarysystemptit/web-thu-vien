-- Tình huống mẫu để thuyết trình: sách quá hạn, sách hư hỏng, mất sách, tiền phạt đã nộp và chưa nộp,
-- yêu cầu mượn và gia hạn chờ thủ thư duyệt, sách chờ bạn đọc nhận, hàng đợi đặt trước, liên hệ thủ thư.
--
-- Cách dùng: Supabase Dashboard -> SQL Editor -> dán toàn bộ file -> Run.
-- Chạy SAU các migration và SAU supabase/seed/demo_accounts.sql.
-- NÊN CHẠY VÀO NGÀY THUYẾT TRÌNH (hoặc tối hôm trước): yêu cầu mượn chờ duyệt và sách chờ nhận
-- chỉ được giữ 48 giờ, quá thời gian đó hệ thống tự hủy.
--
-- Chạy lại nhiều lần vẫn an toàn, nhưng mỗi lần chạy sẽ ĐẶT LẠI toàn bộ dữ liệu mượn trả
-- (xóa mọi phiếu mượn, gia hạn, đặt trước; trả bản sách về kệ) rồi tạo lại đúng các tình huống dưới đây.
-- Đầu sách, tài khoản, thẻ thư viện, tin tức và tham số không bị xóa.
--
-- Tình huống theo từng tài khoản (mật khẩu bạn đọc: Docgia@123; tên sách lấy theo dữ liệu sách hiện có):
--   a.tv@student.school.edu.vn  SV  đang mượn 1 cuốn (còn 5 ngày); lịch sử 1 lần trả trễ đã nộp phạt (1 lỗi)
--   b.lt@school.edu.vn          GV  đang mượn 1 cuốn sắp đến hạn (2 ngày); làm hỏng nặng 1 cuốn, phạt CHƯA nộp;
--                                   đang xếp hàng đặt trước "Kinh tế vi mô"
--   c.pv@student.school.edu.vn  SV  đang mượn quá hạn 5 ngày; đủ 3 lỗi trả trễ nên thẻ bị khóa quyền mượn
--   k.nt@student.school.edu.vn  SV  (mới) đang mượn quá hạn 10 ngày; vừa trả trễ 8 ngày, phạt CHƯA nộp;
--                                   có yêu cầu mượn chờ thủ thư duyệt; đã gửi liên hệ hỏi về tiền phạt
--   g.hv@school.edu.vn          GV  (mới) đang mượn quá hạn 2 ngày và xin gia hạn (chờ duyệt); làm mất 1 cuốn, đã nộp phạt QR
--   h.lm@school.edu.vn          CB  (mới) làm hỏng nhẹ 1 cuốn (40%), đã nộp tiền mặt; đang mượn "Kinh tế vi mô"
--                                   và xin gia hạn nhưng có người đặt trước (chờ duyệt); có 1 cuốn đã duyệt chờ đến nhận

-- 1. Ba bạn đọc mới (Sinh viên, Giảng viên, Cán bộ), thẻ đang hoạt động ------------------------------
insert into public.allowed_signup_domains (domain)
values ('school.edu.vn'), ('student.school.edu.vn')
on conflict (domain) do nothing;

do $$
declare
  r record;
  v_id uuid;
begin
  for r in
    select * from (values
      ('k.nt@student.school.edu.vn', 'Nguyễn Thị Kim',  'SV006', 'Sinh viên',  '0912345601'),
      ('g.hv@school.edu.vn',         'Hoàng Văn Giang', 'GV002', 'Giảng viên', '0912345602'),
      ('h.lm@school.edu.vn',         'Lê Minh Hải',     'CB001', 'Cán bộ',     '0912345603')
    ) as t(email, full_name, student_code, reader_type, phone)
  loop
    select id into v_id from auth.users where lower(email) = r.email;
    if v_id is null then
      v_id := gen_random_uuid();
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change
      ) values (
        '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', r.email,
        extensions.crypt('Docgia@123', extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('full_name', r.full_name, 'student_code', r.student_code),
        now() - interval '200 days', now(), '', '', '', ''
      );
      insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', r.email, 'email_verified', true),
        'email', now(), now(), now());
    else
      update auth.users set encrypted_password = extensions.crypt('Docgia@123', extensions.gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
      where id = v_id;
    end if;

    update public.profiles
    set role = 'bandoc', status = 'Hoạt động', full_name = r.full_name,
        phone = case when exists (select 1 from public.profiles o where o.phone = r.phone and o.id <> v_id)
                     then null else r.phone end,
        student_code = r.student_code, reader_type = r.reader_type
    where id = v_id;

    delete from public.library_cards where user_id = v_id;
    insert into public.library_cards (
      user_id, holder_name, holder_email, holder_phone, student_code, reader_type, status,
      requested_at, approved_at, issued_at, expires_at, fee, fee_paid_at, paid_method, auto_approved
    ) values (
      v_id, r.full_name, r.email, r.phone, r.student_code, r.reader_type, 'Hoạt động',
      now() - interval '181 days', now() - interval '181 days', now() - interval '180 days',
      now() + interval '185 days', 20000, now() - interval '180 days', 'Chuyển khoản QR', true
    );
  end loop;
end $$;

-- Hàm tạm: lấy tên sách và giá bìa theo mã vạch (dữ liệu sách có thể đã được sửa trên web)
create or replace function pg_temp.bt(p_barcode text) returns text language sql stable as $f$
  select t.title from public.copies c join public.titles t on t.id = c.title_id where c.barcode = p_barcode
$f$;
create or replace function pg_temp.bp(p_barcode text) returns integer language sql stable as $f$
  select greatest(t.price, 1000) from public.copies c join public.titles t on t.id = c.title_id where c.barcode = p_barcode
$f$;

-- 2. Đặt lại dữ liệu mượn trả rồi tạo các tình huống ----------------------------------------------
do $$
declare
  v_a uuid; v_b uuid; v_c uuid; v_k uuid; v_g uuid; v_h uuid; v_tt uuid; v_ad uuid;
  v_readers uuid[];
  v_loan text;
  v_ren_max integer := private.setting('max_renewals')::integer;
  v_renew_days integer := private.setting('renew_days')::integer;
  v_fpd integer := private.setting('fine_per_day')::integer;
  v_fine_k integer;
begin
  select id into v_a  from public.profiles where email = 'a.tv@student.school.edu.vn';
  select id into v_b  from public.profiles where email = 'b.lt@school.edu.vn';
  select id into v_c  from public.profiles where email = 'c.pv@student.school.edu.vn';
  select id into v_k  from public.profiles where email = 'k.nt@student.school.edu.vn';
  select id into v_g  from public.profiles where email = 'g.hv@school.edu.vn';
  select id into v_h  from public.profiles where email = 'h.lm@school.edu.vn';
  select id into v_tt from public.profiles where email = 'hoa.nt@school.edu.vn';
  select id into v_ad from public.profiles where email = 'admin@school.edu.vn';
  foreach v_loan in array array['BC0010','BC0014','BC0016','BC0019','BC0026','BC0032','BC0035','BC0038','BC0043','BC0045','BC0047'] loop
    if pg_temp.bt(v_loan) is null then raise exception 'Không tìm thấy bản sách %. Hãy kiểm tra dữ liệu sách mẫu.', v_loan; end if;
  end loop;
  if v_a is null or v_b is null or v_c is null or v_tt is null or v_k is null or v_g is null or v_h is null then
    raise exception 'Chưa có tài khoản demo. Hãy chạy supabase/seed/demo_accounts.sql trước.';
  end if;
  v_readers := array[v_a, v_b, v_c, v_k, v_g, v_h];

  -- Xóa phiếu mượn, gia hạn, đặt trước; trả sách về kệ; tạo lại 2 phiếu gốc
  -- (a.tv đang mượn BC0001 còn 5 ngày, c.pv đang mượn BC0005 quá hạn 5 ngày)
  perform private.seed_library(true);
  update public.copies set status = 'Có sẵn'
  where barcode in ('BC0010', 'BC0014', 'BC0016', 'BC0019', 'BC0026', 'BC0032', 'BC0038', 'BC0039',
                    'BC0043', 'BC0045', 'BC0047', 'BC0035', 'BC0041', 'BC0030');
  delete from public.violations where user_id = any(v_readers);
  delete from public.notifications where user_id = any(v_readers);
  delete from public.support_requests
  where user_id = any(v_readers) or lower(email) = 'phuhuynh.demo@gmail.com';

  -- c.pv: thẻ bị khóa vì đủ 3 lỗi (3 lần trả trễ trong 12 tháng, đã nộp phạt)
  update public.library_cards set status = 'Đã khóa', lock_reason = 'Đủ 3 lỗi trả sách trễ hạn',
    locked_at = now() - interval '20 days'
  where user_id = v_c and replaced_by is null and status in ('Hoạt động', 'Đã khóa');

  -- ===== SÁCH QUÁ HẠN CHƯA TRẢ =====
  -- k.nt: "Lập trình C căn bản" quá hạn 10 ngày
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, handed_by, reminded_at)
  values (v_k, 'BC0014', 'Đang mượn', 'online', now() - interval '41 days', now() - interval '41 days', true,
    now() - interval '40 days', private.end_of_day(now() - interval '10 days'), v_tt, now() - interval '13 days');
  update public.copies set status = 'Đang mượn' where barcode = 'BC0014';

  -- g.hv (giảng viên, hạn 60 ngày): "Lập trình hướng đối tượng với Java" quá hạn 2 ngày, đã xin gia hạn
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, handed_by, reminded_at)
  values (v_g, 'BC0016', 'Đang mượn', 'quầy', now() - interval '62 days', now() - interval '62 days', false,
    now() - interval '62 days', private.end_of_day(now() - interval '2 days'), v_tt, now() - interval '5 days')
  returning id into v_loan;
  update public.copies set status = 'Đang mượn' where barcode = 'BC0016';
  insert into public.renewals (loan_id, user_id, requested_at, days, old_due_date, review_reasons, auto_approved, status)
  values (v_loan, v_g, now() - interval '3 hours', v_renew_days, private.end_of_day(now() - interval '2 days'),
    array['Sách đã quá hạn trả'], false, 'Chờ duyệt');

  -- c.pv: 3 lỗi trả trễ cũ (đã nộp) giải thích vì sao thẻ bị khóa
  insert into public.violations (user_id, type, book_title, book_price, days_late, damage_pct, strike, fine_amount,
    fine_status, pay_due_at, paid_at, paid_method, confirmed_by, note, created_by, created_at)
  values
    (v_c, 'Trả trễ', 'Giải tích 1', 70000, 6, 0, true, 6000, 'Đã nộp', now() - interval '177 days',
      now() - interval '178 days', 'Tiền mặt', v_tt, 'Trả trễ 6 ngày.', v_tt, now() - interval '180 days'),
    (v_c, 'Trả trễ', 'Kinh tế vi mô', 90000, 4, 0, true, 4000, 'Đã nộp', now() - interval '87 days',
      now() - interval '89 days', 'Chuyển khoản QR', null, 'Trả trễ 4 ngày.', v_tt, now() - interval '90 days'),
    (v_c, 'Trả trễ', 'Mạng máy tính', 105000, 12, 0, true, 12000, 'Đã nộp', now() - interval '17 days',
      now() - interval '19 days', 'Tiền mặt', v_tt, 'Trả trễ 12 ngày. Đủ 3 lỗi, thẻ bị khóa quyền mượn.', v_tt, now() - interval '20 days');

  -- ===== SÁCH SẮP ĐẾN HẠN (hệ thống sẽ tự gửi thông báo nhắc hạn) =====
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, handed_by)
  values (v_b, 'BC0019', 'Đang mượn', 'online', now() - interval '59 days', now() - interval '59 days', true,
    now() - interval '58 days', private.end_of_day(now() + interval '2 days'), v_tt);
  update public.copies set status = 'Đang mượn' where barcode = 'BC0019';

  -- ===== TRẢ TRỄ, TIỀN PHẠT CHƯA NỘP =====
  -- k.nt trả "An toàn thông tin" trễ 8 ngày, 2 ngày trước; phạt 8.000 đ, hạn nộp còn 3 ngày
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, returned_at, return_condition, handed_by, received_by, reminded_at)
  values (v_k, 'BC0026', 'Đã trả', 'online', now() - interval '41 days', now() - interval '41 days', true,
    now() - interval '40 days', private.end_of_day(now() - interval '10 days'), now() - interval '2 days', 'Tốt',
    v_tt, v_tt, now() - interval '13 days')
  returning id into v_loan;
  v_fine_k := least(8 * v_fpd, pg_temp.bp('BC0026'));
  insert into public.violations (user_id, loan_id, type, book_title, book_price, days_late, damage_pct, strike,
    fine_amount, fine_status, pay_due_at, note, created_by, created_at)
  values (v_k, v_loan, 'Trả trễ', pg_temp.bt('BC0026'), pg_temp.bp('BC0026'), 8, 0, true, v_fine_k, 'Chưa nộp',
    private.end_of_day(now() + interval '3 days'), 'Trả trễ 8 ngày, tính khi nhận sách trả.', v_tt, now() - interval '2 days');

  -- a.tv: một lần trả trễ 3 ngày tháng trước, đã nộp phạt bằng QR (1 lỗi, vẫn mượn bình thường)
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, returned_at, return_condition, handed_by, received_by)
  values (v_a, 'BC0032', 'Đã trả', 'online', now() - interval '66 days', now() - interval '66 days', true,
    now() - interval '65 days', private.end_of_day(now() - interval '35 days'), now() - interval '32 days', 'Tốt', v_tt, v_tt)
  returning id into v_loan;
  insert into public.violations (user_id, loan_id, type, book_title, book_price, days_late, damage_pct, strike,
    fine_amount, fine_status, pay_due_at, paid_at, paid_method, note, created_by, created_at)
  values (v_a, v_loan, 'Trả trễ', pg_temp.bt('BC0032'), pg_temp.bp('BC0032'), 3, 0, true, least(3 * v_fpd, pg_temp.bp('BC0032')), 'Đã nộp',
    private.end_of_day(now() - interval '29 days'), now() - interval '31 days', 'Chuyển khoản QR',
    'Trả trễ 3 ngày.', v_tt, now() - interval '32 days');

  -- ===== SÁCH HƯ HỎNG =====
  -- h.lm (cán bộ) làm hỏng nhẹ "Cha giàu cha nghèo": rách bìa, phạt 40% = 39.200 đ, đã nộp tiền mặt
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, returned_at, return_condition, handed_by, received_by)
  values (v_h, 'BC0043', 'Đã trả', 'quầy', now() - interval '26 days', now() - interval '26 days', false,
    now() - interval '26 days', private.end_of_day(now() + interval '4 days'), now() - interval '6 days', 'Hỏng nhẹ', v_tt, v_tt)
  returning id into v_loan;
  update public.copies set status = 'Hỏng' where barcode = 'BC0043';
  insert into public.violations (user_id, loan_id, type, book_title, book_price, days_late, damage_pct, strike,
    fine_amount, fine_status, pay_due_at, paid_at, paid_method, confirmed_by, note, created_by, created_at)
  values (v_h, v_loan, 'Hỏng nhẹ', pg_temp.bt('BC0043'), pg_temp.bp('BC0043'), 0, 40, false, round(pg_temp.bp('BC0043') * 0.4)::integer, 'Đã nộp',
    private.end_of_day(now() - interval '3 days'), now() - interval '6 days', 'Tiền mặt', v_tt,
    'Rách bìa trước, bung gáy khoảng 10 trang.', v_tt, now() - interval '6 days');

  -- b.lt (giảng viên) làm hỏng nặng "Lược sử thời gian": ướt nước, phạt 100% = 115.000 đ, CHƯA nộp
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, returned_at, return_condition, handed_by, received_by)
  values (v_b, 'BC0045', 'Đã trả', 'online', now() - interval '31 days', now() - interval '31 days', true,
    now() - interval '30 days', private.end_of_day(now() + interval '30 days'), now() - interval '1 day', 'Hỏng nặng', v_tt, v_tt)
  returning id into v_loan;
  update public.copies set status = 'Hỏng' where barcode = 'BC0045';
  insert into public.violations (user_id, loan_id, type, book_title, book_price, days_late, damage_pct, strike,
    fine_amount, fine_status, pay_due_at, note, created_by, created_at)
  values (v_b, v_loan, 'Hỏng nặng', pg_temp.bt('BC0045'), pg_temp.bp('BC0045'), 0, 100, false, pg_temp.bp('BC0045'), 'Chưa nộp',
    private.end_of_day(now() + interval '5 days'), 'Sách bị ướt nước, nhòe chữ nhiều trang, không phục hồi được.',
    v_tt, now() - interval '1 day');

  -- ===== MẤT SÁCH =====
  -- g.hv báo mất "Sapiens: Lược sử loài người", phạt 100% = 189.000 đ, đã nộp QR; bản sách chuyển sang Mất
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, returned_at, return_condition, handed_by, received_by)
  values (v_g, 'BC0047', 'Đã trả', 'online', now() - interval '45 days', now() - interval '45 days', true,
    now() - interval '44 days', private.end_of_day(now() + interval '16 days'), now() - interval '9 days', 'Mất', v_tt, v_tt)
  returning id into v_loan;
  update public.copies set status = 'Mất' where barcode = 'BC0047';
  insert into public.violations (user_id, loan_id, type, book_title, book_price, days_late, damage_pct, strike,
    fine_amount, fine_status, pay_due_at, reported_at, paid_at, paid_method, note, created_by, created_at)
  values (v_g, v_loan, 'Mất sách', pg_temp.bt('BC0047'), pg_temp.bp('BC0047'), 0, 100, false, pg_temp.bp('BC0047'), 'Đã nộp',
    private.end_of_day(now() - interval '6 days'), now() - interval '9 days', now() - interval '8 days',
    'Chuyển khoản QR', 'Bạn đọc báo làm mất sách khi đi công tác.', v_tt, now() - interval '9 days');

  -- ===== GIA HẠN CHỜ DUYỆT VÌ CÓ NGƯỜI ĐẶT TRƯỚC + HÀNG ĐỢI ĐẶT TRƯỚC =====
  -- h.lm đang mượn bản duy nhất cho mượn của "Kinh tế vi mô" (bản kia chỉ đọc tại chỗ)
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved,
    borrow_date, due_date, handed_by)
  values (v_h, 'BC0010', 'Đang mượn', 'online', now() - interval '24 days', now() - interval '24 days', true,
    now() - interval '24 days', private.end_of_day(now() + interval '6 days'), v_tt)
  returning id into v_loan;
  update public.copies set status = 'Đang mượn' where barcode = 'BC0010';
  -- b.lt xếp hàng chờ "Kinh tế vi mô"
  insert into public.reservations (user_id, title_id, status, created_at)
  values (v_b, 'T006', 'Đang chờ', now() - interval '2 days');
  -- h.lm xin gia hạn nhưng đầu sách có người đặt trước nên chuyển thủ thư
  insert into public.renewals (loan_id, user_id, requested_at, days, old_due_date, review_reasons, auto_approved, status)
  values (v_loan, v_h, now() - interval '5 hours', v_renew_days, private.end_of_day(now() + interval '6 days'),
    array['Đầu sách đang có người đặt trước'], false, 'Chờ duyệt');

  -- ===== YÊU CẦU MƯỢN CHỜ THỦ THƯ DUYỆT =====
  -- k.nt xin mượn "Đắc nhân tâm" nhưng đang có sách quá hạn và còn tiền phạt chưa nộp
  insert into public.loans (user_id, barcode, status, source, requested_at, auto_approved, review_reasons, hold_until)
  values (v_k, 'BC0038', 'Chờ duyệt', 'online', now() - interval '1 hour', false,
    array['Còn ' || private.fmt_money(v_fine_k) || ' tiền phạt chưa nộp', 'Đang có sách quá hạn chưa trả'],
    now() + make_interval(hours => private.setting('hold_hours')::integer) - interval '1 hour');
  update public.copies set status = 'Đã giữ' where barcode = 'BC0038';

  -- ===== SÁCH ĐÃ DUYỆT, CHỜ BẠN ĐỌC ĐẾN QUẦY NHẬN =====
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved, hold_until)
  values (v_h, 'BC0035', 'Đã duyệt', 'online', now() - interval '3 hours', now() - interval '3 hours', true,
    now() + make_interval(hours => private.setting('hold_hours')::integer) - interval '3 hours');
  update public.copies set status = 'Đã giữ' where barcode = 'BC0035';

  -- ===== LIÊN HỆ THỦ THƯ =====
  insert into public.support_requests (user_id, full_name, email, topic, subject, message, status, reply, replied_by,
    replied_at, created_at, updated_at)
  values
    (v_k, 'Nguyễn Thị Kim', 'k.nt@student.school.edu.vn', 'Vi phạm, tiền phạt', 'Hỏi về khoản phạt trả trễ',
      'Em trả sách ' || pg_temp.bt('BC0026') || ' trễ 8 ngày, cho em hỏi nộp phạt ở đâu và nộp xong thì bao lâu được mượn lại ạ?',
      'Chờ xử lý', null, null, null, now() - interval '50 minutes', now() - interval '50 minutes'),
    (v_a, 'Trần Văn A', 'a.tv@student.school.edu.vn', 'Thẻ thư viện', 'Nhận thẻ in ở đâu?',
      'Thẻ của em đã hoạt động trên web, em muốn nhận thẻ in thì đến phòng nào ạ?',
      'Đã trả lời', 'Bạn đến quầy thủ thư tầng 1, mang theo thẻ sinh viên. Giờ làm việc: thứ 2 – thứ 6, 07:30–17:30.',
      v_tt, now() - interval '3 days', now() - interval '4 days', now() - interval '3 days'),
    (null, 'Phụ huynh Trần Văn Bảo', 'phuhuynh.demo@gmail.com', 'Khác', 'Thư viện có mở cửa cuối tuần không?',
      'Cho tôi hỏi thư viện có mở cửa thứ 7 cho người ngoài trường đọc tại chỗ không?',
      'Đã đóng', 'Thư viện mở cửa thứ 7 từ 08:00 đến 16:00, chỉ phục vụ bạn đọc có thẻ của trường.',
      v_tt, now() - interval '8 days', now() - interval '9 days', now() - interval '8 days');

  -- ===== THÔNG BÁO CHO BẠN ĐỌC =====
  insert into public.notifications (user_id, message, is_read, created_at) values
    (v_k, 'Sách "' || pg_temp.bt('BC0014') || '" (mã vạch BC0014) đã quá hạn trả. Vui lòng trả sách sớm để tránh phát sinh thêm tiền phạt.', false, now() - interval '9 days'),
    (v_k, 'Phát sinh vi phạm Trả trễ 8 ngày với sách "' || pg_temp.bt('BC0026') || '". Tiền phạt ' || private.fmt_money(v_fine_k) || ', hạn nộp ' ||
      private.fmt_date(private.end_of_day(now() + interval '3 days')) || '.', false, now() - interval '2 days'),
    (v_k, 'Yêu cầu mượn "' || pg_temp.bt('BC0038') || '" chưa tự duyệt được (Còn ' || private.fmt_money(v_fine_k) || ' tiền phạt chưa nộp; Đang có sách quá hạn chưa trả) và đã chuyển thủ thư xem xét.', false, now() - interval '1 hour'),
    (v_b, 'Phát sinh vi phạm Hỏng nặng với sách "' || pg_temp.bt('BC0045') || '". Tiền phạt ' || private.fmt_money(pg_temp.bp('BC0045')) || ', hạn nộp ' ||
      private.fmt_date(private.end_of_day(now() + interval '5 days')) || '.', false, now() - interval '1 day'),
    (v_b, 'Bạn đã đặt trước "' || pg_temp.bt('BC0010') || '". Hệ thống sẽ giữ sách 48 giờ và báo cho bạn khi đến lượt.', true, now() - interval '2 days'),
    (v_c, 'Thẻ thư viện bị khóa quyền mượn: Đủ 3 lỗi trả sách trễ hạn.', true, now() - interval '20 days'),
    (v_g, 'Đơn gia hạn sách "' || pg_temp.bt('BC0016') || '" chưa tự duyệt được (Sách đã quá hạn trả) và đã chuyển thủ thư xem xét.', false, now() - interval '3 hours'),
    (v_g, 'Đã ghi nhận nộp phạt ' || private.fmt_money(pg_temp.bp('BC0047')) || ' cho vi phạm Mất sách "' || pg_temp.bt('BC0047') || '".', true, now() - interval '8 days'),
    (v_h, 'Yêu cầu mượn "' || pg_temp.bt('BC0035') || '" đã được hệ thống tự duyệt. Hãy đến quầy nhận sách trong 48 giờ.', false, now() - interval '3 hours'),
    (v_h, 'Đơn gia hạn sách "' || pg_temp.bt('BC0010') || '" chưa tự duyệt được (Đầu sách đang có người đặt trước) và đã chuyển thủ thư xem xét.', false, now() - interval '5 hours'),
    (v_a, 'Thủ thư đã trả lời liên hệ "Nhận thẻ in ở đâu?".', true, now() - interval '3 days');

  -- ===== NHẬT KÝ THAO TÁC (trang Nhật ký của quản trị viên) =====
  insert into public.activity_logs (at, user_id, actor_id, action, detail, ip, device, ok) values
    (now() - interval '9 days', v_g, v_tt, 'Ghi nhận vi phạm', 'Mất sách "' || pg_temp.bt('BC0047') || '" – ' || private.fmt_money(pg_temp.bp('BC0047')), '113.161.72.15', 'Chrome / Windows', true),
    (now() - interval '8 days', v_g, v_g, 'Thanh toán phạt', private.fmt_money(pg_temp.bp('BC0047')) || ' – Chuyển khoản QR', '27.72.104.9', 'Safari / iOS', true),
    (now() - interval '6 days', v_h, v_tt, 'Nhận sách trả', 'BC0043 "' || pg_temp.bt('BC0043') || '" – Hỏng nhẹ 40%, phạt ' || private.fmt_money(round(pg_temp.bp('BC0043') * 0.4)::integer), '113.161.72.15', 'Chrome / Windows', true),
    (now() - interval '6 days', v_h, v_tt, 'Xác nhận nộp phạt', private.fmt_money(round(pg_temp.bp('BC0043') * 0.4)::integer) || ' – Tiền mặt', '113.161.72.15', 'Chrome / Windows', true),
    (now() - interval '2 days', v_k, v_tt, 'Nhận sách trả', 'BC0026 "' || pg_temp.bt('BC0026') || '" – trễ 8 ngày, phạt ' || private.fmt_money(v_fine_k), '113.161.72.15', 'Chrome / Windows', true),
    (now() - interval '1 day', v_b, v_tt, 'Nhận sách trả', 'BC0045 "' || pg_temp.bt('BC0045') || '" – Hỏng nặng, phạt ' || private.fmt_money(pg_temp.bp('BC0045')), '113.161.72.15', 'Chrome / Windows', true),
    (now() - interval '2 hours', v_k, null, 'Đăng nhập sai', 'k.nt@student.school.edu.vn – sai mật khẩu', '14.169.33.201', 'Chrome / Android', false),
    (now() - interval '1 hour', v_k, v_k, 'Chuyển thủ thư duyệt mượn', pg_temp.bt('BC0038') || ': Còn ' || private.fmt_money(v_fine_k) || ' tiền phạt chưa nộp; Đang có sách quá hạn chưa trả', '14.169.33.201', 'Chrome / Android', true),
    (now() - interval '50 minutes', v_k, v_k, 'Gửi liên hệ', 'Hỏi về khoản phạt trả trễ', '14.169.33.201', 'Chrome / Android', true);
end $$;

-- 3. Kiểm tra kết quả ------------------------------------------------------------------------------
select p.email, p.reader_type,
  (select count(*) from public.loans l where l.user_id = p.id and l.status = 'Đang mượn') as dang_muon,
  (select count(*) from public.loans l where l.user_id = p.id and l.status = 'Đang mượn' and l.due_date < now()) as qua_han,
  (select count(*) from public.loans l where l.user_id = p.id and l.status in ('Chờ duyệt', 'Đã duyệt')) as cho_duyet_hoac_nhan,
  (select count(*) from public.renewals r where r.user_id = p.id and r.status = 'Chờ duyệt') as gia_han_cho_duyet,
  (select coalesce(sum(fine_amount), 0) from public.violations v where v.user_id = p.id and v.fine_status = 'Chưa nộp') as phat_chua_nop,
  (select c.status from public.library_cards c where c.user_id = p.id and c.replaced_by is null order by c.requested_at desc limit 1) as the
from public.profiles p
where p.email in ('a.tv@student.school.edu.vn', 'b.lt@school.edu.vn', 'c.pv@student.school.edu.vn',
                  'k.nt@student.school.edu.vn', 'g.hv@school.edu.vn', 'h.lm@school.edu.vn')
order by p.email;
