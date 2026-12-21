(function () {
  "use strict";

  var list = document.querySelector("[data-home-news]");
  var labels = {
    "thong-bao": "Thông báo",
    "sach-moi": "Sách mới",
    "su-kien": "Sự kiện",
    "bao-tri": "Bảo trì"
  };

  function showState(message, isError) {
    var state = document.createElement("p");
    state.className = "home-news-state" + (isError ? " text-danger" : "");
    state.textContent = message;
    list.replaceChildren(state);
    list.removeAttribute("aria-busy");
  }

  function timestamp(post) {
    var value = Date.parse(post.createdAt || "");
    return Number.isNaN(value) ? 0 : value;
  }

  function createCard(post) {
    var card = document.createElement("article");
    card.className = "home-news-card";

    var meta = document.createElement("div");
    meta.className = "home-news-meta";
    var category = document.createElement("span");
    category.className = "home-news-category";
    category.textContent = labels[post.category] || post.category || "Tin tức";
    meta.appendChild(category);

    if (post.createdAt) {
      var date = document.createElement("time");
      date.className = "home-news-date";
      date.dateTime = String(post.createdAt).slice(0, 10);
      date.textContent = window.Store.fmtDate(post.createdAt);
      meta.appendChild(date);
    }

    var href = "tin-tuc.html?id=" + encodeURIComponent(post.id);
    var title = document.createElement("h3");
    title.className = "home-news-title";
    var titleLink = document.createElement("a");
    titleLink.href = href;
    titleLink.textContent = post.title || "Tin tức thư viện";
    title.appendChild(titleLink);

    var description = document.createElement("p");
    description.className = "home-news-description";
    description.textContent = String(post.content || "").replace(/\s+/g, " ").trim();

    var more = document.createElement("a");
    more.className = "home-news-more";
    more.href = href;
    more.textContent = "Đọc tiếp";
    more.setAttribute("aria-label", "Đọc tiếp: " + (post.title || "Tin tức thư viện"));

    card.append(meta, title, description, more);
    return card;
  }

  function render(posts) {
    posts.sort(function (a, b) { return timestamp(b) - timestamp(a); });
    if (!posts.length) {
      showState("Chưa có tin tức hoặc sự kiện mới.", false);
      return;
    }
    list.replaceChildren.apply(list, posts.slice(0, 3).map(createCard));
    list.removeAttribute("aria-busy");
  }

  if (!list) return;
  if (!window.LibraryServices || typeof window.LibraryServices.listAnnouncements !== "function") {
    showState("Không thể tải tin tức lúc này.", true);
    return;
  }

  window.LibraryServices.listAnnouncements().then(function (result) {
    if (!result || !result.ok) {
      showState(result && result.msg ? result.msg : "Không tải được tin tức.", true);
      return;
    }
    render(Array.isArray(result.data) ? result.data.slice() : []);
  }).catch(function (error) {
    console.error("Không tải được tin tức trên trang chủ:", error);
    showState("Không tải được tin tức. Vui lòng thử lại sau.", true);
  });
})();
