/* Trang chủ: kệ "Sách mới về thư viện" lấy 8 đầu sách mới nhất từ danh mục trên Supabase (js/services.js). */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(id) { return parseInt(String(id).replace(/\D/g, ""), 10) || 0; }

  function render(catalog) {
    var list = document.querySelector("[data-new-books]");
    if (!list) return;
    var titles = catalog.titles.slice().sort(function (a, b) { return num(b.id) - num(a.id); }).slice(0, 8);
    if (!titles.length) { list.innerHTML = '<li class="shelf-item"><p class="shelf-author">Chưa có sách.</p></li>'; return; }
    list.innerHTML = titles.map(function (t, i) {
      var copies = catalog.copies.filter(function (x) { return x.titleId === t.id; });
      var avail = copies.filter(function (x) { return x.status === "Có sẵn"; }).length;
      var state = copies.length ? (avail ? "Còn sách (" + avail + " bản)" : "Hết bản") : (t.digitalUrl ? "Tài liệu số" : "Chưa có bản");
      var author = (t.authors || []).join(", ");
      var words = String(t.title).split(/\s+/).map(function (w) { return "<span>" + esc(w) + "</span>"; }).join(" ");
      var href = "book.html?id=" + encodeURIComponent(t.id);
      return '<li class="shelf-item" style="--s:' + (i % 2 ? "0.97" : "1.03") + '">' +
        '<a class="shelf-cover" href="' + href + '" tabindex="-1" aria-hidden="true">' +
        '<div class="cover cover--arch" data-f="serif" style="' + window.LibraryServices.coverStyle(t.id, "11.5cqi") + '">' +
        '<span class="cover-art"></span><span class="cover-text"><span class="cover-kicker">' + esc(t.category) +
        '</span><span class="cover-title">' + words + '</span><span class="cover-author">' + esc(author) + "</span></span></div></a>" +
        '<h3 class="shelf-title"><a href="' + href + '">' + esc(t.title) + "</a></h3>" +
        '<p class="shelf-author">' + esc(author) + "</p>" +
        '<div class="shelf-foot"><span class="shelf-price' + (avail ? "" : " is-out") + '">' + esc(state) + "</span></div></li>";
    }).join("");
  }

  function start() { window.LibraryServices.loadCatalog().then(render); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
