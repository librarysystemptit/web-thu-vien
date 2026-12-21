-- Sửa lỗi "Database error querying schema" khi đăng nhập bằng tài khoản bị khóa hoặc đã xóa.
-- Nguyên nhân: khi khóa / xóa tài khoản, hệ thống đặt auth.users.banned_until = 'infinity'.
-- Supabase Auth (viết bằng Go) không đọc được giá trị thời gian vô hạn nên báo lỗi CSDL,
-- thay vì trả về "User is banned" để web hiện thông báo "Tài khoản của bạn đã bị khóa".
-- Cách sửa: dùng một mốc rất xa (năm 2999) thay cho 'infinity'.
-- Chạy SAU các file trước. Chạy lại nhiều lần vẫn an toàn.

-- 1. Sửa các tài khoản đang bị khóa / đã xóa
update auth.users
   set banned_until = '2999-12-31 00:00:00+00'::timestamptz
 where banned_until = 'infinity'::timestamptz;

-- 2. Sửa hàm khóa tài khoản và hàm xóa tài khoản để từ nay không ghi 'infinity' nữa
do $$
declare
  f text;
  v_src text;
  v_new text;
begin
  foreach f in array array['public.admin_user_set_status(uuid,boolean,text)', 'public.admin_user_delete(uuid)'] loop
    v_src := pg_get_functiondef(f::regprocedure);
    v_new := replace(v_src, '''infinity''::timestamptz', '''2999-12-31 00:00:00+00''::timestamptz');
    if v_new <> v_src then
      execute v_new;
    end if;
  end loop;
end $$;

-- Kiểm tra sau khi chạy (phải ra 0 dòng):
-- select email from auth.users where banned_until = 'infinity'::timestamptz;
