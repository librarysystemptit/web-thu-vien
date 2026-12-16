/* Trang admin.html: tổng quan cho quản trị viên (RPC admin_dashboard). Biểu đồ SVG tự vẽ. */
(function () {
  "use strict";

  var C = window.CONST;
  var Store = window.Store;
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function dm(s) { var p = String(s).split("-"); return p[2] + "/" + p[1]; }
  function stat(label, value, href, warn) {
    var inner = '<span class="qlt-stat-num' + (warn ? " qt-warn" : "") + '">' + esc(value) + '</span><span class="qlt-stat-label">' + esc(label) + "</span>";
    return href ? '<a class="bc-stat qt-stat-link" href="' + href + '">' + inner + "</a>" : '<div class="bc-stat">' + inner + "</div>";
  }

  /* Nhiều ngày thì gộp theo tuần để cột không quá mảnh */
  function buckets(daily) {
    if (daily.length <= 45) return daily.map(function (d) { return { label: dm(d.day), full: Store.fmtDate(d.day), a: d.borrowed, b: d.returned }; });
    var out = [];
    for (var i = 0; i < daily.length; i += 7) {
      var part = daily.slice(i, i + 7);
      out.push({
        label: dm(part[0].day), full: Store.fmtDate(part[0].day) + " – " + Store.fmtDate(part[part.length - 1].day),
        a: part.reduce(function (s, d) { return s + d.borrowed; }, 0), b: part.reduce(function (s, d) { return s + d.returned; }, 0)
      });
    }
    return out;
  }

  function chart(daily) {
    var data = buckets(daily);
    var W = 720, H = 240, L = 34, R = 8, T = 12, B = 28;
    var max = Math.max(1, Math.max.apply(null, data.map(function (d) { return Math.max(d.a, d.b); })));
    var step = max <= 5 ? 1 : Math.ceil(max / 4);
    var top = Math.ceil(max / step) * step;
    var gw = (W - L - R) / data.length;
    var bw = Math.max(2, Math.min(14, (gw - 6) / 2));
    var y = function (v) { return T + (H - T - B) * (1 - v / top); };
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Biểu đồ cột lượt mượn và lượt trả theo ' + (daily.length > 45 ? "tuần" : "ngày") + '">';
    for (var v = 0; v <= top; v += step) {
      svg += '<line class="qt-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text class="qt-axis" x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + "</text>";
    }
    var every = Math.ceil(data.length / 10);
    data.forEach(function (d, i) {
      var x0 = L + gw * i + (gw - bw * 2 - 2) / 2;
      var bar = function (val, x, cls) {
        if (!val) return "";
        var h = Math.max(2, y(0) - y(val)), r = Math.min(4, bw / 2, h);
        var yy = y(0) - h;
        return '<path class="' + cls + '" d="M' + x + "," + y(0) + "V" + (yy + r) + "Q" + x + "," + yy + " " + (x + r) + "," + yy + "H" + (x + bw - r) +
          "Q" + (x + bw) + "," + yy + " " + (x + bw) + "," + (yy + r) + "V" + y(0) + 'Z"/>';
      };
      svg += '<g class="qt-col" tabindex="0" data-tip="' + esc(d.full + ": mượn " + d.a + ", trả " + d.b) + '">' +
        '<rect class="qt-hit" x="' + (L + gw * i) + '" y="' + T + '" width="' + gw + '" height="' + (H - T - B) + '"/>' +
        bar(d.a, x0, "qt-bar-a") + bar(d.b, x0 + bw + 2, "qt-bar-b") + "</g>";
      if (i % every === 0) svg += '<text class="qt-axis" x="' + (L + gw * i + gw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(d.label) + "</text>";
    });
    svg += '<line class="qt-base" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '"/></svg><div class="qt-tip" hidden></div>';
    $("ad-chart").innerHTML = svg;
    var tip = $("ad-chart").querySelector(".qt-tip");
    function show(g) {
      tip.textContent = g.getAttribute("data-tip");
      tip.hidden = false;
      var box = $("ad-chart").getBoundingClientRect(), r = g.querySelector(".qt-hit").getBoundingClientRect();
      tip.style.left = Math.min(box.width - 180, Math.max(0, r.left - box.left + r.width / 2 - 90)) + "px";
    }
    $("ad-chart").querySelectorAll(".qt-col").forEach(function (g) {
      g.addEventListener("mouseenter", function () { show(g); });
      g.addEventListener("focus", function () { show(g); });
      g.addEventListener("mouseleave", function () { tip.hidden = true; });
      g.addEventListener("blur", function () { tip.hidden = true; });
    });
    $("ad-chart-table").innerHTML = '<table class="qlt-table bc-table"><thead><tr><th scope="col">' + (daily.length > 45 ? "Tuần từ" : "Ngày") +
      '</th><th scope="col">Lượt mượn</th><th scope="col">Lượt trả</th></tr></thead><tbody>' +
      data.map(function (d) { return "<tr><td>" + esc(d.full) + "</td><td>" + d.a + "</td><td>" + d.b + "</td></tr>"; }).join("") + "</tbody></table>";
  }

  function render(d) {
    var n = d.now, p = d.period;
    $("ad-now").innerHTML = [
      stat("Bạn đọc hoạt động", n.readers, "quan-ly-tai-khoan.html"), stat("Thủ thư", n.librarians, "quan-ly-tai-khoan.html"),
      stat("Đầu sách", n.titles, "quan-ly-sach.html"), stat("Bản sách", n.copies, "quan-ly-sach.html"),
      stat("Đang mượn", n.borrowing, "bao-cao.html?loai=muon_tra"), stat("Đang quá hạn", n.overdue, "bao-cao.html?loai=qua_han", n.overdue > 0),
      stat("Phạt chưa nộp", Store.fmtMoney(n.unpaid), "bao-cao.html?loai=vi_pham", n.unpaid > 0),
      stat("Thẻ chờ duyệt", n.waitingCards, "quan-ly-the.html"), stat("Yêu cầu mượn chờ duyệt", n.waitingLoans, "duyet-muon.html"),
      stat("Lượt đặt trước đang chờ", n.reservations), stat("Tài khoản bị khóa", n.lockedAccounts, "quan-ly-tai-khoan.html")
    ].join("");
    $("ad-period").innerHTML = [
      stat("Bạn đọc mới", p.newReaders), stat("Lượt mượn", p.borrowed), stat("Lượt trả", p.returned),
      stat("Vi phạm", p.violations), stat("Phạt phát sinh", Store.fmtMoney(p.finesIssued)), stat("Phạt đã thu", Store.fmtMoney(p.finesCollected))
    ].join("");
    $("ad-range-label").textContent = "(" + Store.fmtDate(d.from) + " – " + Store.fmtDate(d.to) + ")";
    chart(d.daily || []);
    $("ad-top").innerHTML = d.topTitles.length
      ? '<ol class="qt-rank">' + d.topTitles.map(function (t) { return '<li><a href="book.html?id=' + esc(t.id) + '">' + esc(t.title) + "</a><span>" + t.count + " lượt</span></li>"; }).join("") + "</ol>"
      : '<p class="qlt-sub">Chưa có lượt mượn trong kỳ.</p>';
    $("ad-late").innerHTML = d.lateReaders.length
      ? '<ol class="qt-rank">' + d.lateReaders.map(function (r) {
          return "<li><span><strong>" + esc(r.name) + '</strong><span class="qlt-sub">' + esc(r.title) + " · " + esc(r.barcode) + ", hạn " + esc(Store.fmtDate(r.dueDate)) +
            '</span></span><span class="qt-warn">' + r.days + " ngày</span></li>";
        }).join("") + "</ol>"
      : '<p class="qlt-sub">Không có bạn đọc nào đang trễ hạn.</p>';
  }

  async function load(e) {
    if (e) e.preventDefault();
    var from = $("ad-from").value, to = $("ad-to").value;
    var box = $("ad-alert");
    if (!from || !to || from > to) { box.className = "qlt-alert qlt-alert--error"; box.textContent = "Ngày bắt đầu phải trước hoặc bằng ngày kết thúc."; box.hidden = false; return; }
    var res = await window.AdminServices.dashboard(from, to);
    if (!res.ok) { box.className = "qlt-alert qlt-alert--error"; box.textContent = res.msg; box.hidden = false; return; }
    box.hidden = true;
    render(res.data);
  }

  function setRange(kind) {
    var to = new Date(), from = new Date();
    if (kind === "month") from = new Date(to.getFullYear(), to.getMonth(), 1);
    else from.setDate(to.getDate() - Number(kind) + 1);
    $("ad-from").value = iso(from);
    $("ad-to").value = iso(to);
    load();
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || user.role !== C.ROLE.ADMIN || user.status !== C.USER_STATUS.ACTIVE) { $("ad-denied").hidden = false; return; }
    $("ad-root").hidden = false;
    $("ad-filter").addEventListener("submit", load);
    document.querySelectorAll("[data-range]").forEach(function (b) { b.addEventListener("click", function () { setRange(b.getAttribute("data-range")); }); });
    setRange("30");
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
