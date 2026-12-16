-- Thêm 20 đầu sách tiếng Việt và 42 bản sách (dữ liệu nhóm đã soạn ở nhánh nhanh-B, js/data.js).
-- Trang Tra cứu đọc sách từ Supabase nên sách phải nằm trong bảng titles, copies.
-- An toàn khi chạy lại: bỏ qua sách đã có (trùng ISBN, hoặc trùng cả tên lẫn tác giả); mã đầu sách hoặc mã vạch đã bị dùng thì lấy mã mới.
-- Chạy SAU các file 001–009.

do $$
declare
  t record;
  c record;
  v_id text;
  v_added_titles integer := 0;
  v_added_copies integer := 0;
begin
  create temp table _new_titles (id text, title text, authors text[], publisher text, year integer, isbn text, category text, price integer, summary text) on commit drop;
  create temp table _new_copies (barcode text, title_id text, status text, shelf text) on commit drop;

  insert into _new_titles values
    ('T009', 'Lập trình C căn bản', '{"Nguyễn Hoàng Long"}'::text[], 'NXB Giáo dục', 2022, '9780000000080', 'Công nghệ – Tin học', 88000, 'Sách giới thiệu cú pháp C, kiểu dữ liệu, cấu trúc điều khiển và cách xây dựng chương trình nhỏ.'),
    ('T010', 'Lập trình hướng đối tượng với Java', '{"Trần Quốc Việt"}'::text[], 'NXB Đại học Quốc gia', 2023, '9780000000097', 'Công nghệ – Tin học', 120000, 'Tài liệu trình bày lớp, đối tượng, kế thừa và cách vận dụng chúng khi viết chương trình Java.'),
    ('T011', 'Mạng máy tính', '{"Lê Thanh Sơn"}'::text[], 'NXB Thông tin và Truyền thông', 2021, '9780000000114', 'Công nghệ – Tin học', 105000, 'Sách khái quát mô hình mạng, giao thức truyền thông và các thành phần kết nối máy tính.'),
    ('T012', 'Hệ điều hành', '{"Phạm Minh Đức"}'::text[], 'NXB Giáo dục', 2020, '9780000000131', 'Công nghệ – Tin học', 98000, 'Giáo trình giải thích tiến trình, quản lý bộ nhớ, hệ thống tệp và vai trò của hệ điều hành.'),
    ('T013', 'Kiến trúc máy tính', '{"Đỗ Văn Khánh"}'::text[], 'NXB Khoa học và Kỹ thuật', 2019, '9780000000148', 'Công nghệ – Tin học', 92000, 'Sách mô tả tổ chức bộ xử lý, bộ nhớ và các thành phần phối hợp trong một hệ thống máy tính.'),
    ('T014', 'Trí tuệ nhân tạo', '{"Vũ Thị Thanh Hà"}'::text[], 'NXB Đại học Quốc gia', 2023, '9780000000165', 'Công nghệ – Tin học', 135000, 'Tài liệu giới thiệu các hướng tiếp cận trí tuệ nhân tạo và những bài toán ứng dụng tiêu biểu.'),
    ('T015', 'An toàn thông tin', '{"Ngô Bảo Châu Anh"}'::text[], 'NXB Thông tin và Truyền thông', 2022, '9780000000182', 'Công nghệ – Tin học', 115000, 'Sách trình bày nguy cơ an ninh số cùng các nguyên tắc bảo vệ dữ liệu và hệ thống thông tin.'),
    ('T016', 'Phân tích và thiết kế hệ thống thông tin', '{"Hoàng Gia Bảo"}'::text[], 'NXB Giáo dục', 2021, '9780000000199', 'Công nghệ – Tin học', 110000, 'Giáo trình hướng dẫn khảo sát yêu cầu, mô hình hóa quy trình và thiết kế hệ thống thông tin.'),
    ('T017', 'Học máy cơ bản', '{"Bùi Anh Tuấn"}'::text[], 'NXB Khoa học và Kỹ thuật', 2024, '9780000000216', 'Công nghệ – Tin học', 140000, 'Sách giới thiệu dữ liệu, các mô hình học máy phổ biến và cách đánh giá kết quả dự đoán.'),
    ('T018', 'Lập trình Python cơ bản', '{"Dương Thu Hiền"}'::text[], 'NXB Đại học Quốc gia', 2023, '9780000000233', 'Công nghệ – Tin học', 95000, 'Tài liệu hướng dẫn cú pháp Python, kiểu dữ liệu, hàm và cách giải quyết bài toán nhập môn.'),
    ('T019', 'Việt Nam sử lược', '{"Trần Trọng Kim"}'::text[], 'NXB Văn hóa Thông tin', 2018, '9780000000250', 'Lịch sử', 135000, 'Cuốn sách điểm lại các giai đoạn lịch sử Việt Nam từ thời dựng nước đến những biến chuyển cận đại.'),
    ('T020', 'Đại Việt sử ký toàn thư', '{"Ngô Sĩ Liên"}'::text[], 'NXB Khoa học xã hội', 2015, '9780000000267', 'Lịch sử', 250000, 'Bộ sử ghi chép các triều đại và sự kiện quan trọng trong lịch sử Đại Việt qua nhiều thế kỷ.'),
    ('T021', 'Đắc nhân tâm', '{"Dale Carnegie"}'::text[], 'NXB Tổng hợp TP.HCM', 2020, '9780000000284', 'Tâm lý – Kỹ năng sống', 86000, 'Sách chia sẻ những gợi ý giao tiếp và ứng xử nhằm xây dựng quan hệ tích cực với mọi người.'),
    ('T022', 'Quẳng gánh lo đi và vui sống', '{"Dale Carnegie"}'::text[], 'NXB Tổng hợp TP.HCM', 2019, '9780000000301', 'Tâm lý – Kỹ năng sống', 82000, 'Cuốn sách đề cập cách nhìn nhận nỗi lo và hình thành thói quen sống bình tĩnh, chủ động hơn.'),
    ('T023', 'Cha giàu cha nghèo', '{"Robert T. Kiyosaki"}'::text[], 'NXB Trẻ', 2021, '9780000000318', 'Kinh tế – Quản trị', 98000, 'Sách bàn về tư duy tài chính cá nhân, tài sản, thu nhập và việc học hỏi qua trải nghiệm.'),
    ('T024', 'Lược sử thời gian', '{"Stephen Hawking"}'::text[], 'NXB Trẻ', 2018, '9780000000335', 'Khoa học tự nhiên', 115000, 'Cuốn sách phổ biến những câu hỏi về vũ trụ, không gian, thời gian và nguồn gốc của chúng.'),
    ('T025', 'Sapiens: Lược sử loài người', '{"Yuval Noah Harari"}'::text[], 'NXB Tổng hợp TP.HCM', 2020, '9780000000352', 'Khoa học xã hội', 189000, 'Sách khảo sát hành trình phát triển của loài người và những biến đổi trong xã hội qua các thời kỳ.'),
    ('T026', 'Miếng ngon Hà Nội', '{"Vũ Bằng"}'::text[], 'NXB Văn học', 2017, '9780000000369', 'Ẩm thực', 68000, 'Tác phẩm gợi tả món ăn Hà Nội cùng ký ức và nét sinh hoạt văn hóa gắn với ẩm thực đất kinh kỳ.'),
    ('T027', 'Giáo trình Triết học Mác – Lênin', '{"Bộ Giáo dục và Đào tạo"}'::text[], 'NXB Chính trị quốc gia Sự thật', 2021, '9780000000386', 'Giáo trình – Tài liệu học tập', 60000, 'Giáo trình trình bày các nội dung nền tảng của triết học Mác – Lênin phục vụ học tập và thảo luận.'),
    ('T028', 'Giáo trình Tư tưởng Hồ Chí Minh', '{"Bộ Giáo dục và Đào tạo"}'::text[], 'NXB Chính trị quốc gia Sự thật', 2021, '9780000000403', 'Giáo trình – Tài liệu học tập', 55000, 'Giáo trình khái quát cơ sở hình thành và những nội dung chính của tư tưởng Hồ Chí Minh.');

  insert into _new_copies values
    ('BC0014', 'T009', 'Có sẵn', 'A1-05'),
    ('BC0015', 'T009', 'Có sẵn', 'A1-05'),
    ('BC0016', 'T010', 'Có sẵn', 'A1-06'),
    ('BC0017', 'T010', 'Có sẵn', 'A1-06'),
    ('BC0018', 'T010', 'Có sẵn', 'A1-06'),
    ('BC0019', 'T011', 'Có sẵn', 'A1-07'),
    ('BC0020', 'T011', 'Có sẵn', 'A1-07'),
    ('BC0021', 'T012', 'Bảo trì', 'A1-08'),
    ('BC0022', 'T012', 'Hỏng', 'A1-08'),
    ('BC0023', 'T013', 'Có sẵn', 'A1-09'),
    ('BC0024', 'T013', 'Có sẵn', 'A1-09'),
    ('BC0025', 'T014', 'Chỉ đọc tại chỗ', 'A1-10'),
    ('BC0026', 'T015', 'Có sẵn', 'A1-11'),
    ('BC0027', 'T015', 'Có sẵn', 'A1-11'),
    ('BC0028', 'T016', 'Có sẵn', 'A1-12'),
    ('BC0029', 'T016', 'Có sẵn', 'A1-12'),
    ('BC0030', 'T017', 'Có sẵn', 'A1-13'),
    ('BC0031', 'T017', 'Có sẵn', 'A1-13'),
    ('BC0032', 'T018', 'Có sẵn', 'A1-14'),
    ('BC0033', 'T018', 'Có sẵn', 'A1-14'),
    ('BC0034', 'T018', 'Có sẵn', 'A1-14'),
    ('BC0035', 'T019', 'Có sẵn', 'F6-01'),
    ('BC0036', 'T019', 'Có sẵn', 'F6-01'),
    ('BC0037', 'T020', 'Chỉ đọc tại chỗ', 'F6-02'),
    ('BC0038', 'T021', 'Có sẵn', 'G7-01'),
    ('BC0039', 'T021', 'Có sẵn', 'G7-01'),
    ('BC0040', 'T021', 'Có sẵn', 'G7-01'),
    ('BC0041', 'T022', 'Có sẵn', 'G7-02'),
    ('BC0042', 'T022', 'Có sẵn', 'G7-02'),
    ('BC0043', 'T023', 'Có sẵn', 'C3-02'),
    ('BC0044', 'T023', 'Có sẵn', 'C3-02'),
    ('BC0045', 'T024', 'Có sẵn', 'B2-02'),
    ('BC0046', 'T024', 'Có sẵn', 'B2-02'),
    ('BC0047', 'T025', 'Có sẵn', 'B2-03'),
    ('BC0048', 'T025', 'Có sẵn', 'B2-03'),
    ('BC0049', 'T026', 'Có sẵn', 'H8-01'),
    ('BC0050', 'T026', 'Có sẵn', 'H8-01'),
    ('BC0051', 'T027', 'Có sẵn', 'D4-02'),
    ('BC0052', 'T027', 'Có sẵn', 'D4-02'),
    ('BC0053', 'T027', 'Có sẵn', 'D4-02'),
    ('BC0054', 'T028', 'Có sẵn', 'D4-03'),
    ('BC0055', 'T028', 'Có sẵn', 'D4-03');

  for t in select * from _new_titles order by id loop
    -- Đã có: trùng ISBN, hoặc trùng cả tên lẫn tác giả (sách khác tác giả mà trùng tên vẫn được thêm)
    if exists (select 1 from public.titles where (t.isbn <> '' and isbn = t.isbn) or (lower(title) = lower(t.title) and authors = t.authors)) then
      continue;
    end if;
    v_id := case when exists (select 1 from public.titles where id = t.id) then null else t.id end;
    if v_id is null then
      insert into public.titles (title, authors, publisher, year, isbn, category, price, summary)
      values (t.title, t.authors, t.publisher, t.year, t.isbn, t.category, t.price, t.summary) returning id into v_id;
    else
      insert into public.titles (id, title, authors, publisher, year, isbn, category, price, summary)
      values (v_id, t.title, t.authors, t.publisher, t.year, t.isbn, t.category, t.price, t.summary);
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

  -- Để mã tự sinh lần sau (thêm sách ở trang Quản lý sách) không trùng mã vừa thêm
  perform setval('public.title_no_seq', greatest(
    (select coalesce(max(substring(id from '^T(\d+)$')::integer), 1) from public.titles),
    (select last_value from public.title_no_seq)));
  perform setval('public.copy_no_seq', greatest(
    (select coalesce(max(substring(barcode from '^BC(\d+)$')::integer), 1) from public.copies),
    (select last_value from public.copy_no_seq)));

  raise notice 'Đã thêm % đầu sách, % bản sách.', v_added_titles, v_added_copies;
end $$;
