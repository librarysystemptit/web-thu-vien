/* Hồ sơ lưu trong Supabase; trạng thái thẻ vẫn là dữ liệu nghiệp vụ thư viện. */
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
  function addLog(db, userId, action, detail) {
    db.logs = db.logs || [];
    db.logs.push({
      id: Store.nextId(db.logs, "LG", 5),
      at: new Date().toISOString(),
      userId: userId,
      action: action,
      detail: detail || ""
    });
  }
  function addNotice(db, userId, message) {
    db.notifications = db.notifications || [];
    db.notifications.push({
      id: Store.nextId(db.notifications, "TB", 3),
      userId: userId,
      message: message,
      createdAt: new Date().toISOString(),
      read: false
    });
  }
  function cardOf(db, userId) {
    var mine = (db.cards || []).filter(function (card) { return card.userId === userId; });
    return mine.length ? mine[mine.length - 1] : null;
  }
  function sweepPickup(db, userId) {
    var card = cardOf(db, userId);
    var days = (db.settings && db.settings.cardPickupDays) || 7;
    if (card && card.status === C.CARD_STATUS.PICKUP && card.approvedAt &&
        Date.now() > new Date(card.approvedAt).getTime() + days * DAY) {
      db.cards = db.cards.filter(function (item) { return item !== card; });
      addLog(db, userId, "Hủy yêu cầu thẻ", "Quá " + days + " ngày không nhận thẻ " + card.id);
      addNotice(db, userId, "Yêu cầu thẻ " + card.id + " đã bị hủy vì quá " + days + " ngày chưa nhận. Bạn có thể đăng ký lại.");
      Store.save(db);
      return true;
    }
    return false;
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
      hasQr: card.status === status.PICKUP || card.status === status.ACTIVE ||
        card.status === status.EXPIRED || card.status === status.LOCKED,
      meaning: ""
    };
    if (card.status === status.REVIEW) info.meaning = "Đã gửi yêu cầu, thủ thư chưa xử lý.";
    else if (card.status === status.PICKUP) {
      info.meaning = "Thủ thư đã duyệt. Hãy đến quầy nhận thẻ trong " + days +
        " ngày, mang giấy tờ tùy thân và nộp phí " + Store.fmtMoney(card.fee) + ".";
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
      var db = Store.load();
      sweepPickup(db, user.id);
      db = Store.load();
      return result(true, "", {
        user: user,
        card: describeCard(cardOf(db, user.id), db.settings),
        settings: { cardFee: db.settings.cardFee, cardPickupDays: db.settings.cardPickupDays }
      });
    },

    getCardState: async function () {
      var profile = await HoSo.getProfile();
      if (!profile.ok) return profile;
      var card = profile.data.card;
      var reason = "";
      if (card) {
        if (card.status === C.CARD_STATUS.REVIEW || card.status === C.CARD_STATUS.PICKUP) {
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

      var db = Store.load();
      sweepPickup(db, user.id);
      db = Store.load();
      var existing = cardOf(db, user.id);
      if (existing) {
        var message = existing.status === C.CARD_STATUS.REVIEW || existing.status === C.CARD_STATUS.PICKUP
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

      var card = {
        id: Store.nextId(db.cards || [], "TH", 4),
        userId: user.id,
        // Bản chụp thông tin người đăng ký để thủ thư thấy họ tên khi duyệt (tài khoản thật nằm ở Supabase)
        holder: { name: name, email: user.email || "", phone: phone, studentCode: studentCode, readerType: readerType },
        status: C.CARD_STATUS.REVIEW,
        requestedAt: new Date().toISOString(),
        approvedAt: null,
        issuedAt: null,
        expiresAt: null,
        fee: db.settings.cardFee
      };
      db.cards = db.cards || [];
      db.cards.push(card);
      addLog(db, user.id, "Đăng ký thẻ thư viện", "Gửi yêu cầu " + card.id);
      Store.save(db);
      return result(true, "Đã gửi yêu cầu. Thẻ đang ở trạng thái Chờ duyệt.", { card: describeCard(card, db.settings) });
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
        var db = Store.load();
        addLog(db, user.id, "Cập nhật hồ sơ", "Sửa họ tên, số điện thoại");
        Store.save(db);
        return result(true, "Đã lưu thông tin cá nhân.", { name: updated.name, phone: updated.phone });
      } catch (error) {
        var message = remoteError(error);
        return fail(message, /phone_unique|duplicate key/i.test(error.message) ? { phone: message } : null);
      }
    },

    changePassword: async function (form) {
      var user = currentReader();
      if (!user) return fail("Vui lòng đăng nhập bằng tài khoản bạn đọc.");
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

      var reauthenticated = await Auth.login(user.email, current);
      if (!reauthenticated.ok) {
        Auth.updateCurrent(user);
        return fail("Vui lòng kiểm tra lại thông tin.", { current: reauthenticated.msg });
      }
      try {
        await window.Supabase.updatePassword(next);
        var db = Store.load();
        addLog(db, user.id, "Đổi mật khẩu", "Bạn đọc tự đổi mật khẩu");
        Store.save(db);
        return result(true, "Đã đổi mật khẩu.");
      } catch (error) {
        return fail(remoteError(error));
      }
    }
  };

  window.HoSo = HoSo;
})();
