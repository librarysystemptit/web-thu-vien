# Cấu hình Supabase cho hệ thống tài khoản

Ứng dụng là website tĩnh HTML/CSS/JavaScript. Đăng ký, đăng nhập, session và hồ sơ dùng chung một Supabase project; phần danh mục/nghiệp vụ thư viện hiện vẫn có dữ liệu mẫu cục bộ.

## 1. Tạo project và cấu hình frontend

1. Tạo project Supabase mới và lưu an toàn database password.
2. Trong **Project Settings → API**, lấy **Project URL** và **anon/publishable key**.
3. Điền hai giá trị này vào `js/supabase-config.js` tại `url` và `anonKey`. Không dùng service role key tại đây.
4. Giữ cùng URL/key khi chạy Live Preview và khi deploy website. URL/key public (anon/publishable) được phép nằm trong frontend; RLS là lớp bảo vệ dữ liệu.
5. Cấu hình `allowedEmailDomains` tại frontend và chạy SQL migration; danh sách domain phải trùng nhau. Migration khởi đầu giữ hai domain đã có trong dữ liệu mẫu: `school.edu.vn` và `student.school.edu.vn`.

Cấu hình hiện tại trong `js/supabase-config.js` đã có Project URL và publishable key; endpoint Auth phản hồi HTTP 200 khi kiểm tra chỉ-đọc. Publishable/anon key là khóa công khai dành cho frontend, không phải service role key. Nếu thay project, cập nhật cấu hình và chạy migration/deploy function trên đúng project trước khi kiểm thử.

## 2. Chạy database migration

Mở **SQL Editor** của project và chạy toàn bộ:

`supabase/migrations/202612050001_accounts_auth.sql`

Migration tạo:

- `public.profiles`, liên kết 1-1 với `auth.users`, không có cột mật khẩu.
- Trigger tạo hồ sơ bạn đọc mặc định. Role và trạng thái không lấy từ metadata do trình duyệt gửi; xác thực email mới chuyển trạng thái sang `Hoạt động`.
- `allowed_signup_domains`, kiểm tra tên miền ở database.
- RLS: người dùng đọc hồ sơ của mình; chỉ được sửa các cột thông tin cá nhân được cấp quyền. Role/status không có quyền cập nhật từ frontend. Admin có thể đọc hồ sơ theo policy nhưng phải được cấp role bằng thao tác quản trị đáng tin cậy.
- Bucket private `reader-card-photos`, chỉ chủ sở hữu mới đọc/tải ảnh trong thư mục UUID của họ.
- Bảng OTP trong schema `private` và RPC chỉ cấp quyền thực thi cho `service_role`.

Sau đó chạy tiếp (theo đúng thứ tự):

`supabase/migrations/202612140001_library_cards.sql`

Migration này đưa thẻ thư viện lên Supabase để mọi trình duyệt, mọi máy thấy cùng một dữ liệu:

- `public.library_cards`: thẻ và yêu cầu thẻ (Chờ duyệt, Chờ nhận thẻ, Hoạt động, Hết hạn, Đã khóa). Mỗi tài khoản chỉ có một thẻ còn hiệu lực.
- `public.notifications`: thông báo gửi bạn đọc (duyệt, kích hoạt, khóa, cấp lại, tự hủy).
- `public.activity_logs`: nhật ký thao tác, chỉ thủ thư/admin đọc được.
- `public.app_settings`: phí làm thẻ, phí cấp lại, số ngày nhận thẻ, thời hạn thẻ.
- RPC: `card_my`, `card_request`, `log_my_activity` (bạn đọc); `card_list`, `card_approve`, `card_reject`, `card_confirm_pickup`, `card_lock`, `card_unlock`, `card_reissue`, `card_register_counter` (thủ thư). Trình duyệt không ghi thẳng vào bảng; mọi thay đổi đi qua các hàm này, hàm tự kiểm tra vai trò và trạng thái thẻ.

Tiếp theo chạy `supabase/migrations/202612140002_demo_otp.sql`: tài khoản demo (email `@school.edu.vn`, `@student.school.edu.vn`) không nhận được email, nên mã kích hoạt và mã quên mật khẩu được hiện ngay trên màn hình kèm dòng cảnh báo "chế độ demo". Tài khoản email thật vẫn nhận mã qua email như bình thường. Danh sách tên miền demo nằm ở `private.demo_email_domains` và `demoEmailDomains` trong `js/supabase-config.js`, hai nơi phải giống nhau.

Chạy thêm `supabase/migrations/202612140003_activity_log_list.sql` để trang Nhật ký thao tác (`nhat-ky.html`) đọc được nhật ký kèm tên người thực hiện.

Chạy thêm `supabase/migrations/202612140004_violations.sql` để có phần vi phạm và tiền phạt: bạn đọc xem và báo đã chuyển khoản ở `vi-pham.html`, thủ thư ghi nhận vi phạm, xác nhận nộp phạt, đặt lại số lỗi ở `quan-ly-vi-pham.html`. File này cũng thêm 3 lỗi trả trễ mẫu cho tài khoản demo Phạm Văn C (khớp với thẻ đang bị khóa).

Chạy thêm `supabase/migrations/202612140005_card_auto_approve.sql` (sau file 004) để hệ thống tự duyệt yêu cầu thẻ online và có nút thanh toán giả lập: thẻ đạt điều kiện chuyển ngay sang "Chờ thanh toán", bạn đọc bấm "Thanh toán (giả lập)" là thẻ kích hoạt; yêu cầu có vướng mắc (mã trùng, email không khớp loại bạn đọc) ở "Chờ duyệt" kèm lý do cho thủ thư. File này cũng cho nộp phạt bằng QR giả lập được tự xác nhận.

Chạy thêm `supabase/migrations/202612140006_library_catalog_loans.sql` (sau file 005) để chuyển sách, bản sách, phiếu mượn, gia hạn và tin tức lên Supabase. File tự tạo 8 đầu sách, 13 bản sách, 4 tin mẫu và 2 phiếu mượn mẫu (Trần Văn A sắp đến hạn, Phạm Văn C quá hạn). Trước buổi demo, quản trị viên có thể vào trang Sao lưu dữ liệu, bấm "Đặt lại dữ liệu mẫu" để xóa các phiếu mượn đã thử.

Cuối cùng chạy `supabase/seed/demo_accounts.sql` để tạo sẵn 6 tài khoản demo (bạn đọc, thủ thư, quản trị viên). Chạy lại file này bất cứ lúc nào để đưa các tài khoản demo về trạng thái ban đầu (ví dụ tài khoản `d.vt` quay lại "Chờ kích hoạt").

Để có tài khoản thủ thư, đăng ký như bạn đọc rồi đổi role trong SQL Editor:

```sql
update public.profiles set role = 'thuthu' where email = 'email-thu-thu@school.edu.vn';
```

Không cấp quyền `UPDATE role/status`, `INSERT` hoặc `DELETE` trên `profiles` cho `anon`/`authenticated`. Để cấp admin ban đầu, xác minh UUID trong `auth.users`, rồi chạy thao tác quản trị qua SQL Editor (không từ trình duyệt), ví dụ:

```sql
update public.profiles
set role = 'admin'
where id = 'UUID-DA-XAC-MINH-CUA-ADMIN';
```

## 3. Supabase Auth và email xác nhận

Trong **Authentication → URL Configuration**:

- Thêm URL callback của Live Preview (ví dụ `http://127.0.0.1:3000/dang-nhap.html`) vào **Redirect URLs**.
- Thêm URL website deploy, ví dụ `https://TEN-TK.github.io/TEN-REPO/dang-nhap.html`.
- Giữ **Confirm email** bật để profile ở trạng thái `Chờ kích hoạt` đến khi xác nhận email.

Website dùng mã OTP signup do Supabase Auth gửi. Trong **Authentication → Email Templates**, đặt template xác nhận email dùng `{{ .Token }}` nếu muốn người dùng nhập mã 6 số trên giao diện. Không đưa mã OTP đăng ký vào JavaScript hoặc metadata.

Để gửi email ổn định, cấu hình SMTP riêng trong **Authentication → SMTP Settings** (host, port, user, password, sender name/address). Email gửi qua giới hạn mặc định của Supabase có thể bị giới hạn tốc độ.

## 4. Edge Function đặt lại mật khẩu và OTP

Function tại `supabase/functions/password-otp/index.ts` thực hiện tạo mã, xác minh và đặt lại mật khẩu. Cấu hình `supabase/config.toml` tắt JWT gateway verification riêng cho function này vì người chưa đăng nhập phải gọi được luồng khôi phục. Function chỉ dùng service role trong Edge Runtime; không trả key này ra trình duyệt. Đây là endpoint công khai: giới hạn hiện tại theo từng định danh, không thay thế CAPTCHA hoặc giới hạn lưu lượng toàn cục nếu mở cho lượng truy cập lớn.

Đặt secrets cho Edge Functions (không thêm vào Git):

- `SUPABASE_URL`: URL của đúng project ở bước 1.
- `SUPABASE_SERVICE_ROLE_KEY`: service role key của project, chỉ lưu bằng Supabase secrets.
- `OTP_HMAC_SECRET`: secret ngẫu nhiên tối thiểu 32 ký tự, dùng HMAC cho OTP/ticket.
- `OTP_DEMO_MODE`: `true` chỉ trong demo riêng; `false` cho chế độ gửi email thật.
- `ALLOWED_ORIGINS`: danh sách origin được phép, phân cách dấu phẩy; cần có origin Live Preview và domain deploy.
- Chế độ gửi email thật: `RESEND_API_KEY` và `OTP_FROM_EMAIL` đã xác minh tại Resend. Nếu chưa cấu hình hai biến này, yêu cầu đặt lại ở chế độ không-demo sẽ báo lỗi, không trả mã ra frontend.

Để tránh lưu secrets trong shell history hoặc danh sách tiến trình, tạo file môi trường bên ngoài repository (ví dụ `$HOME/.config/web-thu-vien/supabase-secrets.env`, quyền truy cập chỉ dành cho bạn) với các dòng sau:

```dotenv
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
OTP_HMAC_SECRET=...
OTP_DEMO_MODE=false
ALLOWED_ORIGINS=http://127.0.0.1:3000,https://TEN-TK.github.io
RESEND_API_KEY=...
OTP_FROM_EMAIL="Thư viện <no-reply@example.com>"
```

Sau đó deploy:

```sh
supabase login
supabase link --project-ref PROJECT_REF
supabase secrets set --env-file "$HOME/.config/web-thu-vien/supabase-secrets.env"
supabase functions deploy password-otp
```

Thay giá trị ví dụ trong file bảo vệ đó; không đưa secrets vào repository, chat hoặc log. `.env.supabase` bị Git bỏ qua nếu bạn chọn đặt file tại thư mục project. Supabase tự cung cấp một số biến môi trường runtime, nhưng vẫn đặt rõ `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` cho function này.

### Cảnh báo chế độ demo

Khi `OTP_DEMO_MODE=true`, Edge Function chỉ trả OTP demo cho đúng định danh email/số điện thoại vừa được yêu cầu và có tài khoản, nhưng bất kỳ ai biết định danh cũng có thể xem mã và đặt lại mật khẩu. Vì vậy chế độ này chỉ dùng trong môi trường demo cô lập với tài khoản thử nghiệm; tuyệt đối đặt `false` trên website công khai. Khi tắt demo, frontend không nhận mã OTP; mã được gửi đến email đã đăng ký. Không triển khai `true` trên production.

Giới hạn hiện đặt ở server: mã hết hạn sau 10 phút, tối đa 5 lần nhập sai, đợi tối thiểu 60 giây giữa các lần gửi và tối đa 5 yêu cầu/giờ cho mỗi định danh. Mỗi mã và ticket chỉ dùng một lần; database lưu HMAC/hash chứ không lưu mã gốc.

## 5. Deploy website

1. Cấu hình project URL và anon/publishable key trong `js/supabase-config.js`.
2. Deploy function `password-otp` và xác minh migration đã chạy trên đúng project.
3. Deploy các file tĩnh bằng hosting hiện tại (GitHub Pages hoặc hosting HTTPS khác).
4. Thêm chính xác origin của website vào `ALLOWED_ORIGINS`; thêm callback URL vào Supabase Auth Redirect URLs.
5. Không commit service role key, SMTP password, OTP HMAC secret hoặc Resend key. Các secrets chỉ thuộc Edge Function.

Live Preview, website deploy và các thiết bị khác nhau đồng bộ tài khoản khi tất cả cùng dùng URL/anon key của cùng project. Session Supabase hiện được lưu trong `sessionStorage` để tồn tại khi tải lại tab; dữ liệu profile và mật khẩu không lưu trong `localStorage`. Sau khi đóng tab/trình duyệt, người dùng có thể cần đăng nhập lại.

## 6. Kiểm tra sau khi cấu hình

Thực hiện lần lượt trên Live Preview, rồi mở website deploy trên trình duyệt/thiết bị khác:

1. Đăng ký email thuộc domain cho phép; nhận mã OTP qua email và xác nhận.
2. Đăng nhập bằng email/mật khẩu mới; tải lại trang và kiểm tra session.
3. Đăng xuất, đăng nhập lại; thử đăng ký lại cùng email và thử sai mật khẩu.
4. Yêu cầu quên mật khẩu: ở môi trường demo riêng, bật `OTP_DEMO_MODE=true` và xác nhận nhãn **“MÃ XÁC THỰC DEMO – EMAIL/SMS CHƯA ĐƯỢC GỬI THẬT”** xuất hiện cùng OTP. Kiểm tra OTP sai, hết hạn, dùng lại và giới hạn gửi/nhập.
5. Tắt demo, cấu hình email gửi thật, yêu cầu mã mới, đặt mật khẩu mới rồi đăng nhập bằng mật khẩu mới.
6. Đăng nhập bằng cùng tài khoản ở môi trường thứ hai để xác nhận đồng bộ. Kiểm tra profile trong `public.profiles`.
7. Kiểm tra RLS bằng hai tài khoản: mỗi tài khoản chỉ đọc/sửa profile của mình; thử cập nhật `role/status` bằng REST từ client phải bị từ chối.
8. Kiểm tra màn hình 375px và Console/Network của trình duyệt. Không được thấy lỗi JavaScript, key service role, mật khẩu hoặc OTP trong request/response khi demo đã tắt.

### Trạng thái project được cấu hình trong workspace này

Kiểm tra không làm thay đổi dữ liệu cho thấy Auth endpoint hoạt động. Truy vấn chỉ-đọc `public.profiles` hiện trả `PGRST205` (bảng chưa có trong schema API), và preflight của `password-otp` trả HTTP 404. Vì vậy migration chưa được áp dụng và Edge Function chưa được deploy vào project này; đăng ký/hồ sơ/OTP chưa thể kiểm thử end-to-end.

## 7. Di chuyển khỏi bản mẫu và giới hạn còn lại

- Tài khoản mẫu và mật khẩu giả trước đây không được chuyển sang Supabase. Đăng nhập cũ không còn hợp lệ; người dùng cần đăng ký tài khoản Supabase mới. Không thể chuyển password cũ vì chúng từng là plain text trong dữ liệu demo.
- Lần tải `Store` đầu tiên sẽ loại bỏ `users`, mã kích hoạt và session/OTP legacy khỏi localStorage cũ, đồng thời giữ lại dữ liệu sách và nghiệp vụ thư viện không nhạy cảm.
- Tài khoản, role, trạng thái xác nhận, hồ sơ và đổi/đặt lại mật khẩu đã đi qua Supabase. Các bản ghi sách, mượn-trả, thẻ và thông báo hiện vẫn là dữ liệu mẫu/cục bộ; chúng chưa được chuyển thành bảng Supabase nên chưa đồng bộ giữa thiết bị.
- OTP demo không an toàn cho người dùng thật. Cần tắt demo và cấu hình SMTP hoặc Resend trước khi mở chức năng đặt lại mật khẩu công khai.
- Chưa thể xác nhận đồng bộ tài khoản với website deploy; cần áp dụng migration, deploy Edge Function, cấu hình Auth/email/CORS, sau đó chạy đầy đủ các bài kiểm thử ở trên.

Chạy thêm `supabase/migrations/202612140007_counter_return_report.sql` (sau file 006) cho các trang thủ thư: Mượn tại quầy (`muon-tai-quay.html`), Nhận sách trả (`tra-sach.html`, tự tính trễ hạn, tiền phạt, ghi lỗi, khóa khi đủ 3 lỗi), Báo cáo tháng (`bao-cao-thang.html`), sửa đầu sách và chặn trùng ISBN, nhắc hạn trả trước 3 ngày (gửi khi bạn đọc hoặc thủ thư mở các trang mượn trả).

Chạy thêm `supabase/migrations/202612150008_admin_permissions_reservations.sql` (sau file 007) cho phần quản trị viên và đặt trước sách:

- Quản lý tài khoản (`quan-ly-tai-khoan.html`): quản trị viên tạo tài khoản thẳng trong database (không gửi email), cấp mật khẩu tạm và bắt buộc đổi ở lần đăng nhập đầu; khóa, xóa mềm (đặt `banned_until` trong `auth.users` để chặn đăng nhập); đặt lại mật khẩu. Từ nay không cần đổi role thủ thư bằng SQL nữa.
- Phân quyền (`phan-quyen.html`): bảng `role_permissions`, `user_permissions`. Mọi RPC của thủ thư đi qua `private.require_staff()`, hàm này tra bảng `private.rpc_perms` để biết RPC thuộc mục nào và cần quyền gì, nên đổi quyền có hiệu lực ngay ở máy chủ.
- Tham số (`tham-so.html`): giá trị trong `app_settings`, giới hạn và mặc định trong `private.setting_meta`.
- Tổng quan (`admin.html`), báo cáo (`bao-cao.html`), phục hồi dữ liệu (`sao-luu.html`, cần nhập lại mật khẩu quản trị viên), nhật ký đăng nhập/đăng xuất.
- Đặt trước sách: khi một bản sách trở về "Có sẵn", trigger trên `copies` giữ bản đó cho người đặt sớm nhất (48 giờ) và gửi thông báo.

Lưu ý: file 007 đã được sửa thêm (mức phạt hỏng nhẹ lấy từ tham số, mượn tại quầy kiểm tra quyền). Nếu đã chạy 007 trước đây thì chạy lại 007 rồi mới chạy 008.

Chạy thêm `supabase/migrations/202612150009_ip_backup_schedule_login_lock.sql` (sau file 008). Trước khi chạy, vào **Database → Extensions** bật **pg_cron** (gói Free có sẵn). File này:

- Ghi IP (header `cf-connecting-ip` / `x-real-ip` / `x-forwarded-for`) và trình duyệt, hệ điều hành vào `activity_logs`.
- Tạo 2 lịch pg_cron: `thu-vien-sao-luu` (mỗi giờ kiểm tra, sao lưu đúng giờ đã cấu hình ở `sao-luu.html`) và `thu-vien-viec-dinh-ky` (15 phút một lần: hủy giữ sách quá hạn, nhắc hạn trả, hủy yêu cầu thẻ quá hạn thanh toán). Xem lịch ở **Integrations → Cron** hoặc bảng `cron.job`.
- Bản sao lưu lưu trong bảng `private.backups` (giữ số bản tự động theo cấu hình, 10 bản thủ công gần nhất).
- Khóa tạm đăng nhập: bảng `private.login_attempts`, tham số `login_max_fail`, `login_lock_minutes` ở trang Tham số.

Nếu chạy file 009 khi chưa bật pg_cron, mọi phần khác vẫn chạy; bật pg_cron rồi chạy lại file 009 để tạo lịch.

Chạy thêm `supabase/migrations/202612150010_them_sach_tieng_viet.sql` (sau file 009) để thêm 20 đầu sách tiếng Việt và 42 bản sách vào danh mục. File bỏ qua sách đã có (trùng ISBN, hoặc trùng cả tên lẫn tác giả), mã đầu sách hoặc mã vạch đã bị dùng thì tự lấy mã mới, chạy lại không bị thêm trùng. Kết quả hiện trong mục Messages, ví dụ "Đã thêm 20 đầu sách, 42 bản sách."

Chạy tiếp `supabase/migrations/202612160011_gop_the_loai_khac_tai_lieu_so.sql` (sau file 010). File này:

- Chuyển các sách thuộc Thơ, Khoa học viễn tưởng, Trinh thám, Ẩm thực sang thể loại "Khác" (bộ lọc Tra cứu không còn 4 mục này).
- Thêm 12 đầu sách in thuộc nhóm "Khác" (27 bản sách) và 8 tài liệu số đọc trực tuyến; file PDF nằm trong thư mục `tai-lieu/` của website.
- An toàn khi chạy lại như file 010.

Kiểm tra sau khi chạy: `select category, count(*) from public.titles group by 1 order by 1;` và `select id, title, digital_url from public.titles where digital_url is not null order by id;`

Trang **Đọc tài liệu số** (`doc-tai-lieu.html`) lấy danh sách từ các đầu sách có `digital_url`; mở thẳng một tài liệu bằng `doc-tai-lieu.html?id=<mã đầu sách>`. Thêm tài liệu số mới: chép file PDF vào `tai-lieu/`, rồi thêm đầu sách ở trang Quản lý sách với đường dẫn `tai-lieu/<tên file>.pdf`.

Chạy tiếp `supabase/migrations/202612170012_kiem_ke_hen_gio_quy_dinh.sql` (sau file 011). File này thêm:

- **Quy định theo loại bạn đọc**: tham số số sách tối đa và thời hạn mượn riêng cho sinh viên, giảng viên, cán bộ (mặc định giảng viên 10 cuốn, 60 ngày). Áp dụng cho mượn trên web, mượn tại quầy, giao sách và giữ sách cho người đặt trước.
- **Số liệu trên trang Nội quy, Giới thiệu, Hướng dẫn tự đổi theo tham số** (RPC `settings_public`).
- **Hẹn giờ đăng tin**: cột `announcements.publish_at`; tin chưa tới giờ chỉ thủ thư và quản trị viên thấy.
- **Kiểm kê kho** (`kiem-ke.html`): bảng `inventory_sessions`, `inventory_scans`; quyền thuộc mục "Quản lý sách" (xem / thêm-sửa để quét / xóa-duyệt để chốt đợt).

Hai chức năng chỉ chạy trên trình duyệt, không cần migration: **In nhãn mã vạch** (`in-nhan.html`, mã vạch Code 128) và **Nhập nhiều đầu sách từ file CSV** ở trang Quản lý sách (file mẫu `mau-nhap-sach.csv`).

Chạy tiếp `supabase/migrations/202612240016_khoi_phuc_loai_ban_doc_can_bo.sql` (sau file 015). Hệ thống giữ 3 loại bạn đọc: Sinh viên, Giảng viên, Cán bộ (24 tham số). Nếu trước đó đã chạy bản cũ của file 016 (bỏ loại Cán bộ) thì file này khôi phục lại 2 tham số `max_books_cb`, `loan_days_cb` và lựa chọn "Cán bộ" khi tạo tài khoản; chưa chạy thì file này không thay đổi gì. Chạy lại nhiều lần vẫn an toàn.

Chạy tiếp `supabase/migrations/202612250017_dang_ky_tai_khoan_demo.sql` (sau file 016). File này cho phép tự đăng ký tài khoản mới bằng email thuộc tên miền demo (`@school.edu.vn`, `@student.school.edu.vn`). Vì đây là email giả, không nhận được thư, tài khoản được tạo ở trạng thái "Chờ kích hoạt" và mã kích hoạt 6 chữ số hiện ngay trên màn hình (giống các tài khoản demo có sẵn). Giới hạn 30 tài khoản tự đăng ký mỗi giờ. Chạy lại nhiều lần vẫn an toàn.

**Tình huống mẫu để thuyết trình** (không bắt buộc): chạy `supabase/seed/tinh_huong_mau.sql` sau `demo_accounts.sql`. File tạo thêm 3 bạn đọc (k.nt, g.hv, h.lm; mật khẩu `Docgia@123`) và các tình huống: sách quá hạn, sắp đến hạn, trả trễ, hỏng nhẹ, hỏng nặng, mất sách, phạt đã nộp và chưa nộp, thẻ bị khóa vì đủ 3 lỗi, yêu cầu mượn và gia hạn chờ duyệt, sách chờ nhận, hàng đợi đặt trước, liên hệ thủ thư, nhật ký. Mỗi lần chạy sẽ đặt lại toàn bộ dữ liệu mượn trả; nên chạy vào ngày thuyết trình vì sách chờ nhận chỉ giữ 48 giờ.
