-- Sách, bản sách, phiếu mượn, gia hạn và tin tức lưu trên Supabase (thay cho localStorage của trình duyệt),
-- để bạn đọc và thủ thư ở các máy khác nhau thấy cùng một dữ liệu.
-- Quy tắc: docs/quy-tac.md mục 3 đến 6. Mượn và gia hạn đạt điều kiện thì hệ thống tự duyệt;
-- chưa đạt thì lưu lý do và chuyển thủ thư.
-- Chạy SAU 202612140005_card_auto_approve.sql. Chạy lại nhiều lần vẫn an toàn.

-- ---------------------------------------------------------------------------
-- 1. Tham số
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('max_books', 5, 'Số cuốn tối đa đang mượn, đang giữ và đang yêu cầu'),
  ('loan_days', 30, 'Số ngày mượn tính từ ngày nhận sách'),
  ('hold_hours', 48, 'Số giờ giữ sách chờ bạn đọc đến nhận'),
  ('max_renewals', 1, 'Số lần gia hạn tối đa mỗi phiếu mượn'),
  ('renew_days', 14, 'Số ngày cộng thêm mỗi lần gia hạn')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Bảng
-- ---------------------------------------------------------------------------
create sequence if not exists public.title_no_seq;
create sequence if not exists public.copy_no_seq;
create sequence if not exists public.loan_no_seq;
create sequence if not exists public.renewal_no_seq;

create table if not exists public.titles (
  id text primary key default ('T' || lpad(nextval('public.title_no_seq')::text, 3, '0')),
  title text not null,
  authors text[] not null default '{}',
  publisher text not null default '',
  year integer,
  isbn text not null default '',
  category text not null default 'Khác',
  price integer not null default 0 check (price >= 0),
  summary text not null default '',
  cover text,
  digital_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.copies (
  barcode text primary key default ('BC' || lpad(nextval('public.copy_no_seq')::text, 4, '0')),
  title_id text not null references public.titles (id) on delete cascade,
  status text not null default 'Có sẵn'
    check (status in ('Có sẵn', 'Đã giữ', 'Đang mượn', 'Hỏng', 'Mất', 'Chỉ đọc tại chỗ', 'Bảo trì')),
  shelf text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists copies_title on public.copies (title_id);

create table if not exists public.loans (
  id text primary key default ('L' || lpad(nextval('public.loan_no_seq')::text, 4, '0')),
  user_id uuid not null references public.profiles (id) on delete cascade,
  barcode text not null references public.copies (barcode) on delete restrict,
  status text not null check (status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn', 'Đã trả', 'Từ chối', 'Đã hủy')),
  source text not null default 'online',
  requested_at timestamptz not null default now(),
  approved_at timestamptz,
  auto_approved boolean not null default false,
  review_reasons text[] not null default '{}',
  hold_until timestamptz,
  borrow_date timestamptz,
  due_date timestamptz,
  returned_at timestamptz,
  renewals integer not null default 0,
  processed_by uuid references public.profiles (id) on delete set null,
  handed_by uuid references public.profiles (id) on delete set null,
  reject_reason text,
  cancel_reason text
);
create index if not exists loans_user on public.loans (user_id, requested_at desc);
create index if not exists loans_status on public.loans (status);

create table if not exists public.renewals (
  id text primary key default ('GH' || lpad(nextval('public.renewal_no_seq')::text, 4, '0')),
  loan_id text not null references public.loans (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  days integer not null,
  old_due_date timestamptz,
  new_due_date timestamptz,
  review_reasons text[] not null default '{}',
  auto_approved boolean not null default false,
  status text not null check (status in ('Chờ duyệt', 'Đã duyệt', 'Từ chối')),
  decided_at timestamptz,
  processed_by uuid references public.profiles (id) on delete set null,
  reject_reason text
);

-- Hàng đợi đặt trước (chức năng mở rộng, hiện chỉ dùng để kiểm tra khi gia hạn)
create table if not exists public.reservations (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title_id text not null references public.titles (id) on delete cascade,
  status text not null default 'Đang chờ',
  created_at timestamptz not null default now()
);

create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  title text not null,
  category text not null default 'thong-bao' check (category in ('thong-bao', 'sach-moi', 'su-kien', 'bao-tri')),
  content text not null,
  author_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- RLS: danh mục sách và tin tức ai cũng đọc được; phiếu mượn chỉ chủ phiếu hoặc thủ thư. Mọi thay đổi đi qua RPC.
alter table public.titles enable row level security;
alter table public.copies enable row level security;
alter table public.loans enable row level security;
alter table public.renewals enable row level security;
alter table public.reservations enable row level security;
alter table public.announcements enable row level security;
revoke all on public.titles, public.copies, public.loans, public.renewals, public.reservations, public.announcements from anon, authenticated;
grant select on public.titles, public.copies, public.announcements to anon, authenticated;
grant select on public.loans, public.renewals, public.reservations to authenticated;
drop policy if exists "titles_read_all" on public.titles;
create policy "titles_read_all" on public.titles for select to anon, authenticated using (true);
drop policy if exists "copies_read_all" on public.copies;
create policy "copies_read_all" on public.copies for select to anon, authenticated using (true);
drop policy if exists "announcements_read_all" on public.announcements;
create policy "announcements_read_all" on public.announcements for select to anon, authenticated using (true);
drop policy if exists "loans_read_own_or_staff" on public.loans;
create policy "loans_read_own_or_staff" on public.loans for select to authenticated
  using (user_id = auth.uid() or public.current_user_is_staff());
drop policy if exists "renewals_read_own_or_staff" on public.renewals;
create policy "renewals_read_own_or_staff" on public.renewals for select to authenticated
  using (user_id = auth.uid() or public.current_user_is_staff());
drop policy if exists "reservations_read_own_or_staff" on public.reservations;
create policy "reservations_read_own_or_staff" on public.reservations for select to authenticated
  using (user_id = auth.uid() or public.current_user_is_staff());

-- ---------------------------------------------------------------------------
-- 3. Hàm nội bộ
-- ---------------------------------------------------------------------------
create or replace function private.end_of_day(p_at timestamptz)
returns timestamptz language sql immutable
set search_path = pg_catalog
as $$ select (date_trunc('day', p_at at time zone 'Asia/Ho_Chi_Minh') + interval '23 hours 59 minutes') at time zone 'Asia/Ho_Chi_Minh' $$;

-- Quá hạn giữ sách thì tự hủy, trả bản sách về "Có sẵn"
create or replace function private.sweep_holds()
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare r record; n integer := 0;
begin
  for r in
    update public.loans set status = 'Đã hủy',
      cancel_reason = 'Quá ' || private.setting('hold_hours') || ' giờ không nhận sách'
    where status in ('Chờ duyệt', 'Đã duyệt') and hold_until < now()
    returning id, user_id, barcode
  loop
    update public.copies set status = 'Có sẵn' where barcode = r.barcode and status = 'Đã giữ';
    perform private.add_notice(r.user_id, 'Yêu cầu mượn ' || r.id || ' đã tự hủy vì quá ' ||
      private.setting('hold_hours') || ' giờ không đến nhận sách.');
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function private.loan_json(p_id text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', l.id, 'status', l.status, 'barcode', l.barcode, 'shelf', c.shelf,
    'titleId', t.id, 'title', t.title, 'authors', to_jsonb(t.authors),
    'userId', l.user_id, 'userName', p.full_name, 'userEmail', p.email,
    'source', l.source, 'requestedAt', l.requested_at, 'approvedAt', l.approved_at,
    'autoApproved', l.auto_approved, 'reasons', to_jsonb(l.review_reasons),
    'holdUntil', l.hold_until, 'borrowDate', l.borrow_date, 'dueDate', l.due_date,
    'returnedAt', l.returned_at, 'renewals', l.renewals,
    'rejectReason', l.reject_reason, 'cancelReason', l.cancel_reason,
    'overdue', l.status = 'Đang mượn' and l.due_date < now()
  )
  from public.loans l
  join public.copies c on c.barcode = l.barcode
  join public.titles t on t.id = c.title_id
  join public.profiles p on p.id = l.user_id
  where l.id = p_id
$$;

create or replace function private.renewal_json(p_id text)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', r.id, 'loanId', r.loan_id, 'status', r.status, 'days', r.days,
    'requestedAt', r.requested_at, 'decidedAt', r.decided_at,
    'oldDueDate', r.old_due_date, 'newDueDate', r.new_due_date, 'dueDate', l.due_date,
    'reasons', to_jsonb(r.review_reasons), 'autoApproved', r.auto_approved, 'rejectReason', r.reject_reason,
    'title', t.title, 'barcode', l.barcode, 'userName', p.full_name, 'userEmail', p.email
  )
  from public.renewals r
  join public.loans l on l.id = r.loan_id
  join public.copies c on c.barcode = l.barcode
  join public.titles t on t.id = c.title_id
  join public.profiles p on p.id = r.user_id
  where r.id = p_id
$$;

-- Lý do chung khiến bạn đọc chưa được tự duyệt (dùng cho mượn và gia hạn)
create or replace function private.reader_flags(p_user uuid)
returns text[] language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v text[] := '{}';
  c public.library_cards;
  v_unpaid integer;
begin
  c := private.live_card(p_user);
  if c.status = 'Đã khóa' then
    v := v || ('Thẻ đang bị khóa quyền mượn' || coalesce(' (' || c.lock_reason || ')', ''));
  end if;
  select coalesce(sum(fine_amount), 0) into v_unpaid from public.violations
  where user_id = p_user and fine_status = 'Chưa nộp';
  if v_unpaid > 0 then v := v || ('Còn ' || private.fmt_money(v_unpaid) || ' tiền phạt chưa nộp'); end if;
  return v;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. RPC công khai: danh mục sách, tin tức
-- ---------------------------------------------------------------------------
create or replace function public.catalog_list()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'title', t.title, 'authors', to_jsonb(t.authors), 'publisher', t.publisher,
    'year', t.year, 'isbn', t.isbn, 'category', t.category, 'price', t.price, 'summary', t.summary,
    'cover', t.cover, 'digitalUrl', t.digital_url,
    'copies', coalesce((select jsonb_agg(jsonb_build_object('barcode', c.barcode, 'status', c.status, 'shelf', c.shelf)
                                         order by c.barcode)
                        from public.copies c where c.title_id = t.id), '[]'::jsonb)
  ) order by t.id), '[]'::jsonb)
  from public.titles t
$$;

create or replace function public.announcement_list()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'title', a.title, 'category', a.category, 'content', a.content,
    'createdAt', a.created_at, 'updatedAt', a.updated_at, 'author', p.full_name
  ) order by a.created_at desc), '[]'::jsonb)
  from public.announcements a left join public.profiles p on p.id = a.author_id
$$;

-- ---------------------------------------------------------------------------
-- 5. RPC bạn đọc: mượn, hủy, gia hạn, xem phiếu
-- ---------------------------------------------------------------------------
create or replace function public.loan_request(p_title_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles;
  v_title public.titles;
  v_copy public.copies;
  c public.library_cards;
  v_reasons text[];
  v_active integer;
  v_max integer := private.setting('max_books')::integer;
  v_auto boolean;
  v_hold timestamptz := now() + make_interval(hours => private.setting('hold_hours')::integer);
  v_id text;
begin
  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.role <> 'bandoc' then raise exception 'Chỉ bạn đọc mới có thể gửi yêu cầu mượn.'; end if;
  perform private.sweep_holds();
  select * into v_title from public.titles where id = p_title_id;
  if not found then raise exception 'Không tìm thấy đầu sách.'; end if;

  -- Thẻ phải dùng được thì mới tạo yêu cầu
  c := private.live_card(v_uid);
  if c.id is null then
    select * into c from public.library_cards where user_id = v_uid and replaced_by is null
    order by requested_at desc limit 1;
    if c.id is null then raise exception 'Bạn chưa có thẻ thư viện. Hãy đăng ký thẻ trước khi mượn sách.'; end if;
    if c.status = 'Chờ duyệt' then raise exception 'Thẻ thư viện đang chờ duyệt.'; end if;
    if c.status in ('Chờ thanh toán', 'Chờ nhận thẻ') then raise exception 'Thẻ thư viện đang chờ thanh toán phí. Hãy thanh toán để kích hoạt thẻ.'; end if;
    raise exception 'Thẻ thư viện đã hết hạn.';
  end if;
  if c.expires_at is not null and c.expires_at < now() then raise exception 'Thẻ thư viện đã hết hạn.'; end if;

  if exists (select 1 from public.loans l join public.copies x on x.barcode = l.barcode
             where l.user_id = v_uid and x.title_id = p_title_id and l.status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn')) then
    raise exception 'Bạn đang mượn hoặc đã có yêu cầu với đầu sách này.';
  end if;

  select * into v_copy from public.copies where title_id = p_title_id and status = 'Có sẵn'
  order by barcode limit 1 for update skip locked;
  if not found then raise exception 'Hiện không còn bản sách có thể mượn.'; end if;

  v_reasons := private.reader_flags(v_uid);
  if exists (select 1 from public.loans where user_id = v_uid and status = 'Đang mượn' and due_date < now()) then
    v_reasons := v_reasons || 'Đang có sách quá hạn chưa trả'::text;
  end if;
  select count(*) into v_active from public.loans where user_id = v_uid and status in ('Chờ duyệt', 'Đã duyệt', 'Đang mượn');
  if v_active >= v_max then v_reasons := v_reasons || ('Đã mượn hoặc yêu cầu đủ ' || v_max || ' cuốn'); end if;
  v_auto := cardinality(v_reasons) = 0;

  update public.copies set status = 'Đã giữ' where barcode = v_copy.barcode;
  insert into public.loans (user_id, barcode, status, requested_at, approved_at, auto_approved, review_reasons, hold_until)
  values (v_uid, v_copy.barcode, case when v_auto then 'Đã duyệt' else 'Chờ duyệt' end, now(),
          case when v_auto then now() end, v_auto, v_reasons, v_hold)
  returning id into v_id;

  if v_auto then
    perform private.add_log(v_uid, 'Hệ thống tự duyệt mượn', v_id || ': ' || v_title.title);
    perform private.add_notice(v_uid, 'Yêu cầu mượn "' || v_title.title || '" đã được hệ thống tự duyệt. Hãy đến quầy nhận sách trước ' ||
      to_char(v_hold at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY') || '.');
  else
    perform private.add_log(v_uid, 'Chuyển thủ thư duyệt mượn', v_id || ': ' || array_to_string(v_reasons, '; '));
    perform private.add_notice(v_uid, 'Yêu cầu mượn "' || v_title.title || '" chưa tự duyệt được (' ||
      array_to_string(v_reasons, '; ') || ') và đã chuyển thủ thư xem xét.');
  end if;
  return jsonb_build_object('loan', private.loan_json(v_id), 'autoApproved', v_auto, 'reasons', to_jsonb(v_reasons));
end;
$$;

create or replace function public.loan_my()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Vui lòng đăng nhập.'; end if;
  perform private.sweep_holds();
  return jsonb_build_object(
    'loans', coalesce((select jsonb_agg(private.loan_json(id) order by requested_at desc)
                       from public.loans where user_id = v_uid), '[]'::jsonb),
    'renewals', coalesce((select jsonb_agg(private.renewal_json(id) order by requested_at)
                          from public.renewals where user_id = v_uid), '[]'::jsonb),
    'maxRenewals', private.setting('max_renewals'),
    'renewDays', private.setting('renew_days')
  );
end;
$$;

create or replace function public.loan_cancel(p_id text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare l public.loans;
begin
  select * into l from public.loans where id = p_id and user_id = auth.uid() for update;
  if not found or l.status not in ('Chờ duyệt', 'Đã duyệt') then
    raise exception 'Không tìm thấy yêu cầu đang chờ của bạn hoặc yêu cầu không thể hủy.';
  end if;
  update public.loans set status = 'Đã hủy', cancel_reason = 'Bạn đọc tự hủy' where id = p_id;
  update public.copies set status = 'Có sẵn' where barcode = l.barcode and status = 'Đã giữ';
  perform private.add_log(l.user_id, 'Hủy yêu cầu mượn', p_id);
end;
$$;

create or replace function public.renewal_request(p_loan_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  l public.loans;
  v_title_id text;
  v_reasons text[];
  v_days integer := private.setting('renew_days')::integer;
  v_max integer := private.setting('max_renewals')::integer;
  v_auto boolean;
  v_new timestamptz;
  v_id text;
begin
  select * into l from public.loans where id = p_loan_id and user_id = v_uid and status = 'Đang mượn' for update;
  if not found then raise exception 'Không tìm thấy phiếu mượn đang mượn của bạn.'; end if;
  if exists (select 1 from public.renewals where loan_id = p_loan_id and status = 'Chờ duyệt') then
    raise exception 'Phiếu mượn đã có đơn gia hạn đang chờ thủ thư duyệt.';
  end if;
  select title_id into v_title_id from public.copies where barcode = l.barcode;

  v_reasons := private.reader_flags(v_uid);
  if l.due_date < now() then v_reasons := v_reasons || 'Sách đã quá hạn trả'::text; end if;
  if l.renewals >= v_max then v_reasons := v_reasons || ('Đã gia hạn đủ ' || v_max || ' lần'); end if;
  if exists (select 1 from public.reservations where title_id = v_title_id and status = 'Đang chờ' and user_id <> v_uid) then
    v_reasons := v_reasons || 'Đầu sách đang có người đặt trước'::text;
  end if;
  v_auto := cardinality(v_reasons) = 0;
  v_new := private.end_of_day(l.due_date + make_interval(days => v_days));

  insert into public.renewals (loan_id, user_id, days, old_due_date, new_due_date, review_reasons, auto_approved, status, decided_at)
  values (p_loan_id, v_uid, v_days, l.due_date, case when v_auto then v_new end, v_reasons, v_auto,
          case when v_auto then 'Đã duyệt' else 'Chờ duyệt' end, case when v_auto then now() end)
  returning id into v_id;
  if v_auto then
    update public.loans set due_date = v_new, renewals = renewals + 1 where id = p_loan_id;
    perform private.add_log(v_uid, 'Hệ thống tự duyệt gia hạn', v_id || ': ' || p_loan_id || ' đến ' || private.fmt_date(v_new));
    perform private.add_notice(v_uid, 'Đã gia hạn phiếu ' || p_loan_id || ' đến ' || private.fmt_date(v_new) || ' (hệ thống tự duyệt).');
  else
    perform private.add_log(v_uid, 'Chuyển thủ thư duyệt gia hạn', v_id || ': ' || array_to_string(v_reasons, '; '));
    perform private.add_notice(v_uid, 'Đơn gia hạn phiếu ' || p_loan_id || ' chưa tự duyệt được (' ||
      array_to_string(v_reasons, '; ') || ') và đã chuyển thủ thư xem xét.');
  end if;
  return jsonb_build_object('renewal', private.renewal_json(v_id), 'autoApproved', v_auto,
                            'reasons', to_jsonb(v_reasons), 'dueDate', case when v_auto then v_new else l.due_date end);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. RPC thủ thư: bàn mượn trả
-- ---------------------------------------------------------------------------
create or replace function public.loan_desk()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  perform private.sweep_holds();
  return jsonb_build_object(
    'flaggedLoans', coalesce((select jsonb_agg(private.loan_json(id) order by requested_at desc)
                              from public.loans where status = 'Chờ duyệt'), '[]'::jsonb),
    'waitingPickup', coalesce((select jsonb_agg(private.loan_json(id) order by hold_until)
                               from public.loans where status = 'Đã duyệt'), '[]'::jsonb),
    'flaggedRenewals', coalesce((select jsonb_agg(private.renewal_json(id) order by requested_at desc)
                                 from public.renewals where status = 'Chờ duyệt'), '[]'::jsonb),
    'borrowing', coalesce((select jsonb_agg(private.loan_json(id) order by due_date)
                           from public.loans where status = 'Đang mượn'), '[]'::jsonb),
    'autoLoans', (select count(*) from public.loans where auto_approved),
    'autoRenewals', (select count(*) from public.renewals where auto_approved),
    'overdueCount', (select count(*) from public.loans where status = 'Đang mượn' and due_date < now()),
    'recentAuto', coalesce((
      select jsonb_agg(x.j order by x.at desc) from (
        (select private.loan_json(id) || jsonb_build_object('kind', 'loan') as j, requested_at as at
         from public.loans where auto_approved order by requested_at desc limit 8)
        union all
        (select private.renewal_json(id) || jsonb_build_object('kind', 'renewal'), requested_at
         from public.renewals where auto_approved order by requested_at desc limit 8)
      ) x), '[]'::jsonb)
  );
end;
$$;

create or replace function public.loan_approve(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare l public.loans; v_hold timestamptz := now() + make_interval(hours => private.setting('hold_hours')::integer);
begin
  perform private.require_staff();
  perform private.sweep_holds();
  select * into l from public.loans where id = p_id for update;
  if not found or l.status <> 'Chờ duyệt' then raise exception 'Yêu cầu không còn ở trạng thái chờ duyệt.'; end if;
  update public.loans set status = 'Đã duyệt', approved_at = now(), processed_by = auth.uid(), hold_until = v_hold where id = p_id;
  perform private.add_log(l.user_id, 'Duyệt yêu cầu mượn', p_id);
  perform private.add_notice(l.user_id, 'Thủ thư đã duyệt yêu cầu mượn ' || p_id || '. Hãy đến quầy nhận sách trước ' ||
    to_char(v_hold at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM/YYYY') || '.');
  return private.loan_json(p_id);
end;
$$;

create or replace function public.loan_reject(p_id text, p_reason text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare l public.loans; v_reason text := nullif(trim(p_reason), '');
begin
  perform private.require_staff();
  if v_reason is null then raise exception 'Vui lòng nhập lý do từ chối.'; end if;
  select * into l from public.loans where id = p_id for update;
  if not found or l.status <> 'Chờ duyệt' then raise exception 'Yêu cầu không còn ở trạng thái chờ duyệt.'; end if;
  update public.loans set status = 'Từ chối', reject_reason = v_reason, processed_by = auth.uid() where id = p_id;
  update public.copies set status = 'Có sẵn' where barcode = l.barcode and status = 'Đã giữ';
  perform private.add_log(l.user_id, 'Từ chối yêu cầu mượn', p_id || '. Lý do: ' || v_reason);
  perform private.add_notice(l.user_id, 'Yêu cầu mượn ' || p_id || ' bị từ chối. Lý do: ' || v_reason || '.');
end;
$$;

-- Bạn đọc đến quầy nhận sách: Đã duyệt -> Đang mượn, hạn trả = hôm nay + 30 ngày (23:59)
create or replace function public.loan_handover(p_id text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare l public.loans; v_due timestamptz := private.end_of_day(now() + make_interval(days => private.setting('loan_days')::integer));
begin
  perform private.require_staff();
  perform private.sweep_holds();
  select * into l from public.loans where id = p_id for update;
  if not found or l.status <> 'Đã duyệt' then raise exception 'Yêu cầu không còn chờ nhận sách (có thể đã quá hạn giữ).'; end if;
  update public.loans set status = 'Đang mượn', borrow_date = now(), due_date = v_due, handed_by = auth.uid() where id = p_id;
  update public.copies set status = 'Đang mượn' where barcode = l.barcode;
  perform private.add_log(l.user_id, 'Giao sách', p_id || ' (' || l.barcode || '), hạn trả ' || private.fmt_date(v_due));
  perform private.add_notice(l.user_id, 'Bạn đã nhận sách ' || l.barcode || '. Hạn trả ' || private.fmt_date(v_due) || '.');
  return private.loan_json(p_id);
end;
$$;

create or replace function public.renewal_decide(p_id text, p_approve boolean, p_reason text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare r public.renewals; l public.loans; v_new timestamptz; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform private.require_staff();
  select * into r from public.renewals where id = p_id for update;
  if not found or r.status <> 'Chờ duyệt' then raise exception 'Đơn gia hạn không còn chờ duyệt.'; end if;
  select * into l from public.loans where id = r.loan_id for update;
  if p_approve and l.status <> 'Đang mượn' then
    p_approve := false; v_reason := 'Phiếu mượn không còn ở trạng thái đang mượn';
  end if;
  if not p_approve then
    if v_reason is null then raise exception 'Vui lòng nhập lý do từ chối.'; end if;
    update public.renewals set status = 'Từ chối', reject_reason = v_reason, decided_at = now(), processed_by = auth.uid() where id = p_id;
    perform private.add_log(r.user_id, 'Từ chối gia hạn', p_id || '. Lý do: ' || v_reason);
    perform private.add_notice(r.user_id, 'Đơn gia hạn phiếu ' || r.loan_id || ' bị từ chối. Lý do: ' || v_reason || '.');
  else
    v_new := private.end_of_day(l.due_date + make_interval(days => r.days));
    update public.renewals set status = 'Đã duyệt', new_due_date = v_new, decided_at = now(), processed_by = auth.uid() where id = p_id;
    update public.loans set due_date = v_new, renewals = renewals + 1 where id = l.id;
    perform private.add_log(r.user_id, 'Duyệt gia hạn', p_id || ': ' || l.id || ' đến ' || private.fmt_date(v_new));
    perform private.add_notice(r.user_id, 'Thủ thư đã duyệt gia hạn phiếu ' || l.id || ' đến ' || private.fmt_date(v_new) || '.');
  end if;
  return private.renewal_json(p_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. RPC thủ thư: đầu sách, bản sách, tin tức
-- ---------------------------------------------------------------------------
create or replace function public.title_create(
  p_title text, p_authors text, p_publisher text, p_year integer, p_isbn text, p_category text,
  p_price integer, p_summary text, p_digital_url text, p_copies integer, p_shelf text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_id text; i integer;
begin
  perform private.require_staff();
  if nullif(trim(p_title), '') is null then raise exception 'Vui lòng nhập tên đầu sách.'; end if;
  if coalesce(p_copies, 0) < 0 or coalesce(p_copies, 0) > 50 then raise exception 'Số bản sách từ 0 đến 50.'; end if;
  if coalesce(p_copies, 0) = 0 and nullif(trim(p_digital_url), '') is null then
    raise exception 'Đầu sách in cần ít nhất 1 bản sách (hoặc nhập đường dẫn tài liệu số).';
  end if;
  insert into public.titles (title, authors, publisher, year, isbn, category, price, summary, digital_url)
  values (trim(p_title),
          coalesce((select array_agg(trim(a)) from unnest(string_to_array(coalesce(p_authors, ''), ',')) a where trim(a) <> ''), '{}'),
          coalesce(trim(p_publisher), ''), p_year, coalesce(trim(p_isbn), ''), coalesce(nullif(trim(p_category), ''), 'Khác'),
          greatest(coalesce(p_price, 0), 0), coalesce(trim(p_summary), ''), nullif(trim(p_digital_url), ''))
  returning id into v_id;
  for i in 1 .. coalesce(p_copies, 0) loop
    insert into public.copies (title_id, shelf) values (v_id, coalesce(trim(p_shelf), ''));
  end loop;
  perform private.add_log(null, 'Thêm đầu sách', v_id || ': ' || trim(p_title) || ' (' || coalesce(p_copies, 0) || ' bản)');
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.copy_add(p_title_id text, p_count integer, p_shelf text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare i integer; v_codes text[] := '{}'; v_code text;
begin
  perform private.require_staff();
  if not exists (select 1 from public.titles where id = p_title_id) then raise exception 'Không tìm thấy đầu sách.'; end if;
  if coalesce(p_count, 0) < 1 or p_count > 50 then raise exception 'Số bản thêm từ 1 đến 50.'; end if;
  for i in 1 .. p_count loop
    insert into public.copies (title_id, shelf) values (p_title_id, coalesce(trim(p_shelf), '')) returning barcode into v_code;
    v_codes := v_codes || v_code;
  end loop;
  perform private.add_log(null, 'Thêm bản sách', p_title_id || ': ' || array_to_string(v_codes, ', '));
  return jsonb_build_object('barcodes', to_jsonb(v_codes));
end;
$$;

create or replace function public.copy_set_status(p_barcode text, p_status text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c public.copies;
begin
  perform private.require_staff();
  if p_status not in ('Có sẵn', 'Hỏng', 'Mất', 'Chỉ đọc tại chỗ', 'Bảo trì') then raise exception 'Trạng thái không hợp lệ.'; end if;
  select * into c from public.copies where barcode = p_barcode for update;
  if not found then raise exception 'Không tìm thấy bản sách %.', p_barcode; end if;
  if c.status in ('Đang mượn', 'Đã giữ') then
    raise exception 'Bản sách % đang % nên không đổi trạng thái tay được.', p_barcode, lower(c.status);
  end if;
  update public.copies set status = p_status where barcode = p_barcode;
  perform private.add_log(null, 'Cập nhật bản sách', p_barcode || ': ' || c.status || ' -> ' || p_status);
end;
$$;

create or replace function public.title_delete(p_id text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_staff();
  if exists (select 1 from public.loans l join public.copies c on c.barcode = l.barcode where c.title_id = p_id) then
    raise exception 'Đầu sách đã có lịch sử mượn nên không xóa được. Hãy chuyển các bản sách sang "Bảo trì" hoặc "Mất".';
  end if;
  delete from public.titles where id = p_id;
  perform private.add_log(null, 'Xóa đầu sách', p_id);
end;
$$;

create or replace function public.announcement_save(p_id bigint, p_title text, p_category text, p_content text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_id bigint;
begin
  perform private.require_staff();
  if nullif(trim(p_title), '') is null or nullif(trim(p_content), '') is null then
    raise exception 'Vui lòng nhập tiêu đề và nội dung.';
  end if;
  if p_category not in ('thong-bao', 'sach-moi', 'su-kien', 'bao-tri') then raise exception 'Loại tin không hợp lệ.'; end if;
  if p_id is null then
    insert into public.announcements (title, category, content, author_id)
    values (trim(p_title), p_category, trim(p_content), auth.uid()) returning id into v_id;
    perform private.add_log(null, 'Đăng thông báo', trim(p_title));
  else
    update public.announcements set title = trim(p_title), category = p_category, content = trim(p_content), updated_at = now()
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Không tìm thấy tin cần sửa.'; end if;
    perform private.add_log(null, 'Sửa thông báo', trim(p_title));
  end if;
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.announcement_delete(p_id bigint)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_title text;
begin
  perform private.require_staff();
  delete from public.announcements where id = p_id returning title into v_title;
  if v_title is null then raise exception 'Không tìm thấy tin cần xóa.'; end if;
  perform private.add_log(null, 'Xóa thông báo', v_title);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. RPC quản trị viên: sao lưu, đặt lại dữ liệu demo
-- ---------------------------------------------------------------------------
create or replace function private.require_admin()
returns void language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and status = 'Hoạt động') then
    raise exception 'Chỉ quản trị viên mới thực hiện được thao tác này.';
  end if;
end;
$$;
revoke all on function private.require_admin() from public, anon, authenticated;

create or replace function public.backup_export()
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  perform private.add_log(null, 'Sao lưu dữ liệu', 'Tải bản sao lưu JSON');
  return jsonb_build_object(
    'exportedAt', now(),
    'titles', coalesce((select jsonb_agg(to_jsonb(t)) from public.titles t), '[]'),
    'copies', coalesce((select jsonb_agg(to_jsonb(c)) from public.copies c), '[]'),
    'loans', coalesce((select jsonb_agg(to_jsonb(l)) from public.loans l), '[]'),
    'renewals', coalesce((select jsonb_agg(to_jsonb(r)) from public.renewals r), '[]'),
    'announcements', coalesce((select jsonb_agg(to_jsonb(a)) from public.announcements a), '[]'),
    'libraryCards', coalesce((select jsonb_agg(to_jsonb(c)) from public.library_cards c), '[]'),
    'violations', coalesce((select jsonb_agg(to_jsonb(v)) from public.violations v), '[]'),
    'counts', jsonb_build_object(
      'titles', (select count(*) from public.titles), 'copies', (select count(*) from public.copies),
      'loans', (select count(*) from public.loans), 'announcements', (select count(*) from public.announcements),
      'cards', (select count(*) from public.library_cards), 'violations', (select count(*) from public.violations))
  );
end;
$$;

-- Dữ liệu mẫu: danh mục sách, tin tức và vài phiếu mượn cho tài khoản demo
create or replace function private.seed_library(p_force boolean)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_a uuid; v_c uuid;
begin
  if p_force then
    delete from public.renewals;
    delete from public.reservations;
    delete from public.loans;
    update public.copies set status = 'Có sẵn' where status in ('Đã giữ', 'Đang mượn');
  end if;
  if not exists (select 1 from public.titles) then
    insert into public.titles (id, title, authors, publisher, year, isbn, category, price, summary, digital_url) values
      ('T001', 'Nhập môn Công nghệ phần mềm', '{"Nguyễn Văn An"}', 'NXB Giáo dục', 2022, '9780000000011', 'Công nghệ – Tin học', 85000, 'Giáo trình nhập môn về quy trình và phân tích thiết kế phần mềm.', null),
      ('T002', 'Cơ sở dữ liệu', '{"Trần Thị Bình"}', 'NXB Đại học Quốc gia', 2021, '9780000000028', 'Công nghệ – Tin học', 95000, 'Mô hình quan hệ, SQL và thiết kế cơ sở dữ liệu.', null),
      ('T003', 'Lập trình Web', '{"Lê Minh Cường"}', 'NXB Thông tin và Truyền thông', 2023, '9780000000035', 'Công nghệ – Tin học', 120000, 'HTML, CSS, JavaScript và xây dựng website.', null),
      ('T004', 'Cấu trúc dữ liệu và giải thuật', '{"Phạm Quốc Dũng"}', 'NXB Giáo dục', 2020, '9780000000042', 'Công nghệ – Tin học', 110000, 'Các cấu trúc dữ liệu cơ bản và phân tích độ phức tạp.', null),
      ('T005', 'Giải tích 1', '{"Hoàng Thị Em"}', 'NXB Đại học Quốc gia', 2019, '9780000000059', 'Khoa học tự nhiên', 70000, 'Giới hạn, đạo hàm, tích phân hàm một biến.', null),
      ('T006', 'Kinh tế vi mô', '{"Vũ Văn Giang"}', 'NXB Kinh tế', 2021, '9780000000066', 'Kinh tế – Quản trị', 90000, 'Cung cầu, hành vi người tiêu dùng và doanh nghiệp.', null),
      ('T007', 'Tiếng Anh chuyên ngành CNTT', '{"Đỗ Thị Hạnh"}', 'NXB Giáo dục', 2022, '9780000000073', 'Ngoại ngữ', 65000, 'Từ vựng và đọc hiểu tiếng Anh chuyên ngành.', null),
      ('T008', 'Hướng dẫn nghiên cứu khoa học (bản số)', '{"Bộ môn Phương pháp"}', 'Thư viện số', 2024, '', 'Khoa học xã hội', 0, 'Tài liệu số xem trực tuyến, không cần mượn.', 'tai-lieu/nghien-cuu-khoa-hoc.pdf'),
      ('T009', 'Lập trình C căn bản', '{"Nguyễn Hoàng Long"}', 'NXB Giáo dục', 2022, '9780000000080', 'Công nghệ – Tin học', 88000, 'Sách giới thiệu cú pháp C, kiểu dữ liệu, cấu trúc điều khiển và cách xây dựng chương trình nhỏ.', null),
      ('T010', 'Lập trình hướng đối tượng với Java', '{"Trần Quốc Việt"}', 'NXB Đại học Quốc gia', 2023, '9780000000097', 'Công nghệ – Tin học', 120000, 'Tài liệu trình bày lớp, đối tượng, kế thừa và cách vận dụng chúng khi viết chương trình Java.', null),
      ('T011', 'Mạng máy tính', '{"Lê Thanh Sơn"}', 'NXB Thông tin và Truyền thông', 2021, '9780000000114', 'Công nghệ – Tin học', 105000, 'Sách khái quát mô hình mạng, giao thức truyền thông và các thành phần kết nối máy tính.', null),
      ('T012', 'Hệ điều hành', '{"Phạm Minh Đức"}', 'NXB Giáo dục', 2020, '9780000000131', 'Công nghệ – Tin học', 98000, 'Giáo trình giải thích tiến trình, quản lý bộ nhớ, hệ thống tệp và vai trò của hệ điều hành.', null),
      ('T013', 'Kiến trúc máy tính', '{"Đỗ Văn Khánh"}', 'NXB Khoa học và Kỹ thuật', 2019, '9780000000148', 'Công nghệ – Tin học', 92000, 'Sách mô tả tổ chức bộ xử lý, bộ nhớ và các thành phần phối hợp trong một hệ thống máy tính.', null),
      ('T014', 'Trí tuệ nhân tạo', '{"Vũ Thị Thanh Hà"}', 'NXB Đại học Quốc gia', 2023, '9780000000165', 'Công nghệ – Tin học', 135000, 'Tài liệu giới thiệu các hướng tiếp cận trí tuệ nhân tạo và những bài toán ứng dụng tiêu biểu.', null),
      ('T015', 'An toàn thông tin', '{"Ngô Bảo Châu Anh"}', 'NXB Thông tin và Truyền thông', 2022, '9780000000182', 'Công nghệ – Tin học', 115000, 'Sách trình bày nguy cơ an ninh số cùng các nguyên tắc bảo vệ dữ liệu và hệ thống thông tin.', null),
      ('T016', 'Phân tích và thiết kế hệ thống thông tin', '{"Hoàng Gia Bảo"}', 'NXB Giáo dục', 2021, '9780000000199', 'Công nghệ – Tin học', 110000, 'Giáo trình hướng dẫn khảo sát yêu cầu, mô hình hóa quy trình và thiết kế hệ thống thông tin.', null),
      ('T017', 'Học máy cơ bản', '{"Bùi Anh Tuấn"}', 'NXB Khoa học và Kỹ thuật', 2024, '9780000000216', 'Công nghệ – Tin học', 140000, 'Sách giới thiệu dữ liệu, các mô hình học máy phổ biến và cách đánh giá kết quả dự đoán.', null),
      ('T018', 'Lập trình Python cơ bản', '{"Dương Thu Hiền"}', 'NXB Đại học Quốc gia', 2023, '9780000000233', 'Công nghệ – Tin học', 95000, 'Tài liệu hướng dẫn cú pháp Python, kiểu dữ liệu, hàm và cách giải quyết bài toán nhập môn.', null),
      ('T019', 'Việt Nam sử lược', '{"Trần Trọng Kim"}', 'NXB Văn hóa Thông tin', 2018, '9780000000250', 'Lịch sử', 135000, 'Cuốn sách điểm lại các giai đoạn lịch sử Việt Nam từ thời dựng nước đến những biến chuyển cận đại.', null),
      ('T020', 'Đại Việt sử ký toàn thư', '{"Ngô Sĩ Liên"}', 'NXB Khoa học xã hội', 2015, '9780000000267', 'Lịch sử', 250000, 'Bộ sử ghi chép các triều đại và sự kiện quan trọng trong lịch sử Đại Việt qua nhiều thế kỷ.', null),
      ('T021', 'Đắc nhân tâm', '{"Dale Carnegie"}', 'NXB Tổng hợp TP.HCM', 2020, '9780000000284', 'Tâm lý – Kỹ năng sống', 86000, 'Sách chia sẻ những gợi ý giao tiếp và ứng xử nhằm xây dựng quan hệ tích cực với mọi người.', null),
      ('T022', 'Quẳng gánh lo đi và vui sống', '{"Dale Carnegie"}', 'NXB Tổng hợp TP.HCM', 2019, '9780000000301', 'Tâm lý – Kỹ năng sống', 82000, 'Cuốn sách đề cập cách nhìn nhận nỗi lo và hình thành thói quen sống bình tĩnh, chủ động hơn.', null),
      ('T023', 'Cha giàu cha nghèo', '{"Robert T. Kiyosaki"}', 'NXB Trẻ', 2021, '9780000000318', 'Kinh tế – Quản trị', 98000, 'Sách bàn về tư duy tài chính cá nhân, tài sản, thu nhập và việc học hỏi qua trải nghiệm.', null),
      ('T024', 'Lược sử thời gian', '{"Stephen Hawking"}', 'NXB Trẻ', 2018, '9780000000335', 'Khoa học tự nhiên', 115000, 'Cuốn sách phổ biến những câu hỏi về vũ trụ, không gian, thời gian và nguồn gốc của chúng.', null),
      ('T025', 'Sapiens: Lược sử loài người', '{"Yuval Noah Harari"}', 'NXB Tổng hợp TP.HCM', 2020, '9780000000352', 'Khoa học xã hội', 189000, 'Sách khảo sát hành trình phát triển của loài người và những biến đổi trong xã hội qua các thời kỳ.', null),
      ('T026', 'Miếng ngon Hà Nội', '{"Vũ Bằng"}', 'NXB Văn học', 2017, '9780000000369', 'Ẩm thực', 68000, 'Tác phẩm gợi tả món ăn Hà Nội cùng ký ức và nét sinh hoạt văn hóa gắn với ẩm thực đất kinh kỳ.', null),
      ('T027', 'Giáo trình Triết học Mác – Lênin', '{"Bộ Giáo dục và Đào tạo"}', 'NXB Chính trị quốc gia Sự thật', 2021, '9780000000386', 'Giáo trình – Tài liệu học tập', 60000, 'Giáo trình trình bày các nội dung nền tảng của triết học Mác – Lênin phục vụ học tập và thảo luận.', null),
      ('T028', 'Giáo trình Tư tưởng Hồ Chí Minh', '{"Bộ Giáo dục và Đào tạo"}', 'NXB Chính trị quốc gia Sự thật', 2021, '9780000000403', 'Giáo trình – Tài liệu học tập', 55000, 'Giáo trình khái quát cơ sở hình thành và những nội dung chính của tư tưởng Hồ Chí Minh.', null);
    insert into public.copies (barcode, title_id, status, shelf) values
      ('BC0001', 'T001', 'Có sẵn', 'A1-01'), ('BC0002', 'T001', 'Có sẵn', 'A1-01'),
      ('BC0003', 'T002', 'Có sẵn', 'A1-02'), ('BC0004', 'T002', 'Có sẵn', 'A1-02'),
      ('BC0005', 'T003', 'Có sẵn', 'A1-03'), ('BC0006', 'T004', 'Có sẵn', 'A1-04'),
      ('BC0007', 'T005', 'Có sẵn', 'B2-01'), ('BC0008', 'T005', 'Có sẵn', 'B2-01'), ('BC0009', 'T005', 'Có sẵn', 'B2-01'),
      ('BC0010', 'T006', 'Có sẵn', 'C3-01'), ('BC0011', 'T006', 'Chỉ đọc tại chỗ', 'C3-01'),
      ('BC0012', 'T007', 'Có sẵn', 'D4-01'), ('BC0013', 'T007', 'Hỏng', 'D4-01'),
      ('BC0014', 'T009', 'Có sẵn', 'A1-05'), ('BC0015', 'T009', 'Có sẵn', 'A1-05'),
      ('BC0016', 'T010', 'Có sẵn', 'A1-06'), ('BC0017', 'T010', 'Có sẵn', 'A1-06'), ('BC0018', 'T010', 'Có sẵn', 'A1-06'),
      ('BC0019', 'T011', 'Có sẵn', 'A1-07'), ('BC0020', 'T011', 'Có sẵn', 'A1-07'),
      ('BC0021', 'T012', 'Bảo trì', 'A1-08'), ('BC0022', 'T012', 'Hỏng', 'A1-08'),
      ('BC0023', 'T013', 'Có sẵn', 'A1-09'), ('BC0024', 'T013', 'Có sẵn', 'A1-09'),
      ('BC0025', 'T014', 'Chỉ đọc tại chỗ', 'A1-10'),
      ('BC0026', 'T015', 'Có sẵn', 'A1-11'), ('BC0027', 'T015', 'Có sẵn', 'A1-11'),
      ('BC0028', 'T016', 'Có sẵn', 'A1-12'), ('BC0029', 'T016', 'Có sẵn', 'A1-12'),
      ('BC0030', 'T017', 'Có sẵn', 'A1-13'), ('BC0031', 'T017', 'Có sẵn', 'A1-13'),
      ('BC0032', 'T018', 'Có sẵn', 'A1-14'), ('BC0033', 'T018', 'Có sẵn', 'A1-14'), ('BC0034', 'T018', 'Có sẵn', 'A1-14'),
      ('BC0035', 'T019', 'Có sẵn', 'F6-01'), ('BC0036', 'T019', 'Có sẵn', 'F6-01'),
      ('BC0037', 'T020', 'Chỉ đọc tại chỗ', 'F6-02'),
      ('BC0038', 'T021', 'Có sẵn', 'G7-01'), ('BC0039', 'T021', 'Có sẵn', 'G7-01'), ('BC0040', 'T021', 'Có sẵn', 'G7-01'),
      ('BC0041', 'T022', 'Có sẵn', 'G7-02'), ('BC0042', 'T022', 'Có sẵn', 'G7-02'),
      ('BC0043', 'T023', 'Có sẵn', 'C3-02'), ('BC0044', 'T023', 'Có sẵn', 'C3-02'),
      ('BC0045', 'T024', 'Có sẵn', 'B2-02'), ('BC0046', 'T024', 'Có sẵn', 'B2-02'),
      ('BC0047', 'T025', 'Có sẵn', 'B2-03'), ('BC0048', 'T025', 'Có sẵn', 'B2-03'),
      ('BC0049', 'T026', 'Có sẵn', 'H8-01'), ('BC0050', 'T026', 'Có sẵn', 'H8-01'),
      ('BC0051', 'T027', 'Có sẵn', 'D4-02'), ('BC0052', 'T027', 'Có sẵn', 'D4-02'), ('BC0053', 'T027', 'Có sẵn', 'D4-02'),
      ('BC0054', 'T028', 'Có sẵn', 'D4-03'), ('BC0055', 'T028', 'Có sẵn', 'D4-03');
    perform setval('public.title_no_seq', 28);
    perform setval('public.copy_no_seq', 55);
  end if;
  -- Bổ sung các đầu sách mới thêm trong RAR; không ghi đè bản ghi đã tồn tại.
  insert into public.titles (id, title, authors, publisher, year, isbn, category, price, summary, digital_url) values
    ('T009', 'Lập trình C căn bản', '{"Nguyễn Hoàng Long"}', 'NXB Giáo dục', 2022, '9780000000080', 'Công nghệ – Tin học', 88000, 'Sách giới thiệu cú pháp C, kiểu dữ liệu, cấu trúc điều khiển và cách xây dựng chương trình nhỏ.', null),
    ('T010', 'Lập trình hướng đối tượng với Java', '{"Trần Quốc Việt"}', 'NXB Đại học Quốc gia', 2023, '9780000000097', 'Công nghệ – Tin học', 120000, 'Tài liệu trình bày lớp, đối tượng, kế thừa và cách vận dụng chúng khi viết chương trình Java.', null),
    ('T011', 'Mạng máy tính', '{"Lê Thanh Sơn"}', 'NXB Thông tin và Truyền thông', 2021, '9780000000114', 'Công nghệ – Tin học', 105000, 'Sách khái quát mô hình mạng, giao thức truyền thông và các thành phần kết nối máy tính.', null),
    ('T012', 'Hệ điều hành', '{"Phạm Minh Đức"}', 'NXB Giáo dục', 2020, '9780000000131', 'Công nghệ – Tin học', 98000, 'Giáo trình giải thích tiến trình, quản lý bộ nhớ, hệ thống tệp và vai trò của hệ điều hành.', null),
    ('T013', 'Kiến trúc máy tính', '{"Đỗ Văn Khánh"}', 'NXB Khoa học và Kỹ thuật', 2019, '9780000000148', 'Công nghệ – Tin học', 92000, 'Sách mô tả tổ chức bộ xử lý, bộ nhớ và các thành phần phối hợp trong một hệ thống máy tính.', null),
    ('T014', 'Trí tuệ nhân tạo', '{"Vũ Thị Thanh Hà"}', 'NXB Đại học Quốc gia', 2023, '9780000000165', 'Công nghệ – Tin học', 135000, 'Tài liệu giới thiệu các hướng tiếp cận trí tuệ nhân tạo và những bài toán ứng dụng tiêu biểu.', null),
    ('T015', 'An toàn thông tin', '{"Ngô Bảo Châu Anh"}', 'NXB Thông tin và Truyền thông', 2022, '9780000000182', 'Công nghệ – Tin học', 115000, 'Sách trình bày nguy cơ an ninh số cùng các nguyên tắc bảo vệ dữ liệu và hệ thống thông tin.', null),
    ('T016', 'Phân tích và thiết kế hệ thống thông tin', '{"Hoàng Gia Bảo"}', 'NXB Giáo dục', 2021, '9780000000199', 'Công nghệ – Tin học', 110000, 'Giáo trình hướng dẫn khảo sát yêu cầu, mô hình hóa quy trình và thiết kế hệ thống thông tin.', null),
    ('T017', 'Học máy cơ bản', '{"Bùi Anh Tuấn"}', 'NXB Khoa học và Kỹ thuật', 2024, '9780000000216', 'Công nghệ – Tin học', 140000, 'Sách giới thiệu dữ liệu, các mô hình học máy phổ biến và cách đánh giá kết quả dự đoán.', null),
    ('T018', 'Lập trình Python cơ bản', '{"Dương Thu Hiền"}', 'NXB Đại học Quốc gia', 2023, '9780000000233', 'Công nghệ – Tin học', 95000, 'Tài liệu hướng dẫn cú pháp Python, kiểu dữ liệu, hàm và cách giải quyết bài toán nhập môn.', null),
    ('T019', 'Việt Nam sử lược', '{"Trần Trọng Kim"}', 'NXB Văn hóa Thông tin', 2018, '9780000000250', 'Lịch sử', 135000, 'Cuốn sách điểm lại các giai đoạn lịch sử Việt Nam từ thời dựng nước đến những biến chuyển cận đại.', null),
    ('T020', 'Đại Việt sử ký toàn thư', '{"Ngô Sĩ Liên"}', 'NXB Khoa học xã hội', 2015, '9780000000267', 'Lịch sử', 250000, 'Bộ sử ghi chép các triều đại và sự kiện quan trọng trong lịch sử Đại Việt qua nhiều thế kỷ.', null),
    ('T021', 'Đắc nhân tâm', '{"Dale Carnegie"}', 'NXB Tổng hợp TP.HCM', 2020, '9780000000284', 'Tâm lý – Kỹ năng sống', 86000, 'Sách chia sẻ những gợi ý giao tiếp và ứng xử nhằm xây dựng quan hệ tích cực với mọi người.', null),
    ('T022', 'Quẳng gánh lo đi và vui sống', '{"Dale Carnegie"}', 'NXB Tổng hợp TP.HCM', 2019, '9780000000301', 'Tâm lý – Kỹ năng sống', 82000, 'Cuốn sách đề cập cách nhìn nhận nỗi lo và hình thành thói quen sống bình tĩnh, chủ động hơn.', null),
    ('T023', 'Cha giàu cha nghèo', '{"Robert T. Kiyosaki"}', 'NXB Trẻ', 2021, '9780000000318', 'Kinh tế – Quản trị', 98000, 'Sách bàn về tư duy tài chính cá nhân, tài sản, thu nhập và việc học hỏi qua trải nghiệm.', null),
    ('T024', 'Lược sử thời gian', '{"Stephen Hawking"}', 'NXB Trẻ', 2018, '9780000000335', 'Khoa học tự nhiên', 115000, 'Cuốn sách phổ biến những câu hỏi về vũ trụ, không gian, thời gian và nguồn gốc của chúng.', null),
    ('T025', 'Sapiens: Lược sử loài người', '{"Yuval Noah Harari"}', 'NXB Tổng hợp TP.HCM', 2020, '9780000000352', 'Khoa học xã hội', 189000, 'Sách khảo sát hành trình phát triển của loài người và những biến đổi trong xã hội qua các thời kỳ.', null),
    ('T026', 'Miếng ngon Hà Nội', '{"Vũ Bằng"}', 'NXB Văn học', 2017, '9780000000369', 'Ẩm thực', 68000, 'Tác phẩm gợi tả món ăn Hà Nội cùng ký ức và nét sinh hoạt văn hóa gắn với ẩm thực đất kinh kỳ.', null),
    ('T027', 'Giáo trình Triết học Mác – Lênin', '{"Bộ Giáo dục và Đào tạo"}', 'NXB Chính trị quốc gia Sự thật', 2021, '9780000000386', 'Giáo trình – Tài liệu học tập', 60000, 'Giáo trình trình bày các nội dung nền tảng của triết học Mác – Lênin phục vụ học tập và thảo luận.', null),
    ('T028', 'Giáo trình Tư tưởng Hồ Chí Minh', '{"Bộ Giáo dục và Đào tạo"}', 'NXB Chính trị quốc gia Sự thật', 2021, '9780000000403', 'Giáo trình – Tài liệu học tập', 55000, 'Giáo trình khái quát cơ sở hình thành và những nội dung chính của tư tưởng Hồ Chí Minh.', null)
  on conflict (id) do nothing;
  insert into public.copies (barcode, title_id, status, shelf) values
    ('BC0014', 'T009', 'Có sẵn', 'A1-05'), ('BC0015', 'T009', 'Có sẵn', 'A1-05'),
    ('BC0016', 'T010', 'Có sẵn', 'A1-06'), ('BC0017', 'T010', 'Có sẵn', 'A1-06'), ('BC0018', 'T010', 'Có sẵn', 'A1-06'),
    ('BC0019', 'T011', 'Có sẵn', 'A1-07'), ('BC0020', 'T011', 'Có sẵn', 'A1-07'),
    ('BC0021', 'T012', 'Bảo trì', 'A1-08'), ('BC0022', 'T012', 'Hỏng', 'A1-08'),
    ('BC0023', 'T013', 'Có sẵn', 'A1-09'), ('BC0024', 'T013', 'Có sẵn', 'A1-09'),
    ('BC0025', 'T014', 'Chỉ đọc tại chỗ', 'A1-10'),
    ('BC0026', 'T015', 'Có sẵn', 'A1-11'), ('BC0027', 'T015', 'Có sẵn', 'A1-11'),
    ('BC0028', 'T016', 'Có sẵn', 'A1-12'), ('BC0029', 'T016', 'Có sẵn', 'A1-12'),
    ('BC0030', 'T017', 'Có sẵn', 'A1-13'), ('BC0031', 'T017', 'Có sẵn', 'A1-13'),
    ('BC0032', 'T018', 'Có sẵn', 'A1-14'), ('BC0033', 'T018', 'Có sẵn', 'A1-14'), ('BC0034', 'T018', 'Có sẵn', 'A1-14'),
    ('BC0035', 'T019', 'Có sẵn', 'F6-01'), ('BC0036', 'T019', 'Có sẵn', 'F6-01'),
    ('BC0037', 'T020', 'Chỉ đọc tại chỗ', 'F6-02'),
    ('BC0038', 'T021', 'Có sẵn', 'G7-01'), ('BC0039', 'T021', 'Có sẵn', 'G7-01'), ('BC0040', 'T021', 'Có sẵn', 'G7-01'),
    ('BC0041', 'T022', 'Có sẵn', 'G7-02'), ('BC0042', 'T022', 'Có sẵn', 'G7-02'),
    ('BC0043', 'T023', 'Có sẵn', 'C3-02'), ('BC0044', 'T023', 'Có sẵn', 'C3-02'),
    ('BC0045', 'T024', 'Có sẵn', 'B2-02'), ('BC0046', 'T024', 'Có sẵn', 'B2-02'),
    ('BC0047', 'T025', 'Có sẵn', 'B2-03'), ('BC0048', 'T025', 'Có sẵn', 'B2-03'),
    ('BC0049', 'T026', 'Có sẵn', 'H8-01'), ('BC0050', 'T026', 'Có sẵn', 'H8-01'),
    ('BC0051', 'T027', 'Có sẵn', 'D4-02'), ('BC0052', 'T027', 'Có sẵn', 'D4-02'), ('BC0053', 'T027', 'Có sẵn', 'D4-02'),
    ('BC0054', 'T028', 'Có sẵn', 'D4-03'), ('BC0055', 'T028', 'Có sẵn', 'D4-03')
  on conflict (barcode) do nothing;
  perform setval('public.title_no_seq', greatest((select max(substr(id, 2)::integer) from public.titles), 28), true);
  perform setval('public.copy_no_seq', greatest((select max(substr(barcode, 3)::integer) from public.copies), 55), true);
  if not exists (select 1 from public.announcements) then
    insert into public.announcements (title, category, content, created_at) values
      ('Bảo trì hệ thống tra cứu trực tuyến định kỳ', 'bao-tri', 'Hệ thống tạm ngưng truy cập từ 22:00 đến 23:30 Chủ nhật để nâng cấp cơ sở dữ liệu và sao lưu.', now() - interval '16 days'),
      ('Ngày hội Đọc sách & Giao lưu Tác giả trẻ', 'su-kien', 'Chương trình diễn ra tại sảnh chính thư viện vào sáng thứ Bảy tuần này, mở cửa tự do cho toàn thể bạn đọc.', now() - interval '13 days'),
      ('Bổ sung 45 đầu sách Công nghệ thông tin & Kỹ năng mềm', 'sach-moi', 'Các đầu sách mới đã được cập nhật trên hệ thống tra cứu và sẵn sàng cho bạn đọc đăng ký mượn.', now() - interval '11 days'),
      ('Lịch phục vụ thư viện tuần thi học kỳ I', 'thong-bao', 'Phòng đọc mở cửa tăng cường từ 07:30 đến 19:00 các ngày trong tuần để phục vụ bạn đọc ôn tập.', now() - interval '9 days');
  end if;
  -- Phiếu mượn mẫu: Trần Văn A đang mượn (còn 5 ngày, gia hạn được), Phạm Văn C đang mượn quá hạn
  select id into v_a from public.profiles where email = 'a.tv@student.school.edu.vn';
  select id into v_c from public.profiles where email = 'c.pv@student.school.edu.vn';
  if not exists (select 1 from public.loans) then
    if v_a is not null and exists (select 1 from public.copies where barcode = 'BC0001' and status = 'Có sẵn') then
      insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved, borrow_date, due_date)
      values (v_a, 'BC0001', 'Đang mượn', 'quầy', now() - interval '25 days', now() - interval '25 days', false,
              now() - interval '25 days', private.end_of_day(now() + interval '5 days'));
      update public.copies set status = 'Đang mượn' where barcode = 'BC0001';
    end if;
    if v_c is not null and exists (select 1 from public.copies where barcode = 'BC0005' and status = 'Có sẵn') then
      insert into public.loans (user_id, barcode, status, source, requested_at, approved_at, auto_approved, borrow_date, due_date)
      values (v_c, 'BC0005', 'Đang mượn', 'quầy', now() - interval '35 days', now() - interval '35 days', false,
              now() - interval '35 days', private.end_of_day(now() - interval '5 days'));
      update public.copies set status = 'Đang mượn' where barcode = 'BC0005';
    end if;
  end if;
end;
$$;
revoke all on function private.seed_library(boolean) from public, anon, authenticated;

create or replace function public.demo_reset_library()
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform private.require_admin();
  perform private.seed_library(true);
  perform private.add_log(null, 'Đặt lại dữ liệu mẫu', 'Xóa phiếu mượn, gia hạn; trả mọi bản sách về kệ; tạo lại phiếu mượn mẫu');
end;
$$;

select private.seed_library(false);

-- ---------------------------------------------------------------------------
-- 9. Quyền gọi RPC
-- ---------------------------------------------------------------------------
revoke all on function public.catalog_list() from public;
revoke all on function public.announcement_list() from public;
grant execute on function public.catalog_list() to anon, authenticated;
grant execute on function public.announcement_list() to anon, authenticated;
revoke all on function public.loan_request(text) from public, anon;
revoke all on function public.loan_my() from public, anon;
revoke all on function public.loan_cancel(text) from public, anon;
revoke all on function public.renewal_request(text) from public, anon;
revoke all on function public.loan_desk() from public, anon;
revoke all on function public.loan_approve(text) from public, anon;
revoke all on function public.loan_reject(text, text) from public, anon;
revoke all on function public.loan_handover(text) from public, anon;
revoke all on function public.renewal_decide(text, boolean, text) from public, anon;
revoke all on function public.title_create(text, text, text, integer, text, text, integer, text, text, integer, text) from public, anon;
revoke all on function public.copy_add(text, integer, text) from public, anon;
revoke all on function public.copy_set_status(text, text) from public, anon;
revoke all on function public.title_delete(text) from public, anon;
revoke all on function public.announcement_save(bigint, text, text, text) from public, anon;
revoke all on function public.announcement_delete(bigint) from public, anon;
revoke all on function public.backup_export() from public, anon;
revoke all on function public.demo_reset_library() from public, anon;
grant execute on function public.loan_request(text) to authenticated;
grant execute on function public.loan_my() to authenticated;
grant execute on function public.loan_cancel(text) to authenticated;
grant execute on function public.renewal_request(text) to authenticated;
grant execute on function public.loan_desk() to authenticated;
grant execute on function public.loan_approve(text) to authenticated;
grant execute on function public.loan_reject(text, text) to authenticated;
grant execute on function public.loan_handover(text) to authenticated;
grant execute on function public.renewal_decide(text, boolean, text) to authenticated;
grant execute on function public.title_create(text, text, text, integer, text, text, integer, text, text, integer, text) to authenticated;
grant execute on function public.copy_add(text, integer, text) to authenticated;
grant execute on function public.copy_set_status(text, text) to authenticated;
grant execute on function public.title_delete(text) to authenticated;
grant execute on function public.announcement_save(bigint, text, text, text) to authenticated;
grant execute on function public.announcement_delete(bigint) to authenticated;
grant execute on function public.backup_export() to authenticated;
grant execute on function public.demo_reset_library() to authenticated;
