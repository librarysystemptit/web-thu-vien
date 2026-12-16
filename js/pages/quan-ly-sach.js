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

  async function start() {
    var user = window.Auth && window.Auth.current();
    if (!user || [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) === -1) return;
    fillCategories();
    $("qls-book-form").addEventListener("submit", submitTitle);
    $("qls-q").addEventListener("input", render);
    $("qls-cancel-edit").addEventListener("click", function () { setMode(null); });
    bindList();
    await reload();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
