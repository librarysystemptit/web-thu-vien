/* Trang dang-ky-the.html: bạn đọc gửi yêu cầu cấp thẻ thư viện và theo dõi trạng thái.
   Quy tắc: docs/quy-tac.md mục 9. Dữ liệu và nghiệp vụ nằm ở js/services/ho-so.js. */
(function () {
  "use strict";

  if (!window.HoSo || !window.Auth) return;
  var Store = window.Store;

  // Trang chỉ dành cho bạn đọc đã đăng nhập
  window.Auth.ready.then(function () {
  var user = window.Auth.requireRole([window.CONST.ROLE.READER], "dang-nhap.html");
  if (!user) return;

  var $ = function (id) { return document.getElementById(id); };
  var form = $("ct-form");
  var alertBox = $("ct-alert");
  var statusBox = $("ct-status");
  var statusModal = $("ct-status-modal");
  var statusOpen = $("ct-status-open");
  var fields = ["name", "birthDate", "gender", "hometown", "phone", "studentCode", "readerType", "photo"];
  var photoData = "";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function showAlert(type, msg) {
    alertBox.className = "auth-alert auth-alert--" + type;
    alertBox.textContent = msg;
    alertBox.hidden = false;
  }
  function clearAlert() { alertBox.hidden = true; alertBox.textContent = ""; }

  function setError(name, msg) {
    var input = $("ct-" + name);
    var out = $("ct-" + name + "-error");
    if (out) out.textContent = msg || "";
    if (input) {
      input.classList.toggle("is-invalid", !!msg);
      input.setAttribute("aria-invalid", msg ? "true" : "false");
    }
  }
  function clearErrors() { fields.forEach(function (n) { setError(n, ""); }); }
  function showErrors(errors) {
    var first = null;
    fields.forEach(function (n) {
      if (errors[n]) { setError(n, errors[n]); if (!first) first = $("ct-" + n); }
    });
    if (first) first.focus();
  }

  /* ----- Khối trạng thái yêu cầu thẻ ----- */
  var STEPS = [
    { key: "Chờ duyệt", note: "Hệ thống tự kiểm tra; chỉ yêu cầu có vướng mắc mới chờ thủ thư" },
    { key: "Chờ thanh toán", note: "Đã duyệt, thanh toán phí bằng QR hoặc tại quầy" },
    { key: "Hoạt động", note: "Thẻ kích hoạt ngay sau khi thanh toán" }
  ];
  function stepIndex(status) {
    if (status === "Chờ nhận thẻ") status = "Chờ thanh toán";
    return STEPS.map(function (s) { return s.key; }).indexOf(status);
  }
  function isPayment(status) { return status === "Chờ thanh toán" || status === "Chờ nhận thẻ"; }

  function renderStatus(card) {
    if (!card) {
      statusBox.innerHTML = "";
      statusOpen.hidden = true;
      return;
    }
    var idx = stepIndex(card.status);
    var steps = STEPS.map(function (s, i) {
      var cls = i < idx ? "is-done" : i === idx ? "is-current" : "";
      return '<li class="' + cls + '"' + (i === idx ? ' aria-current="step"' : "") + '><span class="card-step-name">' +
        esc(s.key) + '</span><span class="card-step-note">' + esc(s.note) + "</span></li>";
    }).join("");

    var lines = [];
    lines.push("<dt>Mã thẻ</dt><dd>" + esc(card.id) + "</dd>");
    if (card.requestedAt) lines.push("<dt>Ngày gửi yêu cầu</dt><dd>" + Store.fmtDate(card.requestedAt) + "</dd>");
    if (card.pickupUntil) lines.push("<dt>Thanh toán trước ngày</dt><dd>" + Store.fmtDate(card.pickupUntil) + "</dd>");
    if (card.issuedAt) lines.push("<dt>Ngày cấp</dt><dd>" + Store.fmtDate(card.issuedAt) + "</dd>");
    if (card.expiresAt) lines.push("<dt>Hạn sử dụng</dt><dd>" + Store.fmtDate(card.expiresAt) + "</dd>");
    lines.push("<dt>Phí làm thẻ</dt><dd>" + Store.fmtMoney(card.fee) + "</dd>");

    var tone = card.status === "Hoạt động" ? "ok" :
      isPayment(card.status) ? "wait" :
      card.status === "Chờ duyệt" ? "review" : "bad";
    statusBox.innerHTML =
      '<p class="account-badge-row"><span class="card-badge card-badge--' + tone + '">' + esc(card.status) + "</span></p>" +
      '<ol class="card-steps" aria-label="Các bước làm thẻ">' + steps + "</ol>" +
      '<p class="account-note">' + esc(card.meaning) + "</p>" +
      '<dl class="account-dl">' + lines.join("") + "</dl>";
    statusOpen.hidden = false;
  }

  /* ----- Điền sẵn thông tin có trong hồ sơ ----- */
  function prefill(u) {
    $("ct-name").value = u.name || "";
    $("ct-birthDate").value = u.birthDate || "";
    $("ct-gender").value = u.gender || "";
    $("ct-hometown").value = u.hometown || "";
    $("ct-phone").value = u.phone || "";
    $("ct-studentCode").value = u.studentCode || "";
    $("ct-readerType").value = u.readerType || "";
    $("ct-birthDate").max = new Date().toISOString().slice(0, 10);
  }

  /* ----- Mã QR minh họa (giống trang hồ sơ) ----- */
  function fakeQr(seed) {
    var n = 21, size = 8, h = 2166136261;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    function rnd() { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }
    function finder(x, y) { return x < 7 && y < 7 || x >= n - 7 && y < 7 || x < 7 && y >= n - 7; }
    function finderOn(x, y) {
      var fx = x >= n - 7 ? x - (n - 7) : x, fy = y >= n - 7 ? y - (n - 7) : y;
      return fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4);
    }
    var cells = "";
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (finder(x, y) ? finderOn(x, y) : rnd() > 0.52) cells += '<rect x="' + x * size + '" y="' + y * size + '" width="' + size + '" height="' + size + '"/>';
      }
    }
    return '<svg class="qr" viewBox="0 0 ' + n * size + " " + n * size + '" role="img" aria-label="Mã QR minh họa của thẻ ' + esc(seed) + '" fill="currentColor">' + cells + "</svg>";
  }

  /* ----- Đã có thẻ: hiện thông tin thẻ thay cho form đăng ký ----- */
  function renderCard(card, settings) {
    var box = $("ct-card");
    var pending = card.status === "Chờ duyệt" || isPayment(card.status);
    var tone = card.status === "Hoạt động" ? "ok" : isPayment(card.status) ? "wait" :
      card.status === "Chờ duyệt" ? "review" : "bad";
    var h = card.holder || {};
    var lines = "<dt>Mã thẻ</dt><dd>" + esc(card.id) + "</dd>" +
      '<dt>Trạng thái</dt><dd><span class="card-badge card-badge--' + tone + '">' + esc(card.status) + "</span></dd>";
    if (h.name) lines += "<dt>Chủ thẻ</dt><dd>" + esc(h.name) + "</dd>";
    if (h.readerType) lines += "<dt>Loại bạn đọc</dt><dd>" + esc(h.readerType) + "</dd>";
    if (h.studentCode) lines += "<dt>Mã sinh viên / giảng viên</dt><dd>" + esc(h.studentCode) + "</dd>";
    if (pending && card.requestedAt) lines += "<dt>Ngày gửi yêu cầu</dt><dd>" + Store.fmtDate(card.requestedAt) + "</dd>";
    if (card.pickupUntil) lines += "<dt>Thanh toán trước ngày</dt><dd>" + Store.fmtDate(card.pickupUntil) + "</dd>";
    if (card.issuedAt) lines += "<dt>Ngày cấp</dt><dd>" + Store.fmtDate(card.issuedAt) + "</dd>";
    if (card.expiresAt) lines += "<dt>Hạn sử dụng</dt><dd>" + Store.fmtDate(card.expiresAt) + "</dd>";
    if (card.lockReason) lines += "<dt>Lý do khóa</dt><dd>" + esc(card.lockReason) + "</dd>";
    if (card.status === "Chờ duyệt" && card.reviewNote) lines += "<dt>Cần thủ thư kiểm tra</dt><dd>" + esc(card.reviewNote) + "</dd>";
    if (card.status === "Hoạt động" && card.paidMethod) lines += "<dt>Đã nộp phí</dt><dd>" + esc(card.paidMethod) + "</dd>";
    // Phí chỉ nhắc khi thẻ chưa nhận; thẻ đã hoạt động thì không cần
    if (pending) lines += "<dt>Phí làm thẻ</dt><dd>" + Store.fmtMoney(card.fee || settings.cardFee) + "</dd>";

    var steps = "";
    if (pending) {
      var idx = stepIndex(card.status);
      steps = '<ol class="card-steps" aria-label="Các bước làm thẻ">' + STEPS.map(function (s, i) {
        var cls = i < idx ? "is-done" : i === idx ? "is-current" : "";
        return '<li class="' + cls + '"' + (i === idx ? ' aria-current="step"' : "") + '><span class="card-step-name">' +
          esc(s.key) + '</span><span class="card-step-note">' + esc(s.note) + "</span></li>";
      }).join("") + "</ol>";
    }
    box.innerHTML = steps +
      '<div class="card-view">' +
      (card.hasQr ? '<div class="card-qr">' + fakeQr(card.id) + '<span class="card-qr-note">Mã QR minh họa, đưa thủ thư quét khi mượn sách</span></div>' : "") +
      '<dl class="account-dl">' + lines + "</dl></div>" +
      '<p class="account-note">' + esc(card.meaning) + "</p>" +
      (isPayment(card.status) ? payPanel(card, settings) : "");
    var payBtn = $("ct-pay-btn");
    if (payBtn) payBtn.addEventListener("click", function () { pay(card.id, payBtn); });
  }

  /* ----- Thanh toán phí thẻ (bản demo: giả lập ngân hàng báo đã nhận tiền) ----- */
  function payPanel(card, settings) {
    var fee = Store.fmtMoney(card.fee || settings.cardFee);
    return '<section class="ct-pay" aria-labelledby="ct-pay-title">' +
      '<h3 class="ct-pay-title" id="ct-pay-title">Thanh toán phí làm thẻ</h3>' +
      '<div class="ct-pay-body">' + '<div class="card-qr">' + fakeQr("PAY-" + card.id) + "</div>" +
      '<dl class="account-dl">' +
      "<dt>Số tiền</dt><dd><strong>" + fee + "</strong></dd>" +
      '<dt>Nội dung chuyển khoản</dt><dd><code>PHITHE ' + esc(card.id) + "</code></dd>" +
      (card.pickupUntil ? "<dt>Hạn thanh toán</dt><dd>" + Store.fmtDate(card.pickupUntil) + "</dd>" : "") +
      "</dl></div>" +
      '<p class="ct-pay-demo"><strong>Chế độ demo:</strong> đồ án không kết nối ngân hàng thật. Bấm nút bên dưới để giả lập ' +
      "ngân hàng báo đã nhận tiền; hệ thống sẽ tự kích hoạt thẻ. Bản thật dùng mã VietQR và dịch vụ báo biến động số dư " +
      "(SePay, Casso) để tự xác nhận.</p>" +
      '<button type="button" class="btn btn-primary" id="ct-pay-btn">Thanh toán ' + fee + " (giả lập)</button>" +
      '<p class="account-note mt-2">Hoặc nộp tiền mặt tại quầy thư viện, thủ thư thu phí và kích hoạt thẻ ngay.</p>' +
      "</section>";
  }

  async function pay(cardId, btn) {
    btn.disabled = true;
    btn.textContent = "Đang xử lý thanh toán…";
    var res = await window.HoSo.payCardDemo(cardId);
    if (!res.ok) {
      btn.disabled = false;
      btn.textContent = "Thử thanh toán lại";
      showAlert("error", res.msg);
      return;
    }
    await refresh();
    showAlert("success", res.msg);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function refresh() {
    var st = await window.HoSo.getCardState();
    if (!st.ok) { showAlert("error", st.msg); return; }
    var card = st.data.card;
    $("ct-fee").textContent = Store.fmtMoney(st.data.settings.cardFee);
    renderStatus(card);
    statusOpen.hidden = true; // thông tin thẻ đã hiện ngay trên trang
    if (card) {
      $("ct-title").textContent = "Thẻ thư viện của tôi";
      $("ct-lead").textContent = card.status === "Hoạt động"
        ? "Thẻ đang hoạt động. Mang thẻ hoặc mã QR đến quầy khi mượn, trả sách."
        : "Theo dõi trạng thái yêu cầu thẻ của bạn.";
      $("ct-form-title").textContent = "Thông tin thẻ";
      $("ct-fee-row").hidden = true;
      $("ct-locked").hidden = true;
      form.hidden = true;
      renderCard(card, st.data.settings);
      $("ct-card").hidden = false;
    } else {
      $("ct-card").hidden = true;
      $("ct-fee-row").hidden = false;
      form.hidden = false;
      prefill(st.data.user);
    }
  }

  /* ----- Ảnh (không bắt buộc): thu nhỏ để vừa localStorage ----- */
  $("ct-photo").addEventListener("change", function () {
    setError("photo", "");
    photoData = "";
    $("ct-photo-preview").hidden = true;
    var file = this.files && this.files[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { setError("photo", "Chỉ nhận ảnh JPG, PNG hoặc WebP."); this.value = ""; return; }
    if (file.size > 5 * 1024 * 1024) { setError("photo", "Ảnh tối đa 5 MB."); this.value = ""; return; }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 240;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        photoData = canvas.toDataURL("image/jpeg", 0.8);
        var prev = $("ct-photo-preview");
        prev.src = photoData;
        prev.hidden = false;
      };
      img.onerror = function () { setError("photo", "Không đọc được ảnh này."); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    clearAlert();
    clearErrors();
    var res = await window.HoSo.requestCard({
      name: $("ct-name").value,
      birthDate: $("ct-birthDate").value,
      gender: $("ct-gender").value,
      hometown: $("ct-hometown").value,
      phone: $("ct-phone").value,
      studentCode: $("ct-studentCode").value,
      readerType: $("ct-readerType").value,
      photo: photoData
    });
    if (!res.ok) {
      if (res.data && res.data.errors) showErrors(res.data.errors);
      showAlert("error", res.msg);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    await refresh();
    showAlert("success", res.msg);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  refresh();
  });
})();
