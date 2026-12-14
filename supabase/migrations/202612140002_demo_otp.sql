-- Mã OTP hiển thị trên màn hình cho TÀI KHOẢN DEMO (email thuộc tên miền giả school.edu.vn).
-- Tài khoản demo không có hộp thư thật nên không nhận được email. Các hàm dưới đây sinh mã,
-- trả mã về trình duyệt để hiện kèm cảnh báo "chế độ demo", rồi kiểm tra mã khi người dùng nhập.
-- Tài khoản thật (email thật) không bị ảnh hưởng: vẫn nhận mã qua email như bình thường.
-- Chạy SAU 202612050001 và 202612140001. Chạy lại nhiều lần vẫn an toàn.

create schema if not exists private;

create table if not exists private.demo_email_domains (
  domain text primary key check (domain = lower(domain) and position('@' in domain) = 0)
);
insert into private.demo_email_domains (domain)
values ('school.edu.vn'), ('student.school.edu.vn')
on conflict (domain) do nothing;

create table if not exists private.demo_otps (
  id bigint generated always as identity primary key,
  email text not null,
  purpose text not null check (purpose in ('activate', 'reset')),
  code_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts integer not null default 0,
  verified_at timestamptz,
  ticket_hash text,
  used_at timestamptz
);
create index if not exists demo_otps_email_purpose on private.demo_otps (email, purpose, created_at desc);
revoke all on private.demo_otps, private.demo_email_domains from public, anon, authenticated;

create or replace function private.sha256_hex(p_text text)
returns text language sql immutable
set search_path = pg_catalog, extensions
as $$ select encode(extensions.digest(p_text, 'sha256'), 'hex') $$;

create or replace function private.is_demo_email(p_email text)
returns boolean language sql stable security definer
set search_path = pg_catalog, private
as $$
  select exists (
    select 1 from private.demo_email_domains d
    where d.domain = lower(split_part(coalesce(p_email, ''), '@', 2))
  )
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- Sinh mã: p_purpose = 'activate' (kích hoạt tài khoản) hoặc 'reset' (quên mật khẩu)
create or replace function public.demo_otp_request(p_email text, p_purpose text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user auth.users;
  v_profile public.profiles;
  v_last timestamptz;
  v_wait integer;
  v_code text;
begin
  if p_purpose not in ('activate', 'reset') then raise exception 'Yêu cầu không hợp lệ.'; end if;
  if not private.is_demo_email(v_email) then
    raise exception 'Chỉ tài khoản demo mới được hiện mã trên màn hình. Tài khoản thật vui lòng kiểm tra email.';
  end if;

  select * into v_user from auth.users where lower(email) = v_email;
  if not found then raise exception 'Không tìm thấy tài khoản demo %.', v_email; end if;
  select * into v_profile from public.profiles where id = v_user.id;

  if p_purpose = 'activate' and v_user.email_confirmed_at is not null then
    raise exception 'Tài khoản này đã được kích hoạt. Bạn có thể đăng nhập.';
  end if;
  if p_purpose = 'reset' then
    if v_user.email_confirmed_at is null then
      raise exception 'Tài khoản chưa được kích hoạt. Vui lòng kích hoạt trước.';
    end if;
    if v_profile.role <> 'bandoc' then
      raise exception 'Tài khoản demo của thủ thư và quản trị viên không dùng chức năng quên mật khẩu.';
    end if;
  end if;

  select max(created_at) into v_last from private.demo_otps where email = v_email and purpose = p_purpose;
  if v_last is not null and v_last > now() - interval '30 seconds' then
    v_wait := greatest(1, ceil(extract(epoch from (v_last + interval '30 seconds' - now())))::integer);
    raise exception 'Vui lòng đợi % giây rồi gửi lại mã.', v_wait;
  end if;

  update private.demo_otps set used_at = now()
  where email = v_email and purpose = p_purpose and used_at is null;
  delete from private.demo_otps where created_at < now() - interval '1 day';

  v_code := lpad((floor(random() * 1000000))::integer::text, 6, '0');
  insert into private.demo_otps (email, purpose, code_hash, expires_at)
  values (v_email, p_purpose, private.sha256_hex(v_code), now() + interval '10 minutes');

  return jsonb_build_object(
    'msg', 'Đã tạo mã xác thực cho tài khoản demo ' || v_email || '.',
    'wait_seconds', 30,
    'demo', jsonb_build_object('code', v_code, 'minutes', 10, 'channel', 'email đăng ký')
  );
end;
$$;

-- Kiểm tra mã (dùng chung). Trả về id mã nếu đúng; sai thì tăng số lần nhập sai.
create or replace function private.demo_check(p_email text, p_purpose text, p_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, private
as $$
declare
  v private.demo_otps;
begin
  select * into v from private.demo_otps
  where email = p_email and purpose = p_purpose and used_at is null and verified_at is null
  order by created_at desc limit 1
  for update;
  if not found or v.expires_at <= now() then
    return jsonb_build_object('ok', false, 'msg', 'Mã đã hết hạn hoặc chưa được tạo. Vui lòng gửi lại mã.');
  end if;
  if v.attempts >= 5 then
    return jsonb_build_object('ok', false, 'msg', 'Nhập sai quá 5 lần. Vui lòng gửi lại mã mới.');
  end if;
  if v.code_hash <> private.sha256_hex(trim(coalesce(p_code, ''))) then
    update private.demo_otps set attempts = attempts + 1 where id = v.id;
    return jsonb_build_object('ok', false, 'msg', 'Mã xác thực không đúng.');
  end if;
  return jsonb_build_object('ok', true, 'id', v.id);
end;
$$;
revoke all on function private.demo_check(text, text, text) from public, anon, authenticated;

create or replace function public.demo_activate(p_email text, p_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_check jsonb;
begin
  if not private.is_demo_email(v_email) then raise exception 'Chỉ áp dụng cho tài khoản demo.'; end if;
  v_check := private.demo_check(v_email, 'activate', p_code);
  if not (v_check ->> 'ok')::boolean then return v_check; end if;

  update private.demo_otps set used_at = now(), verified_at = now() where id = (v_check ->> 'id')::bigint;
  -- Xác nhận email; trigger on_auth_user_confirmation_profile chuyển hồ sơ sang "Hoạt động"
  update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
  where lower(email) = v_email;
  return jsonb_build_object('ok', true, 'msg', 'Tài khoản đã được kích hoạt. Bạn có thể đăng nhập.');
end;
$$;

create or replace function public.demo_verify_reset(p_email text, p_code text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_check jsonb;
  v_ticket text;
begin
  if not private.is_demo_email(v_email) then raise exception 'Chỉ áp dụng cho tài khoản demo.'; end if;
  v_check := private.demo_check(v_email, 'reset', p_code);
  if not (v_check ->> 'ok')::boolean then return v_check; end if;

  v_ticket := encode(extensions.gen_random_bytes(24), 'hex');
  update private.demo_otps
  set verified_at = now(), ticket_hash = private.sha256_hex(v_ticket), expires_at = now() + interval '10 minutes'
  where id = (v_check ->> 'id')::bigint;
  return jsonb_build_object('ok', true, 'msg', 'Mã xác thực hợp lệ.', 'ticket', v_ticket);
end;
$$;

create or replace function public.demo_reset_password(p_ticket text, p_password text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v private.demo_otps;
begin
  if length(coalesce(p_password, '')) < 8 or p_password !~ '[0-9]' or p_password !~ '[A-Za-zÀ-ỹ]' then
    return jsonb_build_object('ok', false, 'msg', 'Mật khẩu phải có ít nhất 8 ký tự, gồm cả chữ và số.');
  end if;
  select * into v from private.demo_otps
  where purpose = 'reset' and ticket_hash = private.sha256_hex(coalesce(p_ticket, ''))
    and verified_at is not null and used_at is null and expires_at > now()
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'msg', 'Phiên xác thực không hợp lệ hoặc đã hết hạn. Vui lòng thực hiện lại từ đầu.');
  end if;
  update private.demo_otps set used_at = now() where id = v.id;
  update auth.users
  set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
  where lower(email) = v.email;
  return jsonb_build_object('ok', true, 'msg', 'Đã đặt lại mật khẩu. Bạn có thể đăng nhập bằng mật khẩu mới.');
end;
$$;

revoke all on function public.demo_otp_request(text, text) from public;
revoke all on function public.demo_activate(text, text) from public;
revoke all on function public.demo_verify_reset(text, text) from public;
revoke all on function public.demo_reset_password(text, text) from public;
grant execute on function public.demo_otp_request(text, text) to anon, authenticated;
grant execute on function public.demo_activate(text, text) to anon, authenticated;
grant execute on function public.demo_verify_reset(text, text) to anon, authenticated;
grant execute on function public.demo_reset_password(text, text) to anon, authenticated;
