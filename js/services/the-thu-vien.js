/* Nghiệp vụ quản lý thẻ thư viện dành cho thủ thư (docs/quy-tac.md mục 9).
   Luồng: bạn đọc gửi yêu cầu -> hệ thống tự kiểm tra: đạt thì tự duyệt (Chờ thanh toán, 7 ngày),
   vướng thì Chờ duyệt kèm lý do để thủ thư xem. Bạn đọc thanh toán QR (giả lập) hoặc nộp tại quầy -> Hoạt động.
   Dữ liệu thẻ lưu trên Supabase (bảng library_cards). Mọi thay đổi đi qua hàm RPC trong
   supabase/migrations/202612140001_library_cards.sql, nơi kiểm tra quyền thủ thư và trạng thái thẻ.
   Mọi hàm đều async và trả { ok, msg, data }. Cần nạp sau js/supabase.js, js/data.js và js/store.js. */
(function () {
  "use strict";

  var C = window.CONST;
  var Store = window.Store;
  var Auth = window.Auth;
  var DAY = 24 * 3600 * 1000;
  var READER_TYPES = ["Sinh viên", "Giảng viên", "Cán bộ"];
  var settings = { cardFee: 20000, cardReissueFee: 20000, cardPickupDays: 7, cardValidDays: 365 };

  function result(ok, msg, data) { return { ok: !!ok, msg: msg || "", data: data == null ? null : data }; }
  function fail(msg, errors) { return result(false, msg, errors ? { errors: errors } : null); }
  function text(value) { return String(value == null ? "" : value).trim(); }
  function remoteError(error) {
    var message = String(error && error.message || "");
    if (/library_cards_one_live_per_user/i.test(message)) return "Tài khoản này đã có thẻ hoặc đang có yêu cầu thẻ.";
    if (/fetch|network/i.test(message)) return "Không kết nối được Supabase. Vui lòng kiểm tra mạng.";
    return message || "Không thể cập nhật dữ liệu thẻ trên Supabase. Vui lòng thử lại.";
  }

  function staff() {
    var user = Auth && Auth.current && Auth.current();
    if (!user || [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) === -1) return null;
    return user;
  }

  /* Dữ liệu hiển thị cho một thẻ: tự tính hạn nhận thẻ và trạng thái Hết hạn */
  function view(card) {
    var pickupUntil = (card.status === C.CARD_STATUS.PICKUP || card.status === C.CARD_STATUS.PAYMENT) && card.approvedAt
      ? new Date(new Date(card.approvedAt).getTime() + (settings.cardPickupDays || 7) * DAY).toISOString() : null;
    var expired = card.status === C.CARD_STATUS.ACTIVE && card.expiresAt && new Date(card.expiresAt) < new Date();
    return {
      id: card.id,
      status: expired ? C.CARD_STATUS.EXPIRED : card.status,
      holder: card.holder || { name: "(chưa rõ họ tên)", email: "", phone: "", readerType: "", studentCode: "" },
      requestedAt: card.requestedAt || null,
      approvedAt: card.approvedAt || null,
      pickupUntil: pickupUntil,
      issuedAt: card.issuedAt || null,
      expiresAt: card.expiresAt || null,
      fee: card.fee || 0,
      atCounter: !!card.atCounter,
      reissueOf: card.reissueOf || null,
      replacedBy: card.replacedBy || null,
      lockReason: card.lockReason || "",
      lockedAt: card.lockedAt || null,
      reviewNote: card.reviewNote || "",
      autoApproved: !!card.autoApproved,
      paidMethod: card.paidMethod || ""
    };
  }

  async function call(name, args) {
    try { return { ok: true, data: await window.Supabase.rpc(name, args) }; }
    catch (error) { return { ok: false, msg: remoteError(error) }; }
  }

  var TheThuVien = {
    READER_TYPES: READER_TYPES,

    /* Danh sách thẻ (đã bỏ thẻ bị thay bằng thẻ cấp lại) kèm số lượng theo trạng thái */
    list: async function () {
      if (!staff()) return fail("Chỉ thủ thư mới xem được danh sách thẻ.");
      var res = await call("card_list");
      if (!res.ok) return fail(res.msg);
      settings = Object.assign({}, settings, res.data.settings || {});
      var order = {};
      order[C.CARD_STATUS.REVIEW] = 0; order[C.CARD_STATUS.PAYMENT] = 1; order[C.CARD_STATUS.PICKUP] = 1; order[C.CARD_STATUS.LOCKED] = 2;
      order[C.CARD_STATUS.EXPIRED] = 3; order[C.CARD_STATUS.ACTIVE] = 4;
      var cards = (res.data.cards || [])
        .filter(function (c) { return !c.replacedBy; })
        .map(view)
        .sort(function (a, b) {
          if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
          return String(b.requestedAt || b.issuedAt || "").localeCompare(String(a.requestedAt || a.issuedAt || ""));
        });
      var counts = {};
      Object.keys(C.CARD_STATUS).forEach(function (k) { counts[C.CARD_STATUS[k]] = 0; });
      cards.forEach(function (c) { counts[c.status] = (counts[c.status] || 0) + 1; });
      return result(true, "", {
        cards: cards,
        counts: counts,
        swept: res.data.swept || 0,
        settings: { cardFee: settings.cardFee, cardReissueFee: settings.cardReissueFee, cardPickupDays: settings.cardPickupDays }
      });
    },

    /* Duyệt yêu cầu bị hệ thống đánh dấu: Chờ duyệt -> Chờ thanh toán */
    approve: async function (cardId) {
      if (!staff()) return fail("Chỉ thủ thư mới duyệt được thẻ.");
      var res = await call("card_approve", { p_id: cardId });
      if (!res.ok) return fail(res.msg);
      return result(true, "Đã duyệt thẻ " + cardId + ". Bạn đọc có " + settings.cardPickupDays + " ngày để thanh toán phí.", { card: view(res.data) });
    },

    /* Từ chối yêu cầu chưa nhận: bắt buộc nhập lý do, bạn đọc được báo và có thể đăng ký lại */
    reject: async function (cardId, reason) {
      if (!staff()) return fail("Chỉ thủ thư mới từ chối được yêu cầu thẻ.");
      var why = text(reason);
      if (!why) return fail("Vui lòng nhập lý do từ chối.", { reason: "Vui lòng nhập lý do từ chối." });
      var res = await call("card_reject", { p_id: cardId, p_reason: why });
      if (!res.ok) return fail(res.msg);
      return result(true, "Đã từ chối yêu cầu " + cardId + " và báo cho bạn đọc.");
    },

    /* Thu phí tại quầy: phải tick đã kiểm tra giấy tờ và đã thu phí. Chờ thanh toán -> Hoạt động */
    confirmPickup: async function (cardId, form) {
      if (!staff()) return fail("Chỉ thủ thư mới xác nhận được việc nhận thẻ.");
      var f = form || {};
      var errors = {};
      if (!f.idChecked) errors.idChecked = "Cần xác nhận đã kiểm tra giấy tờ tùy thân.";
      if (!f.feePaid) errors.feePaid = "Cần xác nhận đã thu phí làm thẻ.";
      if (errors.idChecked || errors.feePaid) return fail("Chưa đủ điều kiện kích hoạt thẻ.", errors);
      var res = await call("card_confirm_pickup", { p_id: cardId });
      if (!res.ok) return fail(res.msg);
      var card = view(res.data);
      return result(true, "Đã kích hoạt thẻ " + card.id + ". Hạn dùng đến " + Store.fmtDate(card.expiresAt) + ".", { card: card });
    },

    /* Khóa quyền mượn (thẻ Hoạt động -> Đã khóa), bắt buộc nhập lý do */
    lock: async function (cardId, reason) {
      if (!staff()) return fail("Chỉ thủ thư mới khóa được thẻ.");
      var why = text(reason);
      if (!why) return fail("Vui lòng nhập lý do khóa.", { reason: "Vui lòng nhập lý do khóa." });
      var res = await call("card_lock", { p_id: cardId, p_reason: why });
      if (!res.ok) return fail(res.msg);
      return result(true, "Đã khóa thẻ " + cardId + ".", { card: view(res.data) });
    },

    /* Mở khóa: trả về Hoạt động, hoặc Hết hạn nếu thẻ đã quá hạn dùng */
    unlock: async function (cardId) {
      if (!staff()) return fail("Chỉ thủ thư mới mở khóa được thẻ.");
      var res = await call("card_unlock", { p_id: cardId });
      if (!res.ok) return fail(res.msg);
      var card = view(res.data);
      var expired = card.status === C.CARD_STATUS.EXPIRED;
      return result(true, expired ? "Đã mở khóa nhưng thẻ đã hết hạn, hãy cấp lại thẻ." : "Đã mở khóa thẻ " + cardId + ".", { card: card });
    },

    /* Cấp lại thẻ (mất, hỏng, hết hạn): thu phí cấp lại, thẻ mới Hoạt động ngay, thẻ cũ không còn dùng được */
    reissue: async function (cardId, form) {
      if (!staff()) return fail("Chỉ thủ thư mới cấp lại được thẻ.");
      var f = form || {};
      var errors = {};
      var why = text(f.reason);
      if (!why) errors.reason = "Vui lòng chọn hoặc nhập lý do cấp lại.";
      if (!f.feePaid) errors.feePaid = "Cần xác nhận đã thu phí cấp lại.";
      if (errors.reason || errors.feePaid) return fail("Chưa đủ thông tin cấp lại thẻ.", errors);
      var res = await call("card_reissue", { p_id: cardId, p_reason: why });
      if (!res.ok) return fail(res.msg);
      var card = view(res.data);
      return result(true, "Đã cấp thẻ mới " + card.id + " thay cho " + cardId + ". Thẻ cũ không còn dùng được.", { card: card });
    },

    /* Đăng ký thẻ trực tiếp tại quầy: thủ thư nhập thông tin, thu phí, thẻ Hoạt động ngay */
    registerAtCounter: async function (form) {
      if (!staff()) return fail("Chỉ thủ thư mới đăng ký thẻ tại quầy được.");
      var f = form || {};
      var errors = {};
      var name = text(f.name), phone = text(f.phone), email = text(f.email).toLowerCase();
      var code = text(f.studentCode), type = text(f.readerType);
      if (!name) errors.name = "Vui lòng nhập họ và tên.";
      else if (name.length > 100) errors.name = "Họ và tên tối đa 100 ký tự.";
      var digits = phone.replace(/\D/g, "").replace(/^84/, "0");
      if (!phone) errors.phone = "Vui lòng nhập số điện thoại.";
      else if (!/^[0-9+\s().-]+$/.test(phone) || digits.length < 9 || digits.length > 11) errors.phone = "Số điện thoại chưa đúng định dạng.";
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Email chưa đúng định dạng.";
      if (!code) errors.studentCode = "Vui lòng nhập mã sinh viên, giảng viên hoặc cán bộ.";
      if (READER_TYPES.indexOf(type) === -1) errors.readerType = "Vui lòng chọn loại bạn đọc.";
      if (!f.idChecked) errors.idChecked = "Cần xác nhận đã kiểm tra giấy tờ tùy thân.";
      if (!f.feePaid) errors.feePaid = "Cần xác nhận đã thu phí làm thẻ.";
      if (Object.keys(errors).length) return fail("Vui lòng kiểm tra lại thông tin.", errors);

      var res = await call("card_register_counter", {
        p_name: name, p_phone: phone, p_email: email, p_student_code: code, p_reader_type: type
      });
      if (!res.ok) {
        if (/^Mã .+ đã có thẻ/.test(res.msg)) return fail(res.msg, { studentCode: res.msg });
        if (/email/i.test(res.msg)) return fail(res.msg, { email: res.msg });
        return fail(res.msg);
      }
      var card = view(res.data);
      return result(true, "Đã cấp thẻ " + card.id + " cho " + name + ". Thẻ Hoạt động đến " + Store.fmtDate(card.expiresAt) + ".", { card: card });
    }
  };

  window.TheThuVien = TheThuVien;
})();
