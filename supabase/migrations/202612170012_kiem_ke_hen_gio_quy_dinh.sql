-- Các chức năng trong báo cáo mà web chưa có:
--   1. Quy định mượn theo loại bạn đọc (giảng viên, cán bộ có số cuốn và số ngày mượn riêng).
--   2. Tham số công khai cho trang Nội quy, Giới thiệu, Hướng dẫn (số liệu tự đổi theo tham số).
--   3. Hẹn giờ đăng tin.
--   4. Kiểm kê kho.
-- Chạy SAU các file 001–011. Chạy lại nhiều lần vẫn an toàn.

-- ---------------------------------------------------------------------------
-- 1. Quy định theo loại bạn đọc
-- ---------------------------------------------------------------------------
insert into private.setting_meta (key, grp, label, unit, min_value, max_value, default_value, sort) values
  ('max_books',        'A. Mượn và trả', 'Số sách mượn tối đa – sinh viên',   'cuốn', 1, 20,  5,  1),
  ('max_books_gv',     'A. Mượn và trả', 'Số sách mượn tối đa – giảng viên',  'cuốn', 1, 30,  10, 2),
  ('max_books_cb',     'A. Mượn và trả', 'Số sách mượn tối đa – cán bộ',      'cuốn', 1, 30,  5,  3),
  ('loan_days',        'A. Mượn và trả', 'Thời hạn mượn – sinh viên',         'ngày', 1, 120, 30, 4),
  ('loan_days_gv',     'A. Mượn và trả', 'Thời hạn mượn – giảng viên',        'ngày', 1, 180, 60, 5),
  ('loan_days_cb',     'A. Mượn và trả', 'Thời hạn mượn – cán bộ',            'ngày', 1, 180, 30, 6),
  ('max_renewals',     'A. Mượn và trả', 'Số lần gia hạn tối đa',             'lần',  0, 5,   1,  7),
  ('renew_days',       'A. Mượn và trả', 'Số ngày mỗi lần gia hạn',           'ngày', 1, 60,  14, 8),
  ('hold_hours',       'A. Mượn và trả', 'Thời gian giữ sách chờ nhận',       'giờ',  1, 168, 48, 9),
  ('max_reservations', 'A. Mượn và trả', 'Số đầu sách được đặt trước cùng lúc', 'đầu sách', 0, 10, 3, 10)
on conflict (key) do update set grp = excluded.grp, label = excluded.label, unit = excluded.unit,
  min_value = excluded.min_value, max_value = excluded.max_value, default_value = excluded.default_value, sort = excluded.sort;

insert into public.app_settings (key, value, description)
select key, default_value, label from private.setting_meta
on conflict (key) do nothing;

-- Giá trị theo loại bạn đọc của tài khoản (không rõ loại thì dùng mức của sinh viên)
create or replace function private.reader_limit(p_user uuid, p_key text)
returns integer language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    private.setting(p_key || case (select reader_type from public.profiles where id = p_user)
                               when 'Giảng viên' then '_gv' when 'Cán bộ' then '_cb' else '' end),
    private.setting(p_key))::integer
$$;

-- Thay quy định chung bằng quy định theo loại bạn đọc trong các hàm mượn sách hiện có
do $$
declare
  f record;
  v_src text;
  v_new text;
begin
  for f in select * from (values
    ('public.loan_request(text)',
       'private.setting(''max_books'')::integer', 'private.reader_limit(auth.uid(), ''max_books'')'),
    ('public.loan_handover(text)',
       'private.setting(''loan_days'')::integer', 'private.reader_limit((select user_id from public.loans where id = p_id), ''loan_days'')'),
    ('public.counter_lookup(text)',
       'private.setting(''max_books'')', 'private.reader_limit(v_user, ''max_books'')'),
    ('public.counter_borrow(text,jsonb)',
       'v_user := (info->''reader''->>''id'')::uuid;',
       'v_user := (info->''reader''->>''id'')::uuid;' || chr(10) ||
       '  v_max := private.reader_limit(v_user, ''max_books'');' || chr(10) ||
       '  v_due := private.end_of_day(now() + make_interval(days => private.reader_limit(v_user, ''loan_days'')));'),
    ('private.serve_reservation()',
       'private.setting(''max_books'')', 'private.reader_limit(r.user_id, ''max_books'')')
  ) as t(fn, old_text, new_text) loop
    v_src := pg_get_functiondef(f.fn::regprocedure);
    if position('reader_limit' in v_src) > 0 then continue; end if;  -- đã sửa ở lần chạy trước
    v_new := replace(v_src, f.old_text, f.new_text);
    if v_new = v_src then raise exception 'Không tìm thấy đoạn cần sửa trong %', f.fn; end if;
    execute v_new;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Tham số công khai (cho trang Nội quy, Giới thiệu, Hướng dẫn)
-- ---------------------------------------------------------------------------
create or replace function public.settings_public()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_object_agg(m.key, coalesce(s.value, m.default_value)), '{}'::jsonb)
  from private.setting_meta m left join public.app_settings s on s.key = m.key
$$;
grant execute on function public.settings_public() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Hẹn giờ đăng tin
-- ---------------------------------------------------------------------------
alter table public.announcements add column if not exists publish_at timestamptz;

-- Bạn đọc và khách chỉ thấy tin đã tới giờ đăng (kể cả khi đọc thẳng bảng)
drop policy if exists "announcements_read_all" on public.announcements;
drop policy if exists "announcements_read_published" on public.announcements;
create policy "announcements_read_published" on public.announcements for select to anon, authenticated
  using (coalesce(publish_at, created_at) <= now());

create or replace function private.is_staff()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$ select exists (select 1 from public.profiles where id = auth.uid() and role in ('thuthu', 'admin') and deleted_at is null) $$;

create or replace function public.announcement_list()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'title', a.title, 'category', a.category, 'content', a.content,
    'createdAt', coalesce(a.publish_at, a.created_at), 'updatedAt', a.updated_at, 'author', p.full_name,
    'publishAt', coalesce(a.publish_at, a.created_at),
    'scheduled', coalesce(a.publish_at, a.created_at) > now()
  ) order by coalesce(a.publish_at, a.created_at) desc), '[]'::jsonb)
  from public.announcements a left join public.profiles p on p.id = a.author_id
  where coalesce(a.publish_at, a.created_at) <= now() or private.is_staff()
$$;
grant execute on function public.announcement_list() to anon, authenticated;

drop function if exists public.announcement_save(bigint, text, text, text);
create or replace function public.announcement_save(p_id bigint, p_title text, p_category text, p_content text,
  p_publish_at timestamptz default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id bigint;
  v_at timestamptz := p_publish_at;
  v_note text := '';
begin
  perform private.require_staff();
  if nullif(trim(p_title), '') is null or nullif(trim(p_content), '') is null then
    raise exception 'Vui lòng nhập tiêu đề và nội dung.';
  end if;
  if p_category not in ('thong-bao', 'sach-moi', 'su-kien', 'bao-tri') then raise exception 'Loại tin không hợp lệ.'; end if;
  if v_at is not null and v_at > now() + interval '365 days' then raise exception 'Chỉ hẹn giờ đăng trong vòng 1 năm.'; end if;
  if v_at is not null and v_at > now() then v_note := ' (hẹn đăng ' || private.fmt_date(v_at) || ' ' || to_char(v_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI') || ')'; end if;
  if p_id is null then
    insert into public.announcements (title, category, content, author_id, publish_at)
    values (trim(p_title), p_category, trim(p_content), auth.uid(), coalesce(v_at, now())) returning id into v_id;
    perform private.add_log(null, 'Đăng thông báo', trim(p_title) || v_note);
  else
    update public.announcements set title = trim(p_title), category = p_category, content = trim(p_content), updated_at = now(),
      publish_at = coalesce(v_at, publish_at, created_at)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Không tìm thấy tin cần sửa.'; end if;
    perform private.add_log(null, 'Sửa thông báo', trim(p_title) || v_note);
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function public.announcement_save(bigint, text, text, text, timestamptz) from public, anon;
grant execute on function public.announcement_save(bigint, text, text, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Kiểm kê kho
-- ---------------------------------------------------------------------------
create table if not exists public.inventory_sessions (
  id bigint generated always as identity primary key,
  name text not null,
  shelf text,                                  -- null = toàn bộ kho; có giá trị = các kệ bắt đầu bằng chuỗi này
  status text not null default 'Đang kiểm kê' check (status in ('Đang kiểm kê', 'Đã chốt')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  result jsonb                                  -- số liệu lúc chốt
);
create table if not exists public.inventory_scans (
  session_id bigint not null references public.inventory_sessions (id) on delete cascade,
  barcode text not null,
  scanned_at timestamptz not null default now(),
  scanned_by uuid references public.profiles (id) on delete set null,
  primary key (session_id, barcode)
);
alter table public.inventory_sessions enable row level security;
alter table public.inventory_scans enable row level security;
revoke all on public.inventory_sessions, public.inventory_scans from anon, authenticated;

-- Bản sách "phải có trên kệ" của một đợt: thuộc phạm vi kệ và không đang cho mượn / đang giữ ở quầy
create or replace function private.inv_expected(s public.inventory_sessions)
returns setof public.copies language sql stable security definer
set search_path = pg_catalog, public
as $$
  select c.* from public.copies c
  where c.status in ('Có sẵn', 'Chỉ đọc tại chỗ', 'Bảo trì', 'Hỏng')
    and (s.shelf is null or c.shelf ilike s.shelf || '%')
$$;

create or replace function private.inv_detail(p_id bigint)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare s public.inventory_sessions;
begin
  select * into s from public.inventory_sessions where id = p_id;
  if s.id is null then raise exception 'Không tìm thấy đợt kiểm kê.'; end if;
  return jsonb_build_object(
    'id', s.id, 'name', s.name, 'shelf', coalesce(s.shelf, ''), 'status', s.status,
    'createdAt', s.created_at, 'closedAt', s.closed_at, 'result', s.result,
    'createdBy', (select full_name from public.profiles where id = s.created_by),
    'expected', (select count(*) from private.inv_expected(s)),
    'scans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'barcode', x.barcode, 'scannedAt', x.scanned_at,
        'title', t.title, 'shelf', c.shelf, 'status', c.status,
        'result', case
          when c.barcode is null then 'Không có trong hệ thống'
          when c.status = 'Mất' then 'Tìm thấy sách đang ghi mất'
          when c.status = 'Đang mượn' then 'Sách đang cho mượn nhưng nằm trên kệ'
          when c.status = 'Đã giữ' then 'Sách đang giữ chờ bạn đọc nhận nhưng nằm trên kệ'
          when s.shelf is not null and c.shelf not ilike s.shelf || '%' then 'Sai kệ (thuộc kệ ' || coalesce(nullif(c.shelf, ''), '—') || ')'
          else 'Khớp' end
      ) order by x.scanned_at desc)
      from public.inventory_scans x
      left join public.copies c on c.barcode = x.barcode
      left join public.titles t on t.id = c.title_id
      where x.session_id = s.id), '[]'::jsonb),
    'missing', coalesce((
      select jsonb_agg(jsonb_build_object('barcode', e.barcode, 'title', t.title, 'shelf', e.shelf, 'status', e.status) order by e.shelf, e.barcode)
      from private.inv_expected(s) e join public.titles t on t.id = e.title_id
      where not exists (select 1 from public.inventory_scans x where x.session_id = s.id and x.barcode = e.barcode)), '[]'::jsonb)
  );
end;
$$;

create or replace function public.inventory_list()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'shelf', coalesce(s.shelf, ''), 'status', s.status,
      'createdAt', s.created_at, 'closedAt', s.closed_at,
      'createdBy', (select full_name from public.profiles where id = s.created_by),
      'scanned', (select count(*) from public.inventory_scans x where x.session_id = s.id),
      'expected', case when s.status = 'Đã chốt' then (s.result->>'expected')::integer else (select count(*) from private.inv_expected(s)) end,
      'missing', (s.result->>'missing')::integer
    ) order by s.created_at desc) from public.inventory_sessions s), '[]'::jsonb);
end;
$$;

create or replace function public.inventory_create(p_name text, p_shelf text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_id bigint;
begin
  perform private.require_staff();
  if nullif(trim(p_name), '') is null then raise exception 'Vui lòng đặt tên cho đợt kiểm kê.'; end if;
  if exists (select 1 from public.inventory_sessions where status = 'Đang kiểm kê'
             and coalesce(shelf, '') = coalesce(nullif(upper(trim(p_shelf)), ''), '')) then
    raise exception 'Đã có một đợt đang kiểm kê cùng phạm vi kệ. Chốt đợt đó trước khi tạo đợt mới.';
  end if;
  insert into public.inventory_sessions (name, shelf, created_by)
  values (trim(p_name), nullif(upper(trim(p_shelf)), ''), auth.uid()) returning id into v_id;
  perform private.add_log(null, 'Tạo đợt kiểm kê', 'KK' || v_id || ': ' || trim(p_name) || coalesce(' (kệ ' || nullif(upper(trim(p_shelf)), '') || ')', ' (toàn bộ kho)'));
  return private.inv_detail(v_id);
end;
$$;

create or replace function public.inventory_get(p_id bigint)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  return private.inv_detail(p_id);
end;
$$;

create or replace function public.inventory_scan(p_id bigint, p_barcode text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_code text := upper(trim(coalesce(p_barcode, '')));
begin
  perform private.require_staff();
  if v_code = '' then raise exception 'Vui lòng quét hoặc nhập mã vạch.'; end if;
  if not exists (select 1 from public.inventory_sessions where id = p_id and status = 'Đang kiểm kê') then
    raise exception 'Đợt kiểm kê đã chốt hoặc không tồn tại.';
  end if;
  if exists (select 1 from public.inventory_scans where session_id = p_id and barcode = v_code) then
    raise exception 'Mã % đã được quét trong đợt này.', v_code;
  end if;
  insert into public.inventory_scans (session_id, barcode, scanned_by) values (p_id, v_code, auth.uid());
  return private.inv_detail(p_id);
end;
$$;

create or replace function public.inventory_unscan(p_id bigint, p_barcode text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  if not exists (select 1 from public.inventory_sessions where id = p_id and status = 'Đang kiểm kê') then
    raise exception 'Đợt kiểm kê đã chốt hoặc không tồn tại.';
  end if;
  delete from public.inventory_scans where session_id = p_id and barcode = upper(trim(p_barcode));
  return private.inv_detail(p_id);
end;
$$;

-- Chốt đợt: bản không quét thấy chuyển "Mất" (nếu chọn); bản đang ghi "Mất" mà quét thấy thì trả về "Có sẵn"
create or replace function public.inventory_close(p_id bigint, p_mark_missing boolean)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  s public.inventory_sessions;
  d jsonb;
  v_missing integer;
  v_found integer;
  v_marked integer := 0;
begin
  perform private.require_staff();
  select * into s from public.inventory_sessions where id = p_id for update;
  if s.id is null or s.status <> 'Đang kiểm kê' then raise exception 'Đợt kiểm kê đã chốt hoặc không tồn tại.'; end if;
  d := private.inv_detail(p_id);
  v_missing := jsonb_array_length(d->'missing');
  if p_mark_missing then
    update public.copies set status = 'Mất'
     where barcode in (select x->>'barcode' from jsonb_array_elements(d->'missing') x);
    get diagnostics v_marked = row_count;
  end if;
  update public.copies c set status = 'Có sẵn'
   where c.status = 'Mất' and exists (select 1 from public.inventory_scans x where x.session_id = p_id and x.barcode = c.barcode);
  get diagnostics v_found = row_count;
  update public.inventory_sessions set status = 'Đã chốt', closed_at = now(), closed_by = auth.uid(),
    result = jsonb_build_object('expected', (d->>'expected')::integer, 'scanned', jsonb_array_length(d->'scans'),
                                'matched', (select count(*) from jsonb_array_elements(d->'scans') x where x->>'result' = 'Khớp'),
                                'missing', v_missing, 'markedLost', v_marked, 'found', v_found)
   where id = p_id;
  perform private.add_log(null, 'Chốt kiểm kê', 'KK' || p_id || ': thiếu ' || v_missing || ' bản' ||
    case when v_marked > 0 then ', chuyển ' || v_marked || ' bản sang Mất' else '' end ||
    case when v_found > 0 then ', tìm lại ' || v_found || ' bản' else '' end);
  return private.inv_detail(p_id);
end;
$$;

do $$
declare fn text;
begin
  foreach fn in array array['public.inventory_list()', 'public.inventory_create(text,text)', 'public.inventory_get(bigint)',
    'public.inventory_scan(bigint,text)', 'public.inventory_unscan(bigint,text)', 'public.inventory_close(bigint,boolean)'] loop
    execute 'revoke all on function ' || fn || ' from public, anon';
    execute 'grant execute on function ' || fn || ' to authenticated';
  end loop;
end $$;

-- Quyền: kiểm kê thuộc mục "Quản lý sách"
insert into private.rpc_perms (fn, module, action) values
  ('inventory_list', 'sach', 'view'),
  ('inventory_get', 'sach', 'view'),
  ('inventory_create', 'sach', 'edit'),
  ('inventory_scan', 'sach', 'edit'),
  ('inventory_unscan', 'sach', 'edit'),
  ('inventory_close', 'sach', 'approve')
on conflict do nothing;
