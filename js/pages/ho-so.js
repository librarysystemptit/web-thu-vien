/* Trang ho-so.html: bạn đọc xem và sửa hồ sơ, xem thẻ thư viện.
   Quy tắc: docs/quy-tac.md mục 1 và mục 9. Nghiệp vụ nằm ở js/services/ho-so.js. */
(function () {
  "use strict";

  if (!window.HoSo || !window.Auth) return;
  var Store = window.Store;

  window.Auth.ready.then(function () {
  var user = window.Auth.requireRole([window.CONST.ROLE.READER], "dang-nhap.html");
  if (!user) return;

  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function setError(prefix, name, msg) {
    var input = $(prefix + "-" + name);
    var out = $(prefix + "-" + name + "-error");
    if (out) out.textContent = msg || "";
    if (input) {
      input.classList.toggle("is-invalid", !!msg);
      input.setAttribute("aria-invalid", msg ? "true" : "false");
    }
  }
  function showAlert(box, type, msg) {
    box.className = "auth-alert auth-alert--" + type;
    box.textContent = msg;
    box.hidden = false;
  }

  /* ----- Mã QR giả: sinh ô vuông cố định theo mã thẻ (chỉ để minh họa) ----- */
  function fakeQr(seed) {
    var n = 21, size = 8, h = 2166136261;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    function rnd() { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }
    function finder(x, y) {
      return x < 7 && y < 7 || x >= n - 7 && y < 7 || x < 7 && y >= n - 7;
    }
    function finderOn(x, y) {
      var fx = x >= n - 7 ? x - (n - 7) : x, fy = y >= n - 7 ? y - (n - 7) : y;
      var edge = fx === 0 || fx === 6 || fy === 0 || fy === 6;
      var core = fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4;
      return edge || core;
    }
    var cells = "";
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        var on = finder(x, y) ? finderOn(x, y) : rnd() > 0.52;
        if (on) cells += '<rect x="' + x * size + '" y="' + y * size + '" width="' + size + '" height="' + size + '"/>';
      }
    }
    return '<svg class="qr" viewBox="0 0 ' + n * size + " " + n * size + '" role="img" aria-label="Mã QR minh họa của thẻ ' + esc(seed) + '" fill="currentColor">' + cells + "</svg>";
  }

  /* ----- Thông tin cá nhân ----- */
  function renderProfile(p) {
    var u = p.user;
    $("pf-name").value = u.name;
    $("pf-phone").value = u.phone;
    $("pf-email").value = u.email;
    $("pf-view").innerHTML =
      // Mã bạn đọc dùng mã thẻ thư viện (mã nội bộ của tài khoản là chuỗi kỹ thuật dài, không cần hiện)
      "<dt>Mã bạn đọc</dt><dd>" + (u.card && u.card.id ? esc(u.card.id) + " (mã thẻ)" : "Chưa có thẻ thư viện") + "</dd>" +
      "<dt>Vai trò</dt><dd>Bạn đọc</dd>" +
      "<dt>Loại bạn đọc</dt><dd>" + (esc(u.readerType) || "Chưa cập nhật") + "</dd>" +
      "<dt>Mã sinh viên / giảng viên</dt><dd>" + (esc(u.studentCode) || "Chưa cập nhật") + "</dd>" +
      "<dt>Ngày tham gia</dt><dd>" + Store.fmtDate(u.createdAt) + "</dd>";
  }

  /* ----- Thẻ thư viện ----- */
  function renderCard(p) {
    var box = $("pf-card");
    var c = p.card;
    if (!c) {
      box.innerHTML =
        '<p class="account-note">Bạn chưa có thẻ thư viện. Cần có thẻ đang hoạt động mới mượn được sách.</p>' +
        '<a class="btn btn-primary" href="dang-ky-the.html">Đăng ký thẻ thư viện</a>';
      return;
    }
    var tone = c.status === "Hoạt động" ? "ok" : c.status === "Chờ duyệt" ? "review" : c.status === "Chờ nhận thẻ" || c.status === "Chờ thanh toán" ? "wait" : "bad";
    var lines = "<dt>Mã thẻ</dt><dd>" + esc(c.id) + "</dd>" +
      '<dt>Trạng thái</dt><dd><span class="card-badge card-badge--' + tone + '">' + esc(c.status) + "</span></dd>";
    if (c.issuedAt) lines += "<dt>Ngày cấp</dt><dd>" + Store.fmtDate(c.issuedAt) + "</dd>";
    lines += "<dt>Hạn sử dụng</dt><dd>" + (c.expiresAt ? Store.fmtDate(c.expiresAt) : "Chưa có (thẻ chưa được kích hoạt)") + "</dd>";
    if (c.pickupUntil) lines += "<dt>Thanh toán trước ngày</dt><dd>" + Store.fmtDate(c.pickupUntil) + "</dd>";

    box.innerHTML =
      '<div class="card-view">' +
      (c.hasQr ? '<div class="card-qr">' + fakeQr(c.id) + '<span class="card-qr-note">Mã QR minh họa</span></div>' : "") +
      '<dl class="account-dl">' + lines + "</dl></div>" +
      '<p class="account-note">' + esc(c.meaning) + "</p>" +
      (c.status === "Chờ duyệt" || c.status === "Chờ nhận thẻ" || c.status === "Chờ thanh toán" ? '<a class="btn btn-primary" href="dang-ky-the.html">' + (c.status === "Chờ duyệt" ? "Xem trạng thái yêu cầu" : "Thanh toán phí thẻ") + "</a>" : "");
  }

  async function load() {
    var res = await window.HoSo.getProfile();
    if (!res.ok) { showAlert($("pf-alert"), "error", res.msg); return; }
    renderProfile(res.data);
    renderCard(res.data);
  }

  /* ----- Sửa họ tên, số điện thoại ----- */
  $("pf-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    $("pf-alert").hidden = true;
    setError("pf", "name", ""); setError("pf", "phone", "");
    var res = await window.HoSo.updateProfile({ name: $("pf-name").value, phone: $("pf-phone").value });
    if (!res.ok) {
      var er = (res.data && res.data.errors) || {};
      setError("pf", "name", er.name); setError("pf", "phone", er.phone);
      showAlert($("pf-alert"), "error", res.msg);
      return;
    }
    showAlert($("pf-alert"), "success", res.msg);
    load();
    // Cập nhật tên hiển thị trên menu
    var nameBtn = document.querySelector("[data-user-name]");
    if (nameBtn) nameBtn.textContent = res.data.name;
  });

  load();
  });
})();
