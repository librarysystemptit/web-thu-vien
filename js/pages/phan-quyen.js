/* Trang phan-quyen.html (quản trị viên): ma trận quyền theo nhóm và điều chỉnh riêng cho từng tài khoản. */
(function () {
  "use strict";

  var C = window.CONST;
  var AS = window.AdminServices;
  var $ = function (id) { return document.getElementById(id); };
  var data = null;
  var tab = "thuthu";
  var ACTIONS = [["view", "Xem", "viewLabel"], ["edit", "Thêm / Sửa", "editLabel"], ["approve", "Xóa / Duyệt", "approveLabel"]];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function alertBox(ok, text) {
    var box = $("pq-alert");
    box.className = "qlt-alert qlt-alert--" + (ok ? "ok" : "error");
    box.textContent = text;
    box.hidden = !text;
  }
  function modulesOf(role) { return data.modules.filter(function (m) { return m.role === role; }); }
  function roleRow(role, module) {
    return data.roles.filter(function (r) { return r.role === role && r.module === module; })[0] ||
      { view: true, edit: true, approve: true };
  }

  /* Vẽ ma trận; values: { module: {view, edit, approve} } */
  function matrix(table, role, values, prefix) {
    var rows = modulesOf(role).map(function (m) {
      var v = values[m.module] || {};
      return "<tr><td><span class=\"qlt-name\">" + esc(m.label) + "</span></td>" + ACTIONS.map(function (a) {
        if (!m[a[2]]) return '<td><span class="qt-locked">Không áp dụng</span></td>';
        var id = prefix + "-" + m.module + "-" + a[0];
        return '<td><input type="checkbox" id="' + id + '" data-module="' + m.module + '" data-action="' + a[0] + '"' + (v[a[0]] ? " checked" : "") +
          (a[0] !== "view" && !v.view ? " disabled" : "") + '><label class="qt-cell-label" for="' + id + '">' + esc(m[a[2]]) + "</label></td>";
      }).join("") + "</tr>";
    }).join("");
    var admin = '<tr class="qt-admin-row"><td><span class="qlt-name">Quyền hệ thống</span><span class="qlt-sub">Tài khoản, phân quyền, tham số, báo cáo tổng hợp, sao lưu</span></td>' +
      '<td colspan="3"><span class="qt-locked">Chỉ quản trị viên (không cấp cho nhóm khác)</span></td></tr>';
    table.innerHTML = '<thead><tr><th scope="col">Mục chức năng</th>' + ACTIONS.map(function (a) { return '<th scope="col">' + a[1] + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows + (role === "thuthu" ? admin : "") + "</tbody>";
  }
  function readMatrix(table) {
    var out = {};
    table.querySelectorAll("input[data-module]").forEach(function (cb) {
      var m = cb.getAttribute("data-module");
      out[m] = out[m] || { view: false, edit: false, approve: false };
      out[m][cb.getAttribute("data-action")] = cb.checked && !cb.disabled;
    });
    return out;
  }
  function linkView(table) {
    table.addEventListener("change", function (e) {
      var cb = e.target;
      if (cb.getAttribute("data-action") !== "view") return;
      table.querySelectorAll('input[data-module="' + cb.getAttribute("data-module") + '"]').forEach(function (x) {
        if (x !== cb) { x.disabled = !cb.checked; if (!cb.checked) x.checked = false; }
      });
    });
  }

  function renderGroup() {
    var role = tab;
    $("pq-group-title").textContent = "Quyền của nhóm " + (role === "thuthu" ? "Thủ thư" : "Bạn đọc");
    var values = {};
    modulesOf(role).forEach(function (m) { values[m.module] = roleRow(role, m.module); });
    matrix($("pq-matrix"), role, values, "g");
  }

  function renderUser() {
    var sel = $("pq-account");
    var current = sel.value;
    sel.innerHTML = '<option value="">Chọn tài khoản</option>' + data.accounts.map(function (a) {
      return '<option value="' + a.id + '">' + esc(a.name) + " · " + esc(a.email) + " (" + (a.role === "thuthu" ? "Thủ thư" : "Bạn đọc") + ")</option>";
    }).join("");
    sel.value = current;
    var map = {};
    data.users.forEach(function (u) { (map[u.userId] = map[u.userId] || { name: u.name, email: u.email, role: u.role, mods: [] }).mods.push(u); });
    var ids = Object.keys(map);
    $("pq-overrides").innerHTML = ids.length ? '<ul class="mq-held">' + ids.map(function (id) {
      var u = map[id];
      return "<li><strong>" + esc(u.name) + '</strong> <span class="qlt-sub qt-inline">' + esc(u.email) + "</span> " +
        '<button class="btn btn-outline-ink btn-sm" type="button" data-pick="' + id + '">Xem, sửa</button></li>';
    }).join("") + "</ul>" : '<p class="qlt-sub">Chưa có tài khoản nào được điều chỉnh riêng.</p>';
    pickUser();
  }

  function pickUser() {
    var id = $("pq-account").value;
    $("pq-user-body").hidden = !id;
    if (!id) return;
    var acc = data.accounts.filter(function (a) { return a.id === id; })[0];
    var own = data.users.filter(function (u) { return u.userId === id; });
    var values = {};
    modulesOf(acc.role).forEach(function (m) {
      var o = own.filter(function (u) { return u.module === m.module; })[0];
      values[m.module] = o || roleRow(acc.role, m.module);
    });
    $("pq-user-source").textContent = own.length
      ? "Tài khoản này đang dùng quyền riêng."
      : "Tài khoản này đang dùng quyền của nhóm " + (acc.role === "thuthu" ? "Thủ thư" : "Bạn đọc") + ". Đánh dấu lại rồi lưu để tạo quyền riêng.";
    $("pq-user-clear").disabled = !own.length;
    matrix($("pq-user-matrix"), acc.role, values, "u");
  }

  function show() {
    document.querySelectorAll("[data-tab]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === tab)); });
    $("pq-group").hidden = tab === "user";
    $("pq-user").hidden = tab !== "user";
    if (tab === "user") renderUser(); else renderGroup();
  }

  async function apply(res) {
    alertBox(res.ok, res.msg);
    if (res.ok) { data = res.data; show(); }
  }

  async function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== C.ROLE.ADMIN || user.status !== C.USER_STATUS.ACTIVE) { $("pq-denied").hidden = false; return; }
    $("pq-root").hidden = false;
    var res = await AS.permissions();
    if (!res.ok) { alertBox(false, res.msg); return; }
    data = res.data;
    linkView($("pq-matrix"));
    linkView($("pq-user-matrix"));
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { tab = b.getAttribute("data-tab"); alertBox(true, ""); show(); });
    });
    $("pq-save").addEventListener("click", async function () { apply(await AS.savePermissions(tab, readMatrix($("pq-matrix")))); });
    $("pq-reset").addEventListener("click", async function () {
      if (!window.confirm("Đưa mọi nhóm về quyền mặc định và xóa tất cả điều chỉnh riêng?")) return;
      apply(await AS.resetPermissions());
    });
    $("pq-account").addEventListener("change", pickUser);
    $("pq-overrides").addEventListener("click", function (e) {
      var b = e.target.closest("[data-pick]");
      if (b) { $("pq-account").value = b.getAttribute("data-pick"); pickUser(); }
    });
    $("pq-user-save").addEventListener("click", async function () {
      apply(await AS.saveUserPermissions($("pq-account").value, readMatrix($("pq-user-matrix"))));
    });
    $("pq-user-clear").addEventListener("click", async function () {
      apply(await AS.saveUserPermissions($("pq-account").value, null));
    });
    var pre = new URLSearchParams(location.search).get("tk");
    if (pre) { tab = "user"; show(); $("pq-account").value = pre; pickUser(); } else show();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
