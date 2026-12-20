/* Trang chủ: kệ "Sách mới về thư viện" (8 đầu sách mới nhất) và mục Sự kiện (4 sự kiện sắp diễn ra), lấy từ Supabase (js/services.js). */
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

  /* Mục Sự kiện: 4 sự kiện sắp diễn ra gần nhất, lấy từ tin loại "Sự kiện" (announcement_list) */
  function renderEvents(res) {
    var list = document.querySelector("[data-events]");
    if (!list) return;
    list.removeAttribute("aria-busy");
    var E = window.LibraryEvents;
    var posts = (res.ok ? res.data || [] : []).filter(function (p) { return p.category === "su-kien" && E.isUpcoming(p) && !p.scheduled; })
      .sort(function (a, b) { return new Date(a.eventAt) - new Date(b.eventAt); }).slice(0, 4);
    if (!posts.length) {
      list.innerHTML = '<li class="event event--empty"><p class="event-desc">' +
        (res.ok ? 'Chưa có sự kiện sắp diễn ra. Xem các sự kiện đã tổ chức ở <a href="tin-tuc.html?loai=su-kien">trang Tin tức</a>.' : "Không tải được danh sách sự kiện.") + "</p></li>";
      return;
    }
    list.innerHTML = posts.map(function (post) {
      var d = E.parts(post.eventAt);
      var desc = String(post.content || "").replace(/\s+/g, " ").trim();
      if (desc.length > 140) desc = desc.slice(0, 130).replace(/\s+\S*$/, "") + "…";
      var mine = post.mySeats ? '<li class="event-mine">Bạn đã đăng ký ' + post.mySeats + " chỗ</li>" : "";
      return '<li class="event">' +
        '<div class="event-date" aria-hidden="true"><span class="event-month">' + d.month + '</span><span class="event-day">' + d.day +
        '</span><span class="event-dow">' + d.dowShort + "</span></div>" +
        '<div><p class="event-type">Sự kiện <span class="visually-hidden">lúc ' + esc(d.full) + "</span></p>" +
        '<h3 class="event-title">' + esc(post.title) + "</h3>" +
        '<p class="event-desc">' + esc(desc) + "</p>" +
        '<ul class="event-meta">' +
        '<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg>' + d.time + "</li>" +
        '<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>' + esc(post.location || "") + "</li>" +
        '<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5A2.5 2.5 0 0 0 5.5 6h13A2.5 2.5 0 0 0 21 8.5v1.5a2 2 0 0 0 0 4v1.5a2.5 2.5 0 0 0-2.5 2.5h-13A2.5 2.5 0 0 0 3 15.5V14a2 2 0 0 0 0-4Z"/><path d="M14.5 6.5v11" stroke-dasharray="1.5 2.2"/></svg>Miễn phí · ' + E.seatsText(post) + "</li>" +
        mine + "</ul></div>" +
        '<a class="btn btn-outline-ink btn-sm" href="tin-tuc.html?id=' + encodeURIComponent(post.id) + '">' + (post.mySeats ? "Xem đăng ký" : "Xem chi tiết") +
        '<span class="visually-hidden"> ' + esc(post.title) + "</span></a></li>";
    }).join("");
  }

  function start() {
    window.LibraryServices.loadCatalog().then(render);
    (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(function () {
      return window.LibraryServices.listAnnouncements();
    }).then(renderEvents, function () { renderEvents({ ok: false }); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
