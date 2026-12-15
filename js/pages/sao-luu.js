/* Trang sao-luu.html (quản trị viên): sao lưu JSON, phục hồi (nhập lại mật khẩu), đặt lại dữ liệu mẫu. */
(function () {
  "use strict";

  var C = window.CONST;
  var AS = window.AdminServices;
  var $ = function (id) { return document.getElementById(id); };
  var HISTORY_KEY = "tvs_backup_history";
  var DATA_KEY = "tvs_backup_data_";
  var fileData = null;

  function pad(n) { return String(n).padStart(2, "0"); }
  function viDate(iso) { var d = new Date(iso); return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function stamp(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function alertBox(ok, text) {
    var box = $("sl2-alert");
    box.className = "qlt-alert qlt-alert--" + (ok ? "ok" : "error");
    box.textContent = text;
    box.hidden = !text;
    if (text) box.scrollIntoView({ block: "nearest" });
  }
  function readHistory() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch (e) { return []; }
  }
  function writeHistory(h) { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(0, 20))); } catch (e) { /* bỏ qua */ } }
  function getData(id) { try { return JSON.parse(localStorage.getItem(DATA_KEY + id) || "null"); } catch (e) { return null; } }

  /* Chấp nhận cả file kiểu cũ { app, exportedBy, data: {...} } và kiểu mới */
  function unwrap(obj) {
    if (obj && obj.data && obj.data.titles) return obj.data;
    return obj;
  }
  function summary(data) {
    var c = data.counts || {};
    return (c.titles || 0) + " đầu sách, " + (c.copies || 0) + " bản sách, " + (c.loans || 0) + " phiếu mượn, " + (c.cards || 0) + " thẻ, " +
      (c.violations || 0) + " vi phạm, " + (c.announcements || 0) + " tin";
  }

  function render() {
    var h = readHistory();
    $("sl2-last").textContent = h.length ? "Lần sao lưu gần nhất: " + viDate(h.filter(function (x) { return x.kind === "Thủ công"; })[0] ? h.filter(function (x) { return x.kind === "Thủ công"; })[0].at : h[0].at) : "Chưa sao lưu lần nào trên trình duyệt này.";
    $("sl2-list").innerHTML = h.length ? h.slice(0, 10).map(function (x, i) {
      var has = x.id && getData(x.id);
      return "<tr><td>" + (i + 1) + "</td><td>" + esc(viDate(x.at)) + '<span class="qlt-sub">' + esc(x.file || "") + "</span></td><td>" + esc(x.kind) +
        (x.by ? '<span class="qlt-sub">' + esc(x.by) + "</span>" : "") + "</td><td>" + (x.size ? (x.size / 1024).toFixed(1) + " KB" : "—") + "</td>" +
        '<td><span class="qlt-badge qlt-badge--' + (x.ok === false ? "bad" : "ok") + '">' + (x.ok === false ? "Thất bại" : "Thành công") + "</span></td>" +
        '<td><div class="qt-actions">' + (has
          ? '<button class="btn btn-outline-ink btn-sm" type="button" data-dl="' + x.id + '">Tải xuống</button>' +
            '<button class="btn btn-outline-ink btn-sm" type="button" data-restore="' + x.id + '">Phục hồi</button>'
          : "") +
          '<button class="btn btn-outline-ink btn-sm" type="button" data-del="' + i + '">Xóa</button></div></td></tr>';
    }).join("") : '<tr><td colspan="6" class="qlt-sub">Chưa có lần sao lưu nào trên trình duyệt này.</td></tr>';
  }

  function download(text, file) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = file;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  async function backup() {
    var user = window.Auth.current();
    $("sl2-backup").disabled = true;
    var res = await AS.backup();
    $("sl2-backup").disabled = false;
    var h = readHistory();
    if (!res.ok) {
      h.unshift({ at: new Date().toISOString(), kind: "Thủ công", by: user.name, ok: false });
      writeHistory(h); render();
      alertBox(false, res.msg);
      return;
    }
    var text = JSON.stringify(res.data, null, 2);
    var file = "sao-luu-thu-vien-" + stamp(new Date()) + ".json";
    download(text, file);
    var id = String(Date.now());
    // Giữ dữ liệu 3 bản gần nhất trong trình duyệt để phục hồi nhanh
    h.filter(function (x) { return x.id; }).slice(2).forEach(function (x) { try { localStorage.removeItem(DATA_KEY + x.id); } catch (e) { /* bỏ qua */ } });
    try { localStorage.setItem(DATA_KEY + id, JSON.stringify(res.data)); } catch (e) { id = null; }
    h.unshift({ id: id, file: file, at: new Date().toISOString(), size: text.length, kind: "Thủ công", by: user.name, ok: true });
    writeHistory(h); render();
    alertBox(true, "Đã tải xuống " + file + ": " + summary(res.data) + ".");
  }

  function askPassword(text) {
    return new Promise(function (resolve) {
      var dlg = $("sl2-dialog");
      $("sl2-dialog-text").textContent = text;
      $("sl2-pass").value = "";
      function onClose() { dlg.removeEventListener("close", onClose); resolve(dlg.returnValue === "ok" ? $("sl2-pass").value : null); }
      dlg.addEventListener("close", onClose);
      if (typeof dlg.showModal === "function") { dlg.showModal(); $("sl2-pass").focus(); }
      else resolve(window.prompt(text + " Nhập mật khẩu quản trị viên:"));
    });
  }

  async function restore(data, label) {
    data = unwrap(data);
    if (!data || !Array.isArray(data.titles) || !Array.isArray(data.copies)) { alertBox(false, "File không phải bản sao lưu của hệ thống."); return; }
    var pw = await askPassword("Phục hồi dữ liệu về bản " + label + " (" + summary(data) + ")? Dữ liệu sách, mượn trả, thẻ, vi phạm, tin tức hiện tại sẽ bị thay thế.");
    if (pw == null) return;
    if (!pw) { alertBox(false, "Vui lòng nhập mật khẩu quản trị viên."); return; }
    var res = await AS.restore(data, pw);
    var h = readHistory();
    h.unshift({ file: label, at: new Date().toISOString(), kind: "Phục hồi", by: window.Auth.current().name, ok: res.ok });
    writeHistory(h); render();
    if (!res.ok) { alertBox(false, res.msg); return; }
    var c = res.data;
    alertBox(true, "Đã phục hồi: " + c.titles + " đầu sách, " + c.copies + " bản sách, " + c.loans + " phiếu mượn, " + c.cards + " thẻ, " +
      c.violations + " vi phạm, " + c.announcements + " tin.");
    if (window.LibraryServices) window.LibraryServices.loadCatalog(true);
  }

  async function resetDemo() {
    var pw = await askPassword("Đặt lại dữ liệu mẫu? Mọi phiếu mượn, gia hạn và đặt trước hiện có sẽ bị xóa.");
    if (pw == null) return;
    var user = window.Auth.current();
    var check = await window.Auth.login(user.email, pw, { silent: true });
    if (!check.ok) { alertBox(false, "Mật khẩu không đúng, chưa đặt lại dữ liệu."); return; }
    var res = await AS.resetDemo();
    var h = readHistory();
    h.unshift({ file: "Dữ liệu mẫu", at: new Date().toISOString(), kind: "Đặt lại", by: user.name, ok: res.ok });
    writeHistory(h); render();
    alertBox(res.ok, res.ok ? "Đã đặt lại dữ liệu mẫu: xóa phiếu mượn cũ, trả sách về kệ và tạo lại 2 phiếu mượn mẫu." : res.msg);
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== C.ROLE.ADMIN || user.status !== C.USER_STATUS.ACTIVE) { $("sl2-denied").hidden = false; return; }
    $("sl2-root").hidden = false;
    render();
    $("sl2-backup").addEventListener("click", backup);
    $("sl2-demo").addEventListener("click", resetDemo);
    $("sl2-file").addEventListener("change", function () {
      fileData = null;
      $("sl2-restore-file").disabled = true;
      var f = this.files[0];
      if (!f) { $("sl2-file-info").textContent = ""; return; }
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var data = unwrap(JSON.parse(reader.result));
          if (!data || !Array.isArray(data.titles)) throw new Error();
          fileData = data;
          $("sl2-file-info").textContent = "Bản lưu lúc " + (data.exportedAt ? viDate(data.exportedAt) : "?") + ": " + summary(data) + ".";
          $("sl2-restore-file").disabled = false;
        } catch (e) {
          $("sl2-file-info").textContent = "File không đọc được hoặc không phải bản sao lưu của hệ thống.";
        }
      };
      reader.readAsText(f);
    });
    $("sl2-restore-file").addEventListener("click", function () { if (fileData) restore(fileData, $("sl2-file").files[0].name); });
    $("sl2-list").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var h = readHistory();
      if (b.hasAttribute("data-dl")) {
        var x = h.filter(function (y) { return y.id === b.getAttribute("data-dl"); })[0];
        download(JSON.stringify(getData(x.id), null, 2), x.file);
      } else if (b.hasAttribute("data-restore")) {
        var r = h.filter(function (y) { return y.id === b.getAttribute("data-restore"); })[0];
        restore(getData(r.id), r.file);
      } else if (b.hasAttribute("data-del")) {
        var gone = h.splice(Number(b.getAttribute("data-del")), 1)[0];
        if (gone && gone.id) { try { localStorage.removeItem(DATA_KEY + gone.id); } catch (err) { /* bỏ qua */ } }
        writeHistory(h); render();
      }
    });
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
