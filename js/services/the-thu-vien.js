/* Nghiệp vụ quản lý thẻ thư viện dành cho thủ thư (docs/quy-tac.md mục 9).
   Luồng: bạn đọc gửi yêu cầu (Chờ duyệt) -> thủ thư duyệt (Chờ nhận thẻ, hiệu lực 7 ngày)
   -> bạn đọc đến quầy, nộp phí, thủ thư xác nhận (Hoạt động).
   Mọi hàm trả { ok, msg, data }. Dữ liệu thẻ nằm trong localStorage (Store), cùng chỗ với js/services/ho-so.js.
   Cần nạp sau js/data.js và js/store.js. */
(function () {
  "use strict";

  var C = window.CONST;
  var Store = window.Store;
  var Auth = window.Auth;
  var DAY = 24 * 3600 * 1000;
  var CARD_VALID_DAYS = 365;          // Thẻ dùng được 1 năm kể từ ngày cấp (khớp dữ liệu mẫu: cấp -120, hết hạn +245)
  var READER_TYPES = ["Sinh viên", "Giảng viên"];

  function result(ok, msg, data) { return { ok: !!ok, msg: msg || "", data: data == null ? null : data }; }
  function fail(msg, errors) { return result(false, msg, errors ? { errors: errors } : null); }
  function text(value) { return String(value == null ? "" : value).trim(); }
  function isoAfter(days) { return new Date(Date.now() + days * DAY).toISOString(); }

  function staff() {
    var user = Auth && Auth.current && Auth.current();
    if (!user || [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) === -1) return null;
    return user;
  }
  function addLog(db, userId, action, detail) {
    db.logs = db.logs || [];
    var actor = staff();
    db.logs.push({
      id: Store.nextId(db.logs, "LG", 5),
      at: new Date().toISOString(),
      userId: userId || (actor && actor.id) || "",
      action: action,
      detail: (actor ? "[" + actor.name + "] " : "") + (detail || "")
    });
  }
  function addNotice(db, userId, message) {
    if (!userId) return;
    db.notifications = db.notifications || [];
    db.notifications.push({
      id: Store.nextId(db.notifications, "TB", 3),
      userId: userId,
      message: message,
      createdAt: new Date().toISOString(),
      read: false
    });
  }

  /* Thông tin người giữ thẻ: ưu tiên bản ghi người dùng mẫu, sau đó là bản chụp lưu cùng thẻ (card.holder). */
  function holderOf(db, card) {
    var user = (db.users || []).filter(function (u) { return u.id === card.userId; })[0];
    var h = card.holder || {};
    return {
      userId: card.userId || null,
      name: (user && user.name) || h.name || "(chưa rõ họ tên)",
      email: (user && user.email) || h.email || "",
      phone: (user && user.phone) || h.phone || "",
      readerType: (user && user.readerType) || h.readerType || "",
      studentCode: (user && user.studentCode) || h.studentCode || ""
    };
  }
  function view(db, card) {
    var h = holderOf(db, card);
    var pickupDays = (db.settings && db.settings.cardPickupDays) || 7;
    var pickupUntil = card.status === C.CARD_STATUS.PICKUP && card.approvedAt
      ? new Date(new Date(card.approvedAt).getTime() + pickupDays * DAY).toISOString() : null;
    var expired = card.status === C.CARD_STATUS.ACTIVE && card.expiresAt && new Date(card.expiresAt) < new Date();
    return {
      id: card.id,
      status: expired ? C.CARD_STATUS.EXPIRED : card.status,
      holder: h,
      requestedAt: card.requestedAt || null,
      approvedAt: card.approvedAt || null,
      pickupUntil: pickupUntil,
      issuedAt: card.issuedAt || null,
      expiresAt: card.expiresAt || null,
      fee: card.fee || 0,
      atCounter: !!card.atCounter,
      reissueOf: card.reissueOf || null,
      lockReason: card.lockReason || "",
      lockedAt: card.lockedAt || null
    };
  }
  function find(db, cardId) {
    return (db.cards || []).filter(function (c) { return c.id === cardId; })[0] || null;
  }

  /* Yêu cầu "Chờ nhận thẻ" quá hạn nhận thì tự hủy (mục 9), giống js/services/ho-so.js */
  function sweep(db) {
    var days = (db.settings && db.settings.cardPickupDays) || 7;
    var removed = [];
    db.cards = (db.cards || []).filter(function (card) {
      if (card.status === C.CARD_STATUS.PICKUP && card.approvedAt &&
          Date.now() > new Date(card.approvedAt).getTime() + days * DAY) {
        removed.push(card);
        return false;
      }
      return true;
    });
    removed.forEach(function (card) {
      addLog(db, card.userId, "Hủy yêu cầu thẻ", "Quá " + days + " ngày không nhận thẻ " + card.id);
      addNotice(db, card.userId, "Yêu cầu thẻ " + card.id + " đã bị hủy vì quá " + days + " ngày chưa nhận. Bạn có thể đăng ký lại.");
    });
    if (removed.length) Store.save(db);
    return removed.length;
  }

  var TheThuVien = {
    READER_TYPES: READER_TYPES,
    CARD_VALID_DAYS: CARD_VALID_DAYS,

    /* Danh sách thẻ (đã bỏ thẻ bị thay bằng thẻ cấp lại) kèm số lượng theo trạng thái */
    list: function () {
      if (!staff()) return fail("Chỉ thủ thư mới xem được danh sách thẻ.");
      var db = Store.load();
      var swept = sweep(db);
      var replaced = {};
      (db.cards || []).forEach(function (c) { if (c.reissueOf) replaced[c.reissueOf] = c.id; });
      var cards = (db.cards || [])
        .filter(function (c) { return !replaced[c.id]; })
        .map(function (c) { return view(db, c); })
        .sort(function (a, b) {
          var order = {};
          order[C.CARD_STATUS.REVIEW] = 0; order[C.CARD_STATUS.PICKUP] = 1; order[C.CARD_STATUS.LOCKED] = 2;
          order[C.CARD_STATUS.EXPIRED] = 3; order[C.CARD_STATUS.ACTIVE] = 4;
          if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
          return String(b.requestedAt || b.issuedAt || "").localeCompare(String(a.requestedAt || a.issuedAt || ""));
        });
      var counts = {};
      Object.keys(C.CARD_STATUS).forEach(function (k) { counts[C.CARD_STATUS[k]] = 0; });
      cards.forEach(function (c) { counts[c.status] = (counts[c.status] || 0) + 1; });
      return result(true, "", {
        cards: cards,
        counts: counts,
        swept: swept,
        settings: { cardFee: db.settings.cardFee, cardReissueFee: db.settings.cardReissueFee, cardPickupDays: db.settings.cardPickupDays }
      });
    },

    /* Duyệt yêu cầu: Chờ duyệt -> Chờ nhận thẻ. Mã thẻ đã được sinh khi bạn đọc gửi yêu cầu. */
    approve: function (cardId) {
      if (!staff()) return fail("Chỉ thủ thư mới duyệt được thẻ.");
      var db = Store.load();
      var card = find(db, cardId);
      if (!card) return fail("Không tìm thấy thẻ " + cardId + ".");
      if (card.status !== C.CARD_STATUS.REVIEW) return fail("Chỉ duyệt được yêu cầu đang ở trạng thái " + C.CARD_STATUS.REVIEW + ".");
      card.status = C.CARD_STATUS.PICKUP;
      card.approvedAt = new Date().toISOString();
      var days = db.settings.cardPickupDays || 7;
      addLog(db, card.userId, "Duyệt yêu cầu thẻ", "Thẻ " + card.id);
      addNotice(db, card.userId, "Yêu cầu thẻ " + card.id + " đã được duyệt. Hãy đến quầy trong " + days + " ngày, mang giấy tờ tùy thân và nộp phí " + Store.fmtMoney(card.fee) + ".");
      Store.save(db);
      return result(true, "Đã duyệt thẻ " + card.id + ". Bạn đọc có " + days + " ngày để đến nhận.", { card: view(db, card) });
    },

    /* Từ chối yêu cầu chưa nhận: bắt buộc nhập lý do, bạn đọc được báo và có thể đăng ký lại */
    reject: function (cardId, reason) {
      if (!staff()) return fail("Chỉ thủ thư mới từ chối được yêu cầu thẻ.");
      var why = text(reason);
      if (!why) return fail("Vui lòng nhập lý do từ chối.", { reason: "Vui lòng nhập lý do từ chối." });
      var db = Store.load();
      var card = find(db, cardId);
      if (!card) return fail("Không tìm thấy thẻ " + cardId + ".");
      if ([C.CARD_STATUS.REVIEW, C.CARD_STATUS.PICKUP].indexOf(card.status) === -1) {
        return fail("Chỉ từ chối được yêu cầu chưa nhận thẻ.");
      }
      db.cards = db.cards.filter(function (c) { return c !== card; });
      addLog(db, card.userId, "Từ chối yêu cầu thẻ", "Thẻ " + card.id + ". Lý do: " + why);
      addNotice(db, card.userId, "Yêu cầu thẻ " + card.id + " bị từ chối. Lý do: " + why + ". Bạn có thể đăng ký lại.");
      Store.save(db);
      return result(true, "Đã từ chối yêu cầu " + card.id + " và báo cho bạn đọc.");
    },

    /* Xác nhận nhận thẻ: phải tick đã kiểm tra giấy tờ và đã thu phí. Chờ nhận thẻ -> Hoạt động */
    confirmPickup: function (cardId, form) {
      if (!staff()) return fail("Chỉ thủ thư mới xác nhận được việc nhận thẻ.");
      var f = form || {};
      var errors = {};
      if (!f.idChecked) errors.idChecked = "Cần xác nhận đã kiểm tra giấy tờ tùy thân.";
      if (!f.feePaid) errors.feePaid = "Cần xác nhận đã thu phí làm thẻ.";
      if (errors.idChecked || errors.feePaid) return fail("Chưa đủ điều kiện kích hoạt thẻ.", errors);
      var db = Store.load();
      var card = find(db, cardId);
      if (!card) return fail("Không tìm thấy thẻ " + cardId + ".");
      if (card.status !== C.CARD_STATUS.PICKUP) return fail("Chỉ kích hoạt được thẻ đang ở trạng thái " + C.CARD_STATUS.PICKUP + ".");
      var now = new Date().toISOString();
      card.status = C.CARD_STATUS.ACTIVE;
      card.issuedAt = now;
      card.expiresAt = isoAfter(CARD_VALID_DAYS);
      card.feePaidAt = now;
      addLog(db, card.userId, "Kích hoạt thẻ", "Thẻ " + card.id + ", đã thu " + Store.fmtMoney(card.fee));
      addNotice(db, card.userId, "Thẻ " + card.id + " đã được kích hoạt, hạn dùng đến " + Store.fmtDate(card.expiresAt) + ". Bạn có thể mượn sách.");
      Store.save(db);
      return result(true, "Đã kích hoạt thẻ " + card.id + ". Hạn dùng đến " + Store.fmtDate(card.expiresAt) + ".", { card: view(db, card) });
    },

    /* Khóa quyền mượn (thẻ Hoạt động -> Đã khóa), bắt buộc nhập lý do */
    lock: function (cardId, reason) {
      if (!staff()) return fail("Chỉ thủ thư mới khóa được thẻ.");
      var why = text(reason);
      if (!why) return fail("Vui lòng nhập lý do khóa.", { reason: "Vui lòng nhập lý do khóa." });
      var db = Store.load();
      var card = find(db, cardId);
      if (!card) return fail("Không tìm thấy thẻ " + cardId + ".");
      if (card.status !== C.CARD_STATUS.ACTIVE) return fail("Chỉ khóa được thẻ đang " + C.CARD_STATUS.ACTIVE + ".");
      card.status = C.CARD_STATUS.LOCKED;
      card.lockReason = why;
      card.lockedAt = new Date().toISOString();
      addLog(db, card.userId, "Khóa thẻ", "Thẻ " + card.id + ". Lý do: " + why);
      addNotice(db, card.userId, "Thẻ " + card.id + " đã bị khóa quyền mượn. Lý do: " + why + ". Vui lòng liên hệ thủ thư.");
      Store.save(db);
      return result(true, "Đã khóa thẻ " + card.id + ".", { card: view(db, card) });
    },

    /* Mở khóa: trả về Hoạt động, hoặc Hết hạn nếu thẻ đã quá hạn dùng */
    unlock: function (cardId) {
      if (!staff()) return fail("Chỉ thủ thư mới mở khóa được thẻ.");
      var db = Store.load();
      var card = find(db, cardId);
      if (!card) return fail("Không tìm thấy thẻ " + cardId + ".");
      if (card.status !== C.CARD_STATUS.LOCKED) return fail("Thẻ này không bị khóa.");
      var expired = card.expiresAt && new Date(card.expiresAt) < new Date();
      card.status = expired ? C.CARD_STATUS.EXPIRED : C.CARD_STATUS.ACTIVE;
      card.lockReason = "";
      card.lockedAt = null;
      addLog(db, card.userId, "Mở khóa thẻ", "Thẻ " + card.id);
      addNotice(db, card.userId, "Thẻ " + card.id + " đã được mở khóa" + (expired ? ", nhưng đã hết hạn dùng nên cần cấp lại." : ". Bạn có thể mượn sách trở lại."));
      Store.save(db);
      return result(true, expired ? "Đã mở khóa nhưng thẻ đã hết hạn, hãy cấp lại thẻ." : "Đã mở khóa thẻ " + card.id + ".", { card: view(db, card) });
    },

    /* Cấp lại thẻ (mất, hỏng, hết hạn): thu phí cấp lại, thẻ mới Hoạt động ngay, thẻ cũ không còn dùng được */
    reissue: function (cardId, form) {
      if (!staff()) return fail("Chỉ thủ thư mới cấp lại được thẻ.");
      var f = form || {};
      var errors = {};
      var why = text(f.reason);
      if (!why) errors.reason = "Vui lòng chọn hoặc nhập lý do cấp lại.";
      if (!f.feePaid) errors.feePaid = "Cần xác nhận đã thu phí cấp lại.";
      if (errors.reason || errors.feePaid) return fail("Chưa đủ thông tin cấp lại thẻ.", errors);
      var db = Store.load();
      var old = find(db, cardId);
      if (!old) return fail("Không tìm thấy thẻ " + cardId + ".");
      if ([C.CARD_STATUS.ACTIVE, C.CARD_STATUS.LOCKED, C.CARD_STATUS.EXPIRED].indexOf(old.status) === -1) {
        return fail("Chỉ cấp lại cho thẻ đã được kích hoạt trước đó.");
      }
      var now = new Date().toISOString();
      var fee = db.settings.cardReissueFee || db.settings.cardFee;
      var fresh = {
        id: Store.nextId(db.cards, "TH", 4),
        userId: old.userId,
        holder: old.holder || null,
        status: C.CARD_STATUS.ACTIVE,
        requestedAt: now,
        approvedAt: now,
        issuedAt: now,
        expiresAt: isoAfter(CARD_VALID_DAYS),
        fee: fee,
        feePaidAt: now,
        atCounter: true,
        reissueOf: old.id
      };
      old.status = C.CARD_STATUS.EXPIRED;
      old.replacedBy = fresh.id;
      db.cards.push(fresh);
      addLog(db, old.userId, "Cấp lại thẻ", old.id + " -> " + fresh.id + ". Lý do: " + why + ". Đã thu " + Store.fmtMoney(fee));
      addNotice(db, old.userId, "Thẻ " + old.id + " đã được cấp lại thành " + fresh.id + " (hạn dùng đến " + Store.fmtDate(fresh.expiresAt) + ").");
      Store.save(db);
      return result(true, "Đã cấp thẻ mới " + fresh.id + " thay cho " + old.id + ". Thẻ cũ không còn dùng được.", { card: view(db, fresh) });
    },

    /* Đăng ký thẻ trực tiếp tại quầy: thủ thư nhập thông tin, thu phí, thẻ Hoạt động ngay */
    registerAtCounter: function (form) {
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
      if (!code) errors.studentCode = "Vui lòng nhập mã sinh viên hoặc giảng viên.";
      if (READER_TYPES.indexOf(type) === -1) errors.readerType = "Vui lòng chọn loại bạn đọc.";
      if (!f.idChecked) errors.idChecked = "Cần xác nhận đã kiểm tra giấy tờ tùy thân.";
      if (!f.feePaid) errors.feePaid = "Cần xác nhận đã thu phí làm thẻ.";
      if (Object.keys(errors).length) return fail("Vui lòng kiểm tra lại thông tin.", errors);

      var db = Store.load();
      // Một người chỉ có một thẻ còn hiệu lực hoặc đang xử lý
      var live = [C.CARD_STATUS.REVIEW, C.CARD_STATUS.PICKUP, C.CARD_STATUS.ACTIVE, C.CARD_STATUS.LOCKED];
      var dup = (db.cards || []).filter(function (c) {
        var h = holderOf(db, c);
        return live.indexOf(c.status) !== -1 && !c.replacedBy && h.studentCode && h.studentCode.toLowerCase() === code.toLowerCase();
      })[0];
      if (dup) return fail("Mã " + code + " đã có thẻ " + dup.id + " (" + dup.status + "). Hãy xử lý thẻ đó thay vì tạo mới.", { studentCode: "Mã này đã có thẻ " + dup.id + "." });
      // Nếu trùng email với một tài khoản đã có thì gắn thẻ vào tài khoản đó
      var account = email ? (db.users || []).filter(function (u) { return String(u.email).toLowerCase() === email; })[0] : null;

      var now = new Date().toISOString();
      var card = {
        id: Store.nextId(db.cards || [], "TH", 4),
        userId: account ? account.id : null,
        holder: { name: name, phone: phone, email: email, studentCode: code, readerType: type },
        status: C.CARD_STATUS.ACTIVE,
        requestedAt: now,
        approvedAt: now,
        issuedAt: now,
        expiresAt: isoAfter(CARD_VALID_DAYS),
        fee: db.settings.cardFee,
        feePaidAt: now,
        atCounter: true
      };
      db.cards = db.cards || [];
      db.cards.push(card);
      addLog(db, card.userId, "Đăng ký thẻ tại quầy", "Thẻ " + card.id + " cho " + name + " (" + code + "). Đã thu " + Store.fmtMoney(card.fee));
      Store.save(db);
      return result(true, "Đã cấp thẻ " + card.id + " cho " + name + ". Thẻ Hoạt động đến " + Store.fmtDate(card.expiresAt) + ".", { card: view(db, card) });
    }
  };

  window.TheThuVien = TheThuVien;
})();
