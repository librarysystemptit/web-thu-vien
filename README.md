# Website quản lý thư viện

Đồ án môn Nhập môn công nghệ phần mềm. Website tĩnh (HTML, CSS, JavaScript, Bootstrap 5, dựa trên mẫu Folio) chạy trên GitHub Pages, dữ liệu và tài khoản lưu trên Supabase.

## Cách chạy

1. Tạo project Supabase, mở **SQL Editor** và chạy lần lượt các file trong `supabase/migrations/` theo thứ tự tên file (001 → 015). Trước file 009, bật extension **pg_cron** trong Database → Extensions (có trên mọi gói, kể cả Free). Chạy lại một file nhiều lần vẫn an toàn.
2. Chạy `supabase/seed/demo_accounts.sql` để tạo tài khoản thử.
3. Điền URL và anon key của project vào `js/supabase-config.js`.
4. Mở website:
   - Trên máy: chạy `python3 -m http.server 8000` trong thư mục repo rồi mở `http://localhost:8000`. Không mở trực tiếp file `index.html` vì trình duyệt chặn gọi Supabase từ `file://`.
   - Bản demo: [mở website](https://librarysystemptit.github.io/web-thu-vien/). GitHub Pages được bật cho nhánh chính (Settings → Pages).

Chi tiết cấu hình Supabase (Auth, email, OTP demo, RLS) xem `SUPABASE_SETUP.md`.

## Tài khoản thử

| Vai trò | Email | Mật khẩu | Ghi chú |
|---|---|---|---|
| Bạn đọc | a.tv@student.school.edu.vn | Docgia@123 | Thẻ hoạt động, có sách sắp đến hạn |
| Bạn đọc (giảng viên) | b.lt@school.edu.vn | Docgia@123 | Thẻ hoạt động, mượn tối đa 10 cuốn, hạn 60 ngày |
| Bạn đọc | c.pv@student.school.edu.vn | Docgia@123 | Thẻ bị khóa do 3 lỗi trả trễ |
| Bạn đọc | e.dv@student.school.edu.vn | Docgia@123 | Thẻ chờ duyệt |
| Bạn đọc | d.vt@student.school.edu.vn | Docgia@123 | Chưa kích hoạt (mã kích hoạt demo hiện trên màn hình) |
| Thủ thư | hoa.nt@school.edu.vn | Thuthu@123 | |
| Quản trị viên | admin@school.edu.vn | Admin@123 | |

Đây là mật khẩu demo, không dùng cho dữ liệu thật.

## Chức năng theo vai trò

**Khách và bạn đọc**
- Trang chủ, giới thiệu, nội quy, hướng dẫn, liên hệ, tin tức (lọc theo loại, xem chi tiết).
- Tra cứu sách (`shop.html`), chi tiết sách (`book.html`), đọc tài liệu số.
- Đăng ký, kích hoạt, đăng nhập, quên mật khẩu, hồ sơ, đổi mật khẩu.
- Đăng ký thẻ, thanh toán phí bằng QR mô phỏng (thanh toán xong thì hệ thống tự duyệt thẻ).
- Yêu cầu mượn (đạt điều kiện thì hệ thống tự duyệt, có lỗi thì chuyển thủ thư), gia hạn, **đặt trước** khi hết bản (hàng đợi, có sách thì giữ 48 giờ và gửi thông báo).
- Sách của tôi (đang mượn, chờ nhận, lịch sử, đặt trước), vi phạm và tiền phạt, thông báo.

**Thủ thư** (`thu-thu.html`)
- Quản lý thẻ, duyệt mượn và gia hạn, mượn tại quầy, nhận sách trả (tự tính phạt, ghi lỗi, khóa khi đủ 3 lỗi).
- Vi phạm và tiền phạt, quản lý sách (thêm, sửa, chặn trùng ISBN, mã vạch bản sách), đăng thông báo, báo cáo tháng, nhật ký.

**Quản trị viên** (`admin.html`)
- Tổng quan: số liệu, biểu đồ lượt mượn trả, 5 sách mượn nhiều nhất, 5 bạn đọc trễ lâu nhất, lọc theo thời gian.
- Quản lý tài khoản: thêm (mật khẩu tạm, bắt buộc đổi ở lần đăng nhập đầu), sửa, khóa, mở khóa, đặt lại mật khẩu, xóa mềm.
- Phân quyền: ma trận Xem / Thêm-Sửa / Xóa-Duyệt cho nhóm Thủ thư, nhóm Bạn đọc và từng tài khoản. Quyền được kiểm tra ở cả giao diện và máy chủ.
- Tham số hệ thống: số sách tối đa, hạn mượn, gia hạn, phạt, thông báo, phí thẻ… áp dụng cho giao dịch mới.
- Báo cáo: sách quá hạn, bạn đọc, mượn trả, vi phạm, báo cáo tháng của thủ thư; in và xuất CSV.
- Nhật ký thao tác: đăng nhập, đăng xuất, đăng nhập sai, IP và thiết bị, trạng thái thành công / thất bại.
- Sao lưu tự động theo lịch (hằng ngày hoặc hằng tuần, chọn giờ chạy, số bản giữ lại), sao lưu ngay, tải xuống, phục hồi, đặt lại dữ liệu mẫu.
- Khóa tạm tài khoản khi đăng nhập sai quá số lần cho phép (mặc định 5 lần, khóa 15 phút), quản trị viên mở khóa được.

Thủ thư và quản trị viên dùng chung các trang nghiệp vụ; quản trị viên có thêm nhóm "Quản trị" ở thanh bên.

## Cấu trúc thư mục

- `*.html`: các trang. Mỗi trang có script riêng ở `js/pages/ten-trang.js`, CSS riêng (nếu có) ở `css/pages/`.
- `js/supabase.js`: gọi Supabase (Auth, REST, RPC). `js/store.js`: `Auth`, định dạng ngày, tiền. `js/services.js`, `js/services/`: hàm nghiệp vụ, trả về `{ ok, msg, data }`.
- `js/account-nav.js`: thanh đầu trang và menu theo vai trò, ẩn mục chưa được cấp quyền.
- `supabase/migrations/`: bảng, RLS và các hàm RPC (mọi quy tắc nghiệp vụ được kiểm tra ở đây).
- `docs/`: quy tắc nghiệp vụ, danh sách trang.

## Giới hạn của bản demo

- Không gửi email hoặc SMS thật cho thông báo (thông báo hiện trong web); thanh toán là mô phỏng QR.
- Việc định kỳ (hủy giữ sách quá 48 giờ, nhắc hạn trả, sao lưu tự động) chạy bằng pg_cron. Project Supabase gói Free bị tạm dừng sau 1 tuần không có truy cập; khi đó lịch không chạy cho tới khi project được mở lại.
- Khóa tạm khi đăng nhập sai do website báo lại cho database (Supabase Auth tự kiểm tra mật khẩu), nên người gọi thẳng API của Supabase có thể bỏ qua bước đếm này.
- Phục hồi dữ liệu không thay đổi tài khoản người dùng.
