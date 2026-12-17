/* Trang quan-ly-sach.html (thủ thư): thêm đầu sách, thêm bản sách, đổi trạng thái bản sách.
   Dữ liệu trên Supabase qua js/services.js (title_create, copy_add, copy_set_status, title_delete). */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var $ = function (id) { return document.getElementById(id); };
  var MANUAL = ["Có sẵn", "Hỏng", "Mất", "Chỉ đọc tại chỗ", "Bảo trì"];
  var open = {};       // đầu sách đang mở rộng
  var editing = null;  // mã đầu sách đang sửa (null = đang thêm mới)
  var armedDelete = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d"); }
  function alertBox(ok, text) {
    var box = $("qls-alert");
    box.className = "qls-alert " + (ok ? "qls-alert--ok" : "qls-alert--error");
    box.textContent = text;
    box.hidden = !text;
  }
  function tone(status) {
    return status === "Có sẵn" ? "ok" : status === "Đang mượn" || status === "Đã giữ" ? "wait" :
      status === "Chỉ đọc tại chỗ" ? "info" : "bad";
  }

  function render() {
    var cat = window.__qlsCatalog || { titles: [], copies: [] };
    var q = norm($("qls-q").value);
    var titles = cat.titles.filter(function (t) {
      if (!q) return true;
      var codes = cat.copies.filter(function (c) { return c.titleId === t.id; }).map(function (c) { return c.barcode; }).join(" ");
      return norm([t.id, t.title, (t.authors || []).join(" "), t.isbn, t.publisher, codes].join(" ")).indexOf(q) !== -1;
    }).sort(function (a, b) { return String(b.id).localeCompare(String(a.id), "vi", { numeric: true }); });
    $("qls-count").textContent = titles.length + " / " + cat.titles.length + " đầu sách · " + cat.copies.length + " bản sách";

    $("qls-list").innerHTML = titles.length ? titles.map(function (t) {
      var copies = cat.copies.filter(function (c) { return c.titleId === t.id; });
      var avail = copies.filter(function (c) { return c.status === "Có sẵn"; }).length;
      var rows = copies.map(function (c) {
        var locked = MANUAL.indexOf(c.status) === -1;
        return "<tr><td><code>" + esc(c.barcode) + "</code></td><td>" + esc(c.shelf || "—") + "</td><td>" +
          (locked
            ? '<span class="qls-badge qls-badge--' + tone(c.status) + '">' + esc(c.status) + '</span> <span class="qls-sub">(đổi khi trả sách)</span>'
            : '<select class="qls-select" data-copy="' + esc(c.barcode) + '" aria-label="Trạng thái bản sách ' + esc(c.barcode) + '">' +
              MANUAL.map(function (s) { return "<option" + (s === c.status ? " selected" : "") + ">" + esc(s) + "</option>"; }).join("") +
              "</select>") + "</td></tr>";
      }).join("");
      return '<details class="qls-title-row"' + (open[t.id] ? " open" : "") + ' data-title="' + esc(t.id) + '">' +
        "<summary><span class=\"qls-code\">" + esc(t.id) + "</span>" +
        '<span class="qls-tmain"><strong>' + esc(t.title) + "</strong><span class=\"qls-sub\">" +
        esc((t.authors || []).join(", ")) + " · " + esc(t.publisher) + (t.year ? " · " + esc(t.year) : "") + " · " + esc(t.category) + "</span></span>" +
        '<span class="qls-avail">' + (copies.length ? avail + "/" + copies.length + " có sẵn" : (t.digitalUrl ? "Tài liệu số" : "Chưa có bản")) + "</span></summary>" +
        '<div class="qls-detail">' +
        (copies.length ? '<div class="qls-table-wrap"><table class="qls-table qls-table--copies"><thead><tr><th scope="col">Mã vạch</th><th scope="col">Kệ</th><th scope="col">Trạng thái</th></tr></thead><tbody>' + rows + "</tbody></table></div>" : "") +
        '<form class="qls-add-copy" data-add="' + esc(t.id) + '">' +
        '<label class="qls-label" for="qa-n-' + esc(t.id) + '">Thêm bản sách</label>' +
        '<input class="qls-input" id="qa-n-' + esc(t.id) + '" name="n" type="number" min="1" max="50" value="1" aria-label="Số bản">' +
        '<input class="qls-input" name="shelf" type="text" maxlength="20" placeholder="Kệ" value="' + esc(copies[0] ? copies[0].shelf : "") + '" aria-label="Vị trí kệ">' +
        '<button class="qls-btn qls-btn--sm" type="submit">Thêm</button>' +
        '<button class="qls-btn qls-btn--ghost qls-btn--sm" type="button" data-edit="' + esc(t.id) + '">Sửa thông tin</button>' +
        (copies.length ? '<a class="qls-btn qls-btn--ghost qls-btn--sm" href="in-nhan.html?id=' + encodeURIComponent(t.id) + '">In nhãn</a>' : "") +
        '<button class="qls-btn qls-btn--danger qls-btn--sm" type="button" data-del="' + esc(t.id) + '">' +
        (armedDelete === t.id ? "Bấm lần nữa để xóa" : "Xóa đầu sách") + "</button>" +
        "</form></div></details>";
    }).join("") : '<p class="text-muted">Không có đầu sách nào khớp.</p>';
  }

  async function reload() {
    window.__qlsCatalog = await LS.loadCatalog(true);
    if (LS.catalogSource() !== "supabase") {
      alertBox(false, "Chưa đọc được danh mục từ Supabase (đang hiện dữ liệu mẫu). Hãy chạy file supabase/migrations/202612140006_library_catalog_loans.sql.");
    }
    render();
  }

  function fillCategories() {
    var cats = (window.SEED && window.SEED.categories) || ["Khác"];
    $("qls-category").innerHTML = cats.map(function (c) { return "<option>" + esc(c) + "</option>"; }).join("");
  }

  function setMode(t) {
    editing = t ? t.id : null;
    $("qls-head-title").textContent = t ? "Sửa đầu sách " + t.id : "Thêm đầu sách";
    $("qls-submit").textContent = t ? "Lưu thay đổi" : "Thêm đầu sách & sinh mã vạch bản sách";
    $("qls-cancel-edit").hidden = !t;
    document.querySelectorAll("[data-new-only]").forEach(function (el) { el.hidden = !!t; });
    $("qls-form-error").textContent = "";
    if (!t) { $("qls-book-form").reset(); fillCategories(); return; }
    $("qls-name").value = t.title;
    $("qls-author").value = (t.authors || []).join(", ");
    $("qls-publisher").value = t.publisher || "";
    $("qls-year").value = t.year || "";
    $("qls-isbn").value = t.isbn || "";
    if (![].some.call($("qls-category").options, function (o) { return o.value === t.category; })) {
      $("qls-category").insertAdjacentHTML("beforeend", "<option>" + esc(t.category) + "</option>");
    }
    $("qls-category").value = t.category;
    $("qls-price").value = t.price || 0;
    $("qls-digital").value = t.digitalUrl || "";
    $("qls-summary").value = t.summary || "";
    $("qls-name").focus();
    $("qls-book-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function submitTitle(e) {
    e.preventDefault();
    var f = {
      title: $("qls-name").value.trim(), authors: $("qls-author").value.trim(), publisher: $("qls-publisher").value.trim(),
      year: $("qls-year").value, isbn: $("qls-isbn").value.trim(), category: $("qls-category").value,
      price: $("qls-price").value, copies: $("qls-copies").value, shelf: $("qls-shelf").value.trim(),
      digitalUrl: $("qls-digital").value.trim(), summary: $("qls-summary").value.trim()
    };
    var err = !f.title ? "Vui lòng nhập tên đầu sách." : !f.authors ? "Vui lòng nhập tác giả." :
      !f.publisher ? "Vui lòng nhập nhà xuất bản." : !editing && Number(f.copies) > 0 && !f.shelf ? "Vui lòng nhập vị trí kệ cho bản sách." : "";
    $("qls-form-error").textContent = err;
    if (err) return;
    $("qls-submit").disabled = true;
    if (editing) {
      var id = editing;
      var upd = await LS.updateTitle(id, f);
      $("qls-submit").disabled = false;
      if (!upd.ok) { $("qls-form-error").textContent = upd.msg; return; }
      setMode(null);
      open[id] = true;
      await reload();
      alertBox(true, upd.msg);
      return;
    }
    var res = await LS.createTitle(f);
    $("qls-submit").disabled = false;
    if (!res.ok) { $("qls-form-error").textContent = res.msg; return; }
    $("qls-book-form").reset();
    fillCategories();
    open[res.data.id] = true;
    await reload();
    alertBox(true, res.msg + " Bạn đọc đã tìm thấy sách này ở trang Tra cứu.");
  }

  function bindList() {
    var list = $("qls-list");
    list.addEventListener("toggle", function (e) {
      var d = e.target.closest && e.target.closest("details[data-title]");
      if (d) open[d.getAttribute("data-title")] = d.open;
    }, true);
    list.addEventListener("change", async function (e) {
      var sel = e.target.closest("[data-copy]");
      if (!sel) return;
      sel.disabled = true;
      var res = await LS.setCopyStatus(sel.getAttribute("data-copy"), sel.value);
      alertBox(res.ok, res.msg);
      await reload();
    });
    list.addEventListener("submit", async function (e) {
      var form = e.target.closest("[data-add]");
      if (!form) return;
      e.preventDefault();
      var res = await LS.addCopies(form.getAttribute("data-add"), form.elements.n.value, form.elements.shelf.value.trim());
      alertBox(res.ok, res.msg);
      if (res.ok) await reload();
    });
    list.addEventListener("click", async function (e) {
      var ed = e.target.closest("[data-edit]");
      if (ed) {
        var t = (window.__qlsCatalog.titles || []).filter(function (x) { return x.id === ed.getAttribute("data-edit"); })[0];
        if (t) setMode(t);
        return;
      }
      var btn = e.target.closest("[data-del]");
      if (!btn) return;
      var id = btn.getAttribute("data-del");
      if (armedDelete !== id) { armedDelete = id; render(); return; }
      armedDelete = null;
      var res = await LS.deleteTitle(id);
      alertBox(res.ok, res.msg);
      await reload();
    });
  }

  /* ---------- Nhập nhiều đầu sách từ CSV ---------- */
  var importRows = [];

  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, "");
    var first = text.split(/\r?\n/)[0] || "";
    var delim = (first.split(";").length > first.split(",").length) ? ";" : ",";
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c.trim() !== ""; }); });
  }

  function checkRows(rows) {
    var cats = (window.SEED && window.SEED.categories) || ["Khác"];
    var known = {};
    ((window.__qlsCatalog || {}).titles || []).forEach(function (t) { if (t.isbn) known[t.isbn.replace(/[^0-9X]/gi, "")] = t.id; });
    var seen = {};
    return rows.map(function (r, i) {
      var c = function (k) { return String(r[k] == null ? "" : r[k]).trim(); };
      var f = {
        line: i + 2, title: c(0), authors: c(1).split(/[;,]/).map(function (a) { return a.trim(); }).filter(Boolean).join(", "),
        publisher: c(2), year: c(3), isbn: c(4), category: c(5) || "Khác", price: c(6).replace(/[^0-9]/g, ""),
        copies: c(7) || "1", shelf: c(8).toUpperCase(), summary: c(9), digitalUrl: ""
      };
      var errs = [], notes = [];
      if (!f.title) errs.push("thiếu tên sách");
      if (!f.authors) errs.push("thiếu tác giả");
      if (!f.publisher) errs.push("thiếu nhà xuất bản");
      if (f.year && !(/^\d{4}$/.test(f.year) && +f.year >= 1900 && +f.year <= 2100)) errs.push("năm không hợp lệ");
      var isbn = f.isbn.replace(/[^0-9X]/gi, "");
      if (f.isbn && !(isbn.length === 10 || isbn.length === 13)) errs.push("ISBN phải có 10 hoặc 13 số");
      else if (isbn && known[isbn]) errs.push("trùng ISBN với " + known[isbn]);
      else if (isbn && seen[isbn]) errs.push("trùng ISBN với dòng " + seen[isbn]);
      if (isbn) seen[isbn] = f.line;
      if (!/^\d+$/.test(f.copies) || +f.copies < 1 || +f.copies > 50) errs.push("số bản từ 1 đến 50");
      if (!f.shelf) errs.push("thiếu kệ");
      if (cats.indexOf(f.category) === -1) { notes.push('thể loại "' + f.category + '" chuyển thành Khác'); f.category = "Khác"; }
      if (!f.price) f.price = "0";
      return { f: f, errs: errs, notes: notes, done: null };
    });
  }

  function renderImport() {
    var box = $("qls-import-preview");
    if (!importRows.length) { box.innerHTML = ""; $("qls-import").disabled = true; return; }
    var ok = importRows.filter(function (r) { return !r.errs.length && !r.done; }).length;
    var bad = importRows.filter(function (r) { return r.errs.length; }).length;
    box.innerHTML = '<p class="qls-sub mt-2 mb-2">' + importRows.length + " dòng: " + ok + " dòng sẵn sàng nhập" + (bad ? ", " + bad + " dòng lỗi (bỏ qua khi nhập)" : "") + ".</p>" +
      '<div class="qls-table-wrap"><table class="qls-table"><thead><tr><th scope="col">Dòng</th><th scope="col">Tên sách</th><th scope="col">Thể loại</th><th scope="col">Số bản / kệ</th><th scope="col">Kết quả kiểm tra</th></tr></thead><tbody>' +
      importRows.map(function (r) {
        var st = r.done ? '<span class="qls-badge qls-badge--' + (r.done.ok ? "ok" : "bad") + '">' + esc(r.done.msg) + "</span>"
          : r.errs.length ? '<span class="qls-badge qls-badge--bad">Lỗi: ' + esc(r.errs.join("; ")) + "</span>"
          : '<span class="qls-badge qls-badge--ok">Hợp lệ</span>';
        return "<tr><td>" + r.f.line + "</td><td>" + esc(r.f.title || "—") + '<span class="qls-sub d-block">' + esc(r.f.authors) + "</span></td><td>" + esc(r.f.category) +
          "</td><td>" + esc(r.f.copies) + " · " + esc(r.f.shelf || "—") + "</td><td>" + st +
          (r.notes.length ? '<span class="qls-sub d-block">' + esc(r.notes.join("; ")) + "</span>" : "") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    $("qls-import").disabled = ok === 0;
  }

  function readCsv() {
    var file = $("qls-csv").files[0];
    importRows = [];
    if (!file) { renderImport(); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var rows = parseCsv(String(reader.result || ""));
      if (rows.length && /t[eê]n/i.test(rows[0][0] || "")) rows.shift();   // bỏ dòng tiêu đề
      if (!rows.length) { alertBox(false, "File không có dòng dữ liệu nào."); renderImport(); return; }
      if (rows.length > 300) { alertBox(false, "Mỗi lần nhập tối đa 300 dòng."); renderImport(); return; }
      importRows = checkRows(rows);
      renderImport();
    };
    reader.readAsText(file, "utf-8");
  }

  async function runImport() {
    $("qls-import").disabled = true;
    var okCount = 0;
    for (var i = 0; i < importRows.length; i++) {
      var r = importRows[i];
      if (r.errs.length || r.done) continue;
      var res = await LS.createTitle(r.f);
      r.done = { ok: res.ok, msg: res.ok ? "Đã thêm " + res.data.id : res.msg };
      if (res.ok) okCount++;
      renderImport();
    }
    await reload();
    alertBox(true, "Đã nhập " + okCount + " đầu sách từ file CSV.");
  }

  async function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) === -1) return;
    fillCategories();
    $("qls-book-form").addEventListener("submit", submitTitle);
    $("qls-q").addEventListener("input", render);
    $("qls-cancel-edit").addEventListener("click", function () { setMode(null); });
    $("qls-csv").addEventListener("change", readCsv);
    $("qls-import").addEventListener("click", runImport);
    bindList();
    await reload();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
