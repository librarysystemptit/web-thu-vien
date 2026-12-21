/* Trang tin-tuc.html và phần tin trên index.html: danh sách tin, lọc theo loại và xem chi tiết (?id=). */
(function () {
  "use strict";

  var LABELS = { "thong-bao": "Thông báo", "sach-moi": "Sách mới", "su-kien": "Sự kiện", "bao-tri": "Bảo trì" };
  var $ = function (id) { return document.getElementById(id); };
  var listEl = $("tt-list");
  var buttons = document.querySelectorAll(".tt-filter-btn");
  var params = new URLSearchParams(location.search);
  var pagePath = location.pathname;
  var filter = LABELS[params.get("loai")] ? params.get("loai") : "all";
  var posts = [];

  function meta(post) {
    var box = document.createElement("div");
    box.className = "tt-meta";
    var badge = document.createElement("span");
    badge.className = "tt-badge";
    badge.textContent = LABELS[post.category] || "Thông báo";
    var t = document.createElement("time");
    t.className = "tt-date";
    t.textContent = window.Store.fmtDate(post.createdAt);
    t.setAttribute("datetime", String(post.createdAt).slice(0, 10));
    box.append(badge, t);
    return box;
  }
  function short(text) {
    text = String(text || "").replace(/\s+/g, " ").trim();
    return text.length > 220 ? text.slice(0, 210).replace(/\s+\S*$/, "") + "…" : text;
  }

  function apply() {
    var visible = 0;
    listEl.querySelectorAll(".tt-card").forEach(function (card) {
      var match = filter === "all" || card.getAttribute("data-category") === filter;
      card.hidden = !match;
      if (match) visible += 1;
    });
    $("tt-empty").hidden = visible > 0 || !posts.length;
    buttons.forEach(function (b) { b.classList.toggle("is-active", b.getAttribute("data-filter") === filter); b.setAttribute("aria-pressed", String(b.getAttribute("data-filter") === filter)); });
  }

  function renderList() {
    listEl.innerHTML = "";
    listEl.removeAttribute("aria-busy");
    posts.forEach(function (post) {
      var card = document.createElement("article");
      card.className = "tt-card";
      card.setAttribute("data-category", post.category || "thong-bao");
      var h = document.createElement("h2");
      h.className = "tt-card-title";
      var a = document.createElement("a");
      a.href = "tin-tuc.html?id=" + encodeURIComponent(post.id);
      a.textContent = post.title || "";
      h.appendChild(a);
      var p = document.createElement("p");
      p.className = "tt-card-desc";
      p.textContent = short(post.content);
      var more = document.createElement("a");
      more.className = "tt-more";
      more.href = a.href;
      more.textContent = "Đọc tiếp";
      more.setAttribute("aria-label", "Đọc tiếp: " + (post.title || ""));
      card.append(meta(post), h, p, more);
      listEl.appendChild(card);
    });
    apply();
  }

  function renderDetail(post) {
    document.querySelector(".tt-filters").hidden = true;
    listEl.hidden = true;
    $("tt-empty").hidden = true;
    var box = $("tt-detail");
    box.hidden = false;
    box.innerHTML = "";
    var back = document.createElement("a");
    back.className = "tt-back";
    back.href = pagePath + (post && post.category ? "?loai=" + encodeURIComponent(post.category) : "");
    back.textContent = "← Tất cả tin " + (post ? (LABELS[post.category] || "").toLowerCase() : "");
    box.appendChild(back);
    if (!post) {
      var miss = document.createElement("p");
      miss.textContent = "Không tìm thấy tin này. Có thể tin đã bị gỡ.";
      box.appendChild(miss);
      return;
    }
    document.title = post.title + " – Thư viện số";
    var h = document.createElement("h2");
    h.className = "tt-detail-title";
    h.textContent = post.title;
    box.append(meta(post), h);
    String(post.content || "").split(/\n\s*\n|\n/).forEach(function (para) {
      if (!para.trim()) return;
      var p = document.createElement("p");
      p.textContent = para.trim();
      box.appendChild(p);
    });
    if (post.author) {
      var by = document.createElement("p");
      by.className = "tt-by";
      by.textContent = "Người đăng: " + post.author + (post.updatedAt && post.updatedAt !== post.createdAt ? " · cập nhật " + window.Store.fmtDate(post.updatedAt) : "");
      box.appendChild(by);
    }
  }

  buttons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      filter = btn.getAttribute("data-filter");
      var nextParams = new URLSearchParams(location.search);
      if (filter === "all") nextParams.delete("loai");
      else nextParams.set("loai", filter);
      var query = nextParams.toString();
      history.replaceState(null, "", pagePath + (query ? "?" + query : "") + location.hash);
      apply();
    });
  });

  window.LibraryServices.listAnnouncements().then(function (res) {
    if (!res.ok) {
      listEl.removeAttribute("aria-busy");
      listEl.innerHTML = '<p class="text-danger"></p>';
      listEl.firstChild.textContent = res.msg;
      return;
    }
    posts = res.data || [];
    var id = params.get("id");
    if (id) {
      renderDetail(posts.filter(function (p) { return String(p.id) === id; })[0] || null);
      return;
    }
    renderList();
  });
})();
