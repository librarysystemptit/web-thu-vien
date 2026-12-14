/* Trang quên mật khẩu (quen-mat-khau.html): 3 bước nhập email/SĐT → nhập mã → đặt mật khẩu mới.
   Chỉ xử lý giao diện, nghiệp vụ nằm trong TaiKhoan (js/services/tai-khoan.js). */
(function () {
  "use strict";
  if (!window.TaiKhoan) return;
  window.__forgotReady = true; // báo cho các form biết script đã nạp đủ (xem thuộc tính onsubmit trong quen-mat-khau.html)
  function $(id) { return document.getElementById(id); }

  var steps = { 1: $("fp-step1"), 2: $("fp-step2"), 3: $("fp-step3"), 4: $("fp-done") };
  var bars = document.querySelectorAll("[data-steps] li");
  var alertBox = $("fp-alert");
  var identInput = $("fp-ident"), codeInput = $("fp-code"), passInput = $("fp-pass"), pass2Input = $("fp-pass2");
  var demoBox = $("fp-demo"), demoCode = $("fp-demo-code"), demoMeta = $("fp-demo-meta");
  var resendBtn = $("fp-resend"), backBtn = $("fp-back");
  var sentNote = $("fp-sent");
  var ident = "", ticket = null, timer = null;

  function showAlert(type, text) {
    alertBox.className = "auth-alert auth-alert--" + type;
    alertBox.textContent = text;
    alertBox.hidden = false;
  }
  function clearAlert() { alertBox.hidden = true; alertBox.textContent = ""; }
  function setError(input, msg) {
    var err = $(input.id + "-error");
    if (err) err.textContent = msg || "";
    input.classList.toggle("is-invalid", !!msg);
    input.setAttribute("aria-invalid", msg ? "true" : "false");
  }
  function clearErrors() { [identInput, codeInput, passInput, pass2Input].forEach(function (i) { setError(i, ""); }); }

  function go(n) {
    clearAlert();
    clearErrors();
    Object.keys(steps).forEach(function (k) { steps[k].hidden = String(k) !== String(n); });
    Array.prototype.forEach.call(bars, function (li, i) {
      li.classList.toggle("is-done", n === 4 || i < n - 1);
      li.classList.toggle("is-current", n !== 4 && i === n - 1);
    });
    var focusEl = { 1: identInput, 2: codeInput, 3: passInput, 4: $("fp-done-title") }[n];
    if (focusEl) focusEl.focus();
  }

  function showDemo(demo) {
    if (demo) {
      demoCode.textContent = demo.code;
      demoMeta.textContent = "Đây là tài khoản demo dùng email giả nên mã được hiện tại đây để giảng viên kiểm thử. " +
        "Trong hệ thống thật, mã được gửi qua " + demo.channel + ". Mã có hiệu lực " + demo.minutes + " phút.";
      demoBox.hidden = false;
    } else {
      demoBox.hidden = true;
      demoCode.textContent = "";
    }
  }

  function startCountdown(seconds) {
    window.clearInterval(timer);
    var left = seconds;
    function paint() {
      resendBtn.disabled = left > 0;
      resendBtn.textContent = left > 0 ? "Gửi lại mã (" + left + " giây)" : "Gửi lại mã";
    }
    paint();
    timer = window.setInterval(function () {
      left -= 1;
      paint();
      if (left <= 0) window.clearInterval(timer);
    }, 1000);
  }

  // Bước 1: gửi mã
  steps[1].addEventListener("submit", async function (e) {
    e.preventDefault();
    clearAlert();
    setError(identInput, "");
    var res = await TaiKhoan.requestCode(identInput.value);
    if (!res.ok) { setError(identInput, res.msg); identInput.focus(); return; }
    ident = identInput.value.trim();
    ticket = null;
    codeInput.value = "";
    sentNote.textContent = res.msg;
    showDemo(res.data.demo);
    go(2);
    startCountdown(res.data.wait);
  });

  // Gửi lại mã
  resendBtn.addEventListener("click", async function () {
    clearAlert();
    var res = await TaiKhoan.requestCode(ident);
    if (!res.ok) {
      showAlert("error", res.msg);
      if (res.data && res.data.wait) startCountdown(res.data.wait);
      return;
    }
    codeInput.value = "";
    setError(codeInput, "");
    showDemo(res.data.demo);
    startCountdown(res.data.wait);
    showAlert("info", "Đã gửi lại mã. Mã cũ không còn hiệu lực.");
  });

  backBtn.addEventListener("click", function () {
    window.clearInterval(timer);
    ticket = null;
    showDemo(null);
    go(1);
  });

  // Bước 2: kiểm tra mã
  steps[2].addEventListener("submit", async function (e) {
    e.preventDefault();
    clearAlert();
    setError(codeInput, "");
    var res = await TaiKhoan.verifyCode(ident, codeInput.value);
    if (!res.ok) { setError(codeInput, res.msg); codeInput.focus(); return; }
    ticket = res.data.ticket;
    window.clearInterval(timer);
    showDemo(null);
    passInput.value = "";
    pass2Input.value = "";
    go(3);
  });

  // Bước 3: đặt mật khẩu mới
  steps[3].addEventListener("submit", async function (e) {
    e.preventDefault();
    clearAlert();
    setError(passInput, "");
    setError(pass2Input, "");
    var res = await TaiKhoan.resetPassword(ticket, passInput.value, pass2Input.value);
    if (!res.ok) {
      if (res.field === "password") { setError(passInput, res.msg); passInput.focus(); return; }
      if (res.field === "confirm") { setError(pass2Input, res.msg); pass2Input.focus(); return; }
      ticket = null;
      go(1);
      showAlert("error", res.msg);
      return;
    }
    ticket = null;
    passInput.value = "";
    pass2Input.value = "";
    go(4);
  });
})();
