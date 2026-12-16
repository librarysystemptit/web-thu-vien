/* Trang tra-sach.html (thủ thư): nhận sách trả, chọn tình trạng, hệ thống tự tính phạt (RPC return_lookup, loan_return). */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };
  var items = [];   // { loan (kết quả return_lookup), condition, pct }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) { return Store.fmtMoney(n); }
  function alertBox(type, text) {
    var box = $("ts-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = text;
    box.hidden = !text;
  }

  function pctOptions(l) {
    var out = [];
    for (var p = Number(l.damageMin || 30); p <= Number(l.damageMax || 50); p += 10) out.push(p);
    if (out[out.length - 1] !== Number(l.damageMax || 50)) out.push(Number(l.damageMax || 50));
    return out;
  }

  /* Tiền phạt dự kiến (Supabase tính lại khi xác nhận) */
  function estimate(it) {
    var l = it.loan;
    var late = l.daysLate > 0 ? l.lateFine : 0;
    var damage = it.condition === "Hỏng nhẹ" ? Math.round(l.price * it.pct / 100)
      : (it.condition === "Hỏng nặng" || it.condition === "Mất") ? l.price : 0;
    return { late: late, damage: damage, total: late + damage };
  }

  function render() {
    var total = 0;
    $("ts-list").innerHTML = items.map(function (it, i) {
      var l = it.loan;
      var e = estimate(it);
      total += e.total;
      var lateText = l.daysLate > 0
        ? '<span class="qlt-sub text-danger">Trễ ' + l.daysLate + " ngày" + (l.lateAsLost ? " (quá " + l.lateAsLostDays + " ngày, tính như mất)" : "") + "</span>"
        : '<span class="qlt-sub">Đúng hạn</span>';
      return "<tr><td><span class=\"qlt-name\">" + esc(l.title) + '</span><span class="qlt-sub">' + esc(l.barcode) + " · " + esc(l.id) + "</span></td>" +
        '<td><span class="qlt-name">' + esc(l.userName) + '</span><span class="qlt-sub">Số lỗi ' + l.strikes + "/" + l.maxStrikes + "</span></td>" +
        "<td>" + esc(Store.fmtDate(l.dueDate)) + lateText + "</td>" +
        '<td><select class="form-select form-select-sm" data-cond="' + i + '" aria-label="Tình trạng ' + esc(l.barcode) + '">' +
        ["Tốt", "Hỏng nhẹ", "Hỏng nặng", "Mất"].map(function (c) { return "<option" + (c === it.condition ? " selected" : "") + ">" + c + "</option>"; }).join("") +
        "</select>" +
        (it.condition === "Hỏng nhẹ" ? '<select class="form-select form-select-sm mt-1" data-pct="' + i + '" aria-label="Mức phạt hỏng nhẹ">' +
          pctOptions(l).map(function (p) { return "<option value=\"" + p + "\"" + (p === it.pct ? " selected" : "") + ">" + p + "% giá bìa</option>"; }).join("") + "</select>" : "") +
        "</td>" +
        "<td><strong>" + money(e.total) + "</strong>" +
        (e.late ? '<span class="qlt-sub">Trễ: ' + money(e.late) + "</span>" : "") +
        (e.damage ? '<span class="qlt-sub">' + esc(it.condition) + ": " + money(e.damage) + "</span>" : "") +
        '<span class="qlt-sub">Giá bìa ' + money(l.price) + "</span></td>" +
        '<td><button type="button" class="btn btn-outline-ink btn-sm" data-drop="' + i + '" aria-label="Bỏ ' + esc(l.barcode) + '">Bỏ</button></td></tr>';
    }).join("");
    $("ts-empty").hidden = items.length > 0;
    $("ts-total").textContent = money(total);
    $("ts-submit").disabled = items.length === 0;
  }

  async function add(e) {
    e.preventDefault();
    var code = $("ts-barcode").value.trim().toUpperCase();
    $("ts-barcode").value = "";
    if (!code) return;
    if (items.some(function (it) { return it.loan.barcode.toUpperCase() === code; })) { alertBox("error", "Mã " + code + " đã có trong danh sách."); return; }
    var res = await LS.returnLookup(code);
    if (!res.ok) { alertBox("error", res.msg); return; }
    alertBox("ok", "");
    $("ts-result-card").hidden = true;
    items.push({ loan: res.data, condition: "Tốt", pct: Number(res.data.damageMin || 30) });
    render();
    $("ts-barcode").focus();
  }

  async function submit() {
    $("ts-submit").disabled = true;
    var res = await LS.returnBooks(items.map(function (it) {
      return { barcode: it.loan.barcode, condition: it.condition, pct: it.pct };
    }));
    if (!res.ok) { alertBox("error", res.msg); $("ts-submit").disabled = false; return; }
    var fineTotal = 0;
    var html = res.data.results.map(function (r) {
      if (!r.ok) return '<p class="ts-line"><span class="qlt-badge qlt-badge--bad">Lỗi</span> ' + esc(r.barcode) + ": " + esc(r.msg) + "</p>";
      var v = r.violations.map(function (x) {
        fineTotal += x.fine;
        return "<li>" + esc(x.id) + " – " + esc(x.type) + (x.days ? " " + x.days + " ngày" : "") + ": <strong>" + money(x.fine) + "</strong></li>";
      }).join("");
      return '<div class="ts-line"><span class="qlt-badge qlt-badge--ok">Đã nhận</span> <strong>' + esc(r.title) + "</strong> (" + esc(r.barcode) +
        ") – " + esc(r.condition) + ', bản sách chuyển "' + esc(r.copyStatus) + '"' +
        (v ? "<ul>" + v + "</ul>" : '<span class="qlt-sub">Không phát sinh phạt.</span>') + "</div>";
    }).join("");
    if (res.data.locked && res.data.locked.length) {
      html += '<div class="mq-block" role="alert"><strong>Đã tự khóa quyền mượn</strong> vì đủ 3 lỗi: ' + res.data.locked.map(esc).join(", ") + ".</div>";
    }
    if (fineTotal) html += '<p class="mt-2">Tổng phạt phát sinh: <strong>' + money(fineTotal) + '</strong>. Bạn đọc nộp trong 3 ngày tại quầy hoặc qua QR; xem ở <a href="quan-ly-vi-pham.html">Vi phạm và tiền phạt</a>.</p>';
    $("ts-result").innerHTML = html;
    $("ts-result-card").hidden = false;
    alertBox("ok", "Đã nhận " + res.data.results.filter(function (r) { return r.ok; }).length + " cuốn. Bạn đọc đã nhận được thông báo.");
    items = [];
    render();
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("ts-denied").hidden = false; return; }
    $("ts-root").hidden = false;
    $("ts-add").addEventListener("submit", add);
    $("ts-list").addEventListener("change", function (e) {
      var c = e.target.closest("[data-cond]");
      var p = e.target.closest("[data-pct]");
      if (c) items[+c.getAttribute("data-cond")].condition = c.value;
      if (p) items[+p.getAttribute("data-pct")].pct = +p.value;
      if (c || p) render();
    });
    $("ts-list").addEventListener("click", function (e) {
      var b = e.target.closest("[data-drop]");
      if (!b) return;
      items.splice(+b.getAttribute("data-drop"), 1);
      render();
    });
    $("ts-submit").addEventListener("click", submit);
    render();
    $("ts-barcode").focus();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
