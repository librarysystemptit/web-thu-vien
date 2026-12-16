-- Phần quản trị viên và phần còn lại của bạn đọc:
--   quản lý tài khoản (tạo, sửa, khóa, xóa mềm, đặt lại mật khẩu tạm, bắt buộc đổi ở lần đăng nhập đầu),
--   phân quyền (ma trận theo nhóm và theo từng tài khoản, kiểm tra ở cả máy chủ),
--   tham số hệ thống, trang tổng quan, báo cáo (quá hạn, bạn đọc, mượn trả, vi phạm, báo cáo tháng của thủ thư),
--   nhật ký đăng nhập/đăng xuất, phục hồi dữ liệu từ bản sao lưu, đặt trước sách (hàng đợi).
-- Chạy SAU 202612140007_counter_return_report.sql. Chạy lại nhiều lần vẫn an toàn.

alter table public.profiles add column if not exists must_change_password boolean not null default false;
alter table public.profiles add column if not exists deleted_at timestamptz;
alter table public.reservations add column if not exists loan_id text references public.loans (id) on delete set null;
alter table public.reservations add column if not exists updated_at timestamptz;

insert into public.app_settings (key, value, description) values
  ('max_reservations', 3, 'Số đầu sách được đặt trước cùng lúc')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Tham số hệ thống
-- ---------------------------------------------------------------------------
create table if not exists private.setting_meta (
  key text primary key,
  grp text not null,
  label text not null,
  unit text not null default '',
  min_value numeric not null,
  max_value numeric not null,
  default_value numeric not null,
  sort integer not null
);

insert into private.setting_meta (key, grp, label, unit, min_value, max_value, default_value, sort) values
  ('max_books',          'A. Mượn và trả',     'Số sách mượn tối đa',                 'cuốn',  1, 20,     5,     1),
  ('loan_days',          'A. Mượn và trả',     'Thời hạn mượn chuẩn',                 'ngày',  1, 120,    30,    2),
  ('max_renewals',       'A. Mượn và trả',     'Số lần gia hạn tối đa',               'lần',   0, 5,      1,     3),
  ('renew_days',         'A. Mượn và trả',     'Số ngày mỗi lần gia hạn',             'ngày',  1, 60,     14,    4),
  ('hold_hours',         'A. Mượn và trả',     'Thời gian giữ sách chờ nhận',         'giờ',   1, 168,    48,    5),
  ('max_reservations',   'A. Mượn và trả',     'Số đầu sách được đặt trước cùng lúc', 'đầu sách', 0, 10, 3,     6),
  ('fine_per_day',       'B. Vi phạm và phạt', 'Đơn giá phạt trả trễ (0 = không phạt tiền)', 'đ/cuốn/ngày', 0, 50000, 1000, 1),
  ('late_as_lost_days',  'B. Vi phạm và phạt', 'Trễ quá số ngày này thì xử lý như mất sách', 'ngày', 1, 365, 30, 2),
  ('damage_light_min',   'B. Vi phạm và phạt', 'Phạt hỏng nhẹ thấp nhất',             '% giá bìa', 0, 100, 30,  3),
  ('damage_light_max',   'B. Vi phạm và phạt', 'Phạt hỏng nhẹ cao nhất',              '% giá bìa', 0, 100, 50,  4),
  ('max_strikes',        'B. Vi phạm và phạt', 'Số lỗi tối đa trước khi khóa quyền mượn', 'lỗi', 1, 10,   3,     5),
  ('strike_valid_months','B. Vi phạm và phạt', 'Hiệu lực của lỗi',                    'tháng', 1, 36,     12,    6),
  ('fine_pay_days',      'B. Vi phạm và phạt', 'Hạn nộp phạt',                        'ngày',  1, 30,     3,     7),
  ('remind_days_before', 'C. Thông báo',       'Nhắc trước hạn trả',                  'ngày',  0, 14,     3,     1),
  ('card_fee',           'D. Tài khoản và thẻ','Phí làm thẻ',                         'đ',     0, 500000, 20000, 1),
  ('card_reissue_fee',   'D. Tài khoản và thẻ','Phí cấp lại thẻ',                     'đ',     0, 500000, 20000, 2),
  ('card_pickup_days',   'D. Tài khoản và thẻ','Hạn thanh toán, nhận thẻ sau khi đăng ký', 'ngày', 1, 30, 7,     3),
  ('card_valid_days',    'D. Tài khoản và thẻ','Thời hạn dùng thẻ',                   'ngày',  30, 1825,  365,   4)
on conflict (key) do update set grp = excluded.grp, label = excluded.label, unit = excluded.unit,
  min_value = excluded.min_value, max_value = excluded.max_value, default_value = excluded.default_value, sort = excluded.sort;

insert into public.app_settings (key, value, description)
select key, default_value, label from private.setting_meta
on conflict (key) do nothing;

create or replace function public.settings_get()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', m.key, 'group', m.grp, 'label', m.label, 'unit', m.unit,
    'min', m.min_value, 'max', m.max_value, 'default', m.default_value,
    'value', coalesce(s.value, m.default_value)) order by m.grp, m.sort), '[]'::jsonb)
  from private.setting_meta m left join public.app_settings s on s.key = m.key
$$;

create or replace function public.settings_save(p_values jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  m record;
  v numeric;
  v_changes text[] := '{}';
  v_old numeric;
begin
  perform private.require_admin();
  if jsonb_typeof(p_values) is distinct from 'object' then raise exception 'Dữ liệu tham số không hợp lệ.'; end if;
  for m in select * from private.setting_meta order by grp, sort loop
    continue when not (p_values ? m.key);
    begin
      v := (p_values->>m.key)::numeric;
    exception when others then
      raise exception '%: phải là số.', m.label;
    end;
    if v is null or v <> trunc(v) then raise exception '%: phải là số nguyên.', m.label; end if;
    if v < m.min_value or v > m.max_value then
      raise exception '%', format('%s: phải từ %s đến %s %s.', m.label, m.min_value, m.max_value, m.unit);
    end if;
  end loop;
  if coalesce((p_values->>'damage_light_min')::numeric, private.setting('damage_light_min'))
     > coalesce((p_values->>'damage_light_max')::numeric, private.setting('damage_light_max')) then
    raise exception 'Phạt hỏng nhẹ thấp nhất không được lớn hơn mức cao nhất.';
  end if;
  for m in select * from private.setting_meta order by grp, sort loop
    continue when not (p_values ? m.key);
    v := (p_values->>m.key)::numeric;
    select value into v_old from public.app_settings where key = m.key;
    if v_old is distinct from v then
      insert into public.app_settings (key, value, description) values (m.key, v, m.label)
      on conflict (key) do update set value = excluded.value;
      v_changes := v_changes || (m.label || ': ' || coalesce(v_old::text, '—') || ' → ' || v);
    end if;
  end loop;
  if cardinality(v_changes) > 0 then
    perform private.add_log(null, 'Cập nhật tham số', array_to_string(v_changes, '; '));
  end if;
  return jsonb_build_object('changed', cardinality(v_changes), 'settings', public.settings_get());
end;
$$;

create or replace function public.settings_reset()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  update public.app_settings s set value = m.default_value from private.setting_meta m where m.key = s.key;
  perform private.add_log(null, 'Khôi phục tham số mặc định', 'Đưa mọi tham số về giá trị mặc định');
  return public.settings_get();
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Phân quyền: ma trận theo nhóm (thủ thư, bạn đọc) và điều chỉnh riêng cho từng tài khoản.
--    Quản trị viên luôn có mọi quyền. Quyền được kiểm tra ở máy chủ trong private.require_staff().
-- ---------------------------------------------------------------------------
create table if not exists private.perm_modules (
  module text primary key,
  role text not null check (role in ('thuthu', 'bandoc')),
  label text not null,
  view_label text,
  edit_label text,
  approve_label text,
  sort integer not null
);

insert into private.perm_modules (module, role, label, view_label, edit_label, approve_label, sort) values
  ('the',        'thuthu', 'Thẻ thư viện và đăng ký bạn đọc', 'Xem danh sách thẻ', 'Cấp thẻ tại quầy, cấp lại, xác nhận nhận thẻ', 'Duyệt, từ chối, khóa, mở khóa thẻ', 1),
  ('muon_tra',   'thuthu', 'Mượn, trả và gia hạn',            'Xem yêu cầu, tra phiếu', 'Cho mượn tại quầy, giao sách, nhận sách trả', 'Duyệt, từ chối yêu cầu mượn và gia hạn', 2),
  ('vi_pham',    'thuthu', 'Vi phạm và tiền phạt',            'Xem vi phạm', 'Ghi nhận vi phạm', 'Xác nhận thu tiền, mở khóa quyền mượn', 3),
  ('sach',       'thuthu', 'Dữ liệu sách',                    'Xem kho sách', 'Thêm, sửa đầu sách và bản sách', 'Xóa đầu sách', 4),
  ('thong_bao',  'thuthu', 'Tin tức, thông báo',              'Xem tin đã đăng', 'Đăng, sửa tin', 'Xóa tin', 5),
  ('bao_cao',    'thuthu', 'Báo cáo thống kê',                'Xem, in báo cáo tháng', null, null, 6),
  ('nhat_ky',    'thuthu', 'Nhật ký thao tác',                'Xem nhật ký', null, null, 7),
  ('muon_online','bandoc', 'Mượn sách trực tuyến',            'Xem sách đang mượn, lịch sử', 'Gửi yêu cầu mượn, gia hạn, đặt trước', null, 1),
  ('tai_lieu_so','bandoc', 'Tài liệu số',                     'Đọc tài liệu số', null, null, 2)
on conflict (module) do update set role = excluded.role, label = excluded.label, view_label = excluded.view_label,
  edit_label = excluded.edit_label, approve_label = excluded.approve_label, sort = excluded.sort;

create table if not exists public.role_permissions (
  role text not null check (role in ('thuthu', 'bandoc')),
  module text not null,
  can_view boolean not null default true,
  can_edit boolean not null default true,
  can_approve boolean not null default true,
  primary key (role, module)
);
create table if not exists public.user_permissions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  module text not null,
  can_view boolean not null,
  can_edit boolean not null,
  can_approve boolean not null,
  primary key (user_id, module)
);
alter table public.role_permissions enable row level security;
alter table public.user_permissions enable row level security;
revoke all on public.role_permissions, public.user_permissions from anon, authenticated;

insert into public.role_permissions (role, module, can_view, can_edit, can_approve)
select role, module, true, edit_label is not null, approve_label is not null from private.perm_modules
on conflict (role, module) do nothing;

-- Hàm RPC nào thuộc mô-đun nào, cần quyền gì
create table if not exists private.rpc_perms (
  fn text primary key,
  module text not null,
  action text not null check (action in ('view', 'edit', 'approve'))
);
insert into private.rpc_perms (fn, module, action) values
  ('card_list', 'the', 'view'), ('card_register_counter', 'the', 'edit'), ('card_reissue', 'the', 'edit'),
  ('card_confirm_pickup', 'the', 'edit'), ('card_approve', 'the', 'approve'), ('card_reject', 'the', 'approve'),
  ('card_lock', 'the', 'approve'), ('card_unlock', 'the', 'approve'),
  ('loan_desk', 'muon_tra', 'view'), ('counter_lookup', 'muon_tra', 'view'), ('return_lookup', 'muon_tra', 'view'),
  ('counter_borrow', 'muon_tra', 'edit'), ('loan_return', 'muon_tra', 'edit'), ('loan_handover', 'muon_tra', 'edit'),
  ('loan_approve', 'muon_tra', 'approve'), ('loan_reject', 'muon_tra', 'approve'), ('renewal_decide', 'muon_tra', 'approve'),
  ('violation_list', 'vi_pham', 'view'), ('violation_create', 'vi_pham', 'edit'),
  ('violation_confirm_paid', 'vi_pham', 'approve'), ('violation_clear_strikes', 'vi_pham', 'approve'),
  ('title_create', 'sach', 'edit'), ('title_update', 'sach', 'edit'), ('copy_add', 'sach', 'edit'),
  ('copy_set_status', 'sach', 'edit'), ('title_delete', 'sach', 'approve'),
  ('announcement_save', 'thong_bao', 'edit'), ('announcement_delete', 'thong_bao', 'approve'),
  ('report_month', 'bao_cao', 'view'), ('activity_log_list', 'nhat_ky', 'view')
on conflict (fn) do update set module = excluded.module, action = excluded.action;

create or replace function private.perm_row(p_user uuid, p_module text)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  u public.user_permissions;
  r public.role_permissions;
  m private.perm_modules;
begin
  select * into m from private.perm_modules where module = p_module;
  select role into v_role from public.profiles where id = p_user and status = 'Hoạt động';
  if v_role = 'admin' then
    return jsonb_build_object('view', true, 'edit', m.edit_label is not null, 'approve', m.approve_label is not null, 'source', 'admin');
  end if;
  if v_role is null or v_role <> m.role then
    return jsonb_build_object('view', false, 'edit', false, 'approve', false, 'source', 'role');
  end if;
  select * into u from public.user_permissions where user_id = p_user and module = p_module;
  if found then
    return jsonb_build_object('view', u.can_view, 'edit', u.can_view and u.can_edit, 'approve', u.can_view and u.can_approve, 'source', 'user');
  end if;
  select * into r from public.role_permissions where role = v_role and module = p_module;
  if not found then
    return jsonb_build_object('view', true, 'edit', m.edit_label is not null, 'approve', m.approve_label is not null, 'source', 'default');
  end if;
  return jsonb_build_object('view', r.can_view, 'edit', r.can_view and r.can_edit, 'approve', r.can_view and r.can_approve, 'source', 'role');
end;
$$;

create or replace function private.has_perm(p_user uuid, p_module text, p_action text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$ select coalesce((private.perm_row(p_user, p_module) ->> p_action)::boolean, false) $$;

-- Mọi RPC của thủ thư đều gọi hàm này. Hàm tìm tên RPC đang gọi trong ngữ cảnh thực thi
-- rồi đối chiếu bảng private.rpc_perms, nên đổi quyền có hiệu lực ngay ở máy chủ.
create or replace function private.require_staff()
returns void language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_ctx text;
  v_fn text;
  p private.rpc_perms;
  m private.perm_modules;
begin
  if not public.current_user_is_staff() then
    raise exception 'Chỉ thủ thư mới thực hiện được thao tác này.';
  end if;
  if public.current_user_is_admin() then return; end if;
  get diagnostics v_ctx = pg_context;
  select (regexp_match(t.line, 'function (?:public\.)?([a-z_0-9]+)\('))[1] into v_fn
  from unnest(string_to_array(v_ctx, E'\n')) with ordinality as t(line, n)
  where t.n > 1 and t.line ~ 'PL/pgSQL function' and t.line !~ 'function private\.'
  order by t.n limit 1;
  select * into p from private.rpc_perms where fn = v_fn;
  if not found then return; end if;
  if not private.has_perm(auth.uid(), p.module, p.action) then
    select * into m from private.perm_modules where module = p.module;
    raise exception '%', format('Tài khoản của bạn chưa được cấp quyền "%s" ở mục %s. Liên hệ quản trị viên.',
      case p.action when 'view' then m.view_label when 'edit' then m.edit_label else m.approve_label end, m.label);
  end if;
end;
$$;

-- Bạn đọc gửi yêu cầu mượn, gia hạn, đặt trước: kiểm tra quyền "muon_online"
create or replace function private.check_reader_request()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is not null and auth.uid() = new.user_id
     and exists (select 1 from public.profiles where id = new.user_id and role = 'bandoc')
     and not private.has_perm(new.user_id, 'muon_online', 'edit') then
    raise exception 'Tài khoản của bạn hiện chưa được gửi yêu cầu mượn, gia hạn hoặc đặt trước. Vui lòng liên hệ thư viện.';
  end if;
  return new;
end;
$$;
drop trigger if exists loans_check_reader_perm on public.loans;
create trigger loans_check_reader_perm before insert on public.loans for each row execute function private.check_reader_request();
drop trigger if exists renewals_check_reader_perm on public.renewals;
create trigger renewals_check_reader_perm before insert on public.renewals for each row execute function private.check_reader_request();
drop trigger if exists reservations_check_reader_perm on public.reservations;
create trigger reservations_check_reader_perm before insert on public.reservations for each row execute function private.check_reader_request();

create or replace function public.my_permissions()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_role text;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if v_role is null then return '{}'::jsonb; end if;
  return coalesce((select jsonb_object_agg(m.module, private.perm_row(auth.uid(), m.module))
    from private.perm_modules m), '{}'::jsonb);
end;
$$;

create or replace function public.permissions_get()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  return jsonb_build_object(
    'modules', (select jsonb_agg(jsonb_build_object('module', module, 'role', role, 'label', label,
        'viewLabel', view_label, 'editLabel', edit_label, 'approveLabel', approve_label) order by role desc, sort)
      from private.perm_modules),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'module', module,
        'view', can_view, 'edit', can_edit, 'approve', can_approve)) from public.role_permissions), '[]'::jsonb),
    'users', coalesce((select jsonb_agg(jsonb_build_object('userId', u.user_id, 'name', p.full_name, 'email', p.email,
        'role', p.role, 'module', u.module, 'view', u.can_view, 'edit', u.can_edit, 'approve', u.can_approve)
        order by p.full_name, u.module)
      from public.user_permissions u join public.profiles p on p.id = u.user_id), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'email', email, 'role', role) order by role desc, full_name)
      from public.profiles where role in ('thuthu', 'bandoc') and status <> 'Đã xóa'), '[]'::jsonb)
  );
end;
$$;

-- p_matrix: { "the": {"view":true,"edit":true,"approve":false}, ... }
create or replace function public.permissions_save(p_role text, p_matrix jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare m private.perm_modules; e jsonb; v_list text[] := '{}';
begin
  perform private.require_admin();
  if p_role not in ('thuthu', 'bandoc') then raise exception 'Nhóm tài khoản không hợp lệ.'; end if;
  for m in select * from private.perm_modules where role = p_role loop
    e := p_matrix -> m.module;
    continue when e is null;
    insert into public.role_permissions (role, module, can_view, can_edit, can_approve)
    values (p_role, m.module, coalesce((e->>'view')::boolean, false),
            m.edit_label is not null and coalesce((e->>'edit')::boolean, false),
            m.approve_label is not null and coalesce((e->>'approve')::boolean, false))
    on conflict (role, module) do update set can_view = excluded.can_view, can_edit = excluded.can_edit, can_approve = excluded.can_approve;
    v_list := v_list || (m.label || ': ' || concat_ws('/',
      case when (e->>'view')::boolean then 'xem' end,
      case when m.edit_label is not null and (e->>'edit')::boolean then 'thêm-sửa' end,
      case when m.approve_label is not null and (e->>'approve')::boolean then 'xóa-duyệt' end));
  end loop;
  perform private.add_log(null, 'Cập nhật phân quyền',
    case p_role when 'thuthu' then 'Nhóm Thủ thư' else 'Nhóm Bạn đọc' end || ' — ' || array_to_string(v_list, '; '));
  return public.permissions_get();
end;
$$;

-- p_matrix = null: bỏ điều chỉnh riêng, tài khoản quay về quyền của nhóm
create or replace function public.permission_user_save(p_user uuid, p_matrix jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.profiles; m private.perm_modules; e jsonb;
begin
  perform private.require_admin();
  select * into v from public.profiles where id = p_user;
  if not found or v.role not in ('thuthu', 'bandoc') then raise exception 'Chỉ điều chỉnh quyền cho tài khoản thủ thư hoặc bạn đọc.'; end if;
  delete from public.user_permissions where user_id = p_user;
  if p_matrix is not null and jsonb_typeof(p_matrix) = 'object' then
    for m in select * from private.perm_modules where role = v.role loop
      e := p_matrix -> m.module;
      continue when e is null;
      insert into public.user_permissions (user_id, module, can_view, can_edit, can_approve)
      values (p_user, m.module, coalesce((e->>'view')::boolean, false),
              m.edit_label is not null and coalesce((e->>'edit')::boolean, false),
              m.approve_label is not null and coalesce((e->>'approve')::boolean, false));
    end loop;
    perform private.add_log(p_user, 'Cập nhật phân quyền', 'Điều chỉnh quyền riêng cho ' || v.full_name);
  else
    perform private.add_log(p_user, 'Cập nhật phân quyền', 'Bỏ điều chỉnh riêng, ' || v.full_name || ' dùng quyền của nhóm');
  end if;
  return public.permissions_get();
end;
$$;

create or replace function public.permissions_reset()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  delete from public.user_permissions;
  update public.role_permissions r set can_view = true, can_edit = m.edit_label is not null, can_approve = m.approve_label is not null
  from private.perm_modules m where m.module = r.module;
  perform private.add_log(null, 'Khôi phục phân quyền mặc định', 'Mọi nhóm về quyền mặc định, xóa điều chỉnh riêng');
  return public.permissions_get();
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Quản lý tài khoản
-- ---------------------------------------------------------------------------
create or replace function private.temp_password()
returns text language plpgsql volatile
set search_path = pg_catalog
as $$
declare
  v_letters text := 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  v_digits text := '23456789';
  v text := '';
  i integer;
begin
  for i in 1..6 loop v := v || substr(v_letters, 1 + floor(random() * length(v_letters))::integer, 1); end loop;
  for i in 1..4 loop v := v || substr(v_digits, 1 + floor(random() * length(v_digits))::integer, 1); end loop;
  return v;
end;
$$;

create or replace function private.user_json(p_id uuid)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.full_name, 'email', p.email, 'phone', coalesce(p.phone, ''), 'role', p.role, 'status', p.status,
    'studentCode', coalesce(p.student_code, ''), 'readerType', coalesce(p.reader_type, ''),
    'createdAt', p.created_at, 'mustChangePassword', p.must_change_password, 'deletedAt', p.deleted_at,
    'card', (select jsonb_build_object('id', c.id, 'status', c.status) from public.library_cards c
             where c.user_id = p.id and c.replaced_by is null order by c.requested_at desc limit 1),
    'activeLoans', (select count(*) from public.loans l where l.user_id = p.id and l.status = 'Đang mượn'),
    'lastLogin', (select max(a.at) from public.activity_logs a where a.actor_id = p.id and a.action = 'Đăng nhập'),
    'hasCustomPerms', exists (select 1 from public.user_permissions u where u.user_id = p.id)
  )
  from public.profiles p where p.id = p_id
$$;

create or replace function public.admin_user_list()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  return coalesce((select jsonb_agg(private.user_json(id) order by
      case role when 'admin' then 0 when 'thuthu' then 1 else 2 end, created_at desc) from public.profiles), '[]'::jsonb);
end;
$$;

create or replace function private.check_account_fields(p_role text, p_name text, p_phone text, p_student_code text, p_reader_type text)
returns void language plpgsql immutable
set search_path = pg_catalog
as $$
begin
  if p_role not in ('bandoc', 'thuthu', 'admin') then raise exception 'Loại tài khoản không hợp lệ.'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Vui lòng nhập họ và tên.'; end if;
  if coalesce(p_phone, '') <> '' and p_phone !~ '^0[0-9]{9}$' then raise exception 'Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.'; end if;
  if p_role = 'bandoc' then
    if coalesce(trim(p_student_code), '') = '' then raise exception 'Bạn đọc cần có mã SV/GV.'; end if;
    if coalesce(p_reader_type, '') not in ('Sinh viên', 'Giảng viên', 'Cán bộ') then raise exception 'Vui lòng chọn loại bạn đọc.'; end if;
  end if;
end;
$$;

create or replace function public.admin_user_create(p_email text, p_full_name text, p_role text, p_phone text,
  p_student_code text, p_reader_type text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_id uuid := gen_random_uuid();
  v_pw text := private.temp_password();
begin
  perform private.require_admin();
  perform private.check_account_fields(p_role, p_full_name, p_phone, p_student_code, p_reader_type);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email không hợp lệ.'; end if;
  if not exists (select 1 from public.allowed_signup_domains where domain = split_part(v_email, '@', 2)) then
    raise exception 'Email phải thuộc tên miền của trường (%).', (select string_agg('@' || domain, ', ') from public.allowed_signup_domains);
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then raise exception 'Email này đã có tài khoản.'; end if;
  if p_role = 'bandoc' and exists (select 1 from public.profiles where upper(student_code) = upper(trim(p_student_code)) and status <> 'Đã xóa') then
    raise exception 'Mã SV/GV % đã có tài khoản.', upper(trim(p_student_code));
  end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pw, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', trim(p_full_name), 'student_code', nullif(trim(coalesce(p_student_code, '')), '')),
    now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());

  update public.profiles set role = p_role, status = 'Hoạt động', full_name = trim(p_full_name),
    phone = nullif(trim(coalesce(p_phone, '')), ''),
    student_code = case when p_role = 'bandoc' then upper(trim(p_student_code)) end,
    reader_type = case when p_role = 'bandoc' then p_reader_type end,
    must_change_password = true
  where id = v_id;
  perform private.add_log(v_id, 'Tạo tài khoản',
    case p_role when 'bandoc' then 'Bạn đọc' when 'thuthu' then 'Thủ thư' else 'Quản trị viên' end || ' ' || trim(p_full_name) || ' (' || v_email || ')');
  return jsonb_build_object('user', private.user_json(v_id), 'tempPassword', v_pw);
end;
$$;

create or replace function public.admin_user_update(p_id uuid, p_full_name text, p_role text, p_phone text,
  p_student_code text, p_reader_type text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.profiles;
begin
  perform private.require_admin();
  select * into v from public.profiles where id = p_id for update;
  if not found then raise exception 'Không tìm thấy tài khoản.'; end if;
  if v.status = 'Đã xóa' then raise exception 'Tài khoản đã bị xóa, không sửa được.'; end if;
  perform private.check_account_fields(p_role, p_full_name, p_phone, p_student_code, p_reader_type);
  if p_id = auth.uid() and p_role <> v.role then raise exception 'Bạn không thể tự đổi loại tài khoản của mình.'; end if;
  if v.role = 'bandoc' and p_role <> 'bandoc' and exists (select 1 from public.loans where user_id = p_id and status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn')) then
    raise exception 'Bạn đọc còn sách đang mượn hoặc yêu cầu chưa xong, chưa đổi loại tài khoản được.';
  end if;
  if p_role = 'bandoc' and exists (select 1 from public.profiles where id <> p_id and upper(student_code) = upper(trim(p_student_code)) and status <> 'Đã xóa') then
    raise exception 'Mã SV/GV % đã có tài khoản khác.', upper(trim(p_student_code));
  end if;
  update public.profiles set full_name = trim(p_full_name), role = p_role, phone = nullif(trim(coalesce(p_phone, '')), ''),
    student_code = case when p_role = 'bandoc' then upper(trim(p_student_code)) end,
    reader_type = case when p_role = 'bandoc' then p_reader_type end
  where id = p_id;
  if p_role <> v.role then delete from public.user_permissions where user_id = p_id; end if;
  perform private.add_log(p_id, 'Cập nhật tài khoản', trim(p_full_name) || ' (' || v.email || ')' ||
    case when p_role <> v.role then ', đổi loại tài khoản ' || v.role || ' → ' || p_role else '' end);
  return private.user_json(p_id);
end;
$$;

create or replace function public.admin_user_set_status(p_id uuid, p_lock boolean, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.profiles;
begin
  perform private.require_admin();
  if p_id = auth.uid() then raise exception 'Bạn không thể tự khóa tài khoản của mình.'; end if;
  select * into v from public.profiles where id = p_id for update;
  if not found then raise exception 'Không tìm thấy tài khoản.'; end if;
  if v.status = 'Đã xóa' then raise exception 'Tài khoản đã bị xóa.'; end if;
  if p_lock then
    if v.status = 'Đã khóa' then raise exception 'Tài khoản đã bị khóa.'; end if;
    if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Vui lòng nhập lý do khóa.'; end if;
    update public.profiles set status = 'Đã khóa' where id = p_id;
    update auth.users set banned_until = 'infinity'::timestamptz where id = p_id;
    perform private.add_log(p_id, 'Khóa tài khoản', v.full_name || ': ' || trim(p_reason));
  else
    if v.status <> 'Đã khóa' then raise exception 'Tài khoản không ở trạng thái khóa.'; end if;
    update public.profiles set status = 'Hoạt động' where id = p_id;
    update auth.users set banned_until = null, email_confirmed_at = coalesce(email_confirmed_at, now()) where id = p_id;
    perform private.add_log(p_id, 'Mở khóa tài khoản', v.full_name);
  end if;
  return private.user_json(p_id);
end;
$$;

-- Xóa mềm: giữ lịch sử mượn trả, vi phạm; tài khoản không đăng nhập được nữa
create or replace function public.admin_user_delete(p_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.profiles; v_n integer;
begin
  perform private.require_admin();
  if p_id = auth.uid() then raise exception 'Bạn không thể tự xóa tài khoản của mình.'; end if;
  select * into v from public.profiles where id = p_id for update;
  if not found then raise exception 'Không tìm thấy tài khoản.'; end if;
  if v.status = 'Đã xóa' then raise exception 'Tài khoản đã bị xóa trước đó.'; end if;
  select count(*) into v_n from public.loans where user_id = p_id and status = 'Đang mượn';
  if v_n > 0 then raise exception 'Bạn đọc còn % cuốn chưa trả, chưa xóa được tài khoản.', v_n; end if;
  if exists (select 1 from public.violations where user_id = p_id and fine_status = 'Chưa nộp') then
    raise exception 'Tài khoản còn tiền phạt chưa nộp, chưa xóa được.';
  end if;
  update public.loans set status = 'Đã hủy', cancel_reason = 'Tài khoản bị xóa' where user_id = p_id and status in ('Chờ duyệt', 'Đã duyệt');
  update public.copies x set status = 'Có sẵn' from public.loans l
    where l.user_id = p_id and l.status = 'Đã hủy' and l.cancel_reason = 'Tài khoản bị xóa' and x.barcode = l.barcode and x.status = 'Đã giữ';
  update public.reservations set status = 'Đã hủy', updated_at = now() where user_id = p_id and status = 'Đang chờ';
  update public.profiles set status = 'Đã xóa', deleted_at = now() where id = p_id;
  update auth.users set banned_until = 'infinity'::timestamptz where id = p_id;
  perform private.add_log(p_id, 'Xóa tài khoản', v.full_name || ' (' || v.email || '), xóa mềm, giữ lịch sử');
  return private.user_json(p_id);
end;
$$;

create or replace function public.admin_user_reset_password(p_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v public.profiles; v_pw text := private.temp_password();
begin
  perform private.require_admin();
  select * into v from public.profiles where id = p_id;
  if not found or v.status = 'Đã xóa' then raise exception 'Không tìm thấy tài khoản.'; end if;
  update auth.users set encrypted_password = extensions.crypt(v_pw, extensions.gen_salt('bf')),
    email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now() where id = p_id;
  update public.profiles set must_change_password = true,
    status = case when status = 'Chờ kích hoạt' then 'Hoạt động' else status end where id = p_id;
  perform private.add_log(p_id, 'Đặt lại mật khẩu', 'Cấp mật khẩu tạm cho ' || v.full_name || ', bắt buộc đổi ở lần đăng nhập sau');
  return jsonb_build_object('user', private.user_json(p_id), 'tempPassword', v_pw);
end;
$$;

create or replace function public.password_changed()
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập.'; end if;
  update public.profiles set must_change_password = false where id = auth.uid();
end;
$$;

-- Nhật ký: thêm đăng nhập, đăng xuất
create or replace function public.log_my_activity(p_action text, p_detail text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập.'; end if;
  if p_action not in ('Cập nhật hồ sơ', 'Đổi mật khẩu', 'Đăng nhập', 'Đăng xuất') then
    raise exception 'Hành động không hợp lệ.';
  end if;
  perform private.add_log(auth.uid(), p_action, left(coalesce(p_detail, ''), 200));
end;
$$;

create or replace function public.activity_log_list(p_limit integer default 300)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  return coalesce((
    select jsonb_agg(row_data order by (row_data ->> 'at') desc)
    from (
      select jsonb_build_object('id', l.id, 'at', l.at, 'action', l.action, 'detail', l.detail,
        'actorName', coalesce(a.full_name, ''), 'actorEmail', coalesce(a.email, ''), 'actorRole', coalesce(a.role, ''),
        'userName', coalesce(u.full_name, ''), 'userEmail', coalesce(u.email, '')) as row_data
      from public.activity_logs l
      left join public.profiles a on a.id = l.actor_id
      left join public.profiles u on u.id = l.user_id
      order by l.at desc
      limit greatest(1, least(coalesce(p_limit, 300), 2000))
    ) t
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Tổng quan và báo cáo của quản trị viên
-- ---------------------------------------------------------------------------
create or replace function private.vn_start(p_day date)
returns timestamptz language sql immutable
as $$ select (p_day::timestamp at time zone 'Asia/Ho_Chi_Minh') $$;

create or replace function public.admin_dashboard(p_from date, p_to date)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  perform private.require_admin();
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Khoảng thời gian không hợp lệ.'; end if;
  if p_to - p_from > 366 then raise exception 'Chỉ xem tối đa 1 năm mỗi lần.'; end if;
  v_from := private.vn_start(p_from);
  v_to := private.vn_start(p_to + 1);
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'now', jsonb_build_object(
      'readers', (select count(*) from public.profiles where role = 'bandoc' and status = 'Hoạt động'),
      'librarians', (select count(*) from public.profiles where role = 'thuthu' and status = 'Hoạt động'),
      'lockedAccounts', (select count(*) from public.profiles where status = 'Đã khóa'),
      'titles', (select count(*) from public.titles),
      'copies', (select count(*) from public.copies),
      'borrowing', (select count(*) from public.loans where status = 'Đang mượn'),
      'overdue', (select count(*) from public.loans where status = 'Đang mượn' and due_date < now()),
      'unpaid', (select coalesce(sum(fine_amount), 0) from public.violations where fine_status = 'Chưa nộp'),
      'waitingCards', (select count(*) from public.library_cards where status = 'Chờ duyệt'),
      'waitingLoans', (select count(*) from public.loans where status = 'Chờ duyệt'),
      'reservations', (select count(*) from public.reservations where status = 'Đang chờ')),
    'period', jsonb_build_object(
      'newReaders', (select count(*) from public.profiles where role = 'bandoc' and created_at >= v_from and created_at < v_to),
      'borrowed', (select count(*) from public.loans where borrow_date >= v_from and borrow_date < v_to),
      'returned', (select count(*) from public.loans where returned_at >= v_from and returned_at < v_to),
      'violations', (select count(*) from public.violations where created_at >= v_from and created_at < v_to),
      'finesIssued', (select coalesce(sum(fine_amount), 0) from public.violations where created_at >= v_from and created_at < v_to),
      'finesCollected', (select coalesce(sum(fine_amount), 0) from public.violations where paid_at >= v_from and paid_at < v_to)),
    'daily', (select jsonb_agg(jsonb_build_object('day', d::date,
        'borrowed', (select count(*) from public.loans where borrow_date >= private.vn_start(d::date) and borrow_date < private.vn_start(d::date + 1)),
        'returned', (select count(*) from public.loans where returned_at >= private.vn_start(d::date) and returned_at < private.vn_start(d::date + 1)))
        order by d)
      from generate_series(p_from, p_to, interval '1 day') d),
    'topTitles', coalesce((select jsonb_agg(x order by (x->>'count')::integer desc, x->>'title') from (
        select jsonb_build_object('id', t.id, 'title', t.title, 'count', count(*)) x
        from public.loans l join public.copies c on c.barcode = l.barcode join public.titles t on t.id = c.title_id
        where l.borrow_date >= v_from and l.borrow_date < v_to
        group by t.id, t.title order by count(*) desc, t.title limit 5) s), '[]'::jsonb),
    'lateReaders', coalesce((select jsonb_agg(x order by (x->>'days')::integer desc) from (
        select jsonb_build_object('name', p.full_name, 'email', p.email, 'title', t.title, 'barcode', l.barcode,
          'dueDate', l.due_date, 'days', private.days_late(l.due_date, now())) x
        from public.loans l join public.profiles p on p.id = l.user_id
        join public.copies c on c.barcode = l.barcode join public.titles t on t.id = c.title_id
        where l.status = 'Đang mượn' and l.due_date < now()
        order by l.due_date limit 5) s), '[]'::jsonb)
  );
end;
$$;

-- p_type: qua_han | ban_doc | muon_tra | vi_pham | thu_thu
create or replace function public.admin_report(p_type text, p_from date, p_to date, p_category text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_rows jsonb;
  v_summary jsonb;
begin
  perform private.require_admin();
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Khoảng thời gian không hợp lệ.'; end if;
  v_from := private.vn_start(p_from);
  v_to := private.vn_start(p_to + 1);

  if p_type = 'qua_han' then
    -- Sách đang quá hạn có hạn trả nằm trong kỳ
    select coalesce(jsonb_agg(jsonb_build_object('barcode', l.barcode, 'title', t.title, 'loanId', l.id,
        'readerCode', coalesce(p.student_code, ''), 'readerName', p.full_name, 'email', p.email,
        'borrowDate', l.borrow_date, 'dueDate', l.due_date, 'daysLate', private.days_late(l.due_date, now()),
        'status', case when private.days_late(l.due_date, now()) > private.setting('late_as_lost_days') then 'Quá ' || private.setting('late_as_lost_days') || ' ngày (xử lý như mất)' else 'Quá hạn' end)
        order by l.due_date), '[]'::jsonb)
    into v_rows
    from public.loans l join public.profiles p on p.id = l.user_id
    join public.copies c on c.barcode = l.barcode join public.titles t on t.id = c.title_id
    where l.status = 'Đang mượn' and l.due_date < now() and l.due_date >= v_from and l.due_date < v_to;
    v_summary := jsonb_build_object('total', jsonb_array_length(v_rows));

  elsif p_type = 'ban_doc' then
    select coalesce(jsonb_agg(jsonb_build_object('code', coalesce(p.student_code, ''), 'name', p.full_name, 'email', p.email,
        'readerType', coalesce(p.reader_type, ''), 'createdAt', p.created_at, 'status', p.status,
        'card', coalesce((select c.status from public.library_cards c where c.user_id = p.id and c.replaced_by is null order by c.requested_at desc limit 1), 'Chưa có thẻ'),
        'loans', (select count(*) from public.loans l where l.user_id = p.id and l.borrow_date >= v_from and l.borrow_date < v_to))
        order by p.created_at desc), '[]'::jsonb)
    into v_rows
    from public.profiles p where p.role = 'bandoc' and p.created_at >= v_from and p.created_at < v_to;
    v_summary := jsonb_build_object(
      'newReaders', jsonb_array_length(v_rows),
      'locked', (select count(*) from public.profiles where role = 'bandoc' and status = 'Đã khóa')
        + (select count(*) from public.library_cards where status = 'Đã khóa' and replaced_by is null),
      'totalReaders', (select count(*) from public.profiles where role = 'bandoc' and status <> 'Đã xóa'));

  elsif p_type = 'muon_tra' then
    select coalesce(jsonb_agg(x order by (x->>'periodLoans')::integer desc, x->>'title'), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object('id', t.id, 'title', t.title, 'category', t.category,
        'copies', count(distinct c.barcode),
        'borrowing', count(distinct c.barcode) filter (where c.status = 'Đang mượn'),
        'periodLoans', (select count(*) from public.loans l join public.copies c2 on c2.barcode = l.barcode
                        where c2.title_id = t.id and l.borrow_date >= v_from and l.borrow_date < v_to),
        'status', case when count(*) filter (where c.status = 'Có sẵn') > 0 then 'Còn sách (' || count(*) filter (where c.status = 'Có sẵn') || ' bản)'
                       when count(*) filter (where c.status = 'Chỉ đọc tại chỗ') > 0 then 'Chỉ đọc tại chỗ'
                       when t.digital_url is not null then 'Tài liệu số' else 'Hết bản' end) x
      from public.titles t left join public.copies c on c.title_id = t.id
      where p_category is null or p_category = '' or t.category = p_category
      group by t.id
    ) s;
    v_summary := jsonb_build_object(
      'borrowingNow', (select count(*) from public.loans where status = 'Đang mượn'),
      'periodLoans', (select count(*) from public.loans where borrow_date >= v_from and borrow_date < v_to),
      'periodReturns', (select count(*) from public.loans where returned_at >= v_from and returned_at < v_to),
      'top', (select x->>'title' from jsonb_array_elements(v_rows) x where (x->>'periodLoans')::integer > 0 limit 1),
      'categories', (select coalesce(jsonb_agg(distinct category), '[]'::jsonb) from public.titles));

  elsif p_type = 'vi_pham' then
    select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'createdAt', v.created_at, 'readerName', p.full_name,
        'readerCode', coalesce(p.student_code, ''), 'type', v.type, 'book', coalesce(v.book_title, ''),
        'fine', v.fine_amount, 'status', v.fine_status, 'strike', v.strike) order by v.created_at desc), '[]'::jsonb)
    into v_rows
    from public.violations v join public.profiles p on p.id = v.user_id
    where v.created_at >= v_from and v.created_at < v_to;
    v_summary := jsonb_build_object('total', jsonb_array_length(v_rows),
      'issued', (select coalesce(sum(fine_amount), 0) from public.violations where created_at >= v_from and created_at < v_to),
      'collected', (select coalesce(sum(fine_amount), 0) from public.violations where paid_at >= v_from and paid_at < v_to),
      'unpaid', (select coalesce(sum(fine_amount), 0) from public.violations where fine_status = 'Chưa nộp'));

  elsif p_type = 'thu_thu' then
    select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object('name', p.full_name, 'email', p.email, 'role', p.role,
        'loans', (select count(*) from public.loans l where (l.handed_by = p.id and l.borrow_date >= v_from and l.borrow_date < v_to)
                    or (l.processed_by = p.id and l.approved_at >= v_from and l.approved_at < v_to and l.handed_by is distinct from p.id)),
        'returns', (select count(*) from public.loans l where l.received_by = p.id and l.returned_at >= v_from and l.returned_at < v_to),
        'renewals', (select count(*) from public.renewals r where r.processed_by = p.id and r.decided_at >= v_from and r.decided_at < v_to),
        'violations', (select count(*) from public.violations v where v.created_by = p.id and v.created_at >= v_from and v.created_at < v_to),
        'collected', (select coalesce(sum(fine_amount), 0) from public.violations v where v.confirmed_by = p.id and v.paid_at >= v_from and v.paid_at < v_to),
        'books', (select count(*) from public.activity_logs a where a.actor_id = p.id and a.at >= v_from and a.at < v_to and a.action ilike 'Thêm đầu sách%'),
        'news', (select count(*) from public.announcements n where n.author_id = p.id and n.created_at >= v_from and n.created_at < v_to),
        'status', p.status) x
      from public.profiles p where p.role in ('thuthu', 'admin') and p.status <> 'Đã xóa'
    ) s;
    v_summary := jsonb_build_object('librarians', jsonb_array_length(v_rows),
      'autoLoans', (select count(*) from public.loans where auto_approved and approved_at >= v_from and approved_at < v_to),
      'autoRenewals', (select count(*) from public.renewals where auto_approved and decided_at >= v_from and decided_at < v_to));
  else
    raise exception 'Loại báo cáo không hợp lệ.';
  end if;

  return jsonb_build_object('type', p_type, 'from', p_from, 'to', p_to, 'generatedAt', now(), 'rows', v_rows, 'summary', v_summary);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Phục hồi dữ liệu từ bản sao lưu JSON (backup_export). Cần nhập lại mật khẩu quản trị viên.
--    Không phục hồi tài khoản: dòng nào thuộc tài khoản không còn tồn tại thì bỏ qua.
-- ---------------------------------------------------------------------------
create or replace function public.backup_restore(p_data jsonb, p_password text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_ok boolean;
begin
  perform private.require_admin();
  select encrypted_password = extensions.crypt(coalesce(p_password, ''), encrypted_password) into v_ok
  from auth.users where id = auth.uid();
  if not coalesce(v_ok, false) then raise exception 'Mật khẩu quản trị viên không đúng.'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_data->'titles') is distinct from 'array'
     or jsonb_typeof(p_data->'copies') is distinct from 'array' then
    raise exception 'File không phải bản sao lưu của hệ thống.';
  end if;

  alter table public.copies disable trigger user;
  alter table public.loans disable trigger user;
  alter table public.renewals disable trigger user;
  alter table public.reservations disable trigger user;

  delete from public.renewals;
  delete from public.reservations;
  update public.violations set loan_id = null;
  delete from public.violations;
  delete from public.loans;
  delete from public.copies;
  delete from public.titles;
  delete from public.announcements;
  update public.library_cards set reissue_of = null;
  delete from public.library_cards;

  insert into public.titles select * from jsonb_populate_recordset(null::public.titles, p_data->'titles');
  insert into public.copies select * from jsonb_populate_recordset(null::public.copies, p_data->'copies')
    where title_id in (select id from public.titles);
  insert into public.library_cards
    select * from jsonb_populate_recordset(null::public.library_cards, coalesce(p_data->'libraryCards', '[]'))
    where user_id in (select id from public.profiles);
  update public.library_cards c set reissue_of = null where reissue_of is not null and not exists (select 1 from public.library_cards x where x.id = c.reissue_of);
  insert into public.loans select * from jsonb_populate_recordset(null::public.loans, coalesce(p_data->'loans', '[]'))
    where user_id in (select id from public.profiles) and barcode in (select barcode from public.copies);
  insert into public.renewals select * from jsonb_populate_recordset(null::public.renewals, coalesce(p_data->'renewals', '[]'))
    where loan_id in (select id from public.loans);
  insert into public.violations select * from jsonb_populate_recordset(null::public.violations, coalesce(p_data->'violations', '[]'))
    where user_id in (select id from public.profiles);
  update public.violations set loan_id = null where loan_id is not null and loan_id not in (select id from public.loans);
  insert into public.reservations overriding system value
    select * from jsonb_populate_recordset(null::public.reservations, coalesce(p_data->'reservations', '[]'))
    where user_id in (select id from public.profiles) and title_id in (select id from public.titles);
  insert into public.announcements overriding system value
    select * from jsonb_populate_recordset(null::public.announcements, coalesce(p_data->'announcements', '[]'));
  perform setval(pg_get_serial_sequence('public.announcements', 'id'), greatest(1, coalesce((select max(id) from public.announcements), 1)));
  perform setval(pg_get_serial_sequence('public.reservations', 'id'), greatest(1, coalesce((select max(id) from public.reservations), 1)));

  alter table public.copies enable trigger user;
  alter table public.loans enable trigger user;
  alter table public.renewals enable trigger user;
  alter table public.reservations enable trigger user;

  perform private.add_log(null, 'Phục hồi dữ liệu', 'Từ bản sao lưu lúc ' || coalesce(p_data->>'exportedAt', '?'));
  return jsonb_build_object('titles', (select count(*) from public.titles), 'copies', (select count(*) from public.copies),
    'loans', (select count(*) from public.loans), 'cards', (select count(*) from public.library_cards),
    'violations', (select count(*) from public.violations), 'announcements', (select count(*) from public.announcements));
end;
$$;

-- Bản sao lưu có thêm đặt trước và tham số
create or replace function public.backup_export()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  perform private.add_log(null, 'Sao lưu dữ liệu', 'Tải bản sao lưu JSON');
  return jsonb_build_object(
    'system', 'web-thu-vien', 'exportedAt', now(),
    'titles', coalesce((select jsonb_agg(to_jsonb(t)) from public.titles t), '[]'),
    'copies', coalesce((select jsonb_agg(to_jsonb(c)) from public.copies c), '[]'),
    'loans', coalesce((select jsonb_agg(to_jsonb(l)) from public.loans l), '[]'),
    'renewals', coalesce((select jsonb_agg(to_jsonb(r)) from public.renewals r), '[]'),
    'reservations', coalesce((select jsonb_agg(to_jsonb(r)) from public.reservations r), '[]'),
    'announcements', coalesce((select jsonb_agg(to_jsonb(a)) from public.announcements a), '[]'),
    'libraryCards', coalesce((select jsonb_agg(to_jsonb(c)) from public.library_cards c), '[]'),
    'violations', coalesce((select jsonb_agg(to_jsonb(v)) from public.violations v), '[]'),
    'settings', coalesce((select jsonb_object_agg(key, value) from public.app_settings), '{}'),
    'counts', jsonb_build_object(
      'titles', (select count(*) from public.titles), 'copies', (select count(*) from public.copies),
      'loans', (select count(*) from public.loans), 'announcements', (select count(*) from public.announcements),
      'cards', (select count(*) from public.library_cards), 'violations', (select count(*) from public.violations),
      'reservations', (select count(*) from public.reservations))
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Đặt trước sách (hàng đợi). Khi một bản sách trở về "Có sẵn" (trả sách, hủy giữ, thêm bản mới),
--    người đặt sớm nhất được giữ bản đó 48 giờ và nhận thông báo.
-- ---------------------------------------------------------------------------
create or replace function private.serve_reservation()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  r public.reservations;
  v_title text;
  v_reasons text[];
  v_auto boolean;
  v_hold timestamptz := now() + make_interval(hours => private.setting('hold_hours')::integer);
  v_id text;
begin
  if new.status <> 'Có sẵn' then return null; end if;
  select * into r from public.reservations where title_id = new.title_id and status = 'Đang chờ'
  order by created_at, id limit 1 for update skip locked;
  if not found then return null; end if;
  select title into v_title from public.titles where id = new.title_id;

  v_reasons := private.reader_flags(r.user_id);
  if exists (select 1 from public.loans where user_id = r.user_id and status = 'Đang mượn' and due_date < now()) then
    v_reasons := v_reasons || 'Đang có sách quá hạn chưa trả'::text;
  end if;
  if (select count(*) from public.loans where user_id = r.user_id and status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn'))
     >= private.setting('max_books') then
    v_reasons := v_reasons || ('Đã mượn hoặc yêu cầu đủ ' || private.setting('max_books') || ' cuốn');
  end if;
  v_auto := cardinality(v_reasons) = 0;

  update public.copies set status = 'Đã giữ' where barcode = new.barcode;
  insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved, review_reasons, hold_until)
  values (r.user_id, new.barcode, case when v_auto then 'Đã duyệt' else 'Chờ duyệt' end, 'Đặt trước', now(),
          case when v_auto then now() end, v_auto, v_reasons, v_hold)
  returning id into v_id;
  update public.reservations set status = 'Đã giữ sách', loan_id = v_id, updated_at = now() where id = r.id;
  perform private.add_log(r.user_id, 'Giữ sách cho người đặt trước', v_id || ': ' || v_title || ' (' || new.barcode || ')');
  perform private.add_notice(r.user_id, case when v_auto
    then 'Sách bạn đặt trước "' || v_title || '" đã có. Thư viện giữ bản ' || new.barcode || ' cho bạn đến ' ||
      to_char(v_hold at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY') || '. Hãy đến quầy nhận sách.'
    else 'Sách bạn đặt trước "' || v_title || '" đã có nhưng chưa tự duyệt được (' || array_to_string(v_reasons, '; ') ||
      '). Yêu cầu đã chuyển thủ thư xem xét.' end);
  return null;
end;
$$;

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'loans' and column_name = 'source') then
    null;
  else
    alter table public.loans add column source text;
  end if;
end $$;

drop trigger if exists copies_serve_reservation_upd on public.copies;
create trigger copies_serve_reservation_upd after update of status on public.copies
  for each row when (new.status = 'Có sẵn' and old.status is distinct from 'Có sẵn')
  execute function private.serve_reservation();
drop trigger if exists copies_serve_reservation_ins on public.copies;
create trigger copies_serve_reservation_ins after insert on public.copies
  for each row when (new.status = 'Có sẵn')
  execute function private.serve_reservation();

-- Phiếu giữ cho người đặt trước bị hủy, từ chối hoặc hết hạn giữ: đặt trước kết thúc; nhận sách: hoàn tất
create or replace function private.sync_reservation()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status in ('Đã hủy', 'Từ chối') then
    update public.reservations set status = 'Đã hủy', updated_at = now() where loan_id = new.id and status = 'Đã giữ sách';
  elsif new.status = 'Đang mượn' then
    update public.reservations set status = 'Hoàn tất', updated_at = now() where loan_id = new.id and status = 'Đã giữ sách';
  end if;
  return null;
end;
$$;
drop trigger if exists loans_sync_reservation on public.loans;
create trigger loans_sync_reservation after update of status on public.loans
  for each row when (new.status is distinct from old.status) execute function private.sync_reservation();

create or replace function private.reservation_json(p_id bigint)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object('id', r.id, 'titleId', r.title_id, 'title', t.title, 'status', r.status,
    'createdAt', r.created_at, 'loanId', r.loan_id,
    'position', case when r.status = 'Đang chờ' then (select count(*) from public.reservations x
      where x.title_id = r.title_id and x.status = 'Đang chờ' and (x.created_at, x.id) <= (r.created_at, r.id)) end,
    'holdUntil', (select l.hold_until from public.loans l where l.id = r.loan_id),
    'barcode', (select l.barcode from public.loans l where l.id = r.loan_id))
  from public.reservations r join public.titles t on t.id = r.title_id where r.id = p_id
$$;

create or replace function public.reservation_create(p_title_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_title public.titles;
  c public.library_cards;
  v_reasons text[];
  v_id bigint;
begin
  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.role <> 'bandoc' or v_profile.status <> 'Hoạt động' then raise exception 'Chỉ bạn đọc mới đặt trước được.'; end if;
  perform private.sweep_holds();
  select * into v_title from public.titles where id = p_title_id;
  if not found then raise exception 'Không tìm thấy đầu sách.'; end if;
  c := private.live_card(v_uid);
  if c.id is null or (c.expires_at is not null and c.expires_at < now()) then
    raise exception 'Bạn cần có thẻ thư viện còn hiệu lực để đặt trước.';
  end if;
  v_reasons := private.reader_flags(v_uid);
  if cardinality(v_reasons) > 0 then raise exception 'Chưa đặt trước được: %.', array_to_string(v_reasons, '; '); end if;
  if private.setting('max_reservations') = 0 then raise exception 'Thư viện hiện không nhận đặt trước.'; end if;
  if exists (select 1 from public.copies where title_id = p_title_id and status = 'Có sẵn') then
    raise exception 'Đầu sách này đang còn bản trên kệ. Hãy gửi yêu cầu mượn.';
  end if;
  if not exists (select 1 from public.copies where title_id = p_title_id and status in ('Đang mượn', 'Đã giữ', 'Bảo trì')) then
    raise exception 'Đầu sách này không có bản cho mượn về nhà, không đặt trước được.';
  end if;
  if exists (select 1 from public.reservations where user_id = v_uid and title_id = p_title_id and status in ('Đang chờ', 'Đã giữ sách')) then
    raise exception 'Bạn đã đặt trước đầu sách này.';
  end if;
  if exists (select 1 from public.loans l join public.copies x on x.barcode = l.barcode
             where l.user_id = v_uid and x.title_id = p_title_id and l.status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn')) then
    raise exception 'Bạn đang mượn hoặc đã có yêu cầu với đầu sách này.';
  end if;
  if (select count(*) from public.reservations where user_id = v_uid and status = 'Đang chờ') >= private.setting('max_reservations') then
    raise exception 'Bạn đã đặt trước đủ % đầu sách.', private.setting('max_reservations');
  end if;
  insert into public.reservations (user_id, title_id, status) values (v_uid, p_title_id, 'Đang chờ') returning id into v_id;
  perform private.add_log(v_uid, 'Đặt trước sách', v_title.title);
  return private.reservation_json(v_id);
end;
$$;

create or replace function public.reservation_cancel(p_id bigint)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare r public.reservations;
begin
  select * into r from public.reservations where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Không tìm thấy lượt đặt trước.'; end if;
  if r.status <> 'Đang chờ' then raise exception 'Chỉ hủy được lượt đặt trước đang chờ. Sách đã giữ thì hủy ở tab Chờ nhận.'; end if;
  update public.reservations set status = 'Đã hủy', updated_at = now() where id = p_id;
  perform private.add_log(auth.uid(), 'Hủy đặt trước', (select title from public.titles where id = r.title_id));
  return private.reservation_json(p_id);
end;
$$;

create or replace function public.reservation_my()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập.'; end if;
  perform private.sweep_holds();
  return coalesce((select jsonb_agg(private.reservation_json(id) order by created_at desc)
    from public.reservations where user_id = auth.uid()), '[]'::jsonb);
end;
$$;

-- Số người đang chờ theo đầu sách (trang chi tiết sách, công khai)
create or replace function public.reservation_queue(p_title_id text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object('waiting', (select count(*) from public.reservations where title_id = p_title_id and status = 'Đang chờ'),
    'mine', (select private.reservation_json(id) from public.reservations
             where title_id = p_title_id and user_id = auth.uid() and status in ('Đang chờ', 'Đã giữ sách') order by id desc limit 1))
$$;

-- ---------------------------------------------------------------------------
-- 7. Quyền gọi RPC
-- ---------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;

revoke all on function public.settings_get() from public;
grant execute on function public.settings_get() to anon, authenticated;
revoke all on function public.reservation_queue(text) from public;
grant execute on function public.reservation_queue(text) to anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.settings_save(jsonb)', 'public.settings_reset()',
    'public.my_permissions()', 'public.permissions_get()', 'public.permissions_save(text, jsonb)',
    'public.permission_user_save(uuid, jsonb)', 'public.permissions_reset()',
    'public.admin_user_list()', 'public.admin_user_create(text, text, text, text, text, text)',
    'public.admin_user_update(uuid, text, text, text, text, text)', 'public.admin_user_set_status(uuid, boolean, text)',
    'public.admin_user_delete(uuid)', 'public.admin_user_reset_password(uuid)', 'public.password_changed()',
    'public.log_my_activity(text, text)', 'public.activity_log_list(integer)',
    'public.admin_dashboard(date, date)', 'public.admin_report(text, date, date, text)',
    'public.backup_restore(jsonb, text)', 'public.backup_export()',
    'public.reservation_create(text)', 'public.reservation_cancel(bigint)', 'public.reservation_my()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
