/* Trang muon-tai-quay.html (thủ thư): mượn tại quầy và giao sách đã giữ (RPC counter_lookup, counter_borrow). */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };
  var state = { code: "", info: null, barcodes: [] };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function alertBox(type, text) {
    var box = $("mq-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = text;
    box.hidden = !text;
  }

  function renderReader() {
    var d = state.info;
    var r = d.reader;
    var blocked = d.blocks.length > 0;
    var card = d.card
      ? '<span class="qlt-code">' + esc(d.card.id) + '</span> <span class="qlt-badge qlt-badge--' + (d.card.status === "Hoạt động" ? "ok" : "bad") + '">' +
        esc(d.card.status) + "</span>" + (d.card.expiresAt ? '<span class="qlt-sub">Hạn dùng ' + esc(Store.fmtDate(d.card.expiresAt)) + "</span>" : "")
      : '<span class="qlt-sub">Chưa có thẻ</span>';
    var held = d.held.length
      ? '<p class="mq-sub-title">Sách đang giữ cho bạn đọc (yêu cầu online)</p><ul class="mq-held">' + d.held.map(function (l) {
          return "<li><span class=\"qlt-code\">" + esc(l.barcode) + "</span> " + esc(l.title) + ' <span class="qlt-sub">(' + esc(l.status) +
            ", kệ " + esc(l.shelf) + ')</span> <button type="button" class="btn btn-outline-ink btn-sm" data-held="' + esc(l.barcode) + '">Thêm vào danh sách</button></li>';
        }).join("") + "</ul>"
      : "";
    var borrowing = d.borrowing.length
      ? '<p class="mq-sub-title">Đang mượn</p><ul class="mq-held">' + d.borrowing.map(function (l) {
          return "<li><span class=\"qlt-code\">" + esc(l.barcode) + "</span> " + esc(l.title) + ' <span class="qlt-sub' + (l.overdue ? " text-danger" : "") +
            '">hạn ' + esc(Store.fmtDate(l.dueDate)) + (l.overdue ? ", quá hạn" : "") + "</span></li>";
        }).join("") + "</ul>"
      : "";
    $("mq-reader").innerHTML =
      '<div class="mq-person"><div><span class="qlt-name">' + esc(r.name) + '</span><span class="qlt-sub">' + esc(r.email) +
      (r.studentCode ? " · " + esc(r.studentCode) : "") + (r.readerType ? " · " + esc(r.readerType) : "") + "</span></div>" +
      "<div>" + card + "</div>" +
      '<div><span class="qlt-sub">Số lỗi</span><strong>' + d.strikes + "/3</strong></div>" +
      '<div><span class="qlt-sub">Đang mượn, giữ</span><strong>' + d.activeCount + "/" + d.maxBooks + "</strong></div></div>" +
      (blocked
        ? '<div class="mq-block" role="alert"><strong>Chưa đủ điều kiện mượn:</strong><ul>' + d.blocks.map(function (b) { return "<li>" + esc(b) + "</li>"; }).join("") + "</ul></div>"
        : '<div class="mq-ok">Đủ điều kiện mượn. Còn được mượn thêm ' + Math.max(0, d.maxBooks - d.activeCount) + " cuốn (không tính sách đang giữ cho bạn đọc).</div>") +
      held + borrowing;
    $("mq-reader").hidden = false;
    $("mq-step2").hidden = blocked;
    if (!blocked) $("mq-barcode").focus();
  }

  function renderList() {
    $("mq-list").innerHTML = state.barcodes.map(function (b) {
      return '<li class="mq-chip"><span class="qlt-code">' + esc(b) + '</span><button type="button" class="mq-x" data-remove="' + esc(b) + '" aria-label="Bỏ ' + esc(b) + '">×</button></li>';
    }).join("");
    $("mq-submit").disabled = state.barcodes.length === 0;
  }

  function addBarcode(code) {
    code = String(code || "").trim().toUpperCase();
    if (!code) return;
    if (state.barcodes.indexOf(code) === -1) state.barcodes.push(code);
    renderList();
  }

  async function find(e) {
    e.preventDefault();
    var code = $("mq-code").value.trim();
    alertBox("ok", "");
    $("mq-result-card").hidden = true;
    var res = await LS.counterLookup(code);
    if (!res.ok) { alertBox("error", res.msg); $("mq-reader").hidden = true; $("mq-step2").hidden = true; return; }
    state = { code: code, info: res.data, barcodes: [] };
    renderList();
    renderReader();
  }

  async function submit() {
    $("mq-submit").disabled = true;
    var res = await LS.counterBorrow(state.code, state.barcodes);
    if (!res.ok) { alertBox("error", res.msg); $("mq-submit").disabled = false; return; }
    alertBox(res.data.ok ? "ok" : "error", res.msg);
    $("mq-result").innerHTML = res.data.results.map(function (r) {
      return "<tr><td><span class=\"qlt-code\">" + esc(r.barcode) + "</span></td><td>" + esc(r.title || "—") + "</td><td>" +
        '<span class="qlt-badge qlt-badge--' + (r.ok ? "ok" : "bad") + '">' + (r.ok ? "Đã mượn" : "Không mượn được") + "</span>" +
        '<span class="qlt-sub">' + esc(r.msg) + "</span></td></tr>";
    }).join("");
    $("mq-result-card").hidden = false;
    var again = await LS.counterLookup(state.code);
    if (again.ok) { state.info = again.data; state.barcodes = []; renderList(); renderReader(); }
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("mq-denied").hidden = false; return; }
    $("mq-root").hidden = false;
    $("mq-find").addEventListener("submit", find);
    $("mq-add").addEventListener("submit", function (e) { e.preventDefault(); addBarcode($("mq-barcode").value); $("mq-barcode").value = ""; $("mq-barcode").focus(); });
    $("mq-list").addEventListener("click", function (e) {
      var b = e.target.closest("[data-remove]");
      if (!b) return;
      state.barcodes = state.barcodes.filter(function (x) { return x !== b.getAttribute("data-remove"); });
      renderList();
    });
    $("mq-reader").addEventListener("click", function (e) {
      var b = e.target.closest("[data-held]");
      if (b) addBarcode(b.getAttribute("data-held"));
    });
    $("mq-submit").addEventListener("click", submit);
    var code = new URLSearchParams(location.search).get("ma");
    if (code) { $("mq-code").value = code; $("mq-find").requestSubmit(); }
    else $("mq-code").focus();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
