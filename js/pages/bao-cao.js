/* Trang bao-cao.html (quản trị viên): 5 loại báo cáo theo biểu mẫu AD_BM6, BM7, BM8, BM10 và vi phạm; in và xuất CSV. */
(function () {
  "use strict";

  var C = window.CONST;
  var AS = window.AdminServices;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };
  var current = null; // { title, head: [...], rows: [[...]] } dùng cho xuất CSV
  var TITLES = {
    qua_han: "Báo cáo sách đang quá hạn",
    ban_doc: "Báo cáo thống kê bạn đọc",
    muon_tra: "Báo cáo sách đang được mượn và số lượt mượn",
    vi_pham: "Báo cáo vi phạm và tiền phạt",
    thu_thu: "Báo cáo tháng của thủ thư"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function d(v) { return v ? Store.fmtDate(v) : ""; }
  function money(n) { return Store.fmtMoney(n); }
  function alertBox(ok, text) {
    var box = $("rp-alert");
    box.className = "qlt-alert qlt-alert--" + (ok ? "ok" : "error");
    box.textContent = text;
    box.hidden = !text;
  }
  function stats(list) {
    return '<div class="bc-stats">' + list.map(function (x) {
      return '<div class="bc-stat"><span class="qlt-stat-num">' + esc(x[1]) + '</span><span class="qlt-stat-label">' + esc(x[0]) + "</span></div>";
    }).join("") + "</div>";
  }

  /* Mỗi loại: cột, dòng (giá trị thô cho CSV) và phần tổng quan */
  function build(type, data) {
    var s = data.summary, rows = data.rows;
    if (type === "qua_han") {
      return {
        head: ["STT", "Mã sách", "Tên sách", "Mã người mượn", "Tên người mượn", "Ngày mượn", "Hạn trả", "Số ngày quá hạn", "Trạng thái"],
        rows: rows.map(function (r, i) { return [i + 1, r.barcode, r.title, r.readerCode, r.readerName, d(r.borrowDate), d(r.dueDate), r.daysLate, r.status]; }),
        summary: stats([["Tổng số sách quá hạn trong kỳ (cuốn)", s.total]]),
        foot: "Tổng số sách quá hạn trong kỳ: " + s.total + " cuốn. Kỳ tính theo hạn trả."
      };
    }
    if (type === "ban_doc") {
      return {
        head: ["STT", "Mã bạn đọc", "Họ và tên", "Email", "Loại bạn đọc", "Ngày đăng ký", "Thẻ", "Lượt mượn trong kỳ", "Trạng thái"],
        rows: rows.map(function (r, i) { return [i + 1, r.code, r.name, r.email, r.readerType, d(r.createdAt), r.card, r.loans, r.status]; }),
        summary: stats([["Bạn đọc mới đăng ký trong kỳ", s.newReaders], ["Tài khoản hoặc thẻ đang bị khóa", s.locked], ["Tổng số bạn đọc", s.totalReaders]]),
        foot: "Tổng số bạn đọc mới đăng ký trong kỳ: " + s.newReaders + " người. Tài khoản, thẻ đang bị khóa hoặc hạn chế: " + s.locked + "."
      };
    }
    if (type === "muon_tra") {
      var sort = $("rp-sort").value;
      var list = rows.slice().sort(function (a, b) {
        if (sort === "title") return a.title.localeCompare(b.title, "vi");
        if (sort === "borrowing") return b.borrowing - a.borrowing || b.periodLoans - a.periodLoans;
        return b.periodLoans - a.periodLoans || a.title.localeCompare(b.title, "vi");
      });
      return {
        head: ["STT", "Mã sách", "Tên đầu sách", "Thể loại", "Số lượng kho", "Số lượng đang mượn", "Tổng số lượt mượn", "Trạng thái hiện tại"],
        rows: list.map(function (r, i) { return [i + 1, r.id, r.title, r.category, r.copies, r.borrowing, r.periodLoans, r.status]; }),
        summary: stats([["Đang được mượn (cuốn)", s.borrowingNow], ["Lượt mượn trong kỳ", s.periodLoans], ["Lượt trả trong kỳ", s.periodReturns],
          ["Mượn nhiều nhất", s.top || "—"]]),
        foot: "Tổng số đầu sách đang được mượn: " + s.borrowingNow + " cuốn. Tổng số lượt mượn trong kỳ: " + s.periodLoans + " lượt."
      };
    }
    if (type === "vi_pham") {
      return {
        head: ["STT", "Mã vi phạm", "Ngày", "Mã bạn đọc", "Bạn đọc", "Loại", "Sách", "Tiền phạt", "Ghi lỗi", "Trạng thái"],
        rows: rows.map(function (r, i) { return [i + 1, r.id, d(r.createdAt), r.readerCode, r.readerName, r.type, r.book, r.fine, r.strike ? "Có" : "Không", r.status]; }),
        money: [7],
        summary: stats([["Số vi phạm trong kỳ", s.total], ["Phạt phát sinh", money(s.issued)], ["Đã thu trong kỳ", money(s.collected)], ["Chưa nộp (hiện tại)", money(s.unpaid)]]),
        foot: "Phạt phát sinh " + money(s.issued) + ", đã thu " + money(s.collected) + "."
      };
    }
    var total = ["loans", "returns", "renewals", "violations", "collected", "books", "news"].map(function (k) {
      return rows.reduce(function (sum, r) { return sum + Number(r[k] || 0); }, 0);
    });
    return {
      head: ["STT", "Thủ thư", "Phiếu mượn xử lý", "Phiếu trả xử lý", "Gia hạn đã duyệt", "Vi phạm ghi nhận", "Tiền phạt đã thu", "Sách mới nhập", "Thông báo đã đăng", "Trạng thái"],
      rows: rows.map(function (r, i) { return [i + 1, r.name, r.loans, r.returns, r.renewals, r.violations, r.collected, r.books, r.news, r.status]; })
        .concat([["", "Tổng cộng", total[0], total[1], total[2], total[3], total[4], total[5], total[6], ""]]),
      money: [6],
      summary: stats([["Số thủ thư", s.librarians], ["Yêu cầu mượn hệ thống tự duyệt", s.autoLoans], ["Gia hạn hệ thống tự duyệt", s.autoRenewals]]),
      foot: "Các yêu cầu hệ thống tự duyệt không tính cho thủ thư nào."
    };
  }

  function render(type, data) {
    var b = build(type, data);
    var user = window.Auth.current();
    current = { title: TITLES[type], from: data.from, to: data.to, user: user.name, at: data.generatedAt, head: b.head, rows: b.rows, money: b.money || [] };
    $("rp-report").innerHTML =
      '<section class="qlt-card mb-3"><h2 class="qlvp-h2">' + esc(TITLES[type].toUpperCase()) + "</h2>" +
      '<p class="qlt-sub">Thời gian: từ ' + d(data.from) + " đến " + d(data.to) + " · Người lập: " + esc(user.name) + " · Ngày lập: " +
      d(data.generatedAt) + " " + new Date(data.generatedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) + "</p>" + b.summary + "</section>" +
      '<section class="qlt-card">' + (b.rows.length ? '<div class="qlt-table-wrap"><table class="qlt-table bc-table"><thead><tr>' +
        b.head.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        b.rows.map(function (r) {
          return "<tr>" + r.map(function (c, i) { return "<td>" + esc((b.money || []).indexOf(i) !== -1 && c !== "" ? money(c) : c) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>" : '<p class="qlt-sub">Không có dữ liệu trong kỳ đã chọn.</p>') +
      '<p class="mt-2">' + esc(b.foot) + "</p></section>";
  }

  async function load(e) {
    if (e) e.preventDefault();
    var type = $("rp-type").value, from = $("rp-from").value, to = $("rp-to").value;
    if (!from || !to || from > to) { alertBox(false, "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc."); return; }
    $("rp-report").innerHTML = '<p class="qlt-sub">Đang tổng hợp…</p>';
    var res = await AS.report(type, from, to, type === "muon_tra" ? $("rp-cat").value : null);
    if (!res.ok) { alertBox(false, res.msg); $("rp-report").innerHTML = ""; current = null; return; }
    alertBox(true, "");
    if (type === "muon_tra" && $("rp-cat").options.length === 1) {
      (res.data.summary.categories || []).forEach(function (c) { $("rp-cat").insertAdjacentHTML("beforeend", "<option>" + esc(c) + "</option>"); });
    }
    render(type, res.data);
  }

  function csv() {
    if (!current) { alertBox(false, "Hãy xem báo cáo trước khi xuất."); return; }
    var cell = function (v) { v = String(v == null ? "" : v); return /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [[current.title], ["Từ ngày", d(current.from), "Đến ngày", d(current.to)], ["Người lập", current.user, "Ngày lập", d(current.at)],
      ["Ghi chú", "Xuất từ website thư viện (bản demo)"], [], current.head].concat(current.rows);
    var text = "﻿" + lines.map(function (r) { return r.map(cell).join(","); }).join("\r\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    a.download = "bao-cao-" + $("rp-type").value + "-" + current.from + "-" + current.to + ".csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    alertBox(true, "Đã xuất file " + a.download + ".");
  }

  function setDefaults() {
    var type = $("rp-type").value, now = new Date();
    document.querySelectorAll("[data-for]").forEach(function (el) { el.hidden = el.getAttribute("data-for") !== type; });
    if (type === "qua_han") { $("rp-from").value = "2020-01-01"; $("rp-to").value = iso(now); }
    else if (type === "thu_thu") {
      $("rp-from").value = iso(new Date(now.getFullYear(), now.getMonth(), 1));
      $("rp-to").value = iso(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    } else {
      var from = new Date(now); from.setDate(now.getDate() - 29);
      $("rp-from").value = iso(from); $("rp-to").value = iso(now);
    }
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== C.ROLE.ADMIN || user.status !== C.USER_STATUS.ACTIVE) { $("rp-denied").hidden = false; return; }
    $("rp-root").hidden = false;
    var pre = new URLSearchParams(location.search).get("loai");
    if (pre && TITLES[pre]) $("rp-type").value = pre;
    setDefaults();
    $("rp-type").addEventListener("change", function () { setDefaults(); load(); });
    $("rp-sort").addEventListener("change", function () { load(); });
    $("rp-form").addEventListener("submit", load);
    $("rp-print").addEventListener("click", function () { if (current) window.print(); else alertBox(false, "Hãy xem báo cáo trước khi in."); });
    $("rp-csv").addEventListener("click", csv);
    load();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
