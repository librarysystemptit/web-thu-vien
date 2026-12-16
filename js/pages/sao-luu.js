/* Trang sao-luu.html (quản trị viên): sao lưu tự động theo lịch, sao lưu ngay, danh sách bản sao lưu lưu trên máy chủ,
   tải xuống, phục hồi (nhập lại mật khẩu), xóa, phục hồi từ file, đặt lại dữ liệu mẫu. */
(function () {
  "use strict";

  var C = window.CONST;
  var AS = window.AdminServices;
  var $ = function (id) { return document.getElementById(id); };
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
  function unwrap(obj) { return obj && obj.data && obj.data.titles ? obj.data : obj; }
  function summary(c) {
    c = c || {};
    return (c.titles || 0) + " đầu sách, " + (c.copies || 0) + " bản sách, " + (c.loans || 0) + " phiếu mượn, " + (c.cards || 0) + " thẻ, " +
      (c.violations || 0) + " vi phạm, " + (c.announcements || 0) + " tin";
  }
  function download(data, file) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = file;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function render(o) {
    var s = o.schedule;
    $("sl2-enabled").checked = !!s.enabled;
    $("sl2-every").value = String(Number(s.everyDays));
    $("sl2-hour").value = String(Number(s.hour));
    $("sl2-keep").value = Number(s.keep);
    var last = o.lastAuto;
    $("sl2-auto-status").innerHTML = (s.enabled
        ? "Đang bật: " + (Number(s.everyDays) === 7 ? "hằng tuần" : "hằng ngày") + " lúc " + pad(s.hour) + ":00 (giờ Việt Nam), giữ " + Number(s.keep) + " bản gần nhất."
        : "Đang tắt.") +
      (last ? " Lần gần nhất: " + esc(viDate(last.at)) + " – " + (last.ok ? '<span class="qlt-badge qlt-badge--ok">Thành công</span>' : '<span class="qlt-badge qlt-badge--bad">Thất bại</span> ' + esc(last.detail)) : " Chưa có lần sao lưu tự động nào.") +
      (s.cron ? "" : ' <strong class="qt-warn">Supabase chưa bật pg_cron nên lịch chưa chạy: vào Database → Extensions bật pg_cron rồi chạy lại migration 009.</strong>');
    $("sl2-list").innerHTML = o.items.length ? o.items.map(function (x, i) {
      return "<tr><td>" + (i + 1) + "</td><td>" + esc(viDate(x.at)) + "</td><td>" + esc(x.kind) + (x.by ? '<span class="qlt-sub">' + esc(x.by) + "</span>" : "") + "</td>" +
        "<td>" + (x.size / 1024).toFixed(1) + " KB</td><td><span class=\"qlt-sub\">" + esc(summary(x.counts)) + "</span></td>" +
        '<td><div class="qt-actions">' +
        '<button class="btn btn-outline-ink btn-sm" type="button" data-dl="' + x.id + '" data-at="' + esc(x.at) + '">Tải xuống</button>' +
        '<button class="btn btn-outline-ink btn-sm" type="button" data-restore="' + x.id + '" data-at="' + esc(x.at) + '">Phục hồi</button>' +
        '<button class="btn btn-outline-ink btn-sm" type="button" data-del="' + x.id + '" data-at="' + esc(x.at) + '">Xóa</button></div></td></tr>';
    }).join("") : '<tr><td colspan="6" class="qlt-sub">Chưa có bản sao lưu nào.</td></tr>';
  }

  async function reload() {
    var res = await AS.backupOverview();
    if (!res.ok) { alertBox(false, res.msg); return; }
    render(res.data);
  }

  /* Hộp xác nhận; needPass: hỏi mật khẩu quản trị viên */
  function ask(text, needPass) {
    return new Promise(function (resolve) {
      var dlg = $("sl2-dialog");
      $("sl2-dialog-text").textContent = text;
      $("sl2-pass-wrap").hidden = !needPass;
      $("sl2-pass").value = "";
      function onClose() { dlg.removeEventListener("close", onClose); resolve(dlg.returnValue === "ok" ? $("sl2-pass").value : null); }
      dlg.addEventListener("close", onClose);
      if (typeof dlg.showModal === "function") { dlg.showModal(); (needPass ? $("sl2-pass") : dlg.querySelector('[value="ok"]')).focus(); }
      else resolve(window.confirm(text) ? (needPass ? window.prompt("Mật khẩu quản trị viên:") : "") : null);
    });
  }

  function restored(res) {
    if (!res.ok) { alertBox(false, res.msg); return; }
    var c = res.data;
    alertBox(true, "Đã phục hồi: " + c.titles + " đầu sách, " + c.copies + " bản sách, " + c.loans + " phiếu mượn, " + c.cards + " thẻ, " +
      c.violations + " vi phạm, " + c.announcements + " tin.");
    if (window.LibraryServices) window.LibraryServices.loadCatalog(true);
    reload();
  }

  async function backupNow() {
    $("sl2-backup").disabled = true;
    var res = await AS.backup();
    $("sl2-backup").disabled = false;
    if (!res.ok) { alertBox(false, res.msg); return; }
    var file = "sao-luu-thu-vien-" + stamp(new Date()) + ".json";
    download(res.data, file);
    alertBox(true, "Đã sao lưu và tải xuống " + file + ": " + summary(res.data.counts) + ".");
    reload();
  }

  async function resetDemo() {
    var pw = await ask("Đặt lại dữ liệu mẫu? Mọi phiếu mượn, gia hạn và đặt trước hiện có sẽ bị xóa.", true);
    if (pw == null) return;
    var user = window.Auth.current();
    var check = await window.Auth.login(user.email, pw, { silent: true });
    if (!check.ok) { alertBox(false, "Mật khẩu không đúng, chưa đặt lại dữ liệu."); return; }
    var res = await AS.resetDemo();
    alertBox(res.ok, res.ok ? "Đã đặt lại dữ liệu mẫu: xóa phiếu mượn cũ, trả sách về kệ và tạo lại 2 phiếu mượn mẫu." : res.msg);
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== C.ROLE.ADMIN || user.status !== C.USER_STATUS.ACTIVE) { $("sl2-denied").hidden = false; return; }
    $("sl2-root").hidden = false;
    var hours = "";
    for (var h = 0; h < 24; h++) hours += '<option value="' + h + '">' + pad(h) + ":00</option>";
    $("sl2-hour").innerHTML = hours;

    $("sl2-schedule").addEventListener("submit", async function (e) {
      e.preventDefault();
      var keep = Number($("sl2-keep").value);
      if (!Number.isInteger(keep) || keep < 1 || keep > 30) { alertBox(false, "Số bản giữ lại phải từ 1 đến 30."); return; }
      var res = await AS.saveBackupSchedule($("sl2-enabled").checked, Number($("sl2-every").value), Number($("sl2-hour").value), keep);
      alertBox(res.ok, res.msg);
      if (res.ok) render(res.data);
    });
    $("sl2-backup").addEventListener("click", backupNow);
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
          $("sl2-file-info").textContent = "Bản lưu lúc " + (data.exportedAt ? viDate(data.exportedAt) : "?") + ": " + summary(data.counts) + ".";
          $("sl2-restore-file").disabled = false;
        } catch (e) {
          $("sl2-file-info").textContent = "File không đọc được hoặc không phải bản sao lưu của hệ thống.";
        }
      };
      reader.readAsText(f);
    });
    $("sl2-restore-file").addEventListener("click", async function () {
      if (!fileData) return;
      var pw = await ask("Phục hồi dữ liệu từ file " + $("sl2-file").files[0].name + " (" + summary(fileData.counts) +
        ")? Dữ liệu sách, mượn trả, thẻ, vi phạm, tin tức hiện tại sẽ bị thay thế.", true);
      if (pw == null) return;
      if (!pw) { alertBox(false, "Vui lòng nhập mật khẩu quản trị viên."); return; }
      restored(await AS.restore(fileData, pw));
    });
    $("sl2-list").addEventListener("click", async function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var at = viDate(b.getAttribute("data-at"));
      if (b.hasAttribute("data-dl")) {
        var got = await AS.backupGet(Number(b.getAttribute("data-dl")));
        if (!got.ok) { alertBox(false, got.msg); return; }
        download(got.data, "sao-luu-thu-vien-" + stamp(new Date(b.getAttribute("data-at"))) + ".json");
      } else if (b.hasAttribute("data-restore")) {
        var pw = await ask("Phục hồi dữ liệu về bản sao lưu lúc " + at + "? Dữ liệu sách, mượn trả, thẻ, vi phạm, tin tức hiện tại sẽ bị thay thế.", true);
        if (pw == null) return;
        if (!pw) { alertBox(false, "Vui lòng nhập mật khẩu quản trị viên."); return; }
        restored(await AS.restoreSaved(Number(b.getAttribute("data-restore")), pw));
      } else if (b.hasAttribute("data-del")) {
        if ((await ask("Xóa bản sao lưu lúc " + at + "?", false)) == null) return;
        var res = await AS.backupDelete(Number(b.getAttribute("data-del")));
        alertBox(res.ok, res.msg);
        if (res.ok) render(res.data);
      }
    });
    reload();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
