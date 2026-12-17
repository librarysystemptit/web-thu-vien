/* Trang kiem-ke.html (thủ thư): tạo đợt kiểm kê, quét mã vạch trên kệ, đối chiếu, chốt đợt
   (RPC inventory_list, inventory_create, inventory_get, inventory_scan, inventory_unscan, inventory_close). */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };
  var current = null;   // chi tiết đợt đang mở
  var tab = "scans";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function alertBox(type, text) {
    var box = $("kk-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = text;
    box.hidden = !text;
  }
  function can(action) { return !window.Auth.can || window.Auth.can("sach", action); }
  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return Store.fmtDate(iso) + " " + d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }
  function badge(status) {
    return '<span class="qlt-badge ' + (status === "Đã chốt" ? "qlt-badge--gray" : "qlt-badge--ok") + '">' + esc(status) + "</span>";
  }

  /* ---------- Danh sách đợt ---------- */
  async function loadList() {
    var res = await LS.inventoryList();
    if (!res.ok) { alertBox("error", res.msg); return; }
    var rows = res.data || [];
    $("kk-sessions-empty").hidden = rows.length > 0;
    $("kk-sessions").innerHTML = rows.map(function (s) {
      return "<tr><td><span class=\"qlt-name\">KK" + s.id + " · " + esc(s.name) + '</span><span class="qlt-sub">' +
        esc(s.createdBy || "") + " · " + esc(when(s.createdAt)) + "</span></td>" +
        "<td>" + (s.shelf ? "Kệ " + esc(s.shelf) + "…" : "Toàn bộ kho") + "</td>" +
        "<td>" + s.scanned + " / " + s.expected + (s.status === "Đã chốt" && s.missing ? '<span class="qlt-sub text-danger">Thiếu ' + s.missing + " cuốn</span>" : "") + "</td>" +
        "<td>" + badge(s.status) + "</td>" +
        '<td><button class="btn btn-outline-ink btn-sm" type="button" data-open="' + s.id + '">' + (s.status === "Đã chốt" ? "Xem" : "Tiếp tục") + "</button></td></tr>";
    }).join("");
  }

  async function create(e) {
    e.preventDefault();
    var name = $("kk-name").value.trim();
    if (!name) { alertBox("error", "Vui lòng đặt tên cho đợt kiểm kê."); $("kk-name").focus(); return; }
    var res = await LS.inventoryCreate(name, $("kk-shelf").value.trim());
    if (!res.ok) { alertBox("error", res.msg); return; }
    alertBox("ok", res.msg);
    $("kk-name").value = ""; $("kk-shelf").value = "";
    show(res.data);
    loadList();
  }

  /* ---------- Chi tiết một đợt ---------- */
  function issues(d) { return d.scans.filter(function (x) { return x.result !== "Khớp"; }); }

  function show(d) {
    current = d;
    $("kk-list-card").hidden = true;
    $("kk-detail").hidden = false;
    var open = d.status === "Đang kiểm kê";
    $("kk-d-title").textContent = "KK" + d.id + " · " + d.name;
    $("kk-d-meta").textContent = (d.shelf ? "Kệ " + d.shelf + "…" : "Toàn bộ kho") + " · Tạo bởi " + (d.createdBy || "—") + " lúc " + when(d.createdAt) +
      (open ? "" : " · Đã chốt lúc " + when(d.closedAt));
    var matched = d.scans.length - issues(d).length;
    var stats = [
      ["Cần có trên kệ", open ? d.expected : (d.result && d.result.expected)],
      ["Đã quét", d.scans.length],
      ["Khớp", matched],
      ["Cần xử lý", issues(d).length],
      ["Không tìm thấy", d.missing.length]
    ];
    if (!open && d.result) {
      stats.push(["Chuyển sang Mất", d.result.markedLost]);
      stats.push(["Tìm lại sách đã mất", d.result.found]);
    }
    $("kk-stats").innerHTML = stats.map(function (s) {
      return '<div class="kk-stat"><span class="kk-stat-num">' + (s[1] == null ? "–" : s[1]) + '</span><span class="kk-stat-label">' + s[0] + "</span></div>";
    }).join("");
    $("kk-scan").hidden = !open || !can("edit");
    $("kk-close-box").hidden = !open || !can("approve");
    $("kk-n-scans").textContent = d.scans.length;
    $("kk-n-issues").textContent = issues(d).length;
    $("kk-n-missing").textContent = d.missing.length;
    renderRows();
    if (open && can("edit")) $("kk-barcode").focus();
  }

  function renderRows() {
    var d = current, open = d.status === "Đang kiểm kê";
    var list, head, empty;
    if (tab === "missing") {
      list = d.missing;
      head = "<tr><th scope=\"col\">Mã vạch</th><th scope=\"col\">Sách</th><th scope=\"col\">Kệ</th><th scope=\"col\">Trạng thái hiện tại</th></tr>";
      empty = open ? "Mọi cuốn cần có trên kệ đều đã được quét." : "Không thiếu cuốn nào.";
      $("kk-rows").innerHTML = list.map(function (x) {
        return "<tr><td>" + esc(x.barcode) + "</td><td>" + esc(x.title) + "</td><td>" + esc(x.shelf || "—") + "</td><td>" + esc(x.status) + "</td></tr>";
      }).join("");
    } else {
      list = tab === "issues" ? issues(d) : d.scans;
      head = "<tr><th scope=\"col\">Mã vạch</th><th scope=\"col\">Sách</th><th scope=\"col\">Kệ</th><th scope=\"col\">Đối chiếu</th><th scope=\"col\"><span class=\"visually-hidden\">Bỏ</span></th></tr>";
      empty = tab === "issues" ? "Chưa có cuốn nào cần xử lý." : "Chưa quét cuốn nào.";
      $("kk-rows").innerHTML = list.map(function (x) {
        var ok = x.result === "Khớp";
        return "<tr><td>" + esc(x.barcode) + '<span class="qlt-sub">' + esc(when(x.scannedAt)) + "</span></td><td>" + esc(x.title || "—") + "</td><td>" + esc(x.shelf || "—") + "</td>" +
          '<td><span class="qlt-badge ' + (ok ? "qlt-badge--ok" : "qlt-badge--wait") + '">' + esc(x.result) + "</span></td>" +
          "<td>" + (open && can("edit") ? '<button class="btn btn-link btn-sm p-0" type="button" data-unscan="' + esc(x.barcode) + '">Bỏ</button>' : "") + "</td></tr>";
      }).join("");
    }
    $("kk-thead").innerHTML = head;
    $("kk-rows-empty").textContent = empty;
    $("kk-rows-empty").hidden = list.length > 0;
    Array.prototype.forEach.call(document.querySelectorAll(".kk-tab"), function (b) {
      var on = b.getAttribute("data-tab") === tab;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  async function scan(e) {
    e.preventDefault();
    var input = $("kk-barcode");
    var code = input.value.trim();
    if (!code) return;
    var res = await LS.inventoryScan(current.id, code);
    input.value = "";
    input.focus();
    if (!res.ok) { alertBox("error", res.msg); return; }
    var last = res.data.scans[0];
    alertBox(last && last.result === "Khớp" ? "ok" : "error",
      last ? last.barcode + (last.title ? " – " + last.title : "") + ": " + last.result + "." : "");
    show(res.data);
  }

  async function unscan(barcode) {
    var res = await LS.inventoryUnscan(current.id, barcode);
    if (!res.ok) { alertBox("error", res.msg); return; }
    alertBox("ok", res.msg);
    show(res.data);
  }

  async function close() {
    var mark = $("kk-mark").checked;
    var n = current.missing.length;
    var msg = "Chốt đợt kiểm kê KK" + current.id + "? Sau khi chốt không quét thêm được." +
      (mark && n ? "\n" + n + " cuốn không tìm thấy sẽ chuyển sang trạng thái \"Mất\"." : "");
    if (!window.confirm(msg)) return;
    var res = await LS.inventoryClose(current.id, mark);
    if (!res.ok) { alertBox("error", res.msg); return; }
    alertBox("ok", res.msg + (res.data.result && res.data.result.markedLost ? " Đã chuyển " + res.data.result.markedLost + " cuốn sang \"Mất\"." : "") +
      (res.data.result && res.data.result.found ? " Đã trả " + res.data.result.found + " cuốn tìm lại được về \"Có sẵn\"." : ""));
    show(res.data);
    loadList();
  }

  async function openSession(id) {
    var res = await LS.inventoryGet(id);
    if (!res.ok) { alertBox("error", res.msg); return; }
    alertBox("", "");
    tab = "scans";
    show(res.data);
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("kk-denied").hidden = false; return; }
    $("kk-root").hidden = false;
    if (!can("edit")) $("kk-new").hidden = true;
    $("kk-new").addEventListener("submit", create);
    $("kk-scan").addEventListener("submit", scan);
    $("kk-close").addEventListener("click", close);
    $("kk-back").addEventListener("click", function () {
      current = null;
      $("kk-detail").hidden = true;
      $("kk-list-card").hidden = false;
      alertBox("", "");
    });
    $("kk-sessions").addEventListener("click", function (e) {
      var b = e.target.closest("[data-open]");
      if (b) openSession(+b.getAttribute("data-open"));
    });
    $("kk-rows").addEventListener("click", function (e) {
      var b = e.target.closest("[data-unscan]");
      if (b) unscan(b.getAttribute("data-unscan"));
    });
    Array.prototype.forEach.call(document.querySelectorAll(".kk-tab"), function (b) {
      b.addEventListener("click", function () { tab = b.getAttribute("data-tab"); renderRows(); });
    });
    loadList();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
