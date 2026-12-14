/* Điền URL và anon/publishable key của cùng một Supabase project cho mọi môi trường. */
(function () {
  "use strict";
  window.SUPABASE_CONFIG = {
    url: "https://mehxtfvcsctgdfqfaixd.supabase.co",
    anonKey: "sb_publishable_vgjoRkypVsKTnS0xAU1n9Q_LmCHcGcs",
    allowedEmailDomains: ["school.edu.vn", "student.school.edu.vn"],
    /* Tên miền của tài khoản demo (email giả, không nhận được thư): mã OTP hiện ngay trên màn hình.
       Phải trùng bảng private.demo_email_domains trong supabase/migrations/202612140002_demo_otp.sql */
    demoEmailDomains: ["school.edu.vn", "student.school.edu.vn"]
  };
})();
