/* Hồ sơ, thẻ thư viện và nhật ký của bạn đọc đều lưu trên Supabase. */
(function () {
  "use strict";

  var C = window.CONST;
  var Store = window.Store;
  var Auth = window.Auth;
  var DAY = 24 * 3600 * 1000;
  var READER_TYPES = ["Sinh viên", "Giảng viên"];
  var GENDERS = ["Nam", "Nữ", "Khác"];

  function result(ok, msg, data) {
    return { ok: !!ok, msg: msg || "", data: data == null ? null : data };
  }
  function fail(msg, errors) {
    return result(false, msg, errors ? { errors: errors } : null);
  }
  function text(value) { return String(value == null ? "" : value).trim(); }
  function digits(value) { return String(value || "").replace(/\D/g, "").replace(/^84/, "0"); }
  function isPhone(value) {
    var raw = text(value);
    var normalized = digits(raw);
    return /^[0-9+\s().-]+$/.test(raw) && normalized.length >= 9 && normalized.length <= 11;
  }
  function validPassword(password) {
    return typeof password === "string" && password.length >= 8 && /[A-Za-zÀ-ỹ]/.test(password) && /\d/.test(password);
  }
  function hasErrors(errors) {
    return Object.keys(errors).some(function (key) { return !!errors[key]; });
  }
  /* Ghi nhật ký lên Supabase; lỗi ghi nhật ký không làm hỏng thao tác chính */
  async function logActivity(action, detail) {
    try { await window.Supabase.rpc("log_my_activity", { p_action: action, p_detail: detail || "" }); }
    catch (error) { console.error("Không ghi được nhật ký:", error); }
  }
  /* Thẻ của bạn đọc lưu trên Supabase (bảng library_cards, hàm card_my) */
  async function fetchMyCard() {
    var res = await window.Supabase.rpc("card_my");
    var card = res && res.card ? res.card : null;
    if (card && card.status === C.CARD_STATUS.ACTIVE && card.expiresAt && new Date(card.expiresAt) < new Date()) {
      card.status = C.CARD_STATUS.EXPIRED;
    }
    var current = Auth.current();
    if (current) current.card = card;
    return { card: card, settings: (res && res.settings) || {} };
  }
  function describeCard(card, settings) {
    if (!card) return null;
    var days = (settings && settings.cardPickupDays) || 7;
    var status = C.CARD_STATUS;
    var info = {
      id: card.id,
      status: card.status,
      requestedAt: card.requestedAt || null,
      issuedAt: card.issuedAt || null,
      expiresAt: card.expiresAt || null,
      approvedAt: card.approvedAt || null,
      pickupUntil: null,
      fee: card.fee,
      holder: card.holder || null,
      lockReason: card.lockReason || "",
      reviewNote: card.reviewNote || "",
      autoApproved: !!card.autoApproved,
      paidMethod: card.paidMethod || "",
      feePaidAt: card.feePaidAt || null,
      hasQr: card.status === status.PICKUP || card.status === status.ACTIVE ||
        card.status === status.EXPIRED || card.status === status.LOCKED,
      meaning: ""
    };
    if (card.status === status.REVIEW) {
      info.meaning = "Hệ thống chưa tự duyệt được vì cần kiểm tra thêm" +
        (card.reviewNote ? ": " + card.reviewNote : "") + ". Thủ thư sẽ xem và báo kết quả cho bạn.";
    } else if (card.status === status.PAYMENT || card.status === status.PICKUP) {
      info.meaning = (card.autoApproved ? "Hệ thống đã tự duyệt yêu cầu." : "Thủ thư đã duyệt yêu cầu.") +
        " Hãy thanh toán phí " + Store.fmtMoney(card.fee) + " trong " + days +
        " ngày (chuyển khoản QR ngay bên dưới hoặc nộp tiền mặt tại quầy) để kích hoạt thẻ.";
      if (card.approvedAt) info.pickupUntil = new Date(new Date(card.approvedAt).getTime() + days * DAY).toISOString();
    } else if (card.status === status.ACTIVE) info.meaning = "Thẻ đã được kích hoạt, bạn có thể mượn sách.";
    else if (card.status === status.EXPIRED) info.meaning = "Thẻ đã hết hạn. Vui lòng liên hệ thủ thư để cấp lại.";
    else if (card.status === status.LOCKED) info.meaning = "Thẻ đang bị khóa. Vui lòng liên hệ thủ thư.";
    return info;
  }
  function currentReader() {
    var user = Auth.current();
    return user && user.role === C.ROLE.READER ? user : null;
  }
  function appUser(profile) {
    return {
      id: profile.id,
      name: profile.full_name,
      email: profile.email,
      phone: profile.phone || "",
      role: profile.role,
      status: profile.status,
      createdAt: profile.created_at,
      birthDate: profile.birth_date || "",
      gender: profile.gender || "",
      hometown: profile.hometown || "",
      readerType: profile.reader_type || "",
      studentCode: profile.student_code || "",
      cardPhotoPath: profile.card_photo_path || ""
    };
  }
  function remoteError(error) {
    var message = String(error && error.message || "");
    if (/library_cards_one_live_per_user/i.test(message)) return "Bạn đã có thẻ hoặc đang có yêu cầu thẻ chưa xử lý xong.";
    if (/profiles_phone_unique|duplicate key/i.test(message)) return "Số điện thoại này đã được dùng cho tài khoản khác.";
    return message || "Không thể cập nhật dữ liệu Supabase. Vui lòng thử lại.";
  }

  var HoSo = {
    READER_TYPES: READER_TYPES,
    GENDERS: GENDERS,
    validPassword: validPassword,

    getProfile: async function () {
      var user = currentReader();
      if (!user) return result(false, "Vui lòng đăng nhập bằng tài khoản bạn đọc.");
      try {
        var mine = await fetchMyCard();
        return result(true, "", {
          user: user,
          card: describeCard(mine.card, mine.settings),
          settings: { cardFee: mine.settings.cardFee, cardPickupDays: mine.settings.cardPickupDays }
        });
      } catch (error) {
        return result(false, remoteError(error));
      }
    },

    getCardState: async function () {
      var profile = await HoSo.getProfile();
      if (!profile.ok) return profile;
      var card = profile.data.card;
      var reason = "";
      if (card) {
        if (card.status === C.CARD_STATUS.REVIEW || card.status === C.CARD_STATUS.PICKUP || card.status === C.CARD_STATUS.PAYMENT) {
          reason = "Bạn đang có yêu cầu thẻ chưa hoàn tất, không thể đăng ký thêm.";
        } else if (card.status === C.CARD_STATUS.ACTIVE) {
          reason = "Bạn đã có thẻ thư viện đang hoạt động.";
        } else if (card.status === C.CARD_STATUS.EXPIRED) {
          reason = "Thẻ của bạn đã hết hạn. Vui lòng liên hệ thủ thư để cấp lại thẻ.";
        } else {
          reason = "Thẻ của bạn đang bị khóa. Vui lòng liên hệ thủ thư.";
        }
      }
      return result(true, "", {
        canRegister: !card,
        reason: reason,
        card: card,
        user: profile.data.user,
        settings: profile.data.settings
      });
    },

    requestCard: async function (form) {
      var user = currentReader();
      if (!user) return fail("Vui lòng đăng nhập bằng tài khoản bạn đọc.");
      var fields = form || {};
      var name = text(fields.name);
      var birthDate = text(fields.birthDate);
      var gender = text(fields.gender);
      var hometown = text(fields.hometown);
      var phone = text(fields.phone);
      var studentCode = text(fields.studentCode);
      var readerType = text(fields.readerType);
      var photo = fields.photo ? String(fields.photo) : "";
      var errors = {};

      if (!name) errors.name = "Vui lòng nhập họ và tên.";
      else if (name.length > 100) errors.name = "Họ và tên tối đa 100 ký tự.";
      if (!birthDate) errors.birthDate = "Vui lòng chọn ngày sinh.";
      else {
        var date = new Date(birthDate + "T00:00:00");
        if (isNaN(date.getTime())) errors.birthDate = "Ngày sinh không hợp lệ.";
        else if (date.getTime() > Date.now()) errors.birthDate = "Ngày sinh không được ở tương lai.";
        else if (date.getFullYear() < 1920) errors.birthDate = "Ngày sinh không hợp lệ.";
      }
      if (GENDERS.indexOf(gender) === -1) errors.gender = "Vui lòng chọn giới tính.";
      if (!hometown) errors.hometown = "Vui lòng nhập quê quán.";
      else if (hometown.length > 100) errors.hometown = "Quê quán tối đa 100 ký tự.";
      if (!phone) errors.phone = "Vui lòng nhập số điện thoại.";
      else if (!isPhone(phone)) errors.phone = "Số điện thoại chưa đúng định dạng.";
      if (READER_TYPES.indexOf(readerType) === -1) errors.readerType = "Vui lòng chọn loại bạn đọc.";
      if (!studentCode) errors.studentCode = "Vui lòng nhập mã sinh viên hoặc mã giảng viên.";
      else if (!/^[A-Za-z0-9._-]{3,30}$/.test(studentCode)) {
        errors.studentCode = "Mã gồm 3 đến 30 ký tự chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.";
      }
      if (photo && (photo.indexOf("data:image/jpeg;base64,") !== 0 || photo.length > 300000)) {
        errors.photo = "Ảnh không hợp lệ hoặc quá lớn.";
      }
      if (hasErrors(errors)) return fail("Vui lòng kiểm tra lại thông tin.", errors);
      if (user.status !== C.USER_STATUS.ACTIVE) return fail("Tài khoản chưa ở trạng thái Hoạt động nên chưa đăng ký thẻ được.");

      var existing;
      try { existing = (await fetchMyCard()).card; }
      catch (error) { return fail(remoteError(error)); }
      if (existing) {
        var message = existing.status === C.CARD_STATUS.REVIEW || existing.status === C.CARD_STATUS.PICKUP || existing.status === C.CARD_STATUS.PAYMENT
          ? "Yêu cầu của bạn đang được xử lý, không thể gửi thêm."
          : existing.status === C.CARD_STATUS.ACTIVE
            ? "Bạn đã có thẻ thư viện."
            : "Bạn đã có thẻ thư viện. Vui lòng liên hệ thủ thư nếu cần cấp lại.";
        return fail(message);
      }

      try {
        var profile = await window.Supabase.updateProfile({
          full_name: name,
          phone: phone,
          birth_date: birthDate,
          gender: gender,
          hometown: hometown,
          student_code: studentCode,
          reader_type: readerType
        });
        if (photo) await window.Supabase.uploadCardPhoto(photo);
        Auth.updateCurrent(profile);
      } catch (error) {
        return fail(remoteError(error), error && /phone_unique|duplicate key/i.test(error.message) ? { phone: remoteError(error) } : null);
      }

      try {
        var card = await window.Supabase.rpc("card_request", {
          p_name: name,
          p_phone: phone,
          p_student_code: studentCode,
          p_reader_type: readerType
        });
        var mine = await fetchMyCard();
        var auto = (mine.card || card).status === C.CARD_STATUS.PAYMENT;
        return result(true, auto
          ? "Hệ thống đã kiểm tra và tự duyệt yêu cầu. Hãy thanh toán phí để kích hoạt thẻ."
          : "Đã gửi yêu cầu. Hệ thống cần thủ thư kiểm tra thêm, bạn sẽ nhận thông báo khi có kết quả.",
          { card: describeCard(mine.card || card, mine.settings), autoApproved: auto });
      } catch (error) {
        return fail(remoteError(error));
      }
    },

    /* Bản demo: giả lập ngân hàng báo đã nhận phí thẻ -> thẻ kích hoạt ngay (card_pay_demo) */
    payCardDemo: async function (cardId) {
      if (!currentReader()) return fail("Vui lòng đăng nhập bằng tài khoản bạn đọc.");
      try {
        await window.Supabase.rpc("card_pay_demo", { p_id: cardId });
        await fetchMyCard();
        return result(true, "Thanh toán thành công. Thẻ " + cardId + " đã được kích hoạt, bạn có thể mượn sách.");
      } catch (error) {
        return fail(remoteError(error));
      }
    },

    updateProfile: async function (form) {
      var user = currentReader();
      if (!user) return fail("Vui lòng đăng nhập bằng tài khoản bạn đọc.");
      var fields = form || {};
      var name = text(fields.name);
      var phone = text(fields.phone);
      var errors = {};
      if (!name) errors.name = "Vui lòng nhập họ và tên.";
      else if (name.length > 100) errors.name = "Họ và tên tối đa 100 ký tự.";
      if (phone && !isPhone(phone)) errors.phone = "Số điện thoại chưa đúng định dạng.";
      if (hasErrors(errors)) return fail("Vui lòng kiểm tra lại thông tin.", errors);

      try {
        var profile = await window.Supabase.updateProfile({ full_name: name, phone: phone || null });
        var updated = Auth.updateCurrent(profile);
        await logActivity("Cập nhật hồ sơ", "Sửa họ tên, số điện thoại");
        return result(true, "Đã lưu thông tin cá nhân.", { name: updated.name, phone: updated.phone });
      } catch (error) {
        var message = remoteError(error);
        return fail(message, /phone_unique|duplicate key/i.test(error.message) ? { phone: message } : null);
      }
    },

    changePassword: async function (form) {
      var user = Auth.current();
      if (!user) return fail("Vui lòng đăng nhập.");
      var values = form || {};
      var current = String(values.current == null ? "" : values.current);
      var next = String(values.next == null ? "" : values.next);
      var confirm = String(values.confirm == null ? "" : values.confirm);
      var errors = {};
      if (!current) errors.current = "Vui lòng nhập mật khẩu hiện tại.";
      if (!next) errors.next = "Vui lòng nhập mật khẩu mới.";
      else if (next.length < 8) errors.next = "Mật khẩu mới phải có ít nhất 8 ký tự.";
      else if (!validPassword(next)) errors.next = "Mật khẩu mới phải gồm cả chữ và số.";
      if (!confirm) errors.confirm = "Vui lòng nhập lại mật khẩu mới.";
      else if (next !== confirm) errors.confirm = "Mật khẩu xác nhận không khớp.";
      if (hasErrors(errors)) return fail("Vui lòng kiểm tra lại thông tin.", errors);

      var reauthenticated = await Auth.login(user.email, current, { silent: true });
      if (!reauthenticated.ok) {
        Auth.updateCurrent(user);
        return fail("Vui lòng kiểm tra lại thông tin.", { current: reauthenticated.msg });
      }
      try {
        await window.Supabase.updatePassword(next);
        await logActivity("Đổi mật khẩu", (user.role === C.ROLE.READER ? "Bạn đọc" : "Người dùng") + " tự đổi mật khẩu");
        try { await window.Supabase.rpc("password_changed", {}); } catch (e) { /* chưa chạy migration 008 */ }
        var fresh = Auth.current();
        if (fresh) fresh.mustChangePassword = false;
        return result(true, "Đã đổi mật khẩu.");
      } catch (error) {
        return fail(remoteError(error));
      }
    }
  };

  window.HoSo = HoSo;
})();
