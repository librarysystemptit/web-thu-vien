/* Trang thu-thu.html: trang làm việc của thủ thư.
   Số liệu thẻ lấy từ Supabase (js/services/the-thu-vien.js); số liệu vi phạm từ js/services/vi-pham.js; số liệu mượn trả từ js/services.js (Supabase). */
(function () {
  "use strict";

  var C = window.CONST;
  var $ = function (id) { return document.getElementById(id); };

  function setNum(id, value) { $(id).textContent = value == null ? "–" : String(value); }

  async function loadCardStats() {
    var res = await window.TheThuVien.list();
    if (!res.ok) {
      var box = $("tth-alert");
      box.textContent = "Không tải được số liệu thẻ: " + res.msg;
      box.hidden = false;
      return;
    }
    var counts = res.data.counts || {};
    setNum("st-card-review", counts[C.CARD_STATUS.REVIEW] || 0);
    setNum("st-card-pickup", (counts[C.CARD_STATUS.PAYMENT] || 0) + (counts[C.CARD_STATUS.PICKUP] || 0));
    setNum("st-card-locked", counts[C.CARD_STATUS.LOCKED] || 0);
  }

  async function loadLoanStats() {
    var res = await window.LibraryServices.getLoanDesk();
    if (!res.ok) return;
    setNum("st-loan-pending", res.data.flaggedLoans.length + res.data.flaggedRenewals.length);
    setNum("st-overdue", res.data.overdueCount);
  }

  async function loadViolationStats() {
    if (!window.ViPham) return;
    var res = await window.ViPham.list();
    if (!res.ok) return;
    setNum("st-unpaid", (res.data.items || []).filter(function (v) { return v.fineStatus === C.FINE_STATUS.UNPAID; }).length);
  }

  async function loadSupportStats() {
    var res = await window.LibraryServices.supportList("Chờ xử lý");
    if (!res.ok) return;
    setNum("st-support", (res.data.counts || {})["Chờ xử lý"] || 0);
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("tth-denied").hidden = false; return; }
    $("tth-title").textContent = "Xin chào, " + user.name;
    $("tth-root").hidden = false;
    var can = window.Auth.can || function () { return true; };
    if (can("muon_tra")) loadLoanStats();
    if (can("the")) loadCardStats();
    if (can("vi_pham")) loadViolationStats();
    if (can("ho_tro")) loadSupportStats();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
