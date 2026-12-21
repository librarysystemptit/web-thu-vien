-- Tài khoản demo cho nhóm và giảng viên (bảng "Thử nghiệm" trong báo cáo).
-- Cách dùng: Supabase Dashboard -> SQL Editor -> dán toàn bộ file -> Run.
-- Chạy SAU hai migration trong supabase/migrations. Chạy lại nhiều lần vẫn an toàn:
-- tài khoản đã có thì chỉ đặt lại mật khẩu, vai trò, trạng thái và thẻ mẫu.
-- Tài khoản được tạo thẳng trong database nên không qua bước đăng ký, không cần email thật,
-- không cần mã OTP. Chỉ dùng cho demo: KHÔNG dùng mật khẩu này cho dữ liệu thật.

-- Tên miền của tài khoản demo phải nằm trong danh sách cho phép (trigger tạo hồ sơ kiểm tra).
insert into public.allowed_signup_domains (domain)
values ('school.edu.vn'), ('student.school.edu.vn')
on conflict (domain) do nothing;

do $$
declare
  r record;
  v_id uuid;
  v_status text;
begin
  for r in
    select * from (values
      -- email,                          mật khẩu,      họ tên,              vai trò,  mã SV,   loại bạn đọc, SĐT,          đã kích hoạt, thẻ
      ('a.tv@student.school.edu.vn',     'Docgia@123',  'Trần Văn A',        'bandoc', 'SV001', 'Sinh viên',  '0901000001', true,  'Hoạt động'),
      ('b.lt@school.edu.vn',             'Docgia@123',  'Lê Thị B',          'bandoc', 'GV001', 'Giảng viên', '0901000002', true,  'Hoạt động'),
      ('e.dv@student.school.edu.vn',     'Docgia@123',  'Đỗ Văn E',          'bandoc', 'SV005', 'Sinh viên',  '0901000005', true,  'Chờ duyệt'),
      ('d.vt@student.school.edu.vn',     'Docgia@123',  'Võ Thị D',          'bandoc', 'SV004', 'Sinh viên',  '0901000004', false, null),
      ('c.pv@student.school.edu.vn',     'Docgia@123',  'Phạm Văn C',        'bandoc', 'SV003', 'Sinh viên',  '0901000003', true,  'Đã khóa'),
      ('hoa.nt@school.edu.vn',           'Thuthu@123',  'Nguyễn Thị Hoa',    'thuthu', null,    null,         '0902000001', true,  null),
      ('admin@school.edu.vn',            'Admin@123',   'Quản trị hệ thống', 'admin',  null,    null,         '0903000001', true,  null)
    ) as t(email, password, full_name, role, student_code, reader_type, phone, confirmed, card_status)
  loop
    select id into v_id from auth.users where email = r.email;

    if v_id is null then
      v_id := gen_random_uuid();
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change
      ) values (
        '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', r.email,
        extensions.crypt(r.password, extensions.gen_salt('bf')),
        case when r.confirmed then now() else null end,
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('full_name', r.full_name, 'student_code', r.student_code),
        now(), now(), '', '', '', ''
      );
      insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (
        v_id::text, v_id,
        jsonb_build_object('sub', v_id::text, 'email', r.email, 'email_verified', r.confirmed),
        'email', now(), now(), now()
      );
    else
      update auth.users
      set encrypted_password = extensions.crypt(r.password, extensions.gen_salt('bf')),
          email_confirmed_at = case when r.confirmed then coalesce(email_confirmed_at, now()) else null end,
          updated_at = now()
      where id = v_id;
    end if;

    -- Hồ sơ được trigger tạo tự động; đặt lại vai trò, trạng thái và thông tin
    v_status := case when r.confirmed then 'Hoạt động' else 'Chờ kích hoạt' end;
    update public.profiles
    set role = r.role, status = v_status, full_name = r.full_name, phone = r.phone,
        student_code = r.student_code, reader_type = r.reader_type
    where id = v_id;

    -- Thẻ mẫu: xóa thẻ cũ của tài khoản demo rồi tạo lại đúng trạng thái
    delete from public.library_cards where user_id = v_id;
    if r.card_status is not null then
      insert into public.library_cards (
        user_id, holder_name, holder_email, holder_phone, student_code, reader_type, status,
        requested_at, approved_at, issued_at, expires_at, fee, fee_paid_at, lock_reason, locked_at
      ) values (
        v_id, r.full_name, r.email, r.phone, r.student_code, r.reader_type, r.card_status,
        now() - interval '121 days',
        case when r.card_status = 'Chờ duyệt' then null else now() - interval '120 days' end,
        case when r.card_status = 'Chờ duyệt' then null else now() - interval '120 days' end,
        case when r.card_status = 'Chờ duyệt' then null else now() + interval '245 days' end,
        20000,
        case when r.card_status = 'Chờ duyệt' then null else now() - interval '120 days' end,
        case when r.card_status = 'Đã khóa' then 'Đủ 3 lỗi trả sách trễ hạn' else null end,
        case when r.card_status = 'Đã khóa' then now() - interval '2 days' else null end
      );
    end if;
  end loop;
end $$;

-- Kiểm tra kết quả
select p.email, p.role, p.status, c.id as ma_the, c.status as trang_thai_the
from public.profiles p
left join public.library_cards c on c.user_id = p.id and c.replaced_by is null
where p.email like '%school.edu.vn'
order by p.role, p.email;
