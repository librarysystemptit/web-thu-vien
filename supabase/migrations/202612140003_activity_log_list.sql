-- Danh sách nhật ký thao tác cho trang nhat-ky.html (chỉ thủ thư, quản trị viên).
-- Trả kèm họ tên, email, vai trò của người thực hiện và người liên quan; RLS của profiles không cho
-- thủ thư đọc hồ sơ người khác nên phải ghép dữ liệu trong hàm security definer.
-- Chạy SAU 202612140001_library_cards.sql. Chạy lại nhiều lần vẫn an toàn.

create or replace function public.activity_log_list(p_limit integer default 300)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.current_user_is_staff() then
    raise exception 'Chỉ thủ thư và quản trị viên mới xem được nhật ký.';
  end if;
  return coalesce((
    select jsonb_agg(row_data order by (row_data ->> 'at') desc)
    from (
      select jsonb_build_object(
        'id', l.id,
        'at', l.at,
        'action', l.action,
        'detail', l.detail,
        'actorName', coalesce(a.full_name, ''),
        'actorEmail', coalesce(a.email, ''),
        'actorRole', coalesce(a.role, ''),
        'userName', coalesce(u.full_name, ''),
        'userEmail', coalesce(u.email, '')
      ) as row_data
      from public.activity_logs l
      left join public.profiles a on a.id = l.actor_id
      left join public.profiles u on u.id = l.user_id
      order by l.at desc
      limit greatest(1, least(coalesce(p_limit, 300), 1000))
    ) t
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.activity_log_list(integer) from public, anon;
grant execute on function public.activity_log_list(integer) to authenticated;
