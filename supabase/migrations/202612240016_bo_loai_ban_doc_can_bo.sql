-- Bỏ loại bạn đọc "Cán bộ": hệ thống chỉ còn hai loại bạn đọc là Sinh viên và Giảng viên.
-- Chạy SAU các file trước. Chạy lại nhiều lần vẫn an toàn.

-- 1. Tài khoản đang là "Cán bộ" (nếu có) chuyển thành "Giảng viên"
update public.profiles set reader_type = 'Giảng viên', updated_at = now() where reader_type = 'Cán bộ';
update public.library_cards set reader_type = 'Giảng viên', updated_at = now() where reader_type = 'Cán bộ';

-- 2. Bỏ 2 tham số riêng của cán bộ (còn 22 tham số)
delete from public.app_settings where key in ('max_books_cb', 'loan_days_cb');
delete from private.setting_meta where key in ('max_books_cb', 'loan_days_cb');

-- 3. Hạn mức theo loại bạn đọc: chỉ còn Sinh viên (mặc định) và Giảng viên (_gv)
create or replace function private.reader_limit(p_user uuid, p_key text)
returns integer language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    private.setting(p_key || case (select reader_type from public.profiles where id = p_user)
                               when 'Giảng viên' then '_gv' else '' end),
    private.setting(p_key))::integer
$$;

-- 4. Kiểm tra loại bạn đọc khi quản trị viên tạo / sửa tài khoản; sửa câu lý do chờ duyệt thẻ
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.check_account_fields'::regproc);
  if position('''Cán bộ''' in v_def) > 0 then
    execute replace(v_def, '(''Sinh viên'', ''Giảng viên'', ''Cán bộ'')', '(''Sinh viên'', ''Giảng viên'')');
  end if;
  v_def := pg_get_functiondef('private.card_review_reasons'::regproc);
  if position('email cán bộ của trường' in v_def) > 0 then
    execute replace(v_def, 'email cán bộ của trường', 'email giảng viên của trường');
  end if;
end $$;
