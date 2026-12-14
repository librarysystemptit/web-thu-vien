/* Trang doi-mat-khau.html: mọi vai trò tự đổi mật khẩu theo quy tắc mục 1. */
(function () {
  "use strict";

  if (!window.HoSo || !window.Auth) return;
  window.Auth.ready.then(function () {
  var user = window.Auth.requireRole([window.CONST.ROLE.READER, window.CONST.ROLE.LIBRARIAN, window.CONST.ROLE.ADMIN], "dang-nhap.html?next=doi-mat-khau.html");
  if (!user) return;

  var $ = function (id) { return document.getElementById(id); };

  function setError(name, msg) {
    var input = $("pw-" + name);
    var out = $("pw-" + name + "-error");
    if (out) out.textContent = msg || "";
    if (input) {
      input.classList.toggle("is-invalid", !!msg);
      input.setAttribute("aria-invalid", msg ? "true" : "false");
    }
  }

  function showAlert(type, msg) {
    var alertBox = $("pw-alert");
    alertBox.className = "auth-alert auth-alert--" + type;
    alertBox.textContent = msg;
    alertBox.hidden = false;
  }

  $("pw-form").addEventListener("submit", async function (event) {
    event.preventDefault();
    $("pw-alert").hidden = true;
    ["current", "next", "confirm"].forEach(function (name) { setError(name, ""); });
    var result = await window.HoSo.changePassword({
      current: $("pw-current").value,
      next: $("pw-next").value,
      confirm: $("pw-confirm").value
    });
    if (!result.ok) {
      var errors = (result.data && result.data.errors) || {};
      ["current", "next", "confirm"].forEach(function (name) { setError(name, errors[name]); });
      showAlert("error", result.msg);
      return;
    }
    $("pw-form").reset();
    showAlert("success", result.msg);
  });
  });
})();
