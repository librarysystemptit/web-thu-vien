/* Nghiệp vụ tra cứu sách, mượn sách, gia hạn (dữ liệu trên Supabase, migration 202612140006).
   Xác thực tài khoản nằm trong js/services/tai-khoan.js. Mọi quy tắc mượn và gia hạn chạy trong hàm RPC
   ở Supabase; file này chỉ gọi RPC và đổi kết quả sang dạng các trang đang dùng. */
(function () {
  "use strict";
  var Store = window.Store;
  var CONST = window.CONST;

  function result(ok, msg, data) {
    return { ok: !!ok, msg: msg, data: data == null ? null : data };
  }
  /* ---------- Danh mục sách (đọc công khai, lưu tạm trong bộ nhớ trang) ---------- */
  var catalog = null;        // { titles: [...], copies: [...] }
  var catalogSource = "";    // "supabase" hoặc "mau" (dùng dữ liệu mẫu khi chưa kết nối được)
  var catalogPromise = null;

  function catalogDb() {
    return catalog || { titles: [], copies: [] };
  }

  function fromRemote(list) {
    var titles = [];
    var copies = [];
    (list || []).forEach(function (t) {
      titles.push({
        id: t.id, title: t.title, authors: t.authors || [], publisher: t.publisher || "", year: t.year,
        isbn: t.isbn || "", category: t.category || "", price: t.price || 0, summary: t.summary || "",
        cover: t.cover || null, digitalUrl: t.digitalUrl || null
      });
      (t.copies || []).forEach(function (c) {
        copies.push({ barcode: c.barcode, titleId: t.id, status: c.status, shelf: c.shelf || "" });
      });
    });
    return { titles: titles, copies: copies };
  }

  function mergeSeedCatalog(remote) {
    var seedTitles = window.SEED && Array.isArray(window.SEED.titles) ? window.SEED.titles : [];
    var seedCopies = window.SEED && Array.isArray(window.SEED.copies) ? window.SEED.copies : [];
    var titleIds = {};
    var copiesByBarcode = {};
    var titles = (remote.titles || []).slice();
    var copies = (remote.copies || []).slice();

    titles.forEach(function (title) { titleIds[title.id] = true; });
    seedTitles.forEach(function (title) {
      if (!titleIds[title.id]) titles.push(title);
    });

    copies.forEach(function (copy) { copiesByBarcode[copy.barcode] = true; });
    seedCopies.forEach(function (copy) {
      if (!copiesByBarcode[copy.barcode]) copies.push(copy);
    });

    return { titles: titles, copies: copies };
  }

  /* Tải danh mục từ Supabase; force = true để tải lại sau khi mượn hoặc sửa sách */
  function loadCatalog(force) {
    if (catalog && !force) return Promise.resolve(catalog);
    if (catalogPromise && !force) return catalogPromise;
    catalogPromise = (async function () {
      try {
        if (!window.Supabase || !window.Supabase.isConfigured()) throw new Error("Chưa cấu hình Supabase");
        catalog = mergeSeedCatalog(fromRemote(await window.Supabase.rpcPublic("catalog_list")));
        catalogSource = "supabase";
      } catch (error) {
        console.warn("Không tải được danh mục sách từ Supabase, dùng dữ liệu mẫu:", error);
        catalog = { titles: (window.SEED.titles || []).slice(), copies: (window.SEED.copies || []).slice() };
        catalogSource = "mau";
      }
      return catalog;
    })();
    return catalogPromise;
  }

  async function call(name, args) {
    try { return { ok: true, data: await window.Supabase.rpc(name, args) }; }
    catch (error) {
      var message = String(error && error.message || "");
      if (/could not find the function|schema cache|function .* does not exist/i.test(message)) {
        message = "Supabase chưa có chức năng này (" + name + "). Hãy chạy các file mới nhất trong supabase/migrations bằng SQL Editor.";
      } else if (/fetch|network/i.test(message)) {
        message = "Không kết nối được Supabase. Vui lòng kiểm tra mạng.";
      }
      return { ok: false, msg: message || "Có lỗi khi xử lý. Vui lòng thử lại." };
    }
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
    var db = catalogDb();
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
    var db = catalogDb();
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

  /* ---------- Mượn sách và gia hạn (docs/quy-tac.md mục 4 và 6) ----------
     Đạt điều kiện thì hệ thống tự duyệt; chưa đạt thì báo lý do và chuyển thủ thư (duyet-muon.html). */
  var DAY = 24 * 60 * 60 * 1000;
  function holdText(iso) {
    var d = new Date(iso);
    return Store.fmtDate(iso) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function readerOnly() {
    var user = window.Auth && window.Auth.current();
    if (!user) return result(false, "Vui lòng đăng nhập để tiếp tục.", { needLogin: true });
    if (user.role !== CONST.ROLE.READER) return result(false, "Chỉ bạn đọc mới thực hiện được thao tác này.", null);
    return null;
  }

  async function requestBorrow(titleId) {
    var denied = readerOnly();
    if (denied) return denied;
    var res = await call("loan_request", { p_title_id: titleId });
    if (!res.ok) return result(false, res.msg, null);
    await loadCatalog(true);
    var loan = res.data.loan;
    if (res.data.autoApproved) {
      return result(true, "Hệ thống đã kiểm tra và tự duyệt yêu cầu. Hãy đến quầy nhận sách trước " + holdText(loan.holdUntil) +
        " (mang thẻ hoặc mã QR).", { loanId: loan.id, barcode: loan.barcode, holdUntil: loan.holdUntil, autoApproved: true });
    }
    return result(true, "Chưa tự duyệt được vì: " + (res.data.reasons || []).join("; ") +
      ". Yêu cầu đã được chuyển cho thủ thư xem xét, bản sách được giữ đến " + holdText(loan.holdUntil) + ".",
      { loanId: loan.id, barcode: loan.barcode, holdUntil: loan.holdUntil, autoApproved: false, flagged: true, reasons: res.data.reasons });
  }

  function dueDayEnd(value) {
    if (!value) return null;
    var date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
  }

  async function getMyLoans() {
    var denied = readerOnly();
    if (denied) return denied;
    var res = await call("loan_my");
    if (!res.ok) return result(false, res.msg, null);
    var now = new Date();
    var weekAgo = now.getTime() - 7 * DAY;
    var renewals = res.data.renewals || [];
    var maxRenewals = Number(res.data.maxRenewals) || 1;
    function base(l) {
      return { titleId: l.titleId, title: l.title, authors: l.authors || [], barcode: l.barcode, shelf: l.shelf || "",
        loanId: l.id, status: l.status };
    }
    var loans = res.data.loans || [];
    var borrowing = loans.filter(function (l) { return l.status === CONST.LOAN_STATUS.BORROWING; }).map(function (l) {
      var d = base(l);
      var deadline = dueDayEnd(l.dueDate);
      d.borrowDate = l.borrowDate || "";
      d.dueDate = l.dueDate || "";
      d.renewals = l.renewals || 0;
      d.overdue = !!l.overdue;
      if (d.overdue) d.overdueDays = deadline ? Math.max(1, Math.ceil((now - deadline) / DAY)) : 0;
      else d.daysLeft = deadline ? Math.max(0, Math.ceil((deadline - now) / DAY)) : 0;
      var mine = renewals.filter(function (r) { return r.loanId === l.id; });
      var last = mine[mine.length - 1];
      d.hasPendingRenewal = mine.some(function (r) { return r.status === CONST.LOAN_STATUS.PENDING; });
      d.canRenewCount = d.renewals < maxRenewals;
      d.renewalNote = !last ? "" :
        last.status === CONST.LOAN_STATUS.PENDING ? "Đơn gia hạn đang chờ thủ thư duyệt (" + (last.reasons || []).join("; ") + ")" :
        last.status === CONST.LOAN_STATUS.REJECTED ? "Thủ thư từ chối gia hạn: " + (last.rejectReason || "") :
        (last.autoApproved ? "Đã được hệ thống tự gia hạn" : "Thủ thư đã duyệt gia hạn") +
          (last.newDueDate ? " đến " + Store.fmtDate(last.newDueDate) : "");
      return d;
    });
    var pending = loans.filter(function (l) {
      return l.status === CONST.LOAN_STATUS.PENDING || l.status === CONST.LOAN_STATUS.APPROVED ||
        (l.status === CONST.LOAN_STATUS.REJECTED && new Date(l.requestedAt).getTime() > weekAgo);
    }).map(function (l) {
      var d = base(l);
      var hold = l.holdUntil ? new Date(l.holdUntil) : null;
      d.requestedAt = l.requestedAt || "";
      d.holdUntil = l.holdUntil || "";
      d.expired = !!hold && hold < now;
      d.hoursLeft = hold ? Math.ceil((hold - now) / 3600000) : null;
      d.autoApproved = !!l.autoApproved;
      d.reasons = l.reasons || [];
      d.rejectReason = l.rejectReason || "";
      return d;
    });
    var history = loans.filter(function (l) { return l.status === CONST.LOAN_STATUS.RETURNED; }).map(function (l) {
      var d = base(l);
      d.borrowDate = l.borrowDate || "";
      d.dueDate = l.dueDate || "";
      d.returnedAt = l.returnedAt || "";
      var due = dueDayEnd(l.dueDate), back = l.returnedAt ? new Date(l.returnedAt) : null;
      d.lateDays = due && back && back > due ? Math.ceil((back - due) / DAY) : 0;
      return d;
    });
    return result(true, "Đã tải danh sách sách của bạn.", { borrowing: borrowing, pending: pending, history: history });
  }

  async function cancelBorrowRequest(loanId) {
    var denied = readerOnly();
    if (denied) return denied;
    var res = await call("loan_cancel", { p_id: loanId });
    if (!res.ok) return result(false, res.msg, null);
    await loadCatalog(true);
    return result(true, "Đã hủy yêu cầu mượn sách.", { loanId: loanId });
  }

  async function requestRenewal(loanId) {
    var denied = readerOnly();
    if (denied) return denied;
    var res = await call("renewal_request", { p_loan_id: loanId });
    if (!res.ok) return result(false, res.msg, null);
    if (res.data.autoApproved) {
      return result(true, "Hệ thống đã tự duyệt gia hạn. Hạn trả mới: " + Store.fmtDate(res.data.dueDate) + ".",
        { renewalId: res.data.renewal.id, autoApproved: true, dueDate: res.data.dueDate });
    }
    return result(true, "Chưa tự gia hạn được vì: " + (res.data.reasons || []).join("; ") +
      ". Đơn gia hạn đã được chuyển cho thủ thư xem xét.", { renewalId: res.data.renewal.id, flagged: true, reasons: res.data.reasons });
  }

  /* ---------- Bàn thủ thư ---------- */
  async function getLoanDesk() {
    var res = await call("loan_desk");
    if (!res.ok) return result(false, res.msg, null);
    return result(true, "", res.data);
  }
  async function deskAction(name, args, okMsg) {
    var res = await call(name, args);
    if (!res.ok) return result(false, res.msg, null);
    return result(true, typeof okMsg === "function" ? okMsg(res.data) : okMsg, res.data);
  }

  window.LibraryServices = {
    loadCatalog: loadCatalog,
    catalogSource: function () { return catalogSource; },
    searchBooks: searchBooks,
    getTitleDetail: getTitleDetail,
    requestBorrow: requestBorrow,
    getMyLoans: getMyLoans,
    cancelBorrowRequest: cancelBorrowRequest,
    requestRenewal: requestRenewal,
    getLoanDesk: getLoanDesk,
    approveLoan: function (id) {
      return deskAction("loan_approve", { p_id: id }, "Đã duyệt yêu cầu " + id + ". Bản sách được giữ 48 giờ để bạn đọc đến nhận.");
    },
    rejectLoan: function (id, reason) {
      if (!String(reason || "").trim()) return Promise.resolve(result(false, "Vui lòng nhập lý do từ chối.", null));
      return deskAction("loan_reject", { p_id: id, p_reason: reason }, "Đã từ chối yêu cầu " + id + ".");
    },
    handOverLoan: function (id) {
      return deskAction("loan_handover", { p_id: id }, function (l) {
        return "Đã giao sách " + l.barcode + ". Hạn trả " + Store.fmtDate(l.dueDate) + ".";
      });
    },
    approveRenewal: function (id) {
      return deskAction("renewal_decide", { p_id: id, p_approve: true, p_reason: null }, function (r) {
        return r.status === CONST.LOAN_STATUS.APPROVED
          ? "Đã duyệt gia hạn " + id + ". Hạn trả mới " + Store.fmtDate(r.newDueDate) + "."
          : "Không duyệt được: " + (r.rejectReason || "") + ".";
      });
    },
    rejectRenewal: function (id, reason) {
      if (!String(reason || "").trim()) return Promise.resolve(result(false, "Vui lòng nhập lý do từ chối.", null));
      return deskAction("renewal_decide", { p_id: id, p_approve: false, p_reason: reason }, "Đã từ chối đơn gia hạn " + id + ".");
    },
    /* Mượn tại quầy, nhận sách trả, báo cáo tháng (migration 202612140007) */
    counterLookup: function (code) { return deskAction("counter_lookup", { p_code: code }, ""); },
    counterBorrow: function (code, barcodes) {
      return deskAction("counter_borrow", { p_code: code, p_barcodes: barcodes }, function (d) {
        return d.ok ? "Đã cho mượn " + d.ok + " cuốn. Hạn trả " + Store.fmtDate(d.dueDate) + "." : "Không cuốn nào mượn được.";
      });
    },
    returnLookup: function (barcode) { return deskAction("return_lookup", { p_barcode: barcode }, ""); },
    returnBooks: function (items) { return deskAction("loan_return", { p_items: items }, "Đã nhận sách trả."); },
    reportMonth: function (month) { return deskAction("report_month", { p_month: month }, ""); },
    /* Quản lý sách */
    createTitle: function (f) {
      return deskAction("title_create", {
        p_title: f.title, p_authors: f.authors, p_publisher: f.publisher, p_year: Number(f.year) || null, p_isbn: f.isbn,
        p_category: f.category, p_price: Number(f.price) || 0, p_summary: f.summary, p_digital_url: f.digitalUrl || "",
        p_copies: Number(f.copies) || 0, p_shelf: f.shelf
      }, function (d) { return "Đã thêm đầu sách " + d.id + "."; });
    },
    updateTitle: function (id, f) {
      return deskAction("title_update", {
        p_id: id, p_title: f.title, p_authors: f.authors, p_publisher: f.publisher, p_year: Number(f.year) || null,
        p_isbn: f.isbn, p_category: f.category, p_price: Number(f.price) || 0, p_summary: f.summary, p_digital_url: f.digitalUrl || ""
      }, "Đã lưu thông tin đầu sách " + id + ".");
    },
    addCopies: function (titleId, count, shelf) {
      return deskAction("copy_add", { p_title_id: titleId, p_count: Number(count) || 0, p_shelf: shelf },
        function (d) { return "Đã thêm bản sách " + (d.barcodes || []).join(", ") + "."; });
    },
    setCopyStatus: function (barcode, status) {
      return deskAction("copy_set_status", { p_barcode: barcode, p_status: status }, "Đã đổi " + barcode + " sang \"" + status + "\".");
    },
    deleteTitle: function (id) {
      return deskAction("title_delete", { p_id: id }, "Đã xóa đầu sách " + id + ".");
    },
    /* Tin tức */
    listAnnouncements: async function () {
      try { return result(true, "", await window.Supabase.rpcPublic("announcement_list")); }
      catch (error) { return result(false, "Không tải được tin tức từ Supabase.", null); }
    },
    /* Thủ thư: gọi kèm đăng nhập để thấy cả tin hẹn giờ chưa đăng */
    listAnnouncementsStaff: async function () {
      try { return result(true, "", await window.Supabase.rpc("announcement_list", {})); }
      catch (error) { return result(false, "Không tải được tin tức từ Supabase.", null); }
    },
    saveAnnouncement: function (f) {
      var args = { p_id: f.id || null, p_title: f.title, p_category: f.category, p_content: f.content, p_publish_at: f.publishAt || null };
      var later = f.publishAt && new Date(f.publishAt) > new Date();
      return deskAction("announcement_save", args,
        later ? "Đã hẹn giờ đăng tin lúc " + new Date(f.publishAt).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" }) + "."
          : (f.id ? "Đã lưu thay đổi." : "Đã đăng thông báo."));
    },
    /* Tham số công khai cho trang Nội quy, Giới thiệu, Hướng dẫn */
    publicSettings: async function () {
      try { return result(true, "", await window.Supabase.rpcPublic("settings_public")); }
      catch (error) { return result(false, "", null); }
    },
    /* Kiểm kê kho */
    inventoryList: function () { return deskAction("inventory_list", {}, ""); },
    inventoryGet: function (id) { return deskAction("inventory_get", { p_id: id }, ""); },
    inventoryCreate: function (name, shelf) {
      return deskAction("inventory_create", { p_name: name, p_shelf: shelf }, "Đã tạo đợt kiểm kê. Quét mã vạch từng cuốn trên kệ.");
    },
    inventoryScan: function (id, barcode) { return deskAction("inventory_scan", { p_id: id, p_barcode: barcode }, ""); },
    inventoryUnscan: function (id, barcode) { return deskAction("inventory_unscan", { p_id: id, p_barcode: barcode }, "Đã bỏ mã " + barcode + "."); },
    inventoryClose: function (id, markMissing) {
      return deskAction("inventory_close", { p_id: id, p_mark_missing: !!markMissing }, "Đã chốt đợt kiểm kê.");
    },
    /* Liên hệ với thủ thư (supabase/migrations/202612210015_lien_he_thu_thu.sql) */
    supportCreate: async function (form) {
      var args = { p_name: form.name, p_email: form.email, p_topic: form.topic, p_subject: form.subject, p_message: form.message };
      var loggedIn = !!(window.Auth && window.Auth.current && window.Auth.current());
      try {
        var data = loggedIn ? await window.Supabase.rpc("support_create", args) : await window.Supabase.rpcPublic("support_create", args);
        return result(true, "Đã gửi yêu cầu " + data.id + ". Thủ thư sẽ phản hồi " +
          (loggedIn ? "tại mục Thông báo của bạn." : "qua email " + data.email + "."), data);
      } catch (error) {
        var message = String(error && error.message || "");
        if (/could not find the function|schema cache|does not exist/i.test(message)) {
          message = "Supabase chưa có chức năng liên hệ. Hãy chạy file supabase/migrations/202612210015_lien_he_thu_thu.sql.";
        } else if (/fetch|network/i.test(message)) {
          message = "Không kết nối được máy chủ. Vui lòng kiểm tra mạng hoặc gọi trực tiếp quầy thủ thư.";
        }
        return result(false, message || "Chưa gửi được yêu cầu. Vui lòng thử lại.", null);
      }
    },
    supportMy: function () { return deskAction("support_my", {}, ""); },
    supportList: function (status) { return deskAction("support_list", { p_status: status || null }, ""); },
    supportReply: function (id, reply, close) {
      return deskAction("support_reply", { p_id: id, p_reply: reply || null, p_close: !!close },
        close ? (reply ? "Đã trả lời và đóng yêu cầu " + id + "." : "Đã đóng yêu cầu " + id + ".") : "Đã gửi câu trả lời cho yêu cầu " + id + ".");
    },
    deleteAnnouncement: function (id) {
      return deskAction("announcement_delete", { p_id: id }, "Đã xóa tin.");
    },
    /* Đặt trước sách (hàng đợi) */
    reserve: function (titleId) {
      return deskAction("reservation_create", { p_title_id: titleId }, function (r) {
        return "Đã đặt trước. Bạn đang ở vị trí " + r.position + " trong hàng đợi; khi có sách, thư viện giữ cho bạn và gửi thông báo.";
      });
    },
    cancelReservation: function (id) {
      return deskAction("reservation_cancel", { p_id: id }, "Đã hủy đặt trước.");
    },
    myReservations: function () { return deskAction("reservation_my", {}, ""); },
    reservationQueue: async function (titleId) {
      try {
        var fn = window.Auth && window.Auth.current() ? window.Supabase.rpc : window.Supabase.rpcPublic;
        return result(true, "", await fn("reservation_queue", { p_title_id: titleId }));
      } catch (error) { return result(false, "", null); }
    },
    settings: async function () {
      try { return result(true, "", await window.Supabase.rpcPublic("settings_get", {})); }
      catch (error) { return result(false, "Không tải được tham số hệ thống.", null); }
    }
  };

  /* Màu bìa sách: 6 bộ màu (nền, chữ, điểm nhấn), chọn theo mã đầu sách để một cuốn có cùng màu ở trang chủ, Tra cứu và chi tiết sách */
  var COVER_COLORS = [
    ["#1f3a4d", "#f4ead5", "#e3aa3f"], ["#7b1e2c", "#f5eee1", "#e3aa3f"], ["#4e6245", "#f5eee1", "#cfe3d4"],
    ["#1d2d4f", "#f5eee1", "#f2c14e"], ["#1f4e5a", "#f5eee1", "#f3d98b"], ["#5a3d6b", "#f5eee1", "#e8b4a6"]
  ];
  window.LibraryServices.coverColors = function (titleId) {
    var n = parseInt(String(titleId || "").replace(/\D/g, ""), 10) || 0;
    return COVER_COLORS[n % COVER_COLORS.length];
  };
  window.LibraryServices.coverStyle = function (titleId, size) {
    var c = window.LibraryServices.coverColors(titleId);
    return "--bg:" + c[0] + ";--fg:" + c[1] + ";--ac:" + c[2] + ";--ts:" + (size || "10cqi") + ";";
  };

  /* Các việc của quản trị viên */
  window.AdminServices = {
    dashboard: function (from, to) { return deskAction("admin_dashboard", { p_from: from, p_to: to }, ""); },
    report: function (type, from, to, category) {
      return deskAction("admin_report", { p_type: type, p_from: from, p_to: to, p_category: category || null }, "");
    },
    users: function () { return deskAction("admin_user_list", {}, ""); },
    createUser: function (f) {
      return deskAction("admin_user_create", { p_email: f.email, p_full_name: f.name, p_role: f.role, p_phone: f.phone,
        p_student_code: f.studentCode, p_reader_type: f.readerType }, "Đã tạo tài khoản.");
    },
    updateUser: function (id, f) {
      return deskAction("admin_user_update", { p_id: id, p_full_name: f.name, p_role: f.role, p_phone: f.phone,
        p_student_code: f.studentCode, p_reader_type: f.readerType }, "Đã lưu thông tin tài khoản.");
    },
    lockUser: function (id, reason) {
      return deskAction("admin_user_set_status", { p_id: id, p_lock: true, p_reason: reason }, "Đã khóa tài khoản.");
    },
    unlockUser: function (id) {
      return deskAction("admin_user_set_status", { p_id: id, p_lock: false, p_reason: null }, "Đã mở khóa tài khoản.");
    },
    deleteUser: function (id) { return deskAction("admin_user_delete", { p_id: id }, "Đã xóa tài khoản (xóa mềm, vẫn giữ lịch sử)."); },
    resetPassword: function (id) { return deskAction("admin_user_reset_password", { p_id: id }, "Đã cấp mật khẩu tạm."); },
    permissions: function () { return deskAction("permissions_get", {}, ""); },
    savePermissions: function (role, matrix) {
      return deskAction("permissions_save", { p_role: role, p_matrix: matrix }, "Đã lưu phân quyền. Thay đổi có hiệu lực ngay ở lần thao tác tiếp theo.");
    },
    saveUserPermissions: function (userId, matrix) {
      return deskAction("permission_user_save", { p_user: userId, p_matrix: matrix },
        matrix ? "Đã lưu quyền riêng cho tài khoản." : "Đã bỏ điều chỉnh riêng, tài khoản dùng quyền của nhóm.");
    },
    resetPermissions: function () { return deskAction("permissions_reset", {}, "Đã khôi phục phân quyền mặc định."); },
    settings: function () { return window.LibraryServices.settings(); },
    saveSettings: function (values) {
      return deskAction("settings_save", { p_values: values }, function (d) {
        return d.changed ? "Đã áp dụng " + d.changed + " thay đổi. Quy định mới dùng cho các giao dịch từ bây giờ." : "Không có tham số nào thay đổi.";
      });
    },
    resetSettings: function () { return deskAction("settings_reset", {}, "Đã khôi phục giá trị mặc định."); },
    backup: function () { return deskAction("backup_export", {}, "Đã tạo bản sao lưu."); },
    restore: function (data, password) {
      return deskAction("backup_restore", { p_data: data, p_password: password }, "Đã phục hồi dữ liệu từ bản sao lưu.");
    },
    resetDemo: function () { return deskAction("demo_reset_library", {}, "Đã đặt lại dữ liệu mẫu."); },
    backupOverview: function () { return deskAction("backup_overview", {}, ""); },
    saveBackupSchedule: function (enabled, everyDays, hour, keep) {
      return deskAction("backup_schedule_save", { p_enabled: enabled, p_every_days: everyDays, p_hour: hour, p_keep: keep }, "Đã lưu cấu hình sao lưu tự động.");
    },
    backupGet: function (id) { return deskAction("backup_get", { p_id: id }, ""); },
    backupDelete: function (id) { return deskAction("backup_delete", { p_id: id }, "Đã xóa bản sao lưu."); },
    restoreSaved: function (id, password) {
      return deskAction("backup_restore_saved", { p_id: id, p_password: password }, "Đã phục hồi dữ liệu.");
    },
    loginUnlock: function (id) { return deskAction("admin_login_unlock", { p_id: id }, "Đã mở khóa đăng nhập."); }
  };
})();
