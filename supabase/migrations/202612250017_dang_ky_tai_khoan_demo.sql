-- 017: Cho phép tự đăng ký tài khoản mới bằng tên miền demo (@school.edu.vn, @student.school.edu.vn).
-- Tài khoản tạo ra ở trạng thái "Chờ kích hoạt"; mã kích hoạt hiện trên màn hình như các tài khoản demo có sẵn,
-- vì các tên miền này là email giả, không nhận được thư.
-- Chạy được nhiều lần.

create or replace function public.demo_signup(p_full_name text, p_email text, p_password text, p_student_code text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := trim(coalesce(p_full_name, ''));
  v_code text := nullif(upper(trim(coalesce(p_student_code, ''))), '');
  v_pw text := coalesce(p_password, '');
  v_id uuid := gen_random_uuid();
  v_otp jsonb;
begin
  if v_name = '' then raise exception 'Vui lòng nhập họ và tên.'; end if;
  if length(v_name) > 100 then raise exception 'Họ và tên tối đa 100 ký tự.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email chưa đúng định dạng.'; end if;
  if not private.is_demo_email(v_email) then
    raise exception 'Chức năng này chỉ dành cho email demo của trường.';
  end if;
  if length(v_pw) < 8 or v_pw !~ '[A-Za-z]' or v_pw !~ '[0-9]' then
    raise exception 'Mật khẩu phải có ít nhất 8 ký tự, gồm cả chữ và số.';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Email này đã được đăng ký.';
  end if;
  if v_code is not null and exists (
    select 1 from public.profiles where upper(student_code) = v_code and status <> 'Đã xóa'
  ) then
    raise exception 'Mã % đã có tài khoản.', v_code;
  end if;
  -- Chặn tạo hàng loạt: tối đa 30 tài khoản demo tự đăng ký mỗi giờ
  if (select count(*) from auth.users
      where raw_app_meta_data ->> 'demo_signup' = 'true' and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Hệ thống đang nhận quá nhiều đăng ký. Vui lòng thử lại sau ít phút.';
  end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pw, extensions.gen_salt('bf')), null,
    '{"provider":"email","providers":["email"],"demo_signup":true}'::jsonb,
    jsonb_build_object('full_name', v_name, 'student_code', v_code),
    now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', false),
    'email', null, now(), now());

  -- Hồ sơ do trigger on_auth_user_created_profile tạo, trạng thái "Chờ kích hoạt"
  update public.profiles set student_code = v_code where id = v_id;
  perform private.add_log(v_id, 'Đăng ký tài khoản', v_name || ' (' || v_email || ') tự đăng ký tài khoản demo');

  v_otp := public.demo_otp_request(v_email, 'activate');
  return jsonb_build_object(
    'msg', 'Đã tạo tài khoản. Nhập mã 6 chữ số hiện trên màn hình để kích hoạt.',
    'email', v_email,
    'wait_seconds', v_otp -> 'wait_seconds',
    'demo', v_otp -> 'demo'
  );
end;
$$;

revoke all on function public.demo_signup(text, text, text, text) from public;
grant execute on function public.demo_signup(text, text, text, text) to anon, authenticated;
