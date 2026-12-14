/* Trang bao-cao-thang.html (thủ thư): báo cáo tháng, có tổng hợp vi phạm theo tuần (RPC report_month). */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) { return Store.fmtMoney(n); }
  function stats(list) {
    return '<div class="bc-stats">' + list.map(function (x) {
      return '<div class="bc-stat"><span class="qlt-stat-num">' + esc(x[1]) + '</span><span class="qlt-stat-label">' + esc(x[0]) + "</span></div>";
    }).join("") + "</div>";
  }
  function table(head, rows, empty) {
    if (!rows.length) return '<p class="qlt-sub">' + esc(empty) + "</p>";
    return '<div class="qlt-table-wrap"><table class="qlt-table bc-table"><thead><tr>' + head.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }

  function render(d, user) {
    var v = d.violations || [];
    $("bc-report").innerHTML =
      '<section class="qlt-card mb-3 bc-cover"><h2 class="qlvp-h2">Báo cáo hoạt động thư viện tháng ' + esc(d.month) + "</h2>" +
      '<p class="qlt-sub">Người lập: ' + esc(user.name) + " · Lập lúc " + esc(Store.fmtDate(d.generatedAt)) + "</p></section>" +

      '<section class="qlt-card mb-3"><h3 class="bc-h3">1. Mượn và trả sách</h3>' + stats([
        ["Yêu cầu mượn online", d.loans.requestsOnline], ["Hệ thống tự duyệt", d.loans.autoApproved], ["Chuyển thủ thư duyệt", d.loans.flagged],
        ["Bị từ chối", d.loans.rejected], ["Tự hủy / bạn đọc hủy", d.loans.cancelled], ["Lượt giao sách", d.loans.borrowed],
        ["Trong đó mượn tại quầy", d.loans.borrowedCounter], ["Lượt trả sách", d.loans.returned], ["Trả trễ", d.loans.returnedLate],
        ["Đang quá hạn (hiện tại)", d.loans.overdueNow]]) + "</section>" +

      '<section class="qlt-card mb-3"><h3 class="bc-h3">2. Gia hạn</h3>' + stats([
        ["Đơn gia hạn", d.renewals.total], ["Hệ thống tự duyệt", d.renewals.auto], ["Thủ thư duyệt", d.renewals.approvedByStaff], ["Bị từ chối", d.renewals.rejected]]) + "</section>" +

      '<section class="qlt-card mb-3"><h3 class="bc-h3">3. Vi phạm và tiền phạt</h3>' +
      table(["Loại vi phạm", "Số vụ", "Tiền phạt"], v.map(function (x) { return [esc(x.type), x.count, money(x.fine)]; }), "Không có vi phạm trong tháng.") +
      stats([["Phạt phát sinh trong tháng", money(d.finesIssued)], ["Đã thu trong tháng", money(d.finesCollected)], ["Chưa nộp (hiện tại)", money(d.finesUnpaidNow)]]) +
      '<h4 class="bc-h4">Tổng hợp vi phạm theo tuần</h4>' +
      table(["Tuần", "Từ ngày", "Số vụ", "Số lỗi ghi nhận", "Tiền phạt"],
        (d.weekly || []).map(function (w) { return ["Tuần " + esc(w.week), esc(w.from), w.count, w.strikes, money(w.fine)]; }), "Không có vi phạm.") + "</section>" +

      '<section class="qlt-card mb-3"><h3 class="bc-h3">4. Thẻ thư viện</h3>' + stats([
        ["Thẻ kích hoạt mới", d.cards.issued], ["Yêu cầu hệ thống tự duyệt", d.cards.autoApproved], ["Cấp tại quầy", d.cards.atCounter], ["Thẻ đang bị khóa", d.cards.locked]]) + "</section>" +

      '<section class="qlt-card mb-3"><h3 class="bc-h3">5. Sách và thông báo</h3>' + stats([
        ["Đầu sách mới", d.newTitles], ["Bản sách mới", d.newCopies], ["Thông báo đã đăng", d.announcements]]) +
      '<h4 class="bc-h4">Sách được mượn nhiều nhất</h4>' +
      table(["#", "Sách", "Lượt mượn"], (d.topTitles || []).map(function (t, i) { return [i + 1, esc(t.title), t.count]; }), "Chưa có lượt mượn trong tháng.") +
      "</section>";
  }

  async function load(e) {
    if (e) e.preventDefault();
    var m = $("bc-month").value;
    if (!m) return;
    $("bc-report").innerHTML = '<p class="qlt-sub">Đang tổng hợp…</p>';
    var res = await LS.reportMonth(m + "-01");
    var box = $("bc-alert");
    if (!res.ok) { box.className = "qlt-alert qlt-alert--error"; box.textContent = res.msg; box.hidden = false; $("bc-report").innerHTML = ""; return; }
    box.hidden = true;
    render(res.data, window.Auth.current());
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("bc-denied").hidden = false; return; }
    $("bc-root").hidden = false;
    var now = new Date();
    $("bc-month").value = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    $("bc-form").addEventListener("submit", load);
    $("bc-print").addEventListener("click", function () { window.print(); });
    load();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
