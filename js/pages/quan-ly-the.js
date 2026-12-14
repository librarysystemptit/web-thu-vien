/* Trang quan-ly-the.html (thủ thư): duyệt yêu cầu thẻ, nhận thẻ, khóa/mở khóa, cấp lại, đăng ký tại quầy.
   Quy tắc: docs/quy-tac.md mục 9. Nghiệp vụ nằm ở js/services/the-thu-vien.js. */
(function () {
  "use strict";

  var C = window.CONST;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
  }

  var ORDER = [
    { key: "all", label: "Tất cả" },
    { key: C.CARD_STATUS.REVIEW, label: "Cần thủ thư duyệt" },
    { key: C.CARD_STATUS.PAYMENT, label: "Chờ thanh toán" },
    { key: C.CARD_STATUS.ACTIVE, label: "Hoạt động" },
    { key: C.CARD_STATUS.LOCKED, label: "Đã khóa" }
  ];
  var TONE = {};
  TONE[C.CARD_STATUS.REVIEW] = "review";
  TONE[C.CARD_STATUS.PICKUP] = "wait";
  TONE[C.CARD_STATUS.PAYMENT] = "wait";
  TONE[C.CARD_STATUS.ACTIVE] = "ok";
  TONE[C.CARD_STATUS.LOCKED] = "bad";
  TONE[C.CARD_STATUS.EXPIRED] = "gray";

  var state = { cards: [], counts: {}, settings: {}, filter: "all", q: "" };
  var pending = null; // { type, card } cho hộp thoại đang mở
  var modals = {};

  function showAlert(type, msg) {
    var box = $("qlt-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = msg;
    box.hidden = false;
  }
  function hideAlert() { $("qlt-alert").hidden = true; }
  function setErr(id, msg) {
    var out = $(id + "-error");
    var input = $(id);
    if (out) out.textContent = msg || "";
    if (input) { input.classList.toggle("is-invalid", !!msg); input.setAttribute("aria-invalid", msg ? "true" : "false"); }
  }

  function badge(status) {
    return '<span class="qlt-badge qlt-badge--' + (TONE[status] || "gray") + '">' + esc(status) + "</span>";
  }
  function holderCell(c) {
    var h = c.holder;
    var line2 = [h.readerType, h.studentCode].filter(Boolean).join(" · ");
    var contact = [h.email, h.phone].filter(Boolean).join(" · ");
    return '<span class="qlt-name">' + esc(h.name) + "</span>" +
      (line2 ? '<span class="qlt-sub">' + esc(line2) + "</span>" : "") +
      (contact ? '<span class="qlt-sub">' + esc(contact) + "</span>" : "");
  }
  function dateCell(c) {
    var s = C.CARD_STATUS;
    if (c.status === s.REVIEW) {
      return '<span class="qlt-sub">Gửi ngày ' + Store.fmtDate(c.requestedAt) + "</span>" +
        (c.reviewNote ? '<span class="qlt-flag">Cần xem: ' + esc(c.reviewNote) + "</span>" : "");
    }
    if (c.status === s.PAYMENT || c.status === s.PICKUP) {
      return '<span class="qlt-sub">' + (c.autoApproved ? "Hệ thống tự duyệt" : "Thủ thư đã duyệt") + "</span>" +
        '<span class="qlt-sub">Thanh toán trước ngày</span><strong>' + Store.fmtDate(c.pickupUntil) + "</strong>";
    }
    var out = "";
    if (c.issuedAt) out += '<span class="qlt-sub">Cấp ngày ' + Store.fmtDate(c.issuedAt) + "</span>";
    if (c.expiresAt) out += "<strong>Hết hạn " + Store.fmtDate(c.expiresAt) + "</strong>";
    if (c.status === s.LOCKED && c.lockReason) out += '<span class="qlt-sub">Lý do: ' + esc(c.lockReason) + "</span>";
    if (c.reissueOf) out += '<span class="qlt-sub">Cấp lại thay ' + esc(c.reissueOf) + "</span>";
    if (c.atCounter && !c.reissueOf) out += '<span class="qlt-sub">Đăng ký tại quầy</span>';
    else if (c.autoApproved && c.paidMethod) out += '<span class="qlt-sub">Tự duyệt · ' + esc(c.paidMethod) + "</span>";
    return out || "—";
  }
  function actionsCell(c) {
    var s = C.CARD_STATUS;
    var id = esc(c.id);
    var btn = function (act, label, cls) {
      return '<button type="button" class="btn ' + cls + '" data-act="' + act + '" data-id="' + id + '" aria-label="' + esc(label + " thẻ " + c.id + " của " + c.holder.name) + '">' + label + "</button>";
    };
    if (c.status === s.REVIEW) return btn("approve", "Duyệt", "btn-primary") + btn("reject", "Từ chối", "btn-outline-ink");
    if (c.status === s.PAYMENT || c.status === s.PICKUP) return btn("pickup", "Thu phí tại quầy", "btn-outline-ink") + btn("reject", "Hủy yêu cầu", "btn-outline-ink");
    if (c.status === s.ACTIVE) return btn("lock", "Khóa", "btn-outline-ink") + btn("reissue", "Cấp lại", "btn-outline-ink");
    if (c.status === s.LOCKED) return btn("unlock", "Mở khóa", "btn-primary") + btn("reissue", "Cấp lại", "btn-outline-ink");
    if (c.status === s.EXPIRED) return btn("reissue", "Cấp lại", "btn-primary");
    return "";
  }

  function visible() {
    var q = norm(state.q);
    return state.cards.filter(function (c) {
      if (state.filter !== "all" && c.status !== state.filter) return false;
      if (!q) return true;
      var h = c.holder;
      return norm([c.id, h.name, h.studentCode, h.email, h.phone].join(" ")).indexOf(q) !== -1;
    });
  }

  function renderStats() {
    var total = state.cards.length;
    $("qlt-stats").innerHTML = ORDER.map(function (o) {
      var n = o.key === "all" ? total : (state.counts[o.key] || 0);
      return '<button type="button" class="qlt-stat" data-filter="' + esc(o.key) + '" aria-pressed="' + (state.filter === o.key) + '">' +
        '<span class="qlt-stat-num">' + n + '</span><span class="qlt-stat-label">' + esc(o.label) + "</span></button>";
    }).join("");
  }
  function renderTable() {
    var rows = visible();
    $("qlt-body").innerHTML = rows.map(function (c) {
      return "<tr><td><span class=\"qlt-code\">" + esc(c.id) + "</span></td><td>" + holderCell(c) + "</td><td>" + badge(c.status) +
        "</td><td>" + dateCell(c) + '</td><td><div class="qlt-actions">' + actionsCell(c) + "</div></td></tr>";
    }).join("");
    $("qlt-empty").hidden = rows.length > 0;
    $("qlt-count").textContent = "Hiển thị " + rows.length + " trên " + state.cards.length + " thẻ.";
  }
  function render() { renderStats(); renderTable(); }

  async function load() {
    var res = await window.TheThuVien.list();
    if (!res.ok) { showAlert("error", res.msg); return false; }
    state.cards = res.data.cards;
    state.counts = res.data.counts;
    state.settings = res.data.settings;
    $("qlt-pickup-fee-label").textContent = "Đã thu phí làm thẻ " + Store.fmtMoney(state.settings.cardFee);
    $("qlt-reissue-fee-label").textContent = "Đã thu phí cấp lại " + Store.fmtMoney(state.settings.cardReissueFee);
    $("rg-fee-label").textContent = "Đã thu phí làm thẻ " + Store.fmtMoney(state.settings.cardFee);
    render();
    if (res.data.swept) showAlert("ok", "Đã tự hủy " + res.data.swept +  " yêu cầu quá " + state.settings.cardPickupDays + " ngày chưa thanh toán phí.");
    return true;
  }
  function done(res) {
    if (res.ok) { showAlert("ok", res.msg); load(); }
    else showAlert("error", res.msg);
    return res.ok;
  }
  function findCard(id) {
    return state.cards.filter(function (c) { return c.id === id; })[0] || null;
  }
  function who(c) { return c.id + " · " + c.holder.name + (c.holder.studentCode ? " (" + c.holder.studentCode + ")" : ""); }

  /* ----- Thao tác trên từng dòng ----- */
  $("qlt-body").addEventListener("click", async function (e) {
    var b = e.target.closest("button[data-act]");
    if (!b) return;
    var card = findCard(b.getAttribute("data-id"));
    if (!card) return;
    hideAlert();
    var act = b.getAttribute("data-act");
    if (act === "approve" || act === "unlock") {
      b.disabled = true;
      done(await window.TheThuVien[act](card.id));
      b.disabled = false;
      return;
    }
    pending = { type: act, card: card };
    if (act === "reject" || act === "lock") {
      $("qlt-reason-title").textContent = act === "reject" ? "Từ chối yêu cầu thẻ" : "Khóa quyền mượn";
      $("qlt-reason-info").textContent = who(card);
      $("qlt-reason").value = "";
      setErr("qlt-reason", "");
      modals.reason.show();
    } else if (act === "pickup") {
      $("qlt-pickup-info").textContent = who(card) + " · Phí " + Store.fmtMoney(card.fee);
      $("qlt-pickup-id").checked = false; $("qlt-pickup-fee").checked = false;
      setErr("qlt-pickup-id", ""); setErr("qlt-pickup-fee", "");
      modals.pickup.show();
    } else if (act === "reissue") {
      $("qlt-reissue-info").textContent = who(card);
      $("qlt-reissue-reason").value = ""; $("qlt-reissue-fee").checked = false;
      setErr("qlt-reissue-reason", ""); setErr("qlt-reissue-fee", "");
      modals.reissue.show();
    }
  });

  $("qlt-reason-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!pending) return;
    var svc = window.TheThuVien;
    var res = pending.type === "reject" ? await svc.reject(pending.card.id, $("qlt-reason").value) : await svc.lock(pending.card.id, $("qlt-reason").value);
    if (!res.ok && res.data && res.data.errors) { setErr("qlt-reason", res.data.errors.reason); return; }
    modals.reason.hide();
    done(res);
  });
  $("qlt-pickup-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!pending) return;
    var res = await window.TheThuVien.confirmPickup(pending.card.id, { idChecked: $("qlt-pickup-id").checked, feePaid: $("qlt-pickup-fee").checked });
    if (!res.ok && res.data && res.data.errors) {
      setErr("qlt-pickup-id", res.data.errors.idChecked); setErr("qlt-pickup-fee", res.data.errors.feePaid); return;
    }
    modals.pickup.hide();
    done(res);
  });
  $("qlt-reissue-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!pending) return;
    var res = await window.TheThuVien.reissue(pending.card.id, { reason: $("qlt-reissue-reason").value, feePaid: $("qlt-reissue-fee").checked });
    if (!res.ok && res.data && res.data.errors) {
      setErr("qlt-reissue-reason", res.data.errors.reason); setErr("qlt-reissue-fee", res.data.errors.feePaid); return;
    }
    modals.reissue.hide();
    done(res);
  });

  /* ----- Đăng ký tại quầy ----- */
  var RG = ["name", "phone", "readerType", "studentCode", "email", "idChecked", "feePaid"];
  $("qlt-open-register").addEventListener("click", function () {
    hideAlert();
    $("qlt-register-form").reset();
    RG.forEach(function (n) { setErr("rg-" + n, ""); });
    modals.register.show();
  });
  $("qlt-register-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    RG.forEach(function (n) { setErr("rg-" + n, ""); });
    var res = await window.TheThuVien.registerAtCounter({
      name: $("rg-name").value, phone: $("rg-phone").value, email: $("rg-email").value,
      studentCode: $("rg-studentCode").value, readerType: $("rg-readerType").value,
      idChecked: $("rg-idChecked").checked, feePaid: $("rg-feePaid").checked
    });
    if (!res.ok && res.data && res.data.errors) {
      var first = null;
      RG.forEach(function (n) {
        var m = res.data.errors[n];
        if (m) { setErr("rg-" + n, m); if (!first) first = $("rg-" + n); }
      });
      if (first) first.focus();
      return;
    }
    modals.register.hide();
    done(res);
  });

  /* ----- Lọc và tìm ----- */
  $("qlt-stats").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-filter]");
    if (!b) return;
    state.filter = b.getAttribute("data-filter");
    render();
  });
  $("qlt-q").addEventListener("input", function () { state.q = this.value; renderTable(); });

  /* ----- Khởi động: chờ xác thực rồi kiểm tra vai trò thủ thư ----- */
  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("qlt-denied").hidden = false; return; }
    ["reason", "pickup", "reissue", "register"].forEach(function (k) {
      modals[k] = new window.bootstrap.Modal($("qlt-" + k + "-modal"));
    });
    $("qlt-root").hidden = false;
    load();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
