-- Sự kiện thư viện đồng bộ với Tin tức:
--   1. Tin loại "Sự kiện" có thêm thời gian diễn ra, địa điểm, số chỗ.
--   2. Bạn đọc đăng ký tham gia sự kiện (bảng event_registrations), hủy đăng ký.
--   3. Thủ thư xem danh sách người đăng ký; xóa sự kiện thì báo cho người đã đăng ký.
--   4. Trang chủ lấy sự kiện sắp diễn ra từ đây (không còn dữ liệu mẫu viết sẵn).
-- Chạy SAU các file 001–012. Chạy lại nhiều lần vẫn an toàn.

alter table public.announcements add column if not exists event_at timestamptz;
alter table public.announcements add column if not exists location text;
alter table public.announcements add column if not exists capacity integer;
alter table public.announcements drop constraint if exists announcements_capacity_check;
alter table public.announcements add constraint announcements_capacity_check check (capacity is null or capacity between 1 and 2000);

create table if not exists public.event_registrations (
  id bigint generated always as identity primary key,
  announcement_id bigint not null references public.announcements (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seats integer not null default 1 check (seats between 1 and 4),
  created_at timestamptz not null default now(),
  unique (announcement_id, user_id)
);
alter table public.event_registrations enable row level security;
revoke all on public.event_registrations from anon, authenticated;

-- Danh sách tin (thêm thông tin sự kiện; số chỗ đã đăng ký; chỗ mình đã đăng ký nếu đã đăng nhập)
create or replace function public.announcement_list()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'title', a.title, 'category', a.category, 'content', a.content,
    'createdAt', coalesce(a.publish_at, a.created_at), 'updatedAt', a.updated_at, 'author', p.full_name,
    'publishAt', coalesce(a.publish_at, a.created_at),
    'scheduled', coalesce(a.publish_at, a.created_at) > now(),
    'eventAt', a.event_at, 'location', a.location, 'capacity', a.capacity,
    'registered', (select coalesce(sum(r.seats), 0) from public.event_registrations r where r.announcement_id = a.id),
    'registrations', (select count(*) from public.event_registrations r where r.announcement_id = a.id),
    'mySeats', (select r.seats from public.event_registrations r where r.announcement_id = a.id and r.user_id = auth.uid())
  ) order by coalesce(a.publish_at, a.created_at) desc), '[]'::jsonb)
  from public.announcements a left join public.profiles p on p.id = a.author_id
  where coalesce(a.publish_at, a.created_at) <= now() or private.is_staff()
$$;
grant execute on function public.announcement_list() to anon, authenticated;

-- Đăng / sửa tin: tin "Sự kiện" bắt buộc có thời gian diễn ra và địa điểm
drop function if exists public.announcement_save(bigint, text, text, text, timestamptz);
create or replace function public.announcement_save(p_id bigint, p_title text, p_category text, p_content text,
  p_publish_at timestamptz default null, p_event_at timestamptz default null, p_location text default null,
  p_capacity integer default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id bigint;
  v_at timestamptz := p_publish_at;
  v_note text := '';
  v_event boolean := p_category = 'su-kien';
  v_taken integer;
begin
  perform private.require_staff();
  if nullif(trim(p_title), '') is null or nullif(trim(p_content), '') is null then
    raise exception 'Vui lòng nhập tiêu đề và nội dung.';
  end if;
  if p_category not in ('thong-bao', 'sach-moi', 'su-kien', 'bao-tri') then raise exception 'Loại tin không hợp lệ.'; end if;
  if v_at is not null and v_at > now() + interval '365 days' then raise exception 'Chỉ hẹn giờ đăng trong vòng 1 năm.'; end if;
  if v_event then
    if p_event_at is null then raise exception 'Vui lòng chọn thời gian diễn ra sự kiện.'; end if;
    if nullif(trim(p_location), '') is null then raise exception 'Vui lòng nhập địa điểm tổ chức.'; end if;
    if p_capacity is not null and (p_capacity < 1 or p_capacity > 2000) then raise exception 'Số chỗ từ 1 đến 2000 (để trống nếu không giới hạn).'; end if;
    if p_id is not null and p_capacity is not null then
      select coalesce(sum(seats), 0) into v_taken from public.event_registrations where announcement_id = p_id;
      if v_taken > p_capacity then raise exception 'Đã có % chỗ được đăng ký, không thể giảm số chỗ xuống %.', v_taken, p_capacity; end if;
    end if;
  end if;
  if v_at is not null and v_at > now() then v_note := ' (hẹn đăng ' || private.fmt_date(v_at) || ' ' || to_char(v_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI') || ')'; end if;
  if p_id is null then
    insert into public.announcements (title, category, content, author_id, publish_at, event_at, location, capacity)
    values (trim(p_title), p_category, trim(p_content), auth.uid(), coalesce(v_at, now()),
            case when v_event then p_event_at end, case when v_event then trim(p_location) end, case when v_event then p_capacity end)
    returning id into v_id;
    perform private.add_log(null, 'Đăng thông báo', trim(p_title) || v_note);
  else
    update public.announcements set title = trim(p_title), category = p_category, content = trim(p_content), updated_at = now(),
      publish_at = coalesce(v_at, publish_at, created_at),
      event_at = case when v_event then p_event_at end,
      location = case when v_event then trim(p_location) end,
      capacity = case when v_event then p_capacity end
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Không tìm thấy tin cần sửa.'; end if;
    perform private.add_log(null, 'Sửa thông báo', trim(p_title) || v_note);
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function public.announcement_save(bigint, text, text, text, timestamptz, timestamptz, text, integer) from public, anon;
grant execute on function public.announcement_save(bigint, text, text, text, timestamptz, timestamptz, text, integer) to authenticated;

-- Xóa tin: nếu là sự kiện chưa diễn ra thì báo cho người đã đăng ký
create or replace function public.announcement_delete(p_id bigint)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare a public.announcements;
begin
  perform private.require_staff();
  select * into a from public.announcements where id = p_id;
  if a.id is null then raise exception 'Không tìm thấy tin cần xóa.'; end if;
  if a.category = 'su-kien' and a.event_at > now() then
    insert into public.notifications (user_id, message)
    select r.user_id, 'Sự kiện "' || a.title || '" (' || private.fmt_date(a.event_at) || ') đã bị hủy. Đăng ký của bạn không còn hiệu lực.'
    from public.event_registrations r where r.announcement_id = a.id;
  end if;
  delete from public.announcements where id = p_id;
  perform private.add_log(null, 'Xóa thông báo', a.title);
end;
$$;

-- Đăng ký tham gia (đăng ký lại thì cập nhật số chỗ)
create or replace function public.event_register(p_id bigint, p_seats integer)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  a public.announcements;
  v_uid uuid := auth.uid();
  v_taken integer;
  v_old integer;
begin
  if v_uid is null then raise exception 'Vui lòng đăng nhập để đăng ký tham gia.'; end if;
  if not exists (select 1 from public.profiles where id = v_uid and status = 'Hoạt động' and deleted_at is null) then
    raise exception 'Tài khoản chưa hoạt động nên chưa đăng ký được.';
  end if;
  if p_seats is null or p_seats < 1 or p_seats > 4 then raise exception 'Mỗi người đăng ký từ 1 đến 4 chỗ.'; end if;
  select * into a from public.announcements where id = p_id for update;
  if a.id is null or a.category <> 'su-kien' or coalesce(a.publish_at, a.created_at) > now() then
    raise exception 'Không tìm thấy sự kiện.';
  end if;
  if a.event_at is null or a.event_at <= now() then raise exception 'Sự kiện đã diễn ra, không nhận đăng ký nữa.'; end if;
  select seats into v_old from public.event_registrations where announcement_id = p_id and user_id = v_uid;
  if a.capacity is not null then
    select coalesce(sum(seats), 0) into v_taken from public.event_registrations where announcement_id = p_id and user_id <> v_uid;
    if v_taken + p_seats > a.capacity then
      raise exception 'Chỉ còn % chỗ trống.', greatest(a.capacity - v_taken, 0);
    end if;
  end if;
  insert into public.event_registrations (announcement_id, user_id, seats) values (p_id, v_uid, p_seats)
  on conflict (announcement_id, user_id) do update set seats = excluded.seats;
  if v_old is null then
    insert into public.notifications (user_id, message)
    values (v_uid, 'Bạn đã đăng ký ' || p_seats || ' chỗ tham gia "' || a.title || '" lúc ' ||
      to_char(a.event_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI') || ' ngày ' || private.fmt_date(a.event_at) || ', tại ' || a.location || '.');
  end if;
  perform private.add_log(null, case when v_old is null then 'Đăng ký sự kiện' else 'Sửa đăng ký sự kiện' end, a.title || ' – ' || p_seats || ' chỗ');
  return jsonb_build_object('seats', p_seats,
    'registered', (select coalesce(sum(seats), 0) from public.event_registrations where announcement_id = p_id));
end;
$$;

create or replace function public.event_cancel(p_id bigint)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_title text;
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập.'; end if;
  select title into v_title from public.announcements where id = p_id;
  delete from public.event_registrations where announcement_id = p_id and user_id = auth.uid();
  if not found then raise exception 'Bạn chưa đăng ký sự kiện này.'; end if;
  perform private.add_log(null, 'Hủy đăng ký sự kiện', coalesce(v_title, ''));
  return jsonb_build_object('registered', (select coalesce(sum(seats), 0) from public.event_registrations where announcement_id = p_id));
end;
$$;

-- Thủ thư: danh sách người đăng ký một sự kiện
create or replace function public.event_registrations_list(p_id bigint)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'name', p.full_name, 'email', p.email, 'phone', p.phone, 'seats', r.seats, 'createdAt', r.created_at
    ) order by r.created_at)
    from public.event_registrations r join public.profiles p on p.id = r.user_id
    where r.announcement_id = p_id), '[]'::jsonb);
end;
$$;

revoke all on function public.event_register(bigint, integer) from public, anon;
revoke all on function public.event_cancel(bigint) from public, anon;
revoke all on function public.event_registrations_list(bigint) from public, anon;
grant execute on function public.event_register(bigint, integer) to authenticated;
grant execute on function public.event_cancel(bigint) to authenticated;
grant execute on function public.event_registrations_list(bigint) to authenticated;

insert into private.rpc_perms (fn, module, action) values ('event_registrations_list', 'thong_bao', 'view')
on conflict do nothing;

-- Sao lưu / phục hồi kèm danh sách đăng ký sự kiện
do $$
declare v_src text; v_new text;
begin
  v_src := pg_get_functiondef('private.backup_data()'::regprocedure);
  if position('eventRegistrations' in v_src) = 0 then
    v_new := replace(v_src,
      $r$'announcements', coalesce((select jsonb_agg(to_jsonb(a)) from public.announcements a), '[]'),$r$,
      $r$'announcements', coalesce((select jsonb_agg(to_jsonb(a)) from public.announcements a), '[]'),
    'eventRegistrations', coalesce((select jsonb_agg(to_jsonb(e)) from public.event_registrations e), '[]'),$r$);
    if v_new = v_src then raise exception 'Không sửa được private.backup_data'; end if;
    execute v_new;
  end if;

  v_src := pg_get_functiondef('public.backup_restore(jsonb,text)'::regprocedure);
  if position('event_registrations' in v_src) = 0 then
    v_new := replace(v_src,
      $r$perform setval(pg_get_serial_sequence('public.announcements', 'id'), greatest(1, coalesce((select max(id) from public.announcements), 1)));$r$,
      $r$perform setval(pg_get_serial_sequence('public.announcements', 'id'), greatest(1, coalesce((select max(id) from public.announcements), 1)));
  insert into public.event_registrations overriding system value
    select * from jsonb_populate_recordset(null::public.event_registrations, coalesce(p_data->'eventRegistrations', '[]'))
    where user_id in (select id from public.profiles) and announcement_id in (select id from public.announcements);
  perform setval(pg_get_serial_sequence('public.event_registrations', 'id'), greatest(1, coalesce((select max(id) from public.event_registrations), 1)));$r$);
    if v_new = v_src then raise exception 'Không sửa được public.backup_restore'; end if;
    execute v_new;
  end if;
end $$;

-- 4 sự kiện mẫu (bỏ qua nếu đã có sự kiện cùng tên). Ngày tính từ lúc chạy file này.
insert into public.announcements (title, category, content, publish_at, event_at, location, capacity)
select v.title, 'su-kien', v.content, now(),
       (date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') + v.day_offset * interval '1 day' + v.at_time) at time zone 'Asia/Ho_Chi_Minh',
       v.location, v.capacity
from (values
  ('Tọa đàm: Đọc sách thế nào cho hiệu quả',
   'Buổi trò chuyện với giảng viên và các bạn sinh viên đọc nhiều về cách chọn sách, ghi chú khi đọc và giữ thói quen đọc mỗi ngày. Cuối buổi có phần hỏi đáp và tặng sách cho người đặt câu hỏi hay.',
   7, time '18:00', 'Phòng đọc tầng 2', 60),
  ('Hội thảo: Kỹ năng tra cứu tài liệu số',
   'Hướng dẫn tìm tài liệu trên Thư viện số và các cơ sở dữ liệu học thuật, cách đánh giá nguồn và trích dẫn đúng chuẩn. Mang theo máy tính để thực hành ngay tại buổi hội thảo.',
   14, time '14:00', 'Phòng máy tính tầng 1', 40),
  ('Ngày hội đổi sách cũ',
   'Mang sách bạn đã đọc xong đến đổi lấy cuốn sách khác. Mỗi cuốn sách còn tốt đổi được một phiếu chọn sách. Sách không đổi hết sẽ được tặng cho tủ sách cộng đồng của thư viện.',
   21, time '08:30', 'Sảnh chính thư viện', null),
  ('Câu lạc bộ đọc sách: Văn học Việt Nam hiện đại',
   'Buổi sinh hoạt định kỳ của câu lạc bộ đọc sách, chủ đề tháng này là văn học Việt Nam hiện đại. Đọc trước một tác phẩm bất kỳ trong danh sách giới thiệu ở quầy thủ thư để cùng thảo luận.',
   28, time '17:30', 'Phòng sinh hoạt nhóm tầng 3', 30)
) as v(title, content, day_offset, at_time, location, capacity)
where not exists (select 1 from public.announcements x where x.category = 'su-kien' and x.title = v.title);
