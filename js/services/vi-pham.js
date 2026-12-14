/* Vi phạm và tiền phạt (docs/quy-tac.md mục 8), dữ liệu trên Supabase.
   Hàm RPC nằm trong supabase/migrations/202612140004_violations.sql: tiền phạt, số lỗi, khóa/mở quyền mượn
   đều tính ở phía Supabase, trang web chỉ hiển thị và gửi yêu cầu.
   Mọi hàm đều async và trả { ok, msg, data }. Cần nạp sau js/supabase.js. */
(function () {
  "use strict";

  function remoteError(error) {
    var message = String(error && error.message || "");
    if (/violation_|does not exist|schema cache/i.test(message)) {
      return "Supabase chưa có phần vi phạm. Hãy chạy file supabase/migrations/202612140004_violations.sql trong SQL Editor.";
    }
    if (/fetch|network/i.test(message)) return "Không kết nối được Supabase. Vui lòng kiểm tra mạng.";
    return message || "Không thể tải dữ liệu vi phạm. Vui lòng thử lại.";
  }

  async function call(name, args) {
    try { return { ok: true, msg: "", data: await window.Supabase.rpc(name, args) }; }
    catch (error) { return { ok: false, msg: remoteError(error), data: null }; }
  }

  var TYPES = ["Trả trễ", "Hỏng nhẹ", "Hỏng nặng", "Mất sách"];

  /* Tính trước tiền phạt để thủ thư xem khi nhập (Supabase tính lại khi lưu) */
  function previewFine(settings, type, price, daysLate, pct) {
    price = Number(price) || 0;
    if (type === "Trả trễ") {
      var days = Number(daysLate) || 0;
      if (days > (settings.lateAsLostDays || 30)) return { amount: price, strike: true, note: "Trễ quá " + (settings.lateAsLostDays || 30) + " ngày, xử lý như mất sách." };
      return { amount: Math.min(days * (settings.finePerDay || 1000), price), strike: true, note: "" };
    }
    if (type === "Hỏng nhẹ") return { amount: Math.round(price * (Number(pct) || 0) / 100), strike: false, note: "" };
    if (type === "Hỏng nặng" || type === "Mất sách") return { amount: price, strike: false, note: "" };
    return { amount: 0, strike: false, note: "" };
  }

  window.ViPham = {
    TYPES: TYPES,
    previewFine: previewFine,
    my: function () { return call("violation_my"); },
    reportPaid: function (id) { return call("violation_report_paid", { p_id: id }); },
    /* Bản demo: giả lập ngân hàng báo đã nhận tiền phạt, hệ thống tự xác nhận (violation_pay_demo) */
    payDemo: function (id) { return call("violation_pay_demo", { p_id: id }); },
    list: function () { return call("violation_list"); },
    create: function (form) {
      return call("violation_create", {
        p_user: form.userId,
        p_type: form.type,
        p_book_title: form.bookTitle,
        p_book_price: Number(form.bookPrice) || 0,
        p_days_late: Number(form.daysLate) || 0,
        p_damage_pct: Number(form.damagePct) || 0,
        p_note: form.note || ""
      });
    },
    confirmPaid: function (id, method) { return call("violation_confirm_paid", { p_id: id, p_method: method }); },
    clearStrikes: function (userId) { return call("violation_clear_strikes", { p_user: userId }); }
  };
})();
