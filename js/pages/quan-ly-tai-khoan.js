/* Trang quan-ly-tai-khoan.html (quản trị viên): danh sách, thêm, sửa, khóa, mở khóa, đặt lại mật khẩu, xóa mềm. */
(function () {
  "use strict";

  var C = window.CONST;
  var AS = window.AdminServices;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };
  var ROLE = { bandoc: "Bạn đọc", thuthu: "Thủ thư", admin: "Quản trị viên" };
  var users = [];
  var tab = "bandoc";
  var editing = null;
  var me = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase(); }
  function alertBox(ok, text) {
    var box = $("tk-alert");
    box.className = "qlt-alert qlt-alert--" + (ok ? "ok" : "error");
    box.textContent = text;
    box.hidden = !text;
    if (text) box.scrollIntoView({ block: "nearest" });
  }
  function badge(status) {
    var cls = status === "Hoạt động" ? "ok" : status === "Chờ kích hoạt" ? "wait" : "bad";
    return '<span class="qlt-badge qlt-badge--' + cls + '">' + esc(status) + "</span>";
  }
  function showSecret(text, pw) {
    $("tk-secret-text").textContent = text;
    $("tk-secret-pw").textContent = pw;
    $("tk-secret").hidden = false;
    $("tk-secret").scrollIntoView({ block: "nearest" });
  }

  function render() {
    var q = norm($("tk-q").value.trim());
    var st = $("tk-status").value;
    var type = $("tk-type-filter").value;
    $("tk-type-filter-wrap").hidden = tab !== "bandoc";
    var counts = { bandoc: 0, staff: 0 };
    users.forEach(function (u) { counts[u.role === "bandoc" ? "bandoc" : "staff"]++; });
    document.querySelectorAll("[data-count]").forEach(function (el) { el.textContent = "(" + counts[el.getAttribute("data-count")] + ")"; });
    var rows = users.filter(function (u) {
      if ((u.role === "bandoc") !== (tab === "bandoc")) return false;
      if (st && u.status !== st) return false;
      if (tab === "bandoc" && type && u.readerType !== type) return false;
      if (q && norm([u.name, u.email, u.studentCode, u.phone].join(" ")).indexOf(q) === -1) return false;
      return true;
    });
    $("tk-list").innerHTML = rows.map(function (u) {
      var self = me && u.id === me.id;
      var gone = u.status === "Đã xóa";
      var acts = gone ? '<span class="qlt-sub">Đã xóa ' + esc(Store.fmtDate(u.deletedAt)) + "</span>" :
        '<button class="btn btn-outline-ink btn-sm" type="button" data-act="edit" data-id="' + u.id + '">Sửa</button>' +
        '<button class="btn btn-outline-ink btn-sm" type="button" data-act="reset" data-id="' + u.id + '">Đặt lại mật khẩu</button>' +
        (self ? "" : (u.status === "Đã khóa"
          ? '<button class="btn btn-outline-ink btn-sm" type="button" data-act="unlock" data-id="' + u.id + '">Mở khóa</button>'
          : '<button class="btn btn-outline-ink btn-sm" type="button" data-act="lock" data-id="' + u.id + '">Khóa</button>') +
          '<button class="btn btn-danger btn-sm" type="button" data-act="delete" data-id="' + u.id + '">Xóa</button>');
      return "<tr>" +
        '<td><span class="qlt-name">' + esc(u.name) + (self ? ' <span class="qlt-sub qt-inline">(bạn)</span>' : "") + '</span><span class="qlt-sub">' + esc(u.email) +
        (u.phone ? " · " + esc(u.phone) : "") + "</span>" + (u.studentCode ? '<span class="qlt-sub">' + esc(u.studentCode) + "</span>" : "") + "</td>" +
        "<td>" + esc(ROLE[u.role] || u.role) + (u.readerType ? '<span class="qlt-sub">' + esc(u.readerType) + "</span>" : "") +
        (u.hasCustomPerms ? '<span class="qlt-sub"><a href="phan-quyen.html?tk=' + u.id + '">Có quyền riêng</a></span>' : "") + "</td>" +
        "<td>" + badge(u.status) + (u.mustChangePassword && !gone ? '<span class="qlt-sub">Chưa đổi mật khẩu tạm</span>' : "") +
        (u.loginLockedUntil ? '<span class="qlt-sub qt-warn">Khóa tạm đăng nhập đến ' + new Date(u.loginLockedUntil).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) +
          '</span><button class="btn btn-outline-ink btn-sm mt-1" type="button" data-act="loginunlock" data-id="' + u.id + '">Mở khóa đăng nhập</button>' : "") + "</td>" +
        "<td>" + (u.role === "bandoc" ? (u.card ? '<span class="qlt-code">' + esc(u.card.id) + '</span><span class="qlt-sub">' + esc(u.card.status) + "</span>" : '<span class="qlt-sub">Chưa có thẻ</span>') +
          '<span class="qlt-sub">Đang mượn ' + u.activeLoans + "</span>" : '<span class="qlt-sub">—</span>') + "</td>" +
        "<td>" + (u.lastLogin ? esc(Store.fmtDate(u.lastLogin)) + '<span class="qlt-sub">' + new Date(u.lastLogin).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) + "</span>" : '<span class="qlt-sub">Chưa ghi nhận</span>') + "</td>" +
        '<td><div class="qt-actions">' + acts + "</div></td></tr>";
    }).join("");
    $("tk-empty").hidden = rows.length > 0;
    $("tk-count").textContent = "Hiện " + rows.length + " / " + counts[tab] + " tài khoản.";
  }

  async function reload() {
    var res = await AS.users();
    if (!res.ok) { alertBox(false, res.msg); return; }
    users = res.data;
    render();
  }

  /* Biểu mẫu thêm / sửa */
  function setRoleFields() {
    var reader = $("tk-role").value === "bandoc";
    document.querySelectorAll("[data-reader-only]").forEach(function (el) { el.hidden = !reader; });
  }
  function openForm(u) {
    editing = u || null;
    $("tk-form").reset();
    ["email", "name", "phone", "code", "type"].forEach(function (k) { $("tk-" + k + "-err").textContent = ""; });
    $("tk-form-title").textContent = u ? "Sửa tài khoản" : "Thêm tài khoản";
    $("tk-submit").textContent = u ? "Cập nhật" : "Thêm mới";
    $("tk-form-note").hidden = !!u;
    $("tk-email").disabled = !!u;
    if (u) {
      $("tk-role").value = u.role; $("tk-email").value = u.email; $("tk-name").value = u.name; $("tk-phone").value = u.phone;
      $("tk-code").value = u.studentCode; $("tk-type").value = u.readerType;
      $("tk-role").disabled = me && u.id === me.id;
    } else {
      $("tk-role").value = tab === "bandoc" ? "bandoc" : "thuthu";
      $("tk-role").disabled = false;
    }
    setRoleFields();
    $("tk-form-card").hidden = false;
    $("tk-form-card").scrollIntoView({ block: "start", behavior: "smooth" });
    (u ? $("tk-name") : $("tk-email")).focus({ preventScroll: true });
  }
  function closeForm() { $("tk-form-card").hidden = true; editing = null; }

  function validate(f) {
    var e = {};
    if (!editing && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = "Email không hợp lệ.";
    if (f.name.length < 2) e.name = "Vui lòng nhập họ và tên.";
    if (f.phone && !/^0\d{9}$/.test(f.phone)) e.phone = "Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.";
    if (f.role === "bandoc" && !f.studentCode) e.code = "Bạn đọc cần có mã SV/GV.";
    if (f.role === "bandoc" && !f.readerType) e.type = "Vui lòng chọn loại bạn đọc.";
    ["email", "name", "phone", "code", "type"].forEach(function (k) { $("tk-" + k + "-err").textContent = e[k] || ""; });
    return Object.keys(e).length === 0;
  }

  async function submit(ev) {
    ev.preventDefault();
    var f = {
      role: $("tk-role").value, email: $("tk-email").value.trim().toLowerCase(), name: $("tk-name").value.trim(),
      phone: $("tk-phone").value.trim(), studentCode: $("tk-code").value.trim(), readerType: $("tk-type").value
    };
    if (!validate(f)) return;
    $("tk-submit").disabled = true;
    var res = editing ? await AS.updateUser(editing.id, f) : await AS.createUser(f);
    $("tk-submit").disabled = false;
    if (!res.ok) { alertBox(false, res.msg); return; }
    $("tk-secret").hidden = true;
    if (!editing) showSecret("Đã tạo tài khoản " + f.email + ". Mật khẩu tạm:", res.data.tempPassword);
    alertBox(true, res.msg);
    closeForm();
    tab = f.role === "bandoc" ? "bandoc" : "staff";
    syncTabs();
    await reload();
  }

  /* Hộp xác nhận cho khóa, xóa, đặt lại mật khẩu */
  function confirmBox(title, text, needReason) {
    return new Promise(function (resolve) {
      var dlg = $("tk-dialog");
      $("tk-dialog-title").textContent = title;
      $("tk-dialog-text").textContent = text;
      $("tk-dialog-reason-wrap").hidden = !needReason;
      $("tk-dialog-reason").value = "";
      $("tk-dialog-err").textContent = "";
      function onClose() {
        dlg.removeEventListener("close", onClose);
        resolve(dlg.returnValue === "ok" ? { reason: $("tk-dialog-reason").value.trim() } : null);
      }
      dlg.addEventListener("close", onClose);
      if (typeof dlg.showModal === "function") dlg.showModal();
      else resolve(window.confirm(text) ? { reason: needReason ? window.prompt("Lý do khóa") || "" : "" } : null);
      (needReason ? $("tk-dialog-reason") : $("tk-dialog-ok")).focus();
    });
  }

  async function act(kind, u) {
    var res;
    if (kind === "edit") { openForm(u); return; }
    if (kind === "loginunlock") {
      res = await AS.loginUnlock(u.id);
      alertBox(res.ok, res.msg);
      if (res.ok) await reload();
      return;
    }
    if (kind === "lock") {
      var c = await confirmBox("Khóa tài khoản", "Khóa " + u.name + " (" + u.email + ")? Người dùng sẽ không đăng nhập được cho đến khi mở khóa.", true);
      if (!c) return;
      if (c.reason.length < 3) { alertBox(false, "Vui lòng nhập lý do khóa."); return; }
      res = await AS.lockUser(u.id, c.reason);
    } else if (kind === "unlock") {
      if (!(await confirmBox("Mở khóa tài khoản", "Mở khóa cho " + u.name + "?"))) return;
      res = await AS.unlockUser(u.id);
    } else if (kind === "delete") {
      if (!(await confirmBox("Xóa tài khoản", "Xóa " + u.name + " (" + u.email + ")? Tài khoản không đăng nhập được nữa; lịch sử mượn trả, vi phạm vẫn được giữ. Không xóa được khi còn sách chưa trả hoặc tiền phạt chưa nộp."))) return;
      res = await AS.deleteUser(u.id);
    } else if (kind === "reset") {
      if (!(await confirmBox("Đặt lại mật khẩu", "Cấp mật khẩu tạm mới cho " + u.name + "? Mật khẩu cũ hết hiệu lực; người dùng phải đổi mật khẩu ở lần đăng nhập sau."))) return;
      res = await AS.resetPassword(u.id);
      if (res.ok) showSecret("Mật khẩu tạm mới của " + u.email + ":", res.data.tempPassword);
    }
    alertBox(res.ok, res.msg);
    if (res.ok) await reload();
  }

  function syncTabs() {
    document.querySelectorAll("[data-tab]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === tab)); });
  }

  function start() {
    me = window.Auth && window.Auth.current();
    if (!me || me.role !== C.ROLE.ADMIN || me.status !== C.USER_STATUS.ACTIVE) { $("tk-denied").hidden = false; return; }
    $("tk-root").hidden = false;
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { tab = b.getAttribute("data-tab"); syncTabs(); render(); });
    });
    ["tk-q", "tk-status", "tk-type-filter"].forEach(function (id) { $(id).addEventListener("input", render); });
    $("tk-add").addEventListener("click", function () { openForm(null); });
    $("tk-cancel").addEventListener("click", closeForm);
    $("tk-role").addEventListener("change", setRoleFields);
    $("tk-form").addEventListener("submit", submit);
    $("tk-copy").addEventListener("click", function () {
      var pw = $("tk-secret-pw").textContent;
      if (navigator.clipboard) navigator.clipboard.writeText(pw).then(function () { $("tk-copy").textContent = "Đã sao chép"; }, function () {});
    });
    $("tk-list").addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]");
      if (!b) return;
      var u = users.filter(function (x) { return x.id === b.getAttribute("data-id"); })[0];
      if (u) act(b.getAttribute("data-act"), u);
    });
    reload();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
