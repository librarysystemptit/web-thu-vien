(function () {
  "use strict";

  var card = document.querySelector("[data-auth-card]");
  var registerForm = document.getElementById("register-form");
  if (!window.TaiKhoan) return;

  if (!card || !registerForm) {
    initStandaloneRegistration();
    return;
  }
  window.__registerReady = true;

  var panels = document.querySelectorAll("[data-auth-panel]");
  var promoViews = document.querySelectorAll("[data-promo-view]");
  var nameInput = document.getElementById("register-name");
  var emailInput = document.getElementById("register-email");
  var passwordInput = document.getElementById("register-password");
  var confirmInput = document.getElementById("register-confirm");
  var codeInput = document.getElementById("register-code");
  var details = registerForm.querySelector("[data-register-details]");
  var activation = registerForm.querySelector("[data-register-activation]");
  var success = registerForm.querySelector("[data-register-success]");
  var activationEmail = registerForm.querySelector("[data-activation-email]");
  var demoBox = registerForm.querySelector("[data-activation-demo]");
  var demoCode = registerForm.querySelector("[data-activation-code]");
  var alertBox = document.getElementById("register-alert");
  var resendButton = registerForm.querySelector("[data-resend-code]");
  var backButton = registerForm.querySelector("[data-register-back]");
  var pendingEmail = "";
  var countdownTimer = null;

  function setMode(mode, moveFocus) {
    var registering = mode === "register";
    var focused = document.activeElement;
    if (moveFocus && focused && card.contains(focused)) focused.blur();

    card.classList.toggle("is-register", registering);
    Array.prototype.forEach.call(panels, function (panel) {
      var active = panel.getAttribute("data-auth-panel") === mode;
      panel.setAttribute("aria-hidden", active ? "false" : "true");
      if (active) panel.removeAttribute("inert");
      else panel.setAttribute("inert", "");
    });
    Array.prototype.forEach.call(promoViews, function (view) {
      var active = view.getAttribute("data-promo-view") === mode;
      view.hidden = !active;
      view.setAttribute("aria-hidden", active ? "false" : "true");
      view.classList.toggle("is-entering", active);
      if (active) {
        window.setTimeout(function () { view.classList.remove("is-entering"); }, 650);
      }
    });
    if (moveFocus) {
      window.requestAnimationFrame(function () {
        (registering ? nameInput : emailInput).focus();
      });
    }
  }

  Array.prototype.forEach.call(document.querySelectorAll("[data-auth-mode]"), function (button) {
    button.addEventListener("click", function () {
      setMode(button.getAttribute("data-auth-mode"), true);
    });
  });

  function setError(input, message) {
    var error = document.getElementById(input.id + "-error");
    if (error) error.textContent = message || "";
    input.classList.toggle("is-invalid", !!message);
    input.setAttribute("aria-invalid", message ? "true" : "false");
  }

  function clearFieldErrors() {
    [nameInput, emailInput, passwordInput, confirmInput, codeInput].forEach(function (input) {
      if (input) setError(input, "");
    });
  }

  function showAlert(type, message) {
    alertBox.className = "auth-alert auth-alert--" + type;
    alertBox.textContent = message;
    alertBox.hidden = false;
  }

  function clearAlert() {
    alertBox.hidden = true;
    alertBox.textContent = "";
  }

  function showDemo(demo) {
    if (!demoBox || !demoCode) return;
    demoBox.hidden = !demo;
    demoCode.textContent = demo ? demo.code : "";
  }

  function startCountdown(seconds) {
    window.clearInterval(countdownTimer);
    var remaining = seconds;
    function update() {
      resendButton.disabled = remaining > 0;
      resendButton.textContent = remaining > 0 ? "Gửi lại mã (" + remaining + " giây)" : "Gửi lại mã";
    }
    update();
    countdownTimer = window.setInterval(function () {
      remaining -= 1;
      update();
      if (remaining <= 0) window.clearInterval(countdownTimer);
    }, 1000);
  }

  registerForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    clearAlert();

    if (!activation.hidden) {
      setError(codeInput, "");
      var activationResult = await TaiKhoan.activate(pendingEmail, codeInput.value);
      if (!activationResult.ok) {
        setError(codeInput, activationResult.msg);
        codeInput.focus();
        return;
      }
      window.clearInterval(countdownTimer);
      activation.hidden = true;
      success.hidden = false;
      return;
    }

    if (success.hidden === false) return;
    clearFieldErrors();
    var result = await TaiKhoan.register(nameInput.value, emailInput.value, passwordInput.value, confirmInput.value);
    if (!result.ok) {
      var invalidInput = {
        name: nameInput,
        email: emailInput,
        password: passwordInput,
        confirm: confirmInput
      }[result.field];
      if (invalidInput) {
        setError(invalidInput, result.msg);
        invalidInput.focus();
      } else {
        showAlert("error", result.msg);
      }
      return;
    }

    if (!result.data.needsConfirmation) {
      details.hidden = true;
      success.hidden = false;
      return;
    }

    pendingEmail = result.data.email;
    activationEmail.textContent = pendingEmail;
    showDemo(result.data.demo || null);
    details.hidden = true;
    activation.hidden = false;
    codeInput.value = "";
    startCountdown(result.data.wait || 60);
    codeInput.focus();
  });

  resendButton.addEventListener("click", async function () {
    clearAlert();
    setError(codeInput, "");
    var result = await TaiKhoan.requestCode(pendingEmail, "activate");
    if (!result.ok) {
      showAlert("error", result.msg);
      if (result.data && result.data.wait) startCountdown(result.data.wait);
      return;
    }
    showDemo(result.data.demo);
    startCountdown(result.data.wait);
    showAlert("success", result.msg);
  });

  backButton.addEventListener("click", function () {
    clearAlert();
    setError(codeInput, "");
    activation.hidden = true;
    details.hidden = false;
    codeInput.value = "";
    nameInput.focus();
  });

  var search = new URLSearchParams(window.location.search);
  setMode(search.get("mode") === "register" ? "register" : "login", false);

  function initStandaloneRegistration() {
    var form = document.getElementById("rg-form");
    if (!form) return;
    window.__registerReady = true;
    var name = document.getElementById("rg-name");
    var email = document.getElementById("rg-email");
    var password = document.getElementById("rg-pass");
    var confirm = document.getElementById("rg-pass2");
    var studentCode = document.getElementById("rg-code");
    var activationEmail = document.getElementById("ac-email");
    var code = document.getElementById("ac-code");
    var activationForm = document.getElementById("ac-verify");
    var sendForm = document.getElementById("ac-send");
    var done = document.getElementById("rg-done");
    var alertBox = document.getElementById("rg-alert");
    var pendingEmail = "";
    var timer = null;

    function errorFor(input, message) {
      var error = document.getElementById(input.id + "-error");
      if (error) error.textContent = message || "";
      input.classList.toggle("is-invalid", !!message);
      input.setAttribute("aria-invalid", message ? "true" : "false");
    }
    function alert(type, message) {
      alertBox.className = "auth-alert auth-alert--" + type;
      alertBox.textContent = message;
      alertBox.hidden = false;
    }
    function clearAlert() { alertBox.hidden = true; alertBox.textContent = ""; }
    var demoBox = document.getElementById("ac-demo");
    var demoCode = document.getElementById("ac-demo-code");
    function showDemo(demo) {
      if (!demoBox || !demoCode) return;
      demoBox.hidden = !demo;
      demoCode.textContent = demo ? demo.code : "";
    }
    function showActivation(value, demo) {
      pendingEmail = value;
      document.getElementById("ac-sent").textContent = demo
        ? "Tài khoản demo " + pendingEmail + ": nhập mã 6 chữ số hiện bên dưới để kích hoạt."
        : "Mã xác thực đã được gửi đến " + pendingEmail + ". Hãy kiểm tra hộp thư và nhập mã 6 chữ số.";
      showDemo(demo || null);
      activationForm.hidden = false;
      sendForm.hidden = true;
      form.hidden = true;
      code.value = "";
      code.focus();
    }
    function startCountdown(seconds) {
      window.clearInterval(timer);
      var remaining = seconds;
      var resend = document.getElementById("ac-resend");
      function update() {
        resend.disabled = remaining > 0;
        resend.textContent = remaining > 0 ? "Gửi lại mã (" + remaining + " giây)" : "Gửi lại mã";
      }
      update();
      timer = window.setInterval(function () {
        remaining -= 1;
        update();
        if (remaining <= 0) window.clearInterval(timer);
      }, 1000);
    }

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearAlert();
      [name, email, password, confirm, studentCode].forEach(function (input) { errorFor(input, ""); });
      var result = await TaiKhoan.register(name.value, email.value, password.value, confirm.value, studentCode.value);
      if (!result.ok) {
        var invalid = { name: name, email: email, password: password, confirm: confirm }[result.field];
        if (invalid) {
          errorFor(invalid, result.msg);
          invalid.focus();
        } else alert("error", result.msg);
        return;
      }
      if (!result.data.needsConfirmation) {
        form.hidden = true;
        done.hidden = false;
        return;
      }
      showActivation(result.data.email, result.data.demo);
      startCountdown(result.data.wait || 60);
    });

    sendForm.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearAlert();
      errorFor(activationEmail, "");
      var result = await TaiKhoan.requestCode(activationEmail.value, "activate");
      if (!result.ok) {
        errorFor(activationEmail, result.msg);
        activationEmail.focus();
        return;
      }
      showActivation(activationEmail.value.trim().toLowerCase(), result.data.demo);
      startCountdown(result.data.wait);
    });

    activationForm.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearAlert();
      errorFor(code, "");
      var result = await TaiKhoan.activate(pendingEmail, code.value);
      if (!result.ok) {
        errorFor(code, result.msg);
        code.focus();
        return;
      }
      window.clearInterval(timer);
      showDemo(null);
      activationForm.hidden = true;
      done.hidden = false;
    });

    document.getElementById("ac-resend").addEventListener("click", async function () {
      clearAlert();
      var result = await TaiKhoan.requestCode(pendingEmail, "activate");
      if (!result.ok) {
        alert("error", result.msg);
        return;
      }
      showDemo(result.data.demo);
      startCountdown(result.data.wait);
      alert("success", result.msg);
    });

    document.getElementById("rg-to-activate").addEventListener("click", function () {
      form.hidden = true;
      activationForm.hidden = true;
      sendForm.hidden = false;
      activationEmail.focus();
    });
    var activateParam = new URLSearchParams(window.location.search).get("kich-hoat");
    if (activateParam) {
      form.hidden = true;
      activationForm.hidden = true;
      sendForm.hidden = false;
      activationEmail.value = activateParam;
      if (TaiKhoan.isDemoEmail(activateParam)) {
        if (sendForm.requestSubmit) sendForm.requestSubmit();
        else sendForm.dispatchEvent(new Event("submit", { cancelable: true }));
      } else activationEmail.focus();
    }
    document.getElementById("ac-back-register").addEventListener("click", function () {
      sendForm.hidden = true;
      form.hidden = false;
      name.focus();
    });
    document.getElementById("ac-back").addEventListener("click", function () {
      window.clearInterval(timer);
      showDemo(null);
      activationForm.hidden = true;
      sendForm.hidden = false;
      activationEmail.value = pendingEmail;
      activationEmail.focus();
    });
  }
})();
