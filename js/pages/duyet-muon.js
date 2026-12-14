/* Trang duyet-muon.html (thủ thư): chỉ xử lý yêu cầu mượn / gia hạn hệ thống chưa tự duyệt được,
   và giao sách cho bạn đọc đã được duyệt. Nghiệp vụ nằm ở js/services.js (LibraryServices). */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };
  var pendingReject = null;
  var modal = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dt(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    return Store.fmtDate(iso) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function alertBox(type, text) {
    var box = $("dm-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = text;
    box.hidden = !text;
  }
  function reader(x) {
    return '<span class="qlt-name">' + esc(x.userName) + '</span><span class="qlt-sub">' + esc(x.userEmail) + "</span>";
  }
  function book(x) {
    return '<span class="qlt-name">' + esc(x.title) + '</span><span class="qlt-sub">Mã vạch ' + esc(x.barcode) +
      (x.shelf ? " · Kệ " + esc(x.shelf) : "") + "</span>";
  }
  function reasons(list) {
    return (list || []).map(function (r) { return '<span class="qlt-flag">' + esc(r) + "</span>"; }).join("");
  }
  function btn(act, id, label, cls) {
    return '<button type="button" class="btn ' + cls + '" data-act="' + act + '" data-id="' + esc(id) + '">' + label + "</button>";
  }
  function fill(bodyId, emptyId, rows) {
    $(bodyId).innerHTML = rows.join("");
    $(emptyId).hidden = rows.length > 0;
  }

  async function render() {
    var res = await LS.getLoanDesk();
    if (!res.ok) { alertBox("error", res.msg); return; }
    var d = res.data;
    $("dm-n-loans").textContent = d.flaggedLoans.length;
    $("dm-n-renew").textContent = d.flaggedRenewals.length;
    $("dm-n-pickup").textContent = d.waitingPickup.length;
    $("dm-n-auto").textContent = d.autoLoans + d.autoRenewals;

    fill("dm-loans", "dm-loans-empty", d.flaggedLoans.map(function (x) {
      return '<tr><td><span class="qlt-code">' + esc(x.id) + "</span></td><td>" + reader(x) + "</td><td>" + book(x) +
        "</td><td>" + reasons(x.reasons) + "</td><td>" + esc(dt(x.holdUntil)) + '</td><td><div class="qlt-actions">' +
        btn("approve-loan", x.id, "Duyệt", "btn-primary") + btn("reject-loan", x.id, "Từ chối", "btn-outline-ink") + "</div></td></tr>";
    }));
    fill("dm-renew", "dm-renew-empty", d.flaggedRenewals.map(function (x) {
      return '<tr><td><span class="qlt-code">' + esc(x.id) + "</span></td><td>" + reader(x) + "</td><td>" + book(x) +
        "</td><td>" + reasons(x.reasons) + "</td><td>" + esc(Store.fmtDate(x.dueDate)) +
        '<span class="qlt-sub">Nếu duyệt: +' + esc(x.days) + ' ngày</span></td><td><div class="qlt-actions">' +
        btn("approve-renew", x.id, "Duyệt", "btn-primary") + btn("reject-renew", x.id, "Từ chối", "btn-outline-ink") + "</div></td></tr>";
    }));
    fill("dm-pickup", "dm-pickup-empty", d.waitingPickup.map(function (x) {
      return '<tr><td><span class="qlt-code">' + esc(x.id) + "</span></td><td>" + reader(x) + "</td><td>" + book(x) +
        "</td><td>" + (x.autoApproved ? '<span class="qlt-badge qlt-badge--ok">Hệ thống tự duyệt</span>' : '<span class="qlt-badge qlt-badge--review">Thủ thư duyệt</span>') +
        "</td><td>" + esc(dt(x.holdUntil)) + '</td><td><div class="qlt-actions">' + btn("handover", x.id, "Giao sách", "btn-primary") + "</div></td></tr>";
    }));

    $("dm-auto").innerHTML = d.recentAuto.map(function (x) {
      var what = x.kind === "renewal"
        ? "Gia hạn " + esc(x.title) + " đến " + esc(Store.fmtDate(x.newDueDate))
        : "Mượn " + esc(x.title);
      return "<li><span class=\"qlt-code\">" + esc(x.id) + "</span> " + what + " – " + esc(x.userName) +
        ' <span class="qlt-sub">' + esc(dt(x.requestedAt)) + "</span></li>";
    }).join("");
    $("dm-auto-empty").hidden = d.recentAuto.length > 0;
  }

  async function act(type, id) {
    var res;
    if (type === "approve-loan") res = await LS.approveLoan(id);
    else if (type === "approve-renew") res = await LS.approveRenewal(id);
    else if (type === "handover") res = await LS.handOverLoan(id);
    else if (type === "reject-loan" || type === "reject-renew") {
      pendingReject = { type: type, id: id };
      $("dm-reject-title").textContent = type === "reject-loan" ? "Từ chối yêu cầu mượn" : "Từ chối đơn gia hạn";
      $("dm-reject-info").textContent = "Mã " + id;
      $("dm-reject-reason").value = "";
      $("dm-reject-reason-error").textContent = "";
      modal.show();
      return;
    }
    if (res) { alertBox(res.ok ? "ok" : "error", res.msg); render(); }
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("dm-denied").hidden = false; return; }
    modal = window.bootstrap.Modal.getOrCreateInstance($("dm-reject-modal"));
    $("dm-root").hidden = false;
    $("dm-root").addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]");
      if (b) act(b.getAttribute("data-act"), b.getAttribute("data-id"));
    });
    $("dm-reject-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      var why = $("dm-reject-reason").value.trim();
      if (!why) { $("dm-reject-reason-error").textContent = "Vui lòng nhập lý do."; $("dm-reject-reason").focus(); return; }
      var res = pendingReject.type === "reject-loan" ? await LS.rejectLoan(pendingReject.id, why) : await LS.rejectRenewal(pendingReject.id, why);
      modal.hide();
      alertBox(res.ok ? "ok" : "error", res.msg);
      render();
    });
    render();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
