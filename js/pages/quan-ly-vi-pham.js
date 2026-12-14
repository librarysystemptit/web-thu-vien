/* Trang quan-ly-vi-pham.html (thủ thư): ghi nhận vi phạm, xác nhận nộp phạt, xử lý số lỗi.
   Dữ liệu và quy tắc tính phạt nằm trên Supabase (js/services/vi-pham.js). */
(function () {
  "use strict";

  var C = window.CONST;
  var VP = window.ViPham;
  var $ = function (id) { return document.getElementById(id); };
  var state = { items: [], readers: [], settings: {}, filter: "all", q: "", payId: null, clearUser: null };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) { return window.Store.fmtMoney(n); }
  function date(iso) { return iso ? window.Store.fmtDate(iso) : "—"; }
  function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d"); }
  function modal(id) { return window.bootstrap.Modal.getOrCreateInstance($(id)); }

  function alertBox(type, text) {
    var box = $("qlvp-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = text;
    box.hidden = !text;
  }

  function payState(v) {
    if (v.fineStatus === C.FINE_STATUS.PAID) return "paid";
    if (v.payOverdue) return "overdue";
    if (v.reportedAt) return "reported";
    return "unpaid";
  }

  var FILTERS = [
    { key: "all", label: "Tất cả vi phạm", test: function () { return true; } },
    { key: "unpaid", label: "Chưa nộp phạt", test: function (v) { return v.fineStatus === C.FINE_STATUS.UNPAID; } },
    { key: "reported", label: "Báo đã chuyển khoản", test: function (v) { return payState(v) === "reported"; } },
    { key: "overdue", label: "Quá hạn nộp", test: function (v) { return payState(v) === "overdue"; } },
    { key: "paid", label: "Đã nộp", test: function (v) { return v.fineStatus === C.FINE_STATUS.PAID; } }
  ];

  function payCell(v) {
    var s = payState(v);
    if (s === "paid") {
      return '<span class="qlt-badge qlt-badge--ok">Đã nộp</span><span class="qlt-sub">' +
        esc(date(v.paidAt)) + (v.paidMethod ? " · " + esc(v.paidMethod) : "") + "</span>";
    }
    var html = s === "overdue"
      ? '<span class="qlt-badge qlt-badge--bad">Quá hạn nộp</span>'
      : '<span class="qlt-badge qlt-badge--wait">Chưa nộp</span>';
    html += '<span class="qlt-sub">Hạn nộp ' + esc(date(v.payDueAt)) + "</span>";
    if (v.reportedAt) html += '<span class="qlt-sub qlvp-reported">Bạn đọc báo đã chuyển khoản lúc ' + esc(date(v.reportedAt)) + "</span>";
    return html;
  }

  function detail(v) {
    var parts = [];
    if (v.type === "Trả trễ") parts.push("Trễ " + v.daysLate + " ngày");
    if (v.type === "Hỏng nhẹ") parts.push(v.damagePct + "% giá bìa");
    parts.push("giá bìa " + money(v.bookPrice));
    parts.push(date(v.createdAt));
    var strike = v.strike
      ? (v.counted ? '<span class="qlvp-strike">Tính 1 lỗi</span>' : '<span class="qlt-sub">Lỗi đã hết hiệu lực hoặc đã xử lý</span>')
      : "";
    return '<span class="qlt-name">' + esc(v.type) + "</span>" +
      '<span class="qlt-sub">' + esc(v.bookTitle) + "</span>" +
      '<span class="qlt-sub">' + esc(parts.join(" · ")) + "</span>" + strike +
      (v.note ? '<span class="qlt-sub">' + esc(v.note) + "</span>" : "");
  }

  function renderStats() {
    $("qlvp-stats").innerHTML = FILTERS.map(function (f) {
      var n = state.items.filter(f.test).length;
      return '<button type="button" class="qlt-stat" data-filter="' + f.key + '" aria-pressed="' + (state.filter === f.key) + '">' +
        '<span class="qlt-stat-num">' + n + '</span><span class="qlt-stat-label">' + esc(f.label) + "</span></button>";
    }).join("");
  }

  function renderList() {
    var f = FILTERS.filter(function (x) { return x.key === state.filter; })[0];
    var q = norm(state.q);
    var rows = state.items.filter(f.test).filter(function (v) {
      if (!q) return true;
      return norm([v.id, v.reader.name, v.reader.email, v.reader.studentCode, v.bookTitle, v.type].join(" ")).indexOf(q) !== -1;
    });
    $("qlvp-body").innerHTML = rows.map(function (v) {
      var actions = v.fineStatus === C.FINE_STATUS.UNPAID
        ? '<button type="button" class="btn btn-primary" data-pay="' + esc(v.id) + '">Xác nhận đã nộp</button>'
        : '<span class="qlt-sub">—</span>';
      return "<tr><td><span class=\"qlt-code\">" + esc(v.id) + "</span></td>" +
        '<td><span class="qlt-name">' + esc(v.reader.name) + '</span><span class="qlt-sub">' + esc(v.reader.email) + "</span></td>" +
        "<td>" + detail(v) + "</td>" +
        '<td><strong>' + esc(money(v.fineAmount)) + "</strong></td>" +
        "<td>" + payCell(v) + "</td>" +
        '<td><div class="qlt-actions">' + actions + "</div></td></tr>";
    }).join("");
    $("qlvp-empty").hidden = rows.length > 0;
    $("qlvp-count").textContent = rows.length + " / " + state.items.length + " vi phạm";
  }

  function cardBadge(r) {
    if (!r.cardId) return '<span class="qlt-sub">Chưa có thẻ</span>';
    var tone = r.cardStatus === C.CARD_STATUS.LOCKED ? "bad" : "ok";
    return '<span class="qlt-code">' + esc(r.cardId) + '</span><br><span class="qlt-badge qlt-badge--' + tone + '">' + esc(r.cardStatus) + "</span>" +
      (r.lockReason ? '<span class="qlt-sub">' + esc(r.lockReason) + "</span>" : "");
  }

  function renderReaders() {
    var max = state.settings.maxStrikes || 3;
    var rows = state.readers.filter(function (r) {
      return r.strikes > 0 || r.unpaid > 0 || r.cardStatus === C.CARD_STATUS.LOCKED;
    });
    $("qlvp-readers").innerHTML = rows.map(function (r) {
      var canClear = r.unpaid === 0 && (r.strikes > 0 || r.cardStatus === C.CARD_STATUS.LOCKED);
      var action = canClear
        ? '<button type="button" class="btn btn-outline-ink" data-clear="' + esc(r.id) + '">' + (r.cardStatus === C.CARD_STATUS.LOCKED ? "Xử lý xong, mở khóa" : "Đặt lại số lỗi về 0") + "</button>"
        : (r.unpaid > 0 ? '<span class="qlt-sub">Cần nộp đủ phạt trước</span>' : '<span class="qlt-sub">—</span>');
      return '<tr><td><span class="qlt-name">' + esc(r.name) + '</span><span class="qlt-sub">' + esc(r.email) + "</span></td>" +
        "<td>" + cardBadge(r) + "</td>" +
        '<td><strong class="' + (r.strikes >= max ? "text-danger" : "") + '">' + r.strikes + "/" + max + "</strong></td>" +
        "<td>" + esc(money(r.unpaid)) + "</td>" +
        '<td><div class="qlt-actions">' + action + "</div></td></tr>";
    }).join("");
    $("qlvp-readers-empty").hidden = rows.length > 0;
  }

  function render() { renderStats(); renderList(); renderReaders(); }

  async function load() {
    var res = await VP.list();
    $("qlvp-loading").hidden = true;
    if (!res.ok) {
      $("qlvp-root").hidden = false;
      alertBox("error", res.msg);
      return false;
    }
    state.items = res.data.items || [];
    state.readers = res.data.readers || [];
    state.settings = res.data.settings || {};
    $("qlvp-root").hidden = false;
    render();
    return true;
  }

  /* ---------- Ghi nhận vi phạm ---------- */
  function setError(id, text) {
    var input = $(id);
    var err = $(id + "-error");
    if (err) err.textContent = text || "";
    if (input) { input.classList.toggle("is-invalid", !!text); input.setAttribute("aria-invalid", text ? "true" : "false"); }
  }

  function formValues() {
    return {
      userId: $("cv-reader").value,
      type: $("cv-type").value,
      bookTitle: $("cv-title").value.trim(),
      bookPrice: $("cv-price").value,
      daysLate: $("cv-days").value,
      damagePct: $("cv-pct").value,
      note: $("cv-note").value.trim()
    };
  }

  function updateForm() {
    var f = formValues();
    $("cv-days-wrap").hidden = f.type !== "Trả trễ";
    $("cv-pct-wrap").hidden = f.type !== "Hỏng nhẹ";
    var reader = state.readers.filter(function (r) { return r.id === f.userId; })[0];
    var p = VP.previewFine(state.settings, f.type, f.bookPrice, f.daysLate, f.damagePct);
    var max = state.settings.maxStrikes || 3;
    var lines = ["Tiền phạt dự kiến: <strong>" + esc(money(p.amount)) + "</strong>"];
    if (f.type === "Trả trễ") {
      lines.push("Cách tính: " + esc(money(state.settings.finePerDay || 1000)) + " × số ngày trễ, không vượt giá bìa.");
      if (reader) {
        var after = reader.strikes + 1;
        lines.push("Số lỗi sau khi ghi: " + after + "/" + max + (after >= max ? " → <strong>tự khóa quyền mượn</strong>" : ""));
      }
    } else {
      lines.push("Hỏng và mất sách không tính vào số lỗi.");
    }
    if (p.note) lines.push(esc(p.note));
    lines.push("Hạn nộp: " + (state.settings.finePayDays || 3) + " ngày kể từ hôm nay.");
    $("cv-preview").innerHTML = lines.join("<br>");
  }

  function openCreate() {
    var select = $("cv-reader");
    select.innerHTML = '<option value="">Chọn bạn đọc</option>' + state.readers.map(function (r) {
      return '<option value="' + esc(r.id) + '">' + esc(r.name) + " – " + esc(r.email) +
        (r.cardId ? " – thẻ " + esc(r.cardId) : " – chưa có thẻ") + " – " + r.strikes + " lỗi</option>";
    }).join("");
    $("qlvp-create-form").reset();
    ["cv-reader", "cv-title", "cv-price", "cv-days"].forEach(function (id) { setError(id, ""); });
    updateForm();
    modal("qlvp-create-modal").show();
  }

  async function submitCreate(event) {
    event.preventDefault();
    var f = formValues();
    var errors = {
      "cv-reader": f.userId ? "" : "Vui lòng chọn bạn đọc.",
      "cv-title": f.bookTitle ? "" : "Vui lòng nhập tên sách.",
      "cv-price": Number(f.bookPrice) >= 1000 ? "" : "Giá bìa phải từ 1.000đ trở lên.",
      "cv-days": f.type !== "Trả trễ" || Number(f.daysLate) >= 1 ? "" : "Số ngày trễ phải từ 1 trở lên."
    };
    var first = null;
    Object.keys(errors).forEach(function (id) { setError(id, errors[id]); if (errors[id] && !first) first = id; });
    if (first) { $(first).focus(); return; }
    $("cv-submit").disabled = true;
    var res = await VP.create(f);
    $("cv-submit").disabled = false;
    if (!res.ok) { setError("cv-reader", res.msg); return; }
    modal("qlvp-create-modal").hide();
    await load();
    alertBox("ok", "Đã ghi nhận " + res.data.id + " cho " + res.data.reader.name + ", tiền phạt " + money(res.data.fineAmount) +
      ". Bạn đọc đã nhận được thông báo.");
  }

  /* ---------- Xác nhận nộp phạt ---------- */
  function openPay(id) {
    var v = state.items.filter(function (x) { return x.id === id; })[0];
    if (!v) return;
    state.payId = id;
    $("qlvp-pay-form").reset();
    $("qlvp-pay-method-error").textContent = "";
    $("qlvp-pay-check-error").textContent = "";
    $("qlvp-pay-info").innerHTML = "<strong>" + esc(v.id) + "</strong> – " + esc(v.reader.name) + "<br>" +
      esc(v.type) + ": " + esc(v.bookTitle) + "<br>Số tiền: <strong>" + esc(money(v.fineAmount)) + "</strong>" +
      "<br>Nội dung chuyển khoản cần thấy: <span class=\"qlt-code\">" + esc(v.transferCode) + "</span>";
    if (v.reportedAt) {
      var qr = $("qlvp-pay-form").querySelector('input[value="Chuyển khoản QR"]');
      qr.checked = true;
    }
    $("qlvp-pay-check-label").textContent = "Đã nhận đủ " + money(v.fineAmount);
    modal("qlvp-pay-modal").show();
  }

  async function submitPay(event) {
    event.preventDefault();
    var method = ($("qlvp-pay-form").querySelector('input[name="pay-method"]:checked') || {}).value;
    $("qlvp-pay-method-error").textContent = method ? "" : "Vui lòng chọn hình thức nộp.";
    $("qlvp-pay-check-error").textContent = $("qlvp-pay-check").checked ? "" : "Vui lòng xác nhận đã nhận đủ tiền.";
    if (!method || !$("qlvp-pay-check").checked) return;
    var res = await VP.confirmPaid(state.payId, method);
    if (!res.ok) { $("qlvp-pay-check-error").textContent = res.msg; return; }
    modal("qlvp-pay-modal").hide();
    await load();
    alertBox("ok", "Đã xác nhận " + res.data.id + " đã nộp " + money(res.data.fineAmount) + " (" + method + ").");
  }

  /* ---------- Xử lý xong ---------- */
  function openClear(userId) {
    var r = state.readers.filter(function (x) { return x.id === userId; })[0];
    if (!r) return;
    state.clearUser = userId;
    $("qlvp-clear-info").innerHTML = "<strong>" + esc(r.name) + "</strong> – " + esc(r.email) + "<br>Số lỗi hiện tại: " +
      r.strikes + "/" + (state.settings.maxStrikes || 3) + (r.cardId ? "<br>Thẻ " + esc(r.cardId) + ": " + esc(r.cardStatus) : "");
    modal("qlvp-clear-modal").show();
  }

  async function submitClear(event) {
    event.preventDefault();
    var r = state.readers.filter(function (x) { return x.id === state.clearUser; })[0];
    var res = await VP.clearStrikes(state.clearUser);
    modal("qlvp-clear-modal").hide();
    if (!res.ok) { alertBox("error", res.msg); return; }
    await load();
    alertBox("ok", "Đã xử lý xong cho " + (r ? r.name : "bạn đọc") + ": số lỗi về 0, quyền mượn được mở lại.");
  }

  function bind() {
    $("qlvp-stats").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-filter]");
      if (!btn) return;
      state.filter = btn.getAttribute("data-filter");
      render();
    });
    $("qlvp-q").addEventListener("input", function () { state.q = this.value; renderList(); });
    $("qlvp-body").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-pay]");
      if (btn) openPay(btn.getAttribute("data-pay"));
    });
    $("qlvp-readers").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-clear]");
      if (btn) openClear(btn.getAttribute("data-clear"));
    });
    $("qlvp-open-create").addEventListener("click", openCreate);
    ["cv-reader", "cv-type", "cv-price", "cv-days", "cv-pct"].forEach(function (id) {
      $(id).addEventListener("input", updateForm);
      $(id).addEventListener("change", updateForm);
    });
    $("qlvp-create-form").addEventListener("submit", submitCreate);
    $("qlvp-pay-form").addEventListener("submit", submitPay);
    $("qlvp-clear-form").addEventListener("submit", submitClear);
  }

  async function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("qlvp-loading").hidden = true; $("qlvp-denied").hidden = false; return; }
    bind();
    await load();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
