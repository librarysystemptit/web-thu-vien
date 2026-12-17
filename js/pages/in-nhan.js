/* Trang in-nhan.html (thủ thư): in nhãn mã vạch Code 128 và mã ký hiệu cho bản sách. Mở sẵn đầu sách: in-nhan.html?id=T001,T002 */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var $ = function (id) { return document.getElementById(id); };
  var catalog = { titles: [], copies: [] };
  var picked = {};

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
  }

  /* ---------- Code 128 (bộ ký tự B) ---------- */
  var C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 " +
    "123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 " +
    "111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 " +
    "231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 " +
    "141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 " +
    "124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 " +
    "311141 411131 211412 211214 211232 2331112").split(" ");

  function code128Svg(text) {
    var codes = [104];
    for (var i = 0; i < text.length; i++) {
      var v = text.charCodeAt(i) - 32;
      if (v < 0 || v > 94) v = 0;
      codes.push(v);
    }
    var sum = codes[0];
    for (var j = 1; j < codes.length; j++) sum += codes[j] * j;
    codes.push(sum % 103, 106);
    var x = 10, rects = "";   // 10 đơn vị lề trắng mỗi bên
    codes.forEach(function (k) {
      var w = C128[k];
      for (var n = 0; n < w.length; n++) {
        if (n % 2 === 0) rects += '<rect x="' + x + '" y="0" width="' + w[n] + '" height="40"/>';
        x += +w[n];
      }
    });
    return '<svg viewBox="0 0 ' + (x + 10) + ' 40" preserveAspectRatio="none" role="img" aria-label="Mã vạch ' + esc(text) + '"><g fill="#000">' + rects + "</g></svg>";
  }

  /* ---------- Mã ký hiệu: thể loại – 3 chữ đầu tên tác giả – năm ---------- */
  var CAT_CODE = {
    "Văn học": "VH", "Giáo trình – Tài liệu học tập": "GT", "Công nghệ – Tin học": "CN", "Khoa học tự nhiên": "TN",
    "Khoa học xã hội": "XH", "Lịch sử": "LS", "Tâm lý – Kỹ năng sống": "KN", "Kinh tế – Quản trị": "KT", "Ngoại ngữ": "NN", "Khác": "KH"
  };
  function callNumber(t) {
    var cat = CAT_CODE[t.category] || fold(t.category).split(/[\s–-]+/).filter(Boolean).map(function (w) { return w[0]; }).join("").toUpperCase().slice(0, 3) || "KH";
    var author = fold((t.authors || [])[0] || t.title).replace(/[^A-Za-z ]/g, "").trim().split(/\s+/)[0] || "XXX";
    return cat + "-" + author.slice(0, 3).toUpperCase() + "-" + (t.year || "");
  }

  function alertBox(type, text) {
    var box = $("nl-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = text;
    box.hidden = !text;
  }

  function copiesOf(id) {
    var onlyShelf = $("nl-shelf-only").checked;
    return catalog.copies.filter(function (c) {
      return c.titleId === id && (!onlyShelf || ["Đang mượn", "Mất"].indexOf(c.status) === -1);
    });
  }

  function renderResults() {
    var q = fold($("nl-q").value.trim()).toLowerCase();
    var list = catalog.titles.filter(function (t) {
      if (!catalog.copies.some(function (c) { return c.titleId === t.id; })) return false;   // tài liệu số không có bản in
      if (!q) return true;
      var shelves = catalog.copies.filter(function (c) { return c.titleId === t.id; }).map(function (c) { return c.shelf; }).join(" ");
      return fold([t.id, t.title, (t.authors || []).join(" "), shelves].join(" ")).toLowerCase().indexOf(q) !== -1;
    });
    $("nl-results").innerHTML = list.length ? list.map(function (t) {
      var n = copiesOf(t.id).length;
      return '<label><input type="checkbox" data-id="' + esc(t.id) + '"' + (picked[t.id] ? " checked" : "") + ">" +
        '<span><span class="qlt-name">' + esc(t.title) + '</span><span class="qlt-sub">' + esc(t.id) + " · " + esc(callNumber(t)) + " · " + n + " bản</span></span></label>";
    }).join("") : '<p class="qlt-empty m-0">Không có đầu sách phù hợp.</p>';
    updateCount();
  }

  function updateCount() {
    var ids = Object.keys(picked);
    var n = ids.reduce(function (s, id) { return s + copiesOf(id).length; }, 0);
    $("nl-count").textContent = ids.length ? "Đã chọn " + ids.length + " đầu sách, " + n + " nhãn." : "Chưa chọn đầu sách nào.";
  }

  function make() {
    var labels = [];
    catalog.titles.forEach(function (t) {
      if (!picked[t.id]) return;
      copiesOf(t.id).forEach(function (c) { labels.push({ t: t, c: c }); });
    });
    if (!labels.length) { alertBox("error", "Chọn ít nhất một đầu sách có bản sách trong kho."); return; }
    alertBox("", "");
    $("nl-sheet").innerHTML = labels.map(function (l) {
      return '<div class="nl-label"><div class="nl-lib">Thư viện số' + (l.c.shelf ? " · Kệ " + esc(l.c.shelf) : "") + "</div>" +
        '<div class="nl-call">' + esc(callNumber(l.t)) + '</div><div class="nl-title">' + esc(l.t.title) + "</div>" +
        code128Svg(l.c.barcode) + '<div class="nl-code">' + esc(l.c.barcode) + "</div></div>";
    }).join("");
    $("nl-preview").hidden = false;
    $("nl-preview").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("nl-denied").hidden = false; return; }
    $("nl-root").hidden = false;
    catalog = await LS.loadCatalog(true);
    var want = (new URLSearchParams(window.location.search).get("id") || "").split(",").filter(Boolean);
    want.forEach(function (id) { picked[id.trim().toUpperCase()] = true; });
    renderResults();
    $("nl-q").addEventListener("input", renderResults);
    $("nl-shelf-only").addEventListener("change", renderResults);
    $("nl-results").addEventListener("change", function (e) {
      var id = e.target.getAttribute("data-id");
      if (!id) return;
      if (e.target.checked) picked[id] = true; else delete picked[id];
      updateCount();
    });
    $("nl-clear").addEventListener("click", function () { picked = {}; renderResults(); $("nl-preview").hidden = true; });
    $("nl-make").addEventListener("click", make);
    $("nl-print").addEventListener("click", function () { window.print(); });
    if (want.length) make();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
