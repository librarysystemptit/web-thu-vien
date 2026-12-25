/* Trang đăng nhập: xác thực qua Supabase Auth. */
(function () {
  "use strict";
  var form = document.getElementById("login-form");
  if (!form || !window.Auth) return;
  window.__authReady = true;

  var email = document.getElementById("login-email");
  var pass = document.getElementById("login-password");
  var alertBox = document.getElementById("login-alert");
  var forgot = document.getElementById("forgot-link");
  var loggedBox = document.getElementById("logged-in");
  var submitBtn = form.querySelector('button[type="submit"]');

  function showAlert(type, text) {
    alertBox.className = "auth-alert auth-alert--" + type;
    alertBox.textContent = text;
    alertBox.hidden = false;
  }
  function clearAlert() { alertBox.hidden = true; alertBox.textContent = ""; }
  /* Tài khoản bị khóa: báo lỗi, khóa luôn ô mật khẩu cũ, gợi ý đường liên hệ */
  function showLocked(text) {
    showAlert("error", text);
    var link = document.createElement("a");
    link.href = "lien-he.html?van-de=tai-khoan";
    link.textContent = " Liên hệ thư viện.";
    alertBox.appendChild(link);
    alertBox.focus();
  }
  function mark(element, invalid) {
    element.classList.toggle("is-invalid", invalid);
    element.setAttribute("aria-invalid", invalid ? "true" : "false");
  }
  function destination(fallback) {
    var next = new URLSearchParams(window.location.search).get("next");
    if (!next) return fallback;
    try {
      var target = new URL(next, window.location.href);
      if (target.origin === window.location.origin) return target.href;
    } catch (error) {
      return fallback;
    }
    return fallback;
  }

  window.Auth.ready.then(function () {
    var blocked = window.Auth.takeBlockedMessage && window.Auth.takeBlockedMessage();
    if (blocked) showLocked(blocked);
    if (window.Auth.getInitializationError()) {
      showAlert("error", "Không thể khôi phục phiên đăng nhập từ Supabase. Vui lòng kiểm tra kết nối và đăng nhập lại.");
    }
    var current = window.Auth.current();
    if (!current || !loggedBox) return;
    loggedBox.querySelector("[data-logged-name]").textContent =
      "Bạn đang đăng nhập với tài khoản " + current.name + ".";
    loggedBox.querySelector("[data-home]").setAttribute("href", window.Auth.homeFor(current.role));
    loggedBox.querySelector("[data-logout]").addEventListener("click", async function () {
      var logout = await window.Auth.logout();
      if (!logout.ok) showAlert("error", logout.msg);
      else window.location.reload();
    });
    loggedBox.hidden = false;
  });

  if (!window.Supabase.isConfigured()) {
    showAlert("info", "Trang chưa kết nối Supabase. Hãy điền project URL và anon/publishable key trong js/supabase-config.js.");
  }

  /* Đăng nhập nhanh bằng tài khoản demo (supabase/seed/demo_accounts.sql) */
  var DEMO_ACCOUNTS = {
    bandoc: { email: "a.tv@student.school.edu.vn", password: "Docgia@123" },
    thuthu: { email: "hoa.nt@school.edu.vn", password: "Thuthu@123" },
    admin: { email: "admin@school.edu.vn", password: "Admin@123" }
  };
  var quickButtons = Array.prototype.slice.call(document.querySelectorAll("[data-demo-login]"));
  function setQuickDisabled(value) {
    quickButtons.forEach(function (button) { button.disabled = value; });
  }
  quickButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      var account = DEMO_ACCOUNTS[button.getAttribute("data-demo-login")];
      if (!account || submitBtn.disabled) return;
      email.value = account.email;
      pass.value = account.password;
      if (typeof form.requestSubmit === "function") form.requestSubmit();
      else form.dispatchEvent(new Event("submit", { cancelable: true }));
    });
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    clearAlert();
    mark(email, false);
    mark(pass, false);
    forgot.classList.remove("is-highlight");
    if (!email.value.trim() || !pass.value) {
      showAlert("error", "Vui lòng nhập đầy đủ email và mật khẩu.");
      mark(email, !email.value.trim());
      mark(pass, !pass.value);
      (!email.value.trim() ? email : pass).focus();
      return;
    }

    submitBtn.disabled = true;
    setQuickDisabled(true);
    var response = await window.Auth.login(email.value, pass.value);
    submitBtn.disabled = false;
    setQuickDisabled(false);
    if (!response.ok) {
      if (response.locked || /đã bị khóa nên|ngừng sử dụng/.test(response.msg)) {
        showLocked(response.msg);
        pass.value = "";
        return;
      }
      showAlert("error", response.msg);
      if (/chưa được kích hoạt/.test(response.msg)) {
        var link = document.createElement("a");
        link.href = "dang-ky.html?kich-hoat=" + encodeURIComponent(email.value.trim().toLowerCase());
        link.textContent = window.TaiKhoan && window.TaiKhoan.isDemoEmail(email.value)
          ? " Kích hoạt ngay (tài khoản demo: mã hiện trên màn hình)."
          : " Nhập mã kích hoạt.";
        alertBox.appendChild(link);
      }
      if (/không đúng/.test(response.msg)) {
        mark(email, true);
        mark(pass, true);
        forgot.classList.add("is-highlight");
      }
      pass.value = "";
      pass.focus();
      return;
    }

    showAlert("success", "Đăng nhập thành công. Đang chuyển trang…");
    submitBtn.disabled = true;
    setQuickDisabled(true);
    window.setTimeout(function () {
      window.location.href = response.mustChangePassword ? response.home : destination(response.home);
    }, 600);
  });
})();
