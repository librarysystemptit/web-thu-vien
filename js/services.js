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

  function requestBorrow(titleId) {
    var user = window.Auth && window.Auth.current();
    if (!user) {
      return result(false, "Vui lòng đăng nhập để yêu cầu mượn sách.", { needLogin: true });
    }
    if (user.role !== CONST.ROLE.READER) {
      return result(false, "Chỉ bạn đọc mới có thể gửi yêu cầu mượn.", null);
    }

    var db = Store.load();
    var title = db.titles.find(function (item) { return item.id === titleId; });
    var availableCopy = db.copies.find(function (copy) {
      return copy.titleId === titleId && copy.status === CONST.COPY_STATUS.AVAILABLE;
    });
    if (!title || !availableCopy) {
      return result(false, "Hiện không còn bản sách có thể mượn.", null);
    }

    var now = new Date();
    // Thẻ thật lấy từ Supabase (Auth gắn vào user.card); chỉ dùng dữ liệu mẫu khi chưa tải được
    var card = user.card !== undefined
      ? user.card
      : (db.cards || []).find(function (item) { return item.userId === user.id; });
    if (!card) {
      return result(false, "Bạn chưa có thẻ thư viện.", null);
    }
    if (card.status !== CONST.CARD_STATUS.ACTIVE) {
      var cardMessage = "Thẻ thư viện chưa hoạt động.";
      if (card.status === CONST.CARD_STATUS.REVIEW) {
        cardMessage = "Thẻ thư viện đang chờ duyệt.";
      } else if (card.status === CONST.CARD_STATUS.PICKUP) {
        cardMessage = "Thẻ thư viện đang chờ nhận.";
      } else if (card.status === CONST.CARD_STATUS.EXPIRED) {
        cardMessage = "Thẻ thư viện đã hết hạn.";
      } else if (card.status === CONST.CARD_STATUS.LOCKED) {
        cardMessage = "Thẻ thư viện đang bị khóa.";
      }
      return result(false, cardMessage, null);
    }
    if (card.expiresAt && new Date(card.expiresAt) < now) {
      return result(false, "Thẻ thư viện đã hết hạn.", null);
    }

    var storedUser = db.users.find(function (item) { return item.id === user.id; });
    var borrowLocked = user.borrowLocked === true ||
      (user.borrowLocked !== false && storedUser && storedUser.borrowLocked === true);
    if (borrowLocked) {
      var borrowLockReason = user.borrowLockReason || (storedUser && storedUser.borrowLockReason);
      return result(false, borrowLockReason
        ? "Bạn đang bị khóa quyền mượn: " + borrowLockReason
        : "Bạn đang bị khóa quyền mượn.", null);
    }

    var loanStatus = CONST.LOAN_STATUS;
    var activeStatuses = [loanStatus.PENDING, loanStatus.APPROVED, loanStatus.BORROWING];
    var activeLoanCount = db.loans.filter(function (loan) {
      return loan.userId === user.id && activeStatuses.indexOf(loan.status) !== -1;
    }).length;
    var maxBooks = Number(db.settings.maxBooks);
    if (activeLoanCount >= maxBooks) {
      return result(false, "Bạn đã mượn/yêu cầu đủ " + maxBooks + " cuốn.", null);
    }

    var requestedAt = now.toISOString();
    var holdUntil = new Date(now.getTime() + Number(db.settings.holdHours) * 60 * 60 * 1000).toISOString();
    availableCopy.status = CONST.COPY_STATUS.HELD;
    var loan = {
      id: Store.nextId(db.loans, "L", 3),
      userId: user.id,
      barcode: availableCopy.barcode,
      status: loanStatus.PENDING,
      source: "online",
      requestedAt: requestedAt,
      holdUntil: holdUntil,
      renewals: 0
    };
    db.loans.push(loan);
    Store.save(db);

    var holdDate = new Date(holdUntil);
    var holdTime = String(holdDate.getHours()).padStart(2, "0") + ":" +
      String(holdDate.getMinutes()).padStart(2, "0");
    return result(true, "Đã gửi yêu cầu mượn, đang chờ duyệt. Bản sách được giữ đến " +
      Store.fmtDate(holdUntil) + " " + holdTime, {
        loanId: loan.id, barcode: loan.barcode, holdUntil: holdUntil
      });
  }

  function getMyLoans() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== CONST.ROLE.READER) {
      return result(false, "Vui lòng đăng nhập bằng tài khoản bạn đọc.", { needLogin: true });
    }

    var db = Store.load();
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
      return details;
    });
    var pending = loans.filter(function (loan) {
      return loan.status === CONST.LOAN_STATUS.PENDING || loan.status === CONST.LOAN_STATUS.APPROVED;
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

  function requestRenewal(loanId) {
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

    var storedUser = (db.users || []).find(function (item) { return item.id === user.id; });
    var borrowLocked = user.borrowLocked === true ||
      (user.borrowLocked !== false && storedUser && storedUser.borrowLocked === true);
    if (borrowLocked) {
      var lockReason = user.borrowLockReason || (storedUser && storedUser.borrowLockReason);
      return result(false, lockReason
        ? "Bạn đang bị khóa quyền mượn: " + lockReason
        : "Bạn đang bị khóa quyền mượn.", null);
    }
    if (Store.isOverdue(loan)) {
      return result(false, "Sách đã quá hạn trả nên không thể gửi yêu cầu gia hạn.", null);
    }
    var renewals = Number(loan.renewals) || 0;
    if (renewals >= Number(db.settings.maxRenewals)) {
      return result(false, "Phiếu mượn đã hết số lần gia hạn cho phép.", null);
    }

    var copy = (db.copies || []).find(function (item) { return item.barcode === loan.barcode; });
    var hasReservation = (db.reservations || []).some(function (reservation) {
      return copy && reservation.titleId === copy.titleId && reservation.status === "Đang chờ";
    });
    if (hasReservation) {
      return result(false, "Đầu sách đang có người đặt trước nên không thể gia hạn.", null);
    }
    var hasUnpaidFine = (db.violations || []).some(function (violation) {
      return violation.userId === user.id &&
        violation.fineStatus === CONST.FINE_STATUS.UNPAID &&
        Number(violation.fineAmount) > 0;
    });
    if (hasUnpaidFine) {
      return result(false, "Bạn còn khoản phạt chưa nộp nên không thể gia hạn.", null);
    }
    db.renewals = db.renewals || [];
    var hasPendingRenewal = db.renewals.some(function (renewal) {
      return renewal.loanId === loan.id && renewal.status === CONST.LOAN_STATUS.PENDING;
    });
    if (hasPendingRenewal) {
      return result(false, "Phiếu mượn đã có đơn gia hạn đang chờ duyệt.", null);
    }

    var renewal = {
      id: Store.nextId(db.renewals, "GH", 3),
      loanId: loan.id,
      userId: user.id,
      requestedAt: new Date().toISOString(),
      days: db.settings.renewDays,
      status: CONST.LOAN_STATUS.PENDING
    };
    db.renewals.push(renewal);
    Store.save(db);
    return result(true, "Đã gửi yêu cầu gia hạn, đang chờ thủ thư duyệt.", { renewalId: renewal.id });
  }

  window.LibraryServices = {
    searchBooks: searchBooks,
    getTitleDetail: getTitleDetail,
    requestBorrow: requestBorrow,
    getMyLoans: getMyLoans,
    getMyViolations: getMyViolations,
    cancelBorrowRequest: cancelBorrowRequest,
    requestRenewal: requestRenewal
  };
})();
