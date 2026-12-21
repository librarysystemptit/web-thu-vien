-- Liên hệ với thủ thư: bạn đọc (hoặc khách chưa đăng nhập, ví dụ tài khoản bị khóa) gửi yêu cầu hỗ trợ
-- ở trang Liên hệ; thủ thư xem, trả lời, đóng yêu cầu ở trang Hỗ trợ bạn đọc (ho-tro.html).
-- Câu trả lời gửi về mục Thông báo của bạn đọc; khách chưa đăng nhập được trả lời qua email.
-- Chạy được nhiều lần.

create sequence if not exists public.support_no_seq;

create table if not exists public.support_requests (
  id text primary key default ('LH' || lpad(nextval('public.support_no_seq')::text, 4, '0')),
  user_id uuid references public.profiles (id) on delete set null,
  full_name text not null,
  email text not null,
  topic text not null default 'Khác'
    check (topic in ('Thẻ thư viện', 'Mượn, trả, gia hạn', 'Vi phạm, tiền phạt', 'Tài khoản, đăng nhập', 'Tài liệu số', 'Khác')),
  subject text not null,
  message text not null,
  status text not null default 'Chờ xử lý' check (status in ('Chờ xử lý', 'Đã trả lời', 'Đã đóng')),
  reply text,
  replied_by uuid references public.profiles (id) on delete set null,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_requests_status_created on public.support_requests (status, created_at desc);
create index if not exists support_requests_user on public.support_requests (user_id, created_at desc);
create index if not exists support_requests_email on public.support_requests (lower(email), created_at desc);

-- Chỉ đọc, ghi qua các hàm bên dưới
alter table public.support_requests enable row level security;
revoke all on public.support_requests from anon, authenticated;
revoke all on sequence public.support_no_seq from anon, authenticated;

-- Mục quyền mới cho thủ thư: Hỗ trợ bạn đọc
insert into private.perm_modules (module, role, label, view_label, edit_label, approve_label, sort) values
  ('ho_tro', 'thuthu', 'Hỗ trợ bạn đọc', 'Xem yêu cầu liên hệ', 'Trả lời, đóng yêu cầu', null, 8)
on conflict (module) do update set role = excluded.role, label = excluded.label, view_label = excluded.view_label,
  edit_label = excluded.edit_label, approve_label = excluded.approve_label, sort = excluded.sort;
update private.perm_modules set sort = 9 where module = 'nhat_ky' and sort < 9;

insert into public.role_permissions (role, module, can_view, can_edit, can_approve)
values ('thuthu', 'ho_tro', true, true, false)
on conflict (role, module) do nothing;

insert into private.rpc_perms (fn, module, action) values
  ('support_list', 'ho_tro', 'view'), ('support_reply', 'ho_tro', 'edit')
on conflict (fn) do update set module = excluded.module, action = excluded.action;

create or replace function private.support_json(r public.support_requests)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', r.id, 'userId', r.user_id, 'name', r.full_name, 'email', r.email, 'topic', r.topic,
    'subject', r.subject, 'message', r.message, 'status', r.status, 'reply', r.reply,
    'repliedBy', (select full_name from public.profiles where id = r.replied_by), 'repliedAt', r.replied_at,
    'createdAt', r.created_at, 'isGuest', r.user_id is null,
    'reader', case when r.user_id is null then null else (
      select jsonb_build_object('role', p.role, 'status', p.status, 'studentCode', p.student_code, 'readerType', p.reader_type)
      from public.profiles p where p.id = r.user_id) end
  )
$$;

-- Gửi yêu cầu liên hệ. Đã đăng nhập: lấy họ tên, email theo tài khoản. Chưa đăng nhập: dùng thông tin nhập vào.
create or replace function public.support_create(p_name text, p_email text, p_topic text, p_subject text, p_message text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_subject text := nullif(trim(coalesce(p_subject, '')), '');
  v_message text := nullif(trim(coalesce(p_message, '')), '');
  v_topic text := coalesce(nullif(trim(coalesce(p_topic, '')), ''), 'Khác');
  v_recent integer;
  v public.profiles;
  r public.support_requests;
begin
  if v_uid is not null then
    select * into v from public.profiles where id = v_uid;
    if found then
      v_name := coalesce(nullif(trim(v.full_name), ''), v_name);
      v_email := coalesce(lower(nullif(trim(v.email), '')), v_email);
    end if;
  end if;
  if v_name is null or length(v_name) < 2 then raise exception 'Vui lòng nhập họ và tên.'; end if;
  if length(v_name) > 100 then raise exception 'Họ và tên tối đa 100 ký tự.'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email không hợp lệ.'; end if;
  if v_topic not in ('Thẻ thư viện', 'Mượn, trả, gia hạn', 'Vi phạm, tiền phạt', 'Tài khoản, đăng nhập', 'Tài liệu số', 'Khác') then
    raise exception 'Vui lòng chọn loại vấn đề.';
  end if;
  if v_subject is null then raise exception 'Vui lòng nhập chủ đề.'; end if;
  if length(v_subject) > 150 then raise exception 'Chủ đề tối đa 150 ký tự.'; end if;
  if v_message is null or length(v_message) < 10 then raise exception 'Nội dung cần ít nhất 10 ký tự để thủ thư hiểu rõ vấn đề.'; end if;
  if length(v_message) > 2000 then raise exception 'Nội dung tối đa 2.000 ký tự.'; end if;

  -- Chống gửi dồn: tối đa 5 yêu cầu mỗi giờ cho một email
  select count(*) into v_recent from public.support_requests
  where lower(email) = v_email and created_at > now() - interval '1 hour';
  if v_recent >= 5 then
    raise exception 'Bạn đã gửi 5 yêu cầu trong 1 giờ qua. Vui lòng chờ thủ thư phản hồi hoặc liên hệ trực tiếp quầy thủ thư.';
  end if;

  insert into public.support_requests (user_id, full_name, email, topic, subject, message)
  values (v_uid, v_name, v_email, v_topic, v_subject, v_message)
  returning * into r;
  perform private.add_log(v_uid, 'Gửi liên hệ', r.id || ' (' || v_topic || '): ' || v_subject ||
    case when v_uid is null then ' – khách ' || v_email else '' end);
  if v_uid is not null then
    perform private.add_notice(v_uid, 'Thư viện đã nhận yêu cầu liên hệ ' || r.id || ' "' || v_subject ||
      '". Thủ thư sẽ trả lời tại mục Thông báo này.');
  end if;
  return private.support_json(r);
end;
$$;

-- Yêu cầu liên hệ của bạn đọc đang đăng nhập
create or replace function public.support_my()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập.'; end if;
  return coalesce((select jsonb_agg(private.support_json(r) order by r.created_at desc)
                   from public.support_requests r where r.user_id = auth.uid()), '[]'::jsonb);
end;
$$;

-- Danh sách cho thủ thư (lọc theo trạng thái), kèm số lượng từng trạng thái
create or replace function public.support_list(p_status text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(private.support_json(r) order by
                         case r.status when 'Chờ xử lý' then 0 when 'Đã trả lời' then 1 else 2 end, r.created_at desc)
                       from (select * from public.support_requests
                             where p_status is null or p_status = '' or status = p_status
                             order by created_at desc limit 300) r), '[]'::jsonb),
    'counts', jsonb_build_object(
      'Chờ xử lý', (select count(*) from public.support_requests where status = 'Chờ xử lý'),
      'Đã trả lời', (select count(*) from public.support_requests where status = 'Đã trả lời'),
      'Đã đóng', (select count(*) from public.support_requests where status = 'Đã đóng'))
  );
end;
$$;

-- Thủ thư trả lời (và có thể đóng luôn) một yêu cầu
create or replace function public.support_reply(p_id text, p_reply text, p_close boolean default false)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  r public.support_requests;
  v_reply text := nullif(trim(coalesce(p_reply, '')), '');
begin
  perform private.require_staff();
  select * into r from public.support_requests where id = upper(trim(p_id)) for update;
  if not found then raise exception 'Không tìm thấy yêu cầu %.', p_id; end if;
  if r.status = 'Đã đóng' then raise exception 'Yêu cầu % đã đóng.', r.id; end if;
  if v_reply is null and not coalesce(p_close, false) then raise exception 'Vui lòng nhập nội dung trả lời.'; end if;
  if v_reply is not null and length(v_reply) > 2000 then raise exception 'Nội dung trả lời tối đa 2.000 ký tự.'; end if;

  update public.support_requests set
    reply = coalesce(v_reply, reply),
    replied_by = case when v_reply is not null then auth.uid() else replied_by end,
    replied_at = case when v_reply is not null then now() else replied_at end,
    status = case when coalesce(p_close, false) then 'Đã đóng' else 'Đã trả lời' end,
    updated_at = now()
  where id = r.id
  returning * into r;

  if v_reply is not null then
    perform private.add_notice(r.user_id, 'Thủ thư đã trả lời yêu cầu liên hệ ' || r.id || ' "' || r.subject || '": ' || v_reply);
  elsif r.user_id is not null then
    perform private.add_notice(r.user_id, 'Yêu cầu liên hệ ' || r.id || ' "' || r.subject || '" đã được thủ thư đóng.');
  end if;
  perform private.add_log(r.user_id, case when v_reply is null then 'Đóng yêu cầu liên hệ' else 'Trả lời liên hệ' end,
    r.id || ': ' || r.subject || case when r.user_id is null then ' (khách ' || r.email || ', trả lời qua email)' else '' end);
  return private.support_json(r);
end;
$$;

revoke all on function private.support_json(public.support_requests) from public, anon, authenticated;
revoke all on function public.support_create(text, text, text, text, text) from public;
revoke all on function public.support_my() from public, anon;
revoke all on function public.support_list(text) from public, anon;
revoke all on function public.support_reply(text, text, boolean) from public, anon;
grant execute on function public.support_create(text, text, text, text, text) to anon, authenticated;
grant execute on function public.support_my() to authenticated;
grant execute on function public.support_list(text) to authenticated;
grant execute on function public.support_reply(text, text, boolean) to authenticated;
