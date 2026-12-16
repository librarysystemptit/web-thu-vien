-- 1) Gộp 4 thể loại Thơ, Khoa học viễn tưởng, Trinh thám, Ẩm thực vào nhóm "Khác".
-- 2) Thêm 12 đầu sách in thuộc nhóm "Khác" (kèm 27 bản sách).
-- 3) Thêm 8 tài liệu số đọc trực tuyến (file PDF trong thư mục tai-lieu/ của website).
-- An toàn khi chạy lại: bỏ qua sách đã có (trùng ISBN, hoặc trùng cả tên lẫn tác giả); mã đã bị dùng thì lấy mã mới.
-- Chạy SAU các file 001–010.

update public.titles
   set category = 'Khác'
 where category in ('Thơ', 'Khoa học viễn tưởng', 'Trinh thám', 'Ẩm thực');

do $$
declare
  t record;
  c record;
  v_id text;
  v_added_titles integer := 0;
  v_added_copies integer := 0;
begin
  create temp table _new_titles (id text, title text, authors text[], publisher text, year integer, isbn text, category text, price integer, summary text, digital_url text) on commit drop;
  create temp table _new_copies (barcode text, title_id text, status text, shelf text) on commit drop;

  insert into _new_titles values
    -- Sách in, nhóm Khác (thơ, trinh thám, viễn tưởng, ẩm thực, tùy bút)
    ('T029', 'Truyện Kiều', '{"Nguyễn Du"}', 'NXB Văn học', 2019, '9780000000420', 'Khác', 72000, 'Truyện thơ lục bát kể về cuộc đời mười lăm năm lưu lạc của Thúy Kiều; bản có chú thích từ cổ và điển tích.', null),
    ('T030', 'Lửa thiêng', '{"Huy Cận"}', 'NXB Hội Nhà văn', 2020, '9780000000437', 'Khác', 58000, 'Tập thơ tiêu biểu của phong trào Thơ mới, mang nỗi buồn vũ trụ và tình yêu quê hương.', null),
    ('T031', 'Thơ Xuân Diệu tuyển chọn', '{"Xuân Diệu"}', 'NXB Văn học', 2018, '9780000000444', 'Khác', 65000, 'Tuyển các bài thơ tình và thơ về tuổi trẻ, thời gian của Xuân Diệu.', null),
    ('T032', 'Những cuộc phiêu lưu của Sherlock Holmes', '{"Arthur Conan Doyle"}', 'NXB Văn học', 2021, '9780000000451', 'Khác', 98000, 'Mười hai vụ án ngắn do thám tử Sherlock Holmes và bác sĩ Watson điều tra ở London.', null),
    ('T033', 'Án mạng trên chuyến tàu tốc hành Phương Đông', '{"Agatha Christie"}', 'NXB Trẻ', 2020, '9780000000468', 'Khác', 105000, 'Thám tử Hercule Poirot điều tra một vụ án mạng trên chuyến tàu bị kẹt giữa tuyết.', null),
    ('T034', 'Và rồi chẳng còn ai', '{"Agatha Christie"}', 'NXB Trẻ', 2019, '9780000000475', 'Khác', 99000, 'Mười người lạ được mời tới một hòn đảo và lần lượt gặp nạn theo một bài đồng dao.', null),
    ('T035', 'Hai vạn dặm dưới đáy biển', '{"Jules Verne"}', 'NXB Kim Đồng', 2020, '9780000000482', 'Khác', 89000, 'Chuyến du hành trên tàu ngầm Nautilus của thuyền trưởng Nemo khắp các đại dương.', null),
    ('T036', 'Cỗ máy thời gian', '{"H. G. Wells"}', 'NXB Văn học', 2018, '9780000000499', 'Khác', 62000, 'Một nhà phát minh du hành tới tương lai rất xa và chứng kiến số phận của loài người.', null),
    ('T037', 'Tam thể', '{"Lưu Từ Hân"}', 'NXB Trẻ', 2022, '9780000000505', 'Khác', 168000, 'Tiểu thuyết khoa học viễn tưởng về lần tiếp xúc đầu tiên giữa loài người và một nền văn minh ngoài Trái Đất.', null),
    ('T038', 'Món ăn Việt Nam ba miền', '{"Nhiều tác giả"}', 'NXB Phụ nữ', 2021, '9780000000512', 'Khác', 125000, 'Tuyển công thức món ăn gia đình miền Bắc, Trung, Nam kèm cách chọn nguyên liệu.', null),
    ('T039', 'Vang bóng một thời', '{"Nguyễn Tuân"}', 'NXB Văn học', 2017, '9780000000529', 'Khác', 70000, 'Tập truyện ngắn tái hiện những nét sinh hoạt tao nhã xưa như uống trà, thả thơ, viết chữ.', null),
    ('T040', 'Hoàng tử bé', '{"Antoine de Saint-Exupéry"}', 'NXB Hội Nhà văn', 2021, '9780000000536', 'Khác', 55000, 'Câu chuyện ngụ ngôn về một cậu bé đến từ tiểu tinh cầu và những bài học về tình bạn.', null),
    -- Tài liệu số (không có bản in, đọc trực tuyến)
    ('T041', 'Giáo trình Nhập môn Lập trình (bản số)', '{"Khoa Công nghệ thông tin"}', 'Thư viện số', 2024, '', 'Giáo trình – Tài liệu học tập', 0, 'Tài liệu số tóm tắt biến, kiểu dữ liệu, cấu trúc điều khiển và hàm. Đọc trực tuyến, không cần mượn.', 'tai-lieu/nhap-mon-lap-trinh.pdf'),
    ('T042', 'Kỹ năng tra cứu học liệu số', '{"Thư viện số"}', 'Thư viện số', 2024, '', 'Tâm lý – Kỹ năng sống', 0, 'Hướng dẫn tìm kiếm, đánh giá nguồn và trích dẫn học liệu số. Đọc trực tuyến, không cần mượn.', 'tai-lieu/tra-cuu-hoc-lieu-so.pdf'),
    ('T043', 'Cẩm nang sinh viên năm nhất', '{"Phòng Công tác sinh viên"}', 'Thư viện số', 2025, '', 'Tâm lý – Kỹ năng sống', 0, 'Những việc nên làm trong học kỳ đầu: học tập, quản lý thời gian, dùng thư viện và tìm hỗ trợ.', 'tai-lieu/cam-nang-sinh-vien-nam-nhat.pdf'),
    ('T044', 'Hướng dẫn sử dụng Thư viện số', '{"Thư viện số"}', 'Thư viện số', 2025, '', 'Khác', 0, 'Cách đăng ký thẻ, tra cứu, mượn, gia hạn, đặt trước và đọc tài liệu số trên website.', 'tai-lieu/huong-dan-su-dung-thu-vien-so.pdf'),
    ('T045', 'Sổ tay món ăn Việt cơ bản', '{"Thư viện số biên soạn"}', 'Thư viện số', 2025, '', 'Khác', 0, 'Năm món ăn gia đình dễ làm cho sinh viên, kèm lưu ý an toàn trong bếp.', 'tai-lieu/so-tay-mon-an-viet.pdf'),
    ('T046', 'Chiếc chìa khóa thứ ba', '{"Thư viện số biên soạn"}', 'Thư viện số', 2025, '', 'Khác', 0, 'Truyện ngắn trinh thám: một hiện vật quý biến mất khỏi tủ kính của thư viện trường.', 'tai-lieu/chiec-chia-khoa-thu-ba.pdf'),
    ('T047', 'Thành phố dưới mặt trăng', '{"Thư viện số biên soạn"}', 'Thư viện số', 2025, '', 'Khác', 0, 'Truyện ngắn khoa học viễn tưởng về thư viện của một thành phố sống dưới bề mặt Mặt Trăng.', 'tai-lieu/thanh-pho-duoi-mat-trang.pdf'),
    ('T048', 'Thơ mùa thi', '{"Thư viện số biên soạn"}', 'Thư viện số', 2025, '', 'Khác', 0, 'Bốn bài thơ về đời sinh viên, mùa thi và thư viện.', 'tai-lieu/tho-mua-thi.pdf');

  insert into _new_copies values
    ('BC0056', 'T029', 'Có sẵn', 'K9-01'),
    ('BC0057', 'T029', 'Có sẵn', 'K9-01'),
    ('BC0058', 'T029', 'Chỉ đọc tại chỗ', 'K9-01'),
    ('BC0059', 'T030', 'Có sẵn', 'K9-01'),
    ('BC0060', 'T030', 'Có sẵn', 'K9-01'),
    ('BC0061', 'T031', 'Có sẵn', 'K9-01'),
    ('BC0062', 'T031', 'Có sẵn', 'K9-01'),
    ('BC0063', 'T032', 'Có sẵn', 'K9-02'),
    ('BC0064', 'T032', 'Có sẵn', 'K9-02'),
    ('BC0065', 'T032', 'Có sẵn', 'K9-02'),
    ('BC0066', 'T033', 'Có sẵn', 'K9-02'),
    ('BC0067', 'T033', 'Có sẵn', 'K9-02'),
    ('BC0068', 'T034', 'Có sẵn', 'K9-02'),
    ('BC0069', 'T034', 'Bảo trì', 'K9-02'),
    ('BC0070', 'T035', 'Có sẵn', 'K9-03'),
    ('BC0071', 'T035', 'Có sẵn', 'K9-03'),
    ('BC0072', 'T036', 'Có sẵn', 'K9-03'),
    ('BC0073', 'T036', 'Có sẵn', 'K9-03'),
    ('BC0074', 'T037', 'Có sẵn', 'K9-03'),
    ('BC0075', 'T037', 'Có sẵn', 'K9-03'),
    ('BC0076', 'T037', 'Có sẵn', 'K9-03'),
    ('BC0077', 'T038', 'Có sẵn', 'K9-04'),
    ('BC0078', 'T038', 'Có sẵn', 'K9-04'),
    ('BC0079', 'T039', 'Có sẵn', 'K9-04'),
    ('BC0080', 'T039', 'Có sẵn', 'K9-04'),
    ('BC0081', 'T040', 'Có sẵn', 'K9-05'),
    ('BC0082', 'T040', 'Có sẵn', 'K9-05');

  for t in select * from _new_titles order by id loop
    if exists (select 1 from public.titles where (t.isbn <> '' and isbn = t.isbn) or (lower(title) = lower(t.title) and authors = t.authors)) then
      -- Đã có thì chỉ bổ sung đường dẫn đọc online nếu đang thiếu
      if t.digital_url is not null then
        update public.titles set digital_url = t.digital_url
         where digital_url is null and lower(title) = lower(t.title) and authors = t.authors;
      end if;
      continue;
    end if;
    v_id := case when exists (select 1 from public.titles where id = t.id) then null else t.id end;
    if v_id is null then
      insert into public.titles (title, authors, publisher, year, isbn, category, price, summary, digital_url)
      values (t.title, t.authors, t.publisher, t.year, t.isbn, t.category, t.price, t.summary, t.digital_url) returning id into v_id;
    else
      insert into public.titles (id, title, authors, publisher, year, isbn, category, price, summary, digital_url)
      values (v_id, t.title, t.authors, t.publisher, t.year, t.isbn, t.category, t.price, t.summary, t.digital_url);
    end if;
    v_added_titles := v_added_titles + 1;
    for c in select * from _new_copies where title_id = t.id order by barcode loop
      if exists (select 1 from public.copies where barcode = c.barcode) then
        insert into public.copies (title_id, status, shelf) values (v_id, c.status, c.shelf);
      else
        insert into public.copies (barcode, title_id, status, shelf) values (c.barcode, v_id, c.status, c.shelf);
      end if;
      v_added_copies := v_added_copies + 1;
    end loop;
  end loop;

  perform setval('public.title_no_seq', greatest(
    (select coalesce(max(substring(id from '^T(\d+)$')::integer), 1) from public.titles),
    (select last_value from public.title_no_seq)));
  perform setval('public.copy_no_seq', greatest(
    (select coalesce(max(substring(barcode from '^BC(\d+)$')::integer), 1) from public.copies),
    (select last_value from public.copy_no_seq)));

  raise notice 'Đã thêm % đầu sách, % bản sách.', v_added_titles, v_added_copies;
end $$;

-- Kiểm tra nhanh sau khi chạy (SQL Editor không hiện NOTICE):
-- select category, count(*) from public.titles group by 1 order by 1;
-- select id, title, digital_url from public.titles where digital_url is not null order by id;
