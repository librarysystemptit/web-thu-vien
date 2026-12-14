/* Nghiệp vụ tra cứu sách; xác thực tài khoản nằm trong js/services/tai-khoan.js. */
(function () {
  "use strict";
  var Store = window.Store;
  var CONST = window.CONST;

  function result(ok, msg, data) {
    return { ok: !!ok, msg: msg, data: data == null ? null : data };
  }
  function normalizeText(value) {
    return String(value == null ? "" : value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .trim();
  }

  function searchBooks(query, filters, page) {
    var db = Store.load();
    var q = normalizeText(query);
    var options = filters || {};
    var category = options.category || options.genre || "";
    var docTypeFilter = options.docType || "";
    var onlyAvailable = !!(options.available || options.availableOnly || options.stock);
    var pageSize = Number(options.pageSize) > 0 ? Math.floor(Number(options.pageSize)) : 12;
    var currentPage = Number(page) > 0 ? Math.floor(Number(page)) : 1;
    var matched = db.titles.filter(function (title) {
      if (category && title.category !== category) return false;
      var copies = db.copies.filter(function (copy) { return copy.titleId === title.id; });
      if (docTypeFilter === "print" && copies.length === 0) return false;
      if (docTypeFilter === "digital" && !title.digitalUrl) return false;
      var haystack = normalizeText([
        title.title, (title.authors || []).join(" "), title.publisher, title.isbn, title.category
      ].join(" "));
      if (q && !q.split(/\s+/).filter(Boolean).every(function (word) {
        return haystack.indexOf(word) !== -1;
      })) return false;
      if (onlyAvailable) {
        if (copies.length) return copies.some(function (copy) { return copy.status === CONST.COPY_STATUS.AVAILABLE; });
        if (!title.digitalUrl) return false;
      }
      return true;
    });

    var total = matched.length;
    var totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;
    var start = (currentPage - 1) * pageSize;
    var items = matched.slice(start, start + pageSize).map(function (title) {
      var copies = db.copies.filter(function (copy) { return copy.titleId === title.id; });
      var availableCount = copies.filter(function (copy) {
        return copy.status === CONST.COPY_STATUS.AVAILABLE;
      }).length;
      var hasDigital = !!title.digitalUrl;
      var docType = copies.length
        ? (hasDigital ? "Sách in và tài liệu số" : "Sách in")
        : (hasDigital ? "Tài liệu số" : "Sách in");
      var status = availableCount > 0
        ? "Còn sách"
        : (copies.length === 0 && hasDigital ? "Tài liệu số" : "Hết bản");
      return {
        id: title.id, title: title.title, authors: title.authors || [], publisher: title.publisher,
        isbn: title.isbn, category: title.category, year: title.year, summary: title.summary,
        cover: title.cover, digitalUrl: title.digitalUrl || null, availableCount: availableCount,
        docType: docType, status: status
      };
    });
    return result(true, "Tìm sách thành công.", {
      items: items, page: currentPage, pageSize: pageSize, total: total, totalPages: totalPages
    });
  }

  function getTitleDetail(titleId) {
    var db = Store.load();
    var title = db.titles.find(function (item) { return item.id === titleId; });
    if (!title) return result(false, "Không tìm thấy đầu sách.", null);
    var copies = db.copies.filter(function (copy) { return copy.titleId === title.id; })
      .map(function (copy) { return { barcode: copy.barcode, status: copy.status, shelf: copy.shelf }; });
    var availableCount = copies.filter(function (copy) {
      return copy.status === CONST.COPY_STATUS.AVAILABLE;
    }).length;
    var hasDigital = !!title.digitalUrl;
    var docType = copies.length
      ? (hasDigital ? "Sách in và tài liệu số" : "Sách in")
      : (hasDigital ? "Tài liệu số" : "Sách in");
    var status = availableCount > 0
      ? "Còn sách"
      : (copies.length === 0 && hasDigital ? "Tài liệu số" : "Hết bản");
    return result(true, "Lấy chi tiết sách thành công.", {
      id: title.id, title: title.title, authors: title.authors || [], publisher: title.publisher,
      year: title.year, isbn: title.isbn, category: title.category, summary: title.summary,
      cover: title.cover, copies: copies, status: status, availableCount: availableCount,
      docType: docType, price: Number(title.price) || 0, digitalUrl: title.digitalUrl || null
    });
  }

  /* ---------- Tự duyệt mượn và gia hạn (docs/quy-tac.md mục 4 và 6) ----------
     Hệ thống tự kiểm tra mọi điều kiện. Đạt thì tự duyệt; có điều kiện chưa đạt thì báo cho bạn đọc
     và chuyển yêu cầu cho thủ thư xem xét (trang duyet-muon.html). */
  var HOUR = 60 * 60 * 1000;
  var DAY = 24 * HOUR;

  function isStaff(user) {
    return !!user && (user.role === CONST.ROLE.LIBRARIAN || user.role === CONST.ROLE.ADMIN);
  }
  function endOfDay(date) {
    var d = new Date(date.getTime());
    d.setHours(23, 59, 0, 0);
    return d;
  }

  /* Hủy yêu cầu quá hạn giữ sách 48 giờ, trả bản sách về Có sẵn */
  function sweepHolds(db) {
    var now = Date.now();
    var changed = false;
    (db.loans || []).forEach(function (loan) {
      if ((loan.status === CONST.LOAN_STATUS.PENDING || loan.status === CONST.LOAN_STATUS.APPROVED) &&
          loan.holdUntil && new Date(loan.holdUntil).getTime() < now) {
        loan.status = CONST.LOAN_STATUS.CANCELLED;
        loan.cancelReason = "Quá " + db.settings.holdHours + " giờ không nhận sách";
        var copy = (db.copies || []).find(function (c) { return c.barcode === loan.barcode; });
        if (copy && copy.status === CONST.COPY_STATUS.HELD) copy.status = CONST.COPY_STATUS.AVAILABLE;
        changed = true;
      }
    });
    if (changed) Store.save(db);
    return db;
  }

  /* Khoản phạt lấy từ Supabase (js/services/vi-pham.js); chưa tải được thì coi như không có */
  async function fineState() {
    if (!window.ViPham) return { unpaid: 0 };
    var res = await window.ViPham.my();
    return res.ok && res.data ? { unpaid: Number(res.data.unpaidTotal) || 0 } : { unpaid: 0 };
  }

  function cardReason(card) {
    if (card && card.status === CONST.CARD_STATUS.LOCKED) {
      return "Thẻ đang bị khóa quyền mượn" + (card.lockReason ? " (" + card.lockReason + ")" : "");
    }
    return "";
  }

  /* Điều kiện chặn hẳn (không tạo yêu cầu) khi thẻ chưa dùng được */
  function cardBlock(card) {
    if (!card) return "Bạn chưa có thẻ thư viện. Hãy đăng ký thẻ trước khi mượn sách.";
    var s = CONST.CARD_STATUS;
    if (card.status === s.REVIEW) return "Thẻ thư viện đang chờ duyệt.";
    if (card.status === s.PAYMENT || card.status === s.PICKUP) return "Thẻ thư viện đang chờ thanh toán phí. Hãy thanh toán để kích hoạt thẻ.";
    if (card.status === s.EXPIRED || (card.expiresAt && new Date(card.expiresAt) < new Date())) return "Thẻ thư viện đã hết hạn.";
    if (card.status !== s.ACTIVE && card.status !== s.LOCKED) return "Thẻ thư viện chưa hoạt động.";
    return "";
  }

  async function requestBorrow(titleId) {
    var user = window.Auth && window.Auth.current();
    if (!user) {
      return result(false, "Vui lòng đăng nhập để yêu cầu mượn sách.", { needLogin: true });
    }
    if (user.role !== CONST.ROLE.READER) {
      return result(false, "Chỉ bạn đọc mới có thể gửi yêu cầu mượn.", null);
    }

    var db = sweepHolds(Store.load());
    var title = db.titles.find(function (item) { return item.id === titleId; });
    var availableCopy = db.copies.find(function (copy) {
      return copy.titleId === titleId && copy.status === CONST.COPY_STATUS.AVAILABLE;
    });
    if (!title || !availableCopy) {
      return result(false, "Hiện không còn bản sách có thể mượn.", null);
    }

    // Thẻ thật lấy từ Supabase (Auth gắn vào user.card)
    var card = user.card !== undefined ? user.card : null;
    var blocked = cardBlock(card);
    if (blocked) return result(false, blocked, null);

    var loanStatus = CONST.LOAN_STATUS;
    var mine = db.loans.filter(function (loan) { return loan.userId === user.id; });
    var sameTitle = mine.some(function (loan) {
      if ([loanStatus.PENDING, loanStatus.APPROVED, loanStatus.BORROWING].indexOf(loan.status) === -1) return false;
      var c = db.copies.find(function (x) { return x.barcode === loan.barcode; });
      return c && c.titleId === titleId;
    });
    if (sameTitle) return result(false, "Bạn đang mượn hoặc đã có yêu cầu với đầu sách này.", null);

    // Các điều kiện tự kiểm tra; chưa đạt thì chuyển thủ thư
    var reasons = [];
    var lock = cardReason(card);
    if (lock) reasons.push(lock);
    var fines = await fineState();
    if (fines.unpaid > 0) reasons.push("Còn " + Store.fmtMoney(fines.unpaid) + " tiền phạt chưa nộp");
    if (mine.some(function (loan) { return Store.isOverdue(loan); })) reasons.push("Đang có sách quá hạn chưa trả");
    var activeCount = mine.filter(function (loan) {
      return [loanStatus.PENDING, loanStatus.APPROVED, loanStatus.BORROWING].indexOf(loan.status) !== -1;
    }).length;
    var maxBooks = Number(db.settings.maxBooks);
    if (activeCount >= maxBooks) reasons.push("Đã mượn hoặc yêu cầu đủ " + maxBooks + " cuốn");

    var now = new Date();
    var holdUntil = new Date(now.getTime() + Number(db.settings.holdHours) * HOUR).toISOString();
    var auto = reasons.length === 0;
    availableCopy.status = CONST.COPY_STATUS.HELD;
    var loan = {
      id: Store.nextId(db.loans, "L", 3),
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      cardId: card ? card.id : "",
      barcode: availableCopy.barcode,
      status: auto ? loanStatus.APPROVED : loanStatus.PENDING,
      source: "online",
      requestedAt: now.toISOString(),
      approvedAt: auto ? now.toISOString() : null,
      autoApproved: auto,
      reviewReasons: reasons,
      holdUntil: holdUntil,
      renewals: 0
    };
    db.loans.push(loan);
    Store.save(db);

    var hold = new Date(holdUntil);
    var holdText = Store.fmtDate(holdUntil) + " " + String(hold.getHours()).padStart(2, "0") + ":" +
      String(hold.getMinutes()).padStart(2, "0");
    if (auto) {
      return result(true, "Hệ thống đã kiểm tra và tự duyệt yêu cầu. Hãy đến quầy nhận sách trước " + holdText +
        " (mang thẻ hoặc mã QR).", { loanId: loan.id, barcode: loan.barcode, holdUntil: holdUntil, autoApproved: true });
    }
    return result(true, "Chưa tự duyệt được vì: " + reasons.join("; ") +
      ". Yêu cầu đã được chuyển cho thủ thư xem xét, bản sách được giữ đến " + holdText + ".",
      { loanId: loan.id, barcode: loan.barcode, holdUntil: holdUntil, autoApproved: false, flagged: true, reasons: reasons });
  }

  function getMyLoans() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== CONST.ROLE.READER) {
      return result(false, "Vui lòng đăng nhập bằng tài khoản bạn đọc.", { needLogin: true });
    }

    var db = sweepHolds(Store.load());
    var now = new Date();
    var hourMs = 60 * 60 * 1000;
    var dayMs = 24 * hourMs;
    function loanDetails(loan) {
      var copy = db.copies.find(function (item) { return item.barcode === loan.barcode; });
      var title = copy && db.titles.find(function (item) { return item.id === copy.titleId; });
      return {
        titleId: copy ? copy.titleId : "",
        title: title ? title.title : "",
        authors: title && Array.isArray(title.authors) ? title.authors.slice() : [],
        barcode: loan.barcode || "",
        shelf: copy ? copy.shelf || "" : "",
        loanId: loan.id,
        status: loan.status
      };
    }
    function dueDayEnd(value) {
      if (!value) return null;
      var date = new Date(value);
      if (isNaN(date.getTime())) return null;
      date.setHours(23, 59, 0, 0);
      return date;
    }
    function overdueDays(dueDate, returnedAt) {
      var deadline = dueDayEnd(dueDate);
      var returned = returnedAt ? new Date(returnedAt) : null;
      if (!deadline || !returned || isNaN(returned.getTime()) || returned <= deadline) return 0;
      return Math.ceil((returned.getTime() - deadline.getTime()) / dayMs);
    }

    var loans = (db.loans || []).filter(function (loan) { return loan.userId === user.id; });
    var borrowing = loans.filter(function (loan) {
      return loan.status === CONST.LOAN_STATUS.BORROWING;
    }).map(function (loan) {
      var details = loanDetails(loan);
      var deadline = dueDayEnd(loan.dueDate);
      var overdue = Store.isOverdue(loan);
      var renewals = Number(loan.renewals) || 0;
      var hasPendingRenewal = (db.renewals || []).some(function (renewal) {
        return renewal.loanId === loan.id && renewal.status === CONST.LOAN_STATUS.PENDING;
      });
      details.borrowDate = loan.borrowDate || "";
      details.dueDate = loan.dueDate || "";
      details.renewals = renewals;
      details.overdue = overdue;
      if (overdue) {
        details.overdueDays = deadline
          ? Math.max(1, Math.ceil((now.getTime() - deadline.getTime()) / dayMs))
          : 0;
      } else {
        details.daysLeft = deadline
          ? Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / dayMs))
          : 0;
      }
      details.canRenewCount = renewals < Number(db.settings.maxRenewals);
      details.hasPendingRenewal = hasPendingRenewal;
      var lastRenewal = (db.renewals || []).filter(function (r) { return r.loanId === loan.id; }).pop();
      details.renewalNote = !lastRenewal ? "" :
        lastRenewal.status === CONST.LOAN_STATUS.PENDING ? "Đơn gia hạn đang chờ thủ thư duyệt (" + (lastRenewal.reviewReasons || []).join("; ") + ")" :
        lastRenewal.status === CONST.LOAN_STATUS.REJECTED ? "Thủ thư từ chối gia hạn: " + (lastRenewal.rejectReason || "") :
        (lastRenewal.autoApproved ? "Đã được hệ thống tự gia hạn" : "Thủ thư đã duyệt gia hạn") +
          (lastRenewal.newDueDate ? " đến " + Store.fmtDate(lastRenewal.newDueDate) : "");
      return details;
    });
    var weekAgo = now.getTime() - 7 * dayMs;
    var pending = loans.filter(function (loan) {
      return loan.status === CONST.LOAN_STATUS.PENDING || loan.status === CONST.LOAN_STATUS.APPROVED ||
        (loan.status === CONST.LOAN_STATUS.REJECTED && new Date(loan.requestedAt || 0).getTime() > weekAgo);
    }).map(function (loan) {
      var details = loanDetails(loan);
      var holdUntil = loan.holdUntil ? new Date(loan.holdUntil) : null;
      var expired = !!holdUntil && !isNaN(holdUntil.getTime()) && holdUntil.getTime() < now.getTime();
      var hoursLeft = null;
      if (holdUntil && !isNaN(holdUntil.getTime())) {
        var hourDifference = (holdUntil.getTime() - now.getTime()) / hourMs;
        hoursLeft = hourDifference < 0
          ? -Math.ceil(Math.abs(hourDifference))
          : Math.ceil(hourDifference);
      }
      details.requestedAt = loan.requestedAt || "";
      details.holdUntil = loan.holdUntil || "";
      details.autoApproved = !!loan.autoApproved;
      details.reasons = loan.reviewReasons || [];
      details.rejectReason = loan.rejectReason || "";
      details.hoursLeft = hoursLeft;
      details.expired = expired;
      return details;
    });
    var history = loans.filter(function (loan) {
      return loan.status === CONST.LOAN_STATUS.RETURNED;
    }).sort(function (a, b) {
      return new Date(b.returnedAt || 0).getTime() - new Date(a.returnedAt || 0).getTime();
    }).map(function (loan) {
      var details = loanDetails(loan);
      details.borrowDate = loan.borrowDate || "";
      details.dueDate = loan.dueDate || "";
      details.returnedAt = loan.returnedAt || "";
      details.lateDays = overdueDays(loan.dueDate, loan.returnedAt);
      return details;
    });

    return result(true, "Đã tải danh sách sách của bạn.", {
      borrowing: borrowing, pending: pending, history: history
    });
  }

  function getMyViolations() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== CONST.ROLE.READER) {
      return result(false, "Vui lòng đăng nhập bằng tài khoản bạn đọc.", { needLogin: true });
    }

    var db = Store.load();
    var now = new Date();
    var dayMs = 24 * 60 * 60 * 1000;
    var strikeValidMonths = Number(db.settings.strikeValidMonths);
    var maxStrikes = Number(db.settings.maxStrikes);

    function addMonths(date, months) {
      var adjusted = new Date(date.getTime());
      var day = adjusted.getDate();
      adjusted.setDate(1);
      adjusted.setMonth(adjusted.getMonth() + months);
      var lastDay = new Date(adjusted.getFullYear(), adjusted.getMonth() + 1, 0).getDate();
      adjusted.setDate(Math.min(day, lastDay));
      return adjusted;
    }

    var items = (db.violations || []).filter(function (violation) {
      return violation.userId === user.id;
    }).map(function (violation) {
      var createdAt = violation.createdAt ? new Date(violation.createdAt) : null;
      var validCreatedAt = createdAt && !isNaN(createdAt.getTime());
      var expiresAt = validCreatedAt
        ? addMonths(createdAt, strikeValidMonths).toISOString()
        : null;
      var counted = Number(violation.strike) === 1 && validCreatedAt &&
        createdAt.getTime() <= now.getTime() &&
        addMonths(createdAt, strikeValidMonths).getTime() >= now.getTime();
      var payDueDate = violation.payDueDate || null;
      var payDue = payDueDate ? new Date(payDueDate) : null;
      var validPayDue = payDue && !isNaN(payDue.getTime());
      var fineAmount = Number(violation.fineAmount) || 0;
      var fineStatus = violation.fineStatus || "";

      return {
        id: violation.id,
        type: violation.type || "",
        createdAt: violation.createdAt || "",
        strike: violation.strike,
        counted: !!counted,
        expiresAt: expiresAt,
        fineAmount: fineAmount,
        fineStatus: fineStatus,
        payDueDate: payDueDate,
        payOverdue: fineStatus === CONST.FINE_STATUS.UNPAID &&
          !!validPayDue && payDue.getTime() < now.getTime(),
        daysToPay: validPayDue
          ? Math.max(0, Math.ceil((payDue.getTime() - now.getTime()) / dayMs))
          : null
      };
    }).sort(function (a, b) {
      var aTime = new Date(a.createdAt).getTime();
      var bTime = new Date(b.createdAt).getTime();
      return (isNaN(bTime) ? 0 : bTime) - (isNaN(aTime) ? 0 : aTime);
    });

    var current = items.filter(function (item) { return item.counted; }).length;
    var storedUser = (db.users || []).find(function (item) { return item.id === user.id; });
    var borrowLocked = user.borrowLocked === true ||
      (user.borrowLocked !== false && storedUser && storedUser.borrowLocked === true);
    var unpaidTotal = items.reduce(function (total, item) {
      return item.fineStatus === CONST.FINE_STATUS.UNPAID
        ? total + item.fineAmount
        : total;
    }, 0);

    return result(true, "Đã tải danh sách vi phạm của bạn.", {
      strikes: {
        current: current,
        max: maxStrikes,
        locked: current >= maxStrikes || !!borrowLocked
      },
      items: items,
      unpaidTotal: unpaidTotal
    });
  }

  function cancelBorrowRequest(loanId) {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== CONST.ROLE.READER) {
      return result(false, "Vui lòng đăng nhập bằng tài khoản bạn đọc.", { needLogin: true });
    }

    var db = Store.load();
    var loan = (db.loans || []).find(function (item) {
      return item.id === loanId && item.userId === user.id;
    });
    if (!loan || (loan.status !== CONST.LOAN_STATUS.PENDING &&
        loan.status !== CONST.LOAN_STATUS.APPROVED)) {
      return result(false, "Không tìm thấy yêu cầu đang chờ của bạn hoặc yêu cầu không thể hủy.", null);
    }

    loan.status = CONST.LOAN_STATUS.CANCELLED;
    var copy = (db.copies || []).find(function (item) { return item.barcode === loan.barcode; });
    if (copy && copy.status === CONST.COPY_STATUS.HELD) {
      copy.status = CONST.COPY_STATUS.AVAILABLE;
    }
    Store.save(db);
    return result(true, "Đã hủy yêu cầu mượn sách.", { loanId: loan.id });
  }

  async function requestRenewal(loanId) {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== CONST.ROLE.READER) {
      return result(false, "Vui lòng đăng nhập bằng tài khoản bạn đọc.", { needLogin: true });
    }

    var db = Store.load();
    var loan = (db.loans || []).find(function (item) {
      return item.id === loanId && item.userId === user.id &&
        item.status === CONST.LOAN_STATUS.BORROWING;
    });
    if (!loan) {
      return result(false, "Không tìm thấy phiếu mượn đang mượn của bạn.", null);
    }
    db.renewals = db.renewals || [];
    var hasPendingRenewal = db.renewals.some(function (renewal) {
      return renewal.loanId === loan.id && renewal.status === CONST.LOAN_STATUS.PENDING;
    });
    if (hasPendingRenewal) {
      return result(false, "Phiếu mượn đã có đơn gia hạn đang chờ thủ thư duyệt.", null);
    }

    var reasons = [];
    var lock = cardReason(user.card);
    if (lock) reasons.push(lock);
    if (Store.isOverdue(loan)) reasons.push("Sách đã quá hạn trả");
    if ((Number(loan.renewals) || 0) >= Number(db.settings.maxRenewals)) {
      reasons.push("Đã gia hạn đủ " + db.settings.maxRenewals + " lần");
    }
    var copy = (db.copies || []).find(function (item) { return item.barcode === loan.barcode; });
    var hasReservation = (db.reservations || []).some(function (reservation) {
      return copy && reservation.titleId === copy.titleId && reservation.status === "Đang chờ" &&
        reservation.userId !== user.id;
    });
    if (hasReservation) reasons.push("Đầu sách đang có người đặt trước");
    var fines = await fineState();
    if (fines.unpaid > 0) reasons.push("Còn " + Store.fmtMoney(fines.unpaid) + " tiền phạt chưa nộp");

    var now = new Date().toISOString();
    var renewal = {
      id: Store.nextId(db.renewals, "GH", 3),
      loanId: loan.id,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      requestedAt: now,
      days: db.settings.renewDays,
      oldDueDate: loan.dueDate,
      reviewReasons: reasons,
      autoApproved: reasons.length === 0,
      status: reasons.length === 0 ? CONST.LOAN_STATUS.APPROVED : CONST.LOAN_STATUS.PENDING
    };
    if (renewal.autoApproved) {
      applyRenewal(db, loan, renewal);
      renewal.decidedAt = now;
    }
    db.renewals.push(renewal);
    Store.save(db);
    if (renewal.autoApproved) {
      return result(true, "Hệ thống đã tự duyệt gia hạn. Hạn trả mới: " + Store.fmtDate(loan.dueDate) + ".",
        { renewalId: renewal.id, autoApproved: true, dueDate: loan.dueDate });
    }
    return result(true, "Chưa tự gia hạn được vì: " + reasons.join("; ") +
      ". Đơn gia hạn đã được chuyển cho thủ thư xem xét.", { renewalId: renewal.id, flagged: true, reasons: reasons });
  }

  function applyRenewal(db, loan, renewal) {
    var due = new Date(loan.dueDate);
    loan.dueDate = endOfDay(new Date(due.getTime() + Number(renewal.days || db.settings.renewDays) * DAY)).toISOString();
    loan.renewals = (Number(loan.renewals) || 0) + 1;
    renewal.newDueDate = loan.dueDate;
  }

  /* ---------- Bàn thủ thư: yêu cầu bị đánh dấu, giao sách ---------- */
  function deskUser() {
    var user = window.Auth && window.Auth.current();
    return isStaff(user) ? user : null;
  }
  function readerName(db, userId, fallback) {
    var u = (db.users || []).find(function (x) { return x.id === userId; });
    return (u && u.name) || fallback || userId;
  }
  function loanView(db, loan) {
    var copy = (db.copies || []).find(function (c) { return c.barcode === loan.barcode; });
    var title = copy && db.titles.find(function (t) { return t.id === copy.titleId; });
    return {
      id: loan.id, status: loan.status, barcode: loan.barcode, shelf: copy ? copy.shelf || "" : "",
      title: title ? title.title : "", userId: loan.userId,
      userName: readerName(db, loan.userId, loan.userName), userEmail: loan.userEmail || "",
      requestedAt: loan.requestedAt || "", holdUntil: loan.holdUntil || "", dueDate: loan.dueDate || "",
      borrowDate: loan.borrowDate || "", renewals: Number(loan.renewals) || 0,
      autoApproved: !!loan.autoApproved, reasons: loan.reviewReasons || [], source: loan.source || ""
    };
  }

  function getLoanDesk() {
    if (!deskUser()) return result(false, "Chỉ thủ thư mới xem được trang này.", null);
    var db = sweepHolds(Store.load());
    var S = CONST.LOAN_STATUS;
    var loans = db.loans || [];
    var renewals = (db.renewals || []).map(function (r) {
      var loan = loans.find(function (l) { return l.id === r.loanId; });
      var v = loan ? loanView(db, loan) : { title: "", barcode: "" };
      return {
        id: r.id, loanId: r.loanId, status: r.status, title: v.title, barcode: v.barcode,
        userName: readerName(db, r.userId, r.userName), userEmail: r.userEmail || "",
        requestedAt: r.requestedAt, dueDate: loan ? loan.dueDate : "", days: r.days,
        reasons: r.reviewReasons || [], autoApproved: !!r.autoApproved, newDueDate: r.newDueDate || ""
      };
    });
    var byNewest = function (a, b) { return String(b.requestedAt).localeCompare(String(a.requestedAt)); };
    return result(true, "", {
      flaggedLoans: loans.filter(function (l) { return l.status === S.PENDING; }).map(function (l) { return loanView(db, l); }).sort(byNewest),
      waitingPickup: loans.filter(function (l) { return l.status === S.APPROVED; }).map(function (l) { return loanView(db, l); }).sort(byNewest),
      flaggedRenewals: renewals.filter(function (r) { return r.status === S.PENDING; }).sort(byNewest),
      autoLoans: loans.filter(function (l) { return l.autoApproved; }).length,
      autoRenewals: renewals.filter(function (r) { return r.autoApproved; }).length,
      recentAuto: loans.filter(function (l) { return l.autoApproved; }).map(function (l) { return loanView(db, l); })
        .concat(renewals.filter(function (r) { return r.autoApproved; }).map(function (r) { r.kind = "renewal"; return r; }))
        .sort(byNewest).slice(0, 8)
    });
  }

  function findLoan(db, id, status) {
    return (db.loans || []).find(function (l) { return l.id === id && l.status === status; });
  }

  function approveLoan(loanId) {
    var staff = deskUser();
    if (!staff) return result(false, "Chỉ thủ thư mới duyệt được yêu cầu.", null);
    var db = sweepHolds(Store.load());
    var loan = findLoan(db, loanId, CONST.LOAN_STATUS.PENDING);
    if (!loan) return result(false, "Yêu cầu không còn ở trạng thái chờ duyệt.", null);
    var now = new Date();
    loan.status = CONST.LOAN_STATUS.APPROVED;
    loan.approvedAt = now.toISOString();
    loan.processedBy = staff.id;
    loan.holdUntil = new Date(now.getTime() + Number(db.settings.holdHours) * HOUR).toISOString();
    Store.save(db);
    return result(true, "Đã duyệt yêu cầu " + loan.id + ". Bản sách được giữ " + db.settings.holdHours + " giờ để bạn đọc đến nhận.", null);
  }

  function rejectLoan(loanId, reason) {
    var staff = deskUser();
    if (!staff) return result(false, "Chỉ thủ thư mới từ chối được yêu cầu.", null);
    var why = String(reason || "").trim();
    if (!why) return result(false, "Vui lòng nhập lý do từ chối.", null);
    var db = Store.load();
    var loan = findLoan(db, loanId, CONST.LOAN_STATUS.PENDING);
    if (!loan) return result(false, "Yêu cầu không còn ở trạng thái chờ duyệt.", null);
    loan.status = CONST.LOAN_STATUS.REJECTED;
    loan.rejectReason = why;
    loan.processedBy = staff.id;
    var copy = (db.copies || []).find(function (c) { return c.barcode === loan.barcode; });
    if (copy && copy.status === CONST.COPY_STATUS.HELD) copy.status = CONST.COPY_STATUS.AVAILABLE;
    Store.save(db);
    return result(true, "Đã từ chối yêu cầu " + loan.id + ".", null);
  }

  /* Bạn đọc đến quầy nhận sách: Đã duyệt -> Đang mượn, hạn trả = hôm nay + 30 ngày (23:59) */
  function handOverLoan(loanId) {
    var staff = deskUser();
    if (!staff) return result(false, "Chỉ thủ thư mới giao sách được.", null);
    var db = sweepHolds(Store.load());
    var loan = findLoan(db, loanId, CONST.LOAN_STATUS.APPROVED);
    if (!loan) return result(false, "Yêu cầu không còn chờ nhận sách (có thể đã quá hạn giữ).", null);
    var now = new Date();
    loan.status = CONST.LOAN_STATUS.BORROWING;
    loan.borrowDate = now.toISOString();
    loan.dueDate = endOfDay(new Date(now.getTime() + Number(db.settings.loanDays) * DAY)).toISOString();
    loan.handedBy = staff.id;
    var copy = (db.copies || []).find(function (c) { return c.barcode === loan.barcode; });
    if (copy) copy.status = CONST.COPY_STATUS.BORROWED;
    Store.save(db);
    return result(true, "Đã giao sách " + loan.barcode + ". Hạn trả " + Store.fmtDate(loan.dueDate) + ".", null);
  }

  function decideRenewal(renewalId, approve, reason) {
    var staff = deskUser();
    if (!staff) return result(false, "Chỉ thủ thư mới duyệt được gia hạn.", null);
    var db = Store.load();
    var renewal = (db.renewals || []).find(function (r) { return r.id === renewalId && r.status === CONST.LOAN_STATUS.PENDING; });
    if (!renewal) return result(false, "Đơn gia hạn không còn chờ duyệt.", null);
    var loan = (db.loans || []).find(function (l) { return l.id === renewal.loanId && l.status === CONST.LOAN_STATUS.BORROWING; });
    renewal.decidedAt = new Date().toISOString();
    renewal.processedBy = staff.id;
    if (!approve || !loan) {
      var why = String(reason || "").trim();
      if (approve && !loan) why = "Phiếu mượn không còn ở trạng thái đang mượn";
      if (!why) return result(false, "Vui lòng nhập lý do từ chối.", null);
      renewal.status = CONST.LOAN_STATUS.REJECTED;
      renewal.rejectReason = why;
      Store.save(db);
      return result(true, "Đã từ chối đơn gia hạn " + renewal.id + ".", null);
    }
    renewal.status = CONST.LOAN_STATUS.APPROVED;
    applyRenewal(db, loan, renewal);
    Store.save(db);
    return result(true, "Đã duyệt gia hạn " + renewal.id + ". Hạn trả mới " + Store.fmtDate(loan.dueDate) + ".", null);
  }

  window.LibraryServices = {
    searchBooks: searchBooks,
    getTitleDetail: getTitleDetail,
    requestBorrow: requestBorrow,
    getMyLoans: getMyLoans,
    getMyViolations: getMyViolations,
    cancelBorrowRequest: cancelBorrowRequest,
    requestRenewal: requestRenewal,
    getLoanDesk: getLoanDesk,
    approveLoan: approveLoan,
    rejectLoan: rejectLoan,
    handOverLoan: handOverLoan,
    approveRenewal: function (id) { return decideRenewal(id, true); },
    rejectRenewal: function (id, reason) { return decideRenewal(id, false, reason); }
  };
})();
