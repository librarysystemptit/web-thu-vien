/* Trang tham-so.html (quản trị viên): thiết lập quy định và tham số hệ thống (RPC settings_get, settings_save, settings_reset). */
(function () {
  "use strict";

  var C = window.CONST;
  var AS = window.AdminServices;
  var $ = function (id) { return document.getElementById(id); };
  var list = [];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(n) { return Number(n).toLocaleString("vi-VN"); }
  function alertBox(ok, text) {
    var box = $("ts2-alert");
    box.className = "qlt-alert qlt-alert--" + (ok ? "ok" : "error");
    box.textContent = text;
    box.hidden = !text;
    if (text) box.scrollIntoView({ block: "nearest" });
  }

  function render() {
    var groups = [];
    list.forEach(function (s) {
      var g = groups.filter(function (x) { return x.name === s.group; })[0];
      if (!g) groups.push(g = { name: s.group, items: [] });
      g.items.push(s);
    });
    $("ts2-groups").innerHTML = groups.map(function (g) {
      return '<section class="qlt-card mb-3"><h2 class="bc-h3">' + esc(g.name) + "</h2>" + g.items.map(function (s) {
        return '<div class="qt-set-row"><label for="set-' + s.key + '"><span class="qlt-name">' + esc(s.label) + "</span>" +
          '<span class="qt-set-hint">Từ ' + num(s.min) + " đến " + num(s.max) + " · mặc định " + num(s["default"]) + "</span>" +
          '<span class="qt-err" id="set-' + s.key + '-err"></span></label>' +
          '<div class="input-group"><input class="form-control" type="number" inputmode="numeric" id="set-' + s.key + '" data-key="' + s.key + '" min="' + s.min +
          '" max="' + s.max + '" step="1" value="' + Number(s.value) + '"><span class="input-group-text">' + esc(s.unit) + "</span></div></div>";
      }).join("") + "</section>";
    }).join("");
  }

  async function load() {
    var res = await AS.settings();
    if (!res.ok) { alertBox(false, res.msg); return; }
    list = res.data;
    render();
  }

  async function submit(e) {
    e.preventDefault();
    var values = {}, bad = false;
    list.forEach(function (s) {
      var input = $("set-" + s.key), raw = input.value.trim(), v = Number(raw), msg = "";
      if (raw === "" || !Number.isInteger(v)) msg = "Phải là số nguyên.";
      else if (v < s.min || v > s.max) msg = "Phải từ " + num(s.min) + " đến " + num(s.max) + ".";
      $("set-" + s.key + "-err").textContent = msg;
      input.classList.toggle("is-invalid", !!msg);
      if (msg) bad = true;
      values[s.key] = v;
    });
    if (!bad && values.damage_light_min > values.damage_light_max) {
      $("set-damage_light_min-err").textContent = "Không được lớn hơn mức cao nhất.";
      bad = true;
    }
    if (bad) { alertBox(false, "Vui lòng kiểm tra lại các giá trị được đánh dấu."); return; }
    var res = await AS.saveSettings(values);
    alertBox(res.ok, res.msg);
    if (res.ok) { list = res.data.settings; render(); }
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== C.ROLE.ADMIN || user.status !== C.USER_STATUS.ACTIVE) { $("ts2-denied").hidden = false; return; }
    $("ts2-root").hidden = false;
    $("ts2-form").addEventListener("submit", submit);
    $("ts2-cancel").addEventListener("click", function () { render(); alertBox(true, "Đã hủy các thay đổi chưa lưu."); });
    $("ts2-default").addEventListener("click", async function () {
      if (!window.confirm("Đưa mọi tham số về giá trị mặc định?")) return;
      var res = await AS.resetSettings();
      alertBox(res.ok, res.msg);
      if (res.ok) { list = res.data; render(); }
    });
    load();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
