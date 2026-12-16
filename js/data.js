/* Dữ liệu nghiệp vụ thư viện mẫu. Các hồ sơ bên dưới chỉ dùng làm dữ liệu liên kết
   cho nghiệp vụ demo, không phải tài khoản đăng nhập và không được lưu vào localStorage. */
(function () {
  // Trả về chuỗi ISO lệch so với hôm nay (offset ngày, giờ, phút)
  function d(offsetDays, hh, mm) {
    var t = new Date();
    t.setDate(t.getDate() + offsetDays);
    t.setHours(hh == null ? 0 : hh, mm == null ? 0 : mm, 0, 0);
    return t.toISOString();
  }

  // Tên trạng thái dùng thống nhất toàn dự án. "Quá hạn" không lưu, được tính từ hạn trả (xem Store.isOverdue).
  window.CONST = {
    ROLE: { READER: "bandoc", LIBRARIAN: "thuthu", ADMIN: "admin" },
    USER_STATUS: { PENDING: "Chờ kích hoạt", ACTIVE: "Hoạt động", LOCKED: "Đã khóa", DELETED: "Đã xóa" },
    CARD_STATUS: { REVIEW: "Chờ duyệt", PAYMENT: "Chờ thanh toán", PICKUP: "Chờ nhận thẻ", ACTIVE: "Hoạt động", EXPIRED: "Hết hạn", LOCKED: "Đã khóa" },
    COPY_STATUS: { AVAILABLE: "Có sẵn", HELD: "Đã giữ", BORROWED: "Đang mượn", DAMAGED: "Hỏng", LOST: "Mất", REFERENCE: "Chỉ đọc tại chỗ", MAINTENANCE: "Bảo trì" },
    LOAN_STATUS: { PENDING: "Chờ duyệt", APPROVED: "Đã duyệt", BORROWING: "Đang mượn", RETURNED: "Đã trả", REJECTED: "Từ chối", CANCELLED: "Đã hủy" },
    FINE_STATUS: { UNPAID: "Chưa nộp", PAID: "Đã nộp" },
    VIOLATION: { LATE: "Trả trễ", DAMAGED: "Hỏng sách", LOST: "Mất sách" }
  };

  window.SEED = {
    settings: {
      maxBooks: 5, loanDays: 30, dueTime: "23:59",
      maxRenewals: 1, renewDays: 14, holdHours: 48,
      lateFeePerBookPerDay: 1000, lostAfterDays: 30,
      damageLightRates: [30, 40, 50], damageHeavyRate: 100,
      maxStrikes: 3, strikeValidMonths: 12, finePayDays: 3,
      remindDaysBefore: 3, remindTime: "09:00", channels: ["email", "sms"],
      cardFee: 20000, cardReissueFee: 20000, cardPickupDays: 7,
      allowedEmailDomains: ["school.edu.vn", "student.school.edu.vn"],
      maxLoginFails: 5, lockMinutes: 15, codeValidMinutes: 10
    },

    users: [
      { id: "AD001", name: "Quản trị viên", email: "admin@school.edu.vn", phone: "0900000001", role: "admin", status: "Hoạt động", createdAt: d(-200) },
      { id: "TT001", name: "Nguyễn Thị Hoa", email: "hoa.nt@school.edu.vn", phone: "0900000002", role: "thuthu", status: "Hoạt động", createdAt: d(-180) },
      { id: "DG00101", name: "Trần Văn A", email: "a.tv@student.school.edu.vn", phone: "0900000101", role: "bandoc", readerType: "Sinh viên", studentCode: "SV001", status: "Hoạt động", createdAt: d(-120), borrowLocked: false },
      { id: "DG00102", name: "Lê Thị B", email: "b.lt@school.edu.vn", phone: "0900000102", role: "bandoc", readerType: "Giảng viên", studentCode: "GV001", status: "Hoạt động", createdAt: d(-110), borrowLocked: false },
      { id: "DG00103", name: "Phạm Văn C", email: "c.pv@student.school.edu.vn", phone: "0900000103", role: "bandoc", readerType: "Sinh viên", studentCode: "SV002", status: "Hoạt động", createdAt: d(-100), borrowLocked: true, borrowLockReason: "Đủ 3 lỗi trả trễ" },
      { id: "DG00104", name: "Võ Thị D", email: "d.vt@student.school.edu.vn", phone: "0900000104", role: "bandoc", readerType: "Sinh viên", studentCode: "SV003", status: "Chờ kích hoạt", createdAt: d(-1) },
      { id: "DG00105", name: "Đặng Văn E", email: "e.dv@school.edu.vn", phone: "0900000105", role: "bandoc", readerType: "Sinh viên", studentCode: "SV004", status: "Hoạt động", createdAt: d(-3), borrowLocked: false }
    ],

    cards: [
      { id: "TH0001", userId: "DG00101", status: "Hoạt động", issuedAt: d(-120), expiresAt: d(245), fee: 20000 },
      { id: "TH0002", userId: "DG00102", status: "Hoạt động", issuedAt: d(-110), expiresAt: d(255), fee: 20000 },
      { id: "TH0003", userId: "DG00103", status: "Hoạt động", issuedAt: d(-100), expiresAt: d(265), fee: 20000 },
      { id: "TH0004", userId: "DG00105", status: "Chờ duyệt", requestedAt: d(-2), issuedAt: null, expiresAt: null, fee: 20000 }
    ],

    categories: [
      "Văn học",
      "Giáo trình – Tài liệu học tập",
      "Công nghệ – Tin học",
      "Khoa học tự nhiên",
      "Khoa học xã hội",
      "Lịch sử",
      "Tâm lý – Kỹ năng sống",
      "Kinh tế – Quản trị",
      "Ngoại ngữ",
      "Khác"
    ],

    titles: [
      { id: "T001", title: "Nhập môn Công nghệ phần mềm", authors: ["Nguyễn Văn An"], publisher: "NXB Giáo dục", year: 2022, isbn: "9780000000011", category: "Công nghệ – Tin học", price: 85000, summary: "Giáo trình nhập môn về quy trình và phân tích thiết kế phần mềm.", cover: null, digitalUrl: null },
      { id: "T002", title: "Cơ sở dữ liệu", authors: ["Trần Thị Bình"], publisher: "NXB Đại học Quốc gia", year: 2021, isbn: "9780000000028", category: "Công nghệ – Tin học", price: 95000, summary: "Mô hình quan hệ, SQL và thiết kế cơ sở dữ liệu.", cover: null, digitalUrl: null },
      { id: "T003", title: "Lập trình Web", authors: ["Lê Minh Cường"], publisher: "NXB Thông tin và Truyền thông", year: 2023, isbn: "9780000000035", category: "Công nghệ – Tin học", price: 120000, summary: "HTML, CSS, JavaScript và xây dựng website.", cover: null, digitalUrl: null },
      { id: "T004", title: "Cấu trúc dữ liệu và giải thuật", authors: ["Phạm Quốc Dũng"], publisher: "NXB Giáo dục", year: 2020, isbn: "9780000000042", category: "Công nghệ – Tin học", price: 110000, summary: "Các cấu trúc dữ liệu cơ bản và phân tích độ phức tạp.", cover: null, digitalUrl: null },
      { id: "T005", title: "Giải tích 1", authors: ["Hoàng Thị Em"], publisher: "NXB Đại học Quốc gia", year: 2019, isbn: "9780000000059", category: "Khoa học tự nhiên", price: 70000, summary: "Giới hạn, đạo hàm, tích phân hàm một biến.", cover: null, digitalUrl: null },
      { id: "T006", title: "Kinh tế vi mô", authors: ["Vũ Văn Giang"], publisher: "NXB Kinh tế", year: 2021, isbn: "9780000000066", category: "Kinh tế – Quản trị", price: 90000, summary: "Cung cầu, hành vi người tiêu dùng và doanh nghiệp.", cover: null, digitalUrl: null },
      { id: "T007", title: "Tiếng Anh chuyên ngành CNTT", authors: ["Đỗ Thị Hạnh"], publisher: "NXB Giáo dục", year: 2022, isbn: "9780000000073", category: "Ngoại ngữ", price: 65000, summary: "Từ vựng và đọc hiểu tiếng Anh chuyên ngành.", cover: null, digitalUrl: null },
      { id: "T008", title: "Hướng dẫn nghiên cứu khoa học (bản số)", authors: ["Bộ môn Phương pháp"], publisher: "Thư viện số", year: 2024, isbn: "", category: "Khoa học xã hội", price: 0, summary: "Tài liệu số xem trực tuyến, không cần mượn.", cover: null, digitalUrl: "tai-lieu/nghien-cuu-khoa-hoc.pdf" },
      // --- Sách tiếng Việt thêm cho dữ liệu mẫu (nhanh-B) ---
      { id: "T009", title: "Lập trình C căn bản", authors: ["Nguyễn Hoàng Long"], publisher: "NXB Giáo dục", year: 2022, isbn: "9780000000080", category: "Công nghệ – Tin học", price: 88000, summary: "Sách giới thiệu cú pháp C, kiểu dữ liệu, cấu trúc điều khiển và cách xây dựng chương trình nhỏ.", cover: null, digitalUrl: null },
      { id: "T010", title: "Lập trình hướng đối tượng với Java", authors: ["Trần Quốc Việt"], publisher: "NXB Đại học Quốc gia", year: 2023, isbn: "9780000000097", category: "Công nghệ – Tin học", price: 120000, summary: "Tài liệu trình bày lớp, đối tượng, kế thừa và cách vận dụng chúng khi viết chương trình Java.", cover: null, digitalUrl: null },
      { id: "T011", title: "Mạng máy tính", authors: ["Lê Thanh Sơn"], publisher: "NXB Thông tin và Truyền thông", year: 2021, isbn: "9780000000114", category: "Công nghệ – Tin học", price: 105000, summary: "Sách khái quát mô hình mạng, giao thức truyền thông và các thành phần kết nối máy tính.", cover: null, digitalUrl: null },
      { id: "T012", title: "Hệ điều hành", authors: ["Phạm Minh Đức"], publisher: "NXB Giáo dục", year: 2020, isbn: "9780000000131", category: "Công nghệ – Tin học", price: 98000, summary: "Giáo trình giải thích tiến trình, quản lý bộ nhớ, hệ thống tệp và vai trò của hệ điều hành.", cover: null, digitalUrl: null },
      { id: "T013", title: "Kiến trúc máy tính", authors: ["Đỗ Văn Khánh"], publisher: "NXB Khoa học và Kỹ thuật", year: 2019, isbn: "9780000000148", category: "Công nghệ – Tin học", price: 92000, summary: "Sách mô tả tổ chức bộ xử lý, bộ nhớ và các thành phần phối hợp trong một hệ thống máy tính.", cover: null, digitalUrl: null },
      { id: "T014", title: "Trí tuệ nhân tạo", authors: ["Vũ Thị Thanh Hà"], publisher: "NXB Đại học Quốc gia", year: 2023, isbn: "9780000000165", category: "Công nghệ – Tin học", price: 135000, summary: "Tài liệu giới thiệu các hướng tiếp cận trí tuệ nhân tạo và những bài toán ứng dụng tiêu biểu.", cover: null, digitalUrl: null },
      { id: "T015", title: "An toàn thông tin", authors: ["Ngô Bảo Châu Anh"], publisher: "NXB Thông tin và Truyền thông", year: 2022, isbn: "9780000000182", category: "Công nghệ – Tin học", price: 115000, summary: "Sách trình bày nguy cơ an ninh số cùng các nguyên tắc bảo vệ dữ liệu và hệ thống thông tin.", cover: null, digitalUrl: null },
      { id: "T016", title: "Phân tích và thiết kế hệ thống thông tin", authors: ["Hoàng Gia Bảo"], publisher: "NXB Giáo dục", year: 2021, isbn: "9780000000199", category: "Công nghệ – Tin học", price: 110000, summary: "Giáo trình hướng dẫn khảo sát yêu cầu, mô hình hóa quy trình và thiết kế hệ thống thông tin.", cover: null, digitalUrl: null },
      { id: "T017", title: "Học máy cơ bản", authors: ["Bùi Anh Tuấn"], publisher: "NXB Khoa học và Kỹ thuật", year: 2024, isbn: "9780000000216", category: "Công nghệ – Tin học", price: 140000, summary: "Sách giới thiệu dữ liệu, các mô hình học máy phổ biến và cách đánh giá kết quả dự đoán.", cover: null, digitalUrl: null },
      { id: "T018", title: "Lập trình Python cơ bản", authors: ["Dương Thu Hiền"], publisher: "NXB Đại học Quốc gia", year: 2023, isbn: "9780000000233", category: "Công nghệ – Tin học", price: 95000, summary: "Tài liệu hướng dẫn cú pháp Python, kiểu dữ liệu, hàm và cách giải quyết bài toán nhập môn.", cover: null, digitalUrl: null },
      { id: "T019", title: "Việt Nam sử lược", authors: ["Trần Trọng Kim"], publisher: "NXB Văn hóa Thông tin", year: 2018, isbn: "9780000000250", category: "Lịch sử", price: 135000, summary: "Cuốn sách điểm lại các giai đoạn lịch sử Việt Nam từ thời dựng nước đến những biến chuyển cận đại.", cover: null, digitalUrl: null },
      { id: "T020", title: "Đại Việt sử ký toàn thư", authors: ["Ngô Sĩ Liên"], publisher: "NXB Khoa học xã hội", year: 2015, isbn: "9780000000267", category: "Lịch sử", price: 250000, summary: "Bộ sử ghi chép các triều đại và sự kiện quan trọng trong lịch sử Đại Việt qua nhiều thế kỷ.", cover: null, digitalUrl: null },
      { id: "T021", title: "Đắc nhân tâm", authors: ["Dale Carnegie"], publisher: "NXB Tổng hợp TP.HCM", year: 2020, isbn: "9780000000284", category: "Tâm lý – Kỹ năng sống", price: 86000, summary: "Sách chia sẻ những gợi ý giao tiếp và ứng xử nhằm xây dựng quan hệ tích cực với mọi người.", cover: null, digitalUrl: null },
      { id: "T022", title: "Quẳng gánh lo đi và vui sống", authors: ["Dale Carnegie"], publisher: "NXB Tổng hợp TP.HCM", year: 2019, isbn: "9780000000301", category: "Tâm lý – Kỹ năng sống", price: 82000, summary: "Cuốn sách đề cập cách nhìn nhận nỗi lo và hình thành thói quen sống bình tĩnh, chủ động hơn.", cover: null, digitalUrl: null },
      { id: "T023", title: "Cha giàu cha nghèo", authors: ["Robert T. Kiyosaki"], publisher: "NXB Trẻ", year: 2021, isbn: "9780000000318", category: "Kinh tế – Quản trị", price: 98000, summary: "Sách bàn về tư duy tài chính cá nhân, tài sản, thu nhập và việc học hỏi qua trải nghiệm.", cover: null, digitalUrl: null },
      { id: "T024", title: "Lược sử thời gian", authors: ["Stephen Hawking"], publisher: "NXB Trẻ", year: 2018, isbn: "9780000000335", category: "Khoa học tự nhiên", price: 115000, summary: "Cuốn sách phổ biến những câu hỏi về vũ trụ, không gian, thời gian và nguồn gốc của chúng.", cover: null, digitalUrl: null },
      { id: "T025", title: "Sapiens: Lược sử loài người", authors: ["Yuval Noah Harari"], publisher: "NXB Tổng hợp TP.HCM", year: 2020, isbn: "9780000000352", category: "Khoa học xã hội", price: 189000, summary: "Sách khảo sát hành trình phát triển của loài người và những biến đổi trong xã hội qua các thời kỳ.", cover: null, digitalUrl: null },
      { id: "T026", title: "Miếng ngon Hà Nội", authors: ["Vũ Bằng"], publisher: "NXB Văn học", year: 2017, isbn: "9780000000369", category: "Khác", price: 68000, summary: "Tác phẩm gợi tả món ăn Hà Nội cùng ký ức và nét sinh hoạt văn hóa gắn với ẩm thực đất kinh kỳ.", cover: null, digitalUrl: null },
      { id: "T027", title: "Giáo trình Triết học Mác – Lênin", authors: ["Bộ Giáo dục và Đào tạo"], publisher: "NXB Chính trị quốc gia Sự thật", year: 2021, isbn: "9780000000386", category: "Giáo trình – Tài liệu học tập", price: 60000, summary: "Giáo trình trình bày các nội dung nền tảng của triết học Mác – Lênin phục vụ học tập và thảo luận.", cover: null, digitalUrl: null },
      { id: "T028", title: "Giáo trình Tư tưởng Hồ Chí Minh", authors: ["Bộ Giáo dục và Đào tạo"], publisher: "NXB Chính trị quốc gia Sự thật", year: 2021, isbn: "9780000000403", category: "Giáo trình – Tài liệu học tập", price: 55000, summary: "Giáo trình khái quát cơ sở hình thành và những nội dung chính của tư tưởng Hồ Chí Minh.", cover: null, digitalUrl: null },
      { id: "T029", title: "Truyện Kiều", authors: ["Nguyễn Du"], publisher: "NXB Văn học", year: 2019, isbn: "9780000000420", category: "Khác", price: 72000, summary: "Truyện thơ lục bát kể về cuộc đời mười lăm năm lưu lạc của Thúy Kiều; bản có chú thích từ cổ và điển tích.", cover: null, digitalUrl: null },
      { id: "T030", title: "Lửa thiêng", authors: ["Huy Cận"], publisher: "NXB Hội Nhà văn", year: 2020, isbn: "9780000000437", category: "Khác", price: 58000, summary: "Tập thơ tiêu biểu của phong trào Thơ mới, mang nỗi buồn vũ trụ và tình yêu quê hương.", cover: null, digitalUrl: null },
      { id: "T031", title: "Thơ Xuân Diệu tuyển chọn", authors: ["Xuân Diệu"], publisher: "NXB Văn học", year: 2018, isbn: "9780000000444", category: "Khác", price: 65000, summary: "Tuyển các bài thơ tình và thơ về tuổi trẻ, thời gian của Xuân Diệu.", cover: null, digitalUrl: null },
      { id: "T032", title: "Những cuộc phiêu lưu của Sherlock Holmes", authors: ["Arthur Conan Doyle"], publisher: "NXB Văn học", year: 2021, isbn: "9780000000451", category: "Khác", price: 98000, summary: "Mười hai vụ án ngắn do thám tử Sherlock Holmes và bác sĩ Watson điều tra ở London.", cover: null, digitalUrl: null },
      { id: "T033", title: "Án mạng trên chuyến tàu tốc hành Phương Đông", authors: ["Agatha Christie"], publisher: "NXB Trẻ", year: 2020, isbn: "9780000000468", category: "Khác", price: 105000, summary: "Thám tử Hercule Poirot điều tra một vụ án mạng trên chuyến tàu bị kẹt giữa tuyết.", cover: null, digitalUrl: null },
      { id: "T034", title: "Và rồi chẳng còn ai", authors: ["Agatha Christie"], publisher: "NXB Trẻ", year: 2019, isbn: "9780000000475", category: "Khác", price: 99000, summary: "Mười người lạ được mời tới một hòn đảo và lần lượt gặp nạn theo một bài đồng dao.", cover: null, digitalUrl: null },
      { id: "T035", title: "Hai vạn dặm dưới đáy biển", authors: ["Jules Verne"], publisher: "NXB Kim Đồng", year: 2020, isbn: "9780000000482", category: "Khác", price: 89000, summary: "Chuyến du hành trên tàu ngầm Nautilus của thuyền trưởng Nemo khắp các đại dương.", cover: null, digitalUrl: null },
      { id: "T036", title: "Cỗ máy thời gian", authors: ["H. G. Wells"], publisher: "NXB Văn học", year: 2018, isbn: "9780000000499", category: "Khác", price: 62000, summary: "Một nhà phát minh du hành tới tương lai rất xa và chứng kiến số phận của loài người.", cover: null, digitalUrl: null },
      { id: "T037", title: "Tam thể", authors: ["Lưu Từ Hân"], publisher: "NXB Trẻ", year: 2022, isbn: "9780000000505", category: "Khác", price: 168000, summary: "Tiểu thuyết khoa học viễn tưởng về lần tiếp xúc đầu tiên giữa loài người và một nền văn minh ngoài Trái Đất.", cover: null, digitalUrl: null },
      { id: "T038", title: "Món ăn Việt Nam ba miền", authors: ["Nhiều tác giả"], publisher: "NXB Phụ nữ", year: 2021, isbn: "9780000000512", category: "Khác", price: 125000, summary: "Tuyển công thức món ăn gia đình miền Bắc, Trung, Nam kèm cách chọn nguyên liệu.", cover: null, digitalUrl: null },
      { id: "T039", title: "Vang bóng một thời", authors: ["Nguyễn Tuân"], publisher: "NXB Văn học", year: 2017, isbn: "9780000000529", category: "Khác", price: 70000, summary: "Tập truyện ngắn tái hiện những nét sinh hoạt tao nhã xưa như uống trà, thả thơ, viết chữ.", cover: null, digitalUrl: null },
      { id: "T040", title: "Hoàng tử bé", authors: ["Antoine de Saint-Exupéry"], publisher: "NXB Hội Nhà văn", year: 2021, isbn: "9780000000536", category: "Khác", price: 55000, summary: "Câu chuyện ngụ ngôn về một cậu bé đến từ tiểu tinh cầu và những bài học về tình bạn.", cover: null, digitalUrl: null },
      { id: "T041", title: "Giáo trình Nhập môn Lập trình (bản số)", authors: ["Khoa Công nghệ thông tin"], publisher: "Thư viện số", year: 2024, isbn: "", category: "Giáo trình – Tài liệu học tập", price: 0, summary: "Tài liệu số tóm tắt biến, kiểu dữ liệu, cấu trúc điều khiển và hàm. Đọc trực tuyến, không cần mượn.", cover: null, digitalUrl: "tai-lieu/nhap-mon-lap-trinh.pdf" },
      { id: "T042", title: "Kỹ năng tra cứu học liệu số", authors: ["Thư viện số"], publisher: "Thư viện số", year: 2024, isbn: "", category: "Tâm lý – Kỹ năng sống", price: 0, summary: "Hướng dẫn tìm kiếm, đánh giá nguồn và trích dẫn học liệu số. Đọc trực tuyến, không cần mượn.", cover: null, digitalUrl: "tai-lieu/tra-cuu-hoc-lieu-so.pdf" },
      { id: "T043", title: "Cẩm nang sinh viên năm nhất", authors: ["Phòng Công tác sinh viên"], publisher: "Thư viện số", year: 2025, isbn: "", category: "Tâm lý – Kỹ năng sống", price: 0, summary: "Những việc nên làm trong học kỳ đầu: học tập, quản lý thời gian, dùng thư viện và tìm hỗ trợ.", cover: null, digitalUrl: "tai-lieu/cam-nang-sinh-vien-nam-nhat.pdf" },
      { id: "T044", title: "Hướng dẫn sử dụng Thư viện số", authors: ["Thư viện số"], publisher: "Thư viện số", year: 2025, isbn: "", category: "Khác", price: 0, summary: "Cách đăng ký thẻ, tra cứu, mượn, gia hạn, đặt trước và đọc tài liệu số trên website.", cover: null, digitalUrl: "tai-lieu/huong-dan-su-dung-thu-vien-so.pdf" },
      { id: "T045", title: "Sổ tay món ăn Việt cơ bản", authors: ["Thư viện số biên soạn"], publisher: "Thư viện số", year: 2025, isbn: "", category: "Khác", price: 0, summary: "Năm món ăn gia đình dễ làm cho sinh viên, kèm lưu ý an toàn trong bếp.", cover: null, digitalUrl: "tai-lieu/so-tay-mon-an-viet.pdf" },
      { id: "T046", title: "Chiếc chìa khóa thứ ba", authors: ["Thư viện số biên soạn"], publisher: "Thư viện số", year: 2025, isbn: "", category: "Khác", price: 0, summary: "Truyện ngắn trinh thám: một hiện vật quý biến mất khỏi tủ kính của thư viện trường.", cover: null, digitalUrl: "tai-lieu/chiec-chia-khoa-thu-ba.pdf" },
      { id: "T047", title: "Thành phố dưới mặt trăng", authors: ["Thư viện số biên soạn"], publisher: "Thư viện số", year: 2025, isbn: "", category: "Khác", price: 0, summary: "Truyện ngắn khoa học viễn tưởng về thư viện của một thành phố sống dưới bề mặt Mặt Trăng.", cover: null, digitalUrl: "tai-lieu/thanh-pho-duoi-mat-trang.pdf" },
      { id: "T048", title: "Thơ mùa thi", authors: ["Thư viện số biên soạn"], publisher: "Thư viện số", year: 2025, isbn: "", category: "Khác", price: 0, summary: "Bốn bài thơ về đời sinh viên, mùa thi và thư viện.", cover: null, digitalUrl: "tai-lieu/tho-mua-thi.pdf" }
    ],

    copies: [
      { barcode: "BC0001", titleId: "T001", status: "Đang mượn", shelf: "A1-01" },
      { barcode: "BC0002", titleId: "T001", status: "Có sẵn", shelf: "A1-01" },
      { barcode: "BC0003", titleId: "T002", status: "Có sẵn", shelf: "A1-02" },
      { barcode: "BC0004", titleId: "T002", status: "Có sẵn", shelf: "A1-02" },
      { barcode: "BC0005", titleId: "T003", status: "Đang mượn", shelf: "A1-03" },
      { barcode: "BC0006", titleId: "T004", status: "Đang mượn", shelf: "A1-04" },
      { barcode: "BC0007", titleId: "T005", status: "Có sẵn", shelf: "B2-01" },
      { barcode: "BC0008", titleId: "T005", status: "Đã giữ", shelf: "B2-01" },
      { barcode: "BC0009", titleId: "T005", status: "Đang mượn", shelf: "B2-01" },
      { barcode: "BC0010", titleId: "T006", status: "Có sẵn", shelf: "C3-01" },
      { barcode: "BC0011", titleId: "T006", status: "Chỉ đọc tại chỗ", shelf: "C3-01" },
      { barcode: "BC0012", titleId: "T007", status: "Có sẵn", shelf: "D4-01" },
      { barcode: "BC0013", titleId: "T007", status: "Hỏng", shelf: "D4-01" },
      // --- Bản sách cho dữ liệu mẫu (nhanh-B) ---
      { barcode: "BC0014", titleId: "T009", status: "Có sẵn", shelf: "A1-05" },
      { barcode: "BC0015", titleId: "T009", status: "Có sẵn", shelf: "A1-05" },
      { barcode: "BC0016", titleId: "T010", status: "Có sẵn", shelf: "A1-06" },
      { barcode: "BC0017", titleId: "T010", status: "Có sẵn", shelf: "A1-06" },
      { barcode: "BC0018", titleId: "T010", status: "Có sẵn", shelf: "A1-06" },
      { barcode: "BC0019", titleId: "T011", status: "Có sẵn", shelf: "A1-07" },
      { barcode: "BC0020", titleId: "T011", status: "Có sẵn", shelf: "A1-07" },
      { barcode: "BC0021", titleId: "T012", status: "Bảo trì", shelf: "A1-08" },
      { barcode: "BC0022", titleId: "T012", status: "Hỏng", shelf: "A1-08" },
      { barcode: "BC0023", titleId: "T013", status: "Có sẵn", shelf: "A1-09" },
      { barcode: "BC0024", titleId: "T013", status: "Có sẵn", shelf: "A1-09" },
      { barcode: "BC0025", titleId: "T014", status: "Chỉ đọc tại chỗ", shelf: "A1-10" },
      { barcode: "BC0026", titleId: "T015", status: "Có sẵn", shelf: "A1-11" },
      { barcode: "BC0027", titleId: "T015", status: "Có sẵn", shelf: "A1-11" },
      { barcode: "BC0028", titleId: "T016", status: "Có sẵn", shelf: "A1-12" },
      { barcode: "BC0029", titleId: "T016", status: "Có sẵn", shelf: "A1-12" },
      { barcode: "BC0030", titleId: "T017", status: "Có sẵn", shelf: "A1-13" },
      { barcode: "BC0031", titleId: "T017", status: "Có sẵn", shelf: "A1-13" },
      { barcode: "BC0032", titleId: "T018", status: "Có sẵn", shelf: "A1-14" },
      { barcode: "BC0033", titleId: "T018", status: "Có sẵn", shelf: "A1-14" },
      { barcode: "BC0034", titleId: "T018", status: "Có sẵn", shelf: "A1-14" },
      { barcode: "BC0035", titleId: "T019", status: "Có sẵn", shelf: "F6-01" },
      { barcode: "BC0036", titleId: "T019", status: "Có sẵn", shelf: "F6-01" },
      { barcode: "BC0037", titleId: "T020", status: "Chỉ đọc tại chỗ", shelf: "F6-02" },
      { barcode: "BC0038", titleId: "T021", status: "Có sẵn", shelf: "G7-01" },
      { barcode: "BC0039", titleId: "T021", status: "Có sẵn", shelf: "G7-01" },
      { barcode: "BC0040", titleId: "T021", status: "Có sẵn", shelf: "G7-01" },
      { barcode: "BC0041", titleId: "T022", status: "Có sẵn", shelf: "G7-02" },
      { barcode: "BC0042", titleId: "T022", status: "Có sẵn", shelf: "G7-02" },
      { barcode: "BC0043", titleId: "T023", status: "Có sẵn", shelf: "C3-02" },
      { barcode: "BC0044", titleId: "T023", status: "Có sẵn", shelf: "C3-02" },
      { barcode: "BC0045", titleId: "T024", status: "Có sẵn", shelf: "B2-02" },
      { barcode: "BC0046", titleId: "T024", status: "Có sẵn", shelf: "B2-02" },
      { barcode: "BC0047", titleId: "T025", status: "Có sẵn", shelf: "B2-03" },
      { barcode: "BC0048", titleId: "T025", status: "Có sẵn", shelf: "B2-03" },
      { barcode: "BC0049", titleId: "T026", status: "Có sẵn", shelf: "H8-01" },
      { barcode: "BC0050", titleId: "T026", status: "Có sẵn", shelf: "H8-01" },
      { barcode: "BC0051", titleId: "T027", status: "Có sẵn", shelf: "D4-02" },
      { barcode: "BC0052", titleId: "T027", status: "Có sẵn", shelf: "D4-02" },
      { barcode: "BC0053", titleId: "T027", status: "Có sẵn", shelf: "D4-02" },
      { barcode: "BC0054", titleId: "T028", status: "Có sẵn", shelf: "D4-03" },
      { barcode: "BC0055", titleId: "T028", status: "Có sẵn", shelf: "D4-03" },
      { barcode: "BC0056", titleId: "T029", status: "Có sẵn", shelf: "K9-01" },
      { barcode: "BC0057", titleId: "T029", status: "Có sẵn", shelf: "K9-01" },
      { barcode: "BC0058", titleId: "T029", status: "Chỉ đọc tại chỗ", shelf: "K9-01" },
      { barcode: "BC0059", titleId: "T030", status: "Có sẵn", shelf: "K9-01" },
      { barcode: "BC0060", titleId: "T030", status: "Có sẵn", shelf: "K9-01" },
      { barcode: "BC0061", titleId: "T031", status: "Có sẵn", shelf: "K9-01" },
      { barcode: "BC0062", titleId: "T031", status: "Có sẵn", shelf: "K9-01" },
      { barcode: "BC0063", titleId: "T032", status: "Có sẵn", shelf: "K9-02" },
      { barcode: "BC0064", titleId: "T032", status: "Có sẵn", shelf: "K9-02" },
      { barcode: "BC0065", titleId: "T032", status: "Có sẵn", shelf: "K9-02" },
      { barcode: "BC0066", titleId: "T033", status: "Có sẵn", shelf: "K9-02" },
      { barcode: "BC0067", titleId: "T033", status: "Có sẵn", shelf: "K9-02" },
      { barcode: "BC0068", titleId: "T034", status: "Có sẵn", shelf: "K9-02" },
      { barcode: "BC0069", titleId: "T034", status: "Bảo trì", shelf: "K9-02" },
      { barcode: "BC0070", titleId: "T035", status: "Có sẵn", shelf: "K9-03" },
      { barcode: "BC0071", titleId: "T035", status: "Có sẵn", shelf: "K9-03" },
      { barcode: "BC0072", titleId: "T036", status: "Có sẵn", shelf: "K9-03" },
      { barcode: "BC0073", titleId: "T036", status: "Có sẵn", shelf: "K9-03" },
      { barcode: "BC0074", titleId: "T037", status: "Có sẵn", shelf: "K9-03" },
      { barcode: "BC0075", titleId: "T037", status: "Có sẵn", shelf: "K9-03" },
      { barcode: "BC0076", titleId: "T037", status: "Có sẵn", shelf: "K9-03" },
      { barcode: "BC0077", titleId: "T038", status: "Có sẵn", shelf: "K9-04" },
      { barcode: "BC0078", titleId: "T038", status: "Có sẵn", shelf: "K9-04" },
      { barcode: "BC0079", titleId: "T039", status: "Có sẵn", shelf: "K9-04" },
      { barcode: "BC0080", titleId: "T039", status: "Có sẵn", shelf: "K9-04" },
      { barcode: "BC0081", titleId: "T040", status: "Có sẵn", shelf: "K9-05" },
      { barcode: "BC0082", titleId: "T040", status: "Có sẵn", shelf: "K9-05" }
    ],

    // Phiếu mượn. dueDate = borrowDate + 30 ngày, chốt 23:59.
    loans: [
      { id: "L001", userId: "DG00101", barcode: "BC0001", status: "Đang mượn", source: "online", requestedAt: d(-10), approvedAt: d(-10), borrowDate: d(-9), dueDate: d(21, 23, 59), renewals: 0, processedBy: "TT001" },
      { id: "L002", userId: "DG00101", barcode: "BC0005", status: "Đang mượn", source: "quầy", requestedAt: d(-28), approvedAt: d(-28), borrowDate: d(-28), dueDate: d(2, 23, 59), renewals: 0, processedBy: "TT001" },
      { id: "L003", userId: "DG00103", barcode: "BC0009", status: "Đang mượn", source: "quầy", requestedAt: d(-35), approvedAt: d(-35), borrowDate: d(-35), dueDate: d(-5, 23, 59), renewals: 0, processedBy: "TT001" },
      { id: "L004", userId: "DG00102", barcode: "BC0003", status: "Đã trả", source: "online", requestedAt: d(-40), approvedAt: d(-40), borrowDate: d(-38), dueDate: d(-8, 23, 59), returnedAt: d(-12), renewals: 0, processedBy: "TT001" },
      { id: "L005", userId: "DG00102", barcode: "BC0008", status: "Đã duyệt", source: "online", requestedAt: d(-1), approvedAt: d(0), holdUntil: d(1), renewals: 0, processedBy: "TT001" },
      { id: "L006", userId: "DG00102", barcode: "BC0006", status: "Đang mượn", source: "quầy", requestedAt: d(-20), approvedAt: d(-20), borrowDate: d(-20), dueDate: d(10, 23, 59), renewals: 0, processedBy: "TT001" }
    ],

    renewals: [],

    reservations: [
      { id: "R001", userId: "DG00101", titleId: "T004", status: "Đang chờ", position: 1, createdAt: d(-2) }
    ],

    // Vi phạm và tiền phạt. strike = 1 nghĩa là tính vào số lỗi.
    violations: [
      { id: "V001", userId: "DG00103", loanId: "LX01", type: "Trả trễ", strike: 1, fineAmount: 0, fineStatus: "Đã nộp", createdAt: d(-200) },
      { id: "V002", userId: "DG00103", loanId: "LX02", type: "Trả trễ", strike: 1, fineAmount: 0, fineStatus: "Đã nộp", createdAt: d(-120) },
      { id: "V003", userId: "DG00103", loanId: "LX03", type: "Trả trễ", strike: 1, fineAmount: 15000, fineStatus: "Chưa nộp", createdAt: d(-1), payDueDate: d(2, 23, 59) }
    ],

    announcements: [
      { id: "N001", title: "Thư viện mở cửa trở lại sau kỳ nghỉ", category: "Thông báo", content: "Thư viện phục vụ bình thường từ thứ Hai.", createdAt: d(-5), author: "TT001" },
      { id: "N002", title: "Sách mới học kỳ này", category: "Sách mới", content: "Thư viện vừa nhập thêm giáo trình Công nghệ – Tin học.", createdAt: d(-3), author: "TT001" },
      { id: "N003", title: "Bảo trì hệ thống cuối tuần", category: "Bảo trì", content: "Website tạm ngừng từ 22:00 thứ Bảy đến 06:00 Chủ nhật.", createdAt: d(-1), author: "AD001" }
    ],

    notifications: [
      { id: "TB001", userId: "DG00101", message: "Sách Lập trình Web sẽ đến hạn trả trong 2 ngày.", createdAt: d(0, 9, 0), read: false },
      { id: "TB002", userId: "DG00103", message: "Bạn đã bị ghi nhận 3/3 lỗi. Quyền mượn sách tạm bị khóa.", createdAt: d(-1), read: false }
    ],

    logs: []
  };
})();
