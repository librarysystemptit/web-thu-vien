-- Giữ loại bạn đọc "Cán bộ" (Sinh viên, Giảng viên, Cán bộ).
-- Khôi phục những gì file 016 cũ (bo_loai_ban_doc_can_bo) đã gỡ nếu file đó từng được chạy.
-- Chưa từng chạy file cũ thì chạy file này cũng không thay đổi gì. Chạy lại nhiều lần vẫn an toàn.

-- 1. Hai tham số riêng của cán bộ (24 tham số)
insert into private.setting_meta (key, grp, label, unit, min_value, max_value, default_value, sort) values
  ('max_books_cb', 'A. Mượn và trả', 'Số sách mượn tối đa – cán bộ', 'cuốn', 1, 30,  5,  3),
  ('loan_days_cb', 'A. Mượn và trả', 'Thời hạn mượn – cán bộ',       'ngày', 1, 180, 30, 6)
on conflict (key) do nothing;
insert into public.app_settings (key, value, description)
select key, default_value, label from private.setting_meta where key in ('max_books_cb', 'loan_days_cb')
on conflict (key) do nothing;

-- 2. Hạn mức theo loại bạn đọc: Sinh viên (mặc định), Giảng viên (_gv), Cán bộ (_cb)
create or replace function private.reader_limit(p_user uuid, p_key text)
returns integer language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    private.setting(p_key || case (select reader_type from public.profiles where id = p_user)
                               when 'Giảng viên' then '_gv' when 'Cán bộ' then '_cb' else '' end),
    private.setting(p_key))::integer
$$;

-- 3. Quản trị viên được chọn lại loại "Cán bộ" khi tạo / sửa tài khoản
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.check_account_fields'::regproc);
  if position('''Cán bộ''' in v_def) = 0 then
    execute replace(v_def, '(''Sinh viên'', ''Giảng viên'')', '(''Sinh viên'', ''Giảng viên'', ''Cán bộ'')');
  end if;
end $$;

-- 4. Đăng ký thẻ cho cán bộ: cán bộ dùng email @school.edu.vn như giảng viên
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('private.card_review_reasons'::regproc);
  if position('Đăng ký là cán bộ' in v_def) = 0 then
    v_def := replace(v_def, 'email không phải email cán bộ của trường', 'email không phải email giảng viên của trường');
    v_def := replace(v_def,
      'elsif p_type not in (''Sinh viên'', ''Giảng viên'') then',
      'elsif p_type = ''Cán bộ'' and v_email not like ''%@school.edu.vn'' then' || E'\n' ||
      '    v := v || ''Đăng ký là cán bộ nhưng email không phải email cán bộ của trường''::text;' || E'\n' ||
      '  elsif p_type not in (''Sinh viên'', ''Giảng viên'', ''Cán bộ'') then');
    execute v_def;
  end if;
end $$;
