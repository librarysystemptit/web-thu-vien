/* Thanh đầu trang dùng chung cho mọi trang.
   Khi đã đăng nhập: bỏ hai nút "Đăng ký" / "Đăng nhập", thay bằng ảnh đại diện (chữ cái đầu tên) có menu thả xuống.
   Menu chính đổi theo vai trò:
     - Khách và bạn đọc: "Dịch vụ" gồm các việc của bạn đọc.
     - Thủ thư và quản trị viên: "Dịch vụ" đổi thành "Nghiệp vụ" gồm các trang làm việc.
   Cần nạp sau js/data.js và js/store.js, trước script riêng của trang. */
(function () {
  "use strict";

  if (!window.Auth) return;

  var here = (location.pathname.split("/").pop() || "index.html");
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var ICON = {
    user: '<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/><path d="M4 20a8 8 0 0 1 16 0"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l2 2M15 8l2 2"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z"/><path d="M4 19V5"/>',
    alert: '<path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17h.01"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4Z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    rules: '<path d="M7 3h8l4 4v14H7Z"/><path d="M15 3v4h4M10 12h6M10 16h6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01"/>',
    home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
    swap: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
    shelf: '<path d="M4 4v16M9 4v16M14 6l4 14"/>',
    news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
    log: '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>',
    save: '<path d="M5 3h11l3 3v15H5Z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
    out: '<path d="M15 4h4v16h-4"/><path d="M10 17l5-5-5-5M15 12H3"/>'
  };
  function icon(name) {
    return '<svg class="acc-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICON[name] + "</svg>";
  }

  var ROLE_LABEL = { bandoc: "Bạn đọc", thuthu: "Thủ thư", admin: "Quản trị viên" };

  /* Các nhóm mục trong menu ảnh đại diện, theo vai trò */
  function groups(role) {
    if (role === "thuthu" || role === "admin") {
      var work = [
        ["thu-thu.html", "home", "Trang thủ thư"],
        ["quan-ly-the.html", "card", "Quản lý thẻ"],
        ["duyet-muon.html", "swap", "Mượn và gia hạn"],
        ["quan-ly-sach.html", "shelf", "Quản lý sách"],
        ["quan-ly-vi-pham.html", "alert", "Vi phạm và tiền phạt"],
        ["dang-thong-bao.html", "news", "Đăng thông báo"],
        ["nhat-ky.html", "log", "Nhật ký thao tác"]
      ];
      if (role === "admin") work.push(["sao-luu.html", "save", "Sao lưu dữ liệu"]);
      return [work, [["doi-mat-khau.html", "key", "Đổi mật khẩu"], ["noi-quy.html", "rules", "Nội quy thư viện"]]];
    }
    return [
      [["ho-so.html", "user", "Hồ sơ cá nhân"], ["dang-ky-the.html", "card", "Thẻ thư viện của tôi"], ["doi-mat-khau.html", "key", "Đổi mật khẩu"]],
      [["sach-dang-muon.html", "book", "Sách của tôi"], ["vi-pham.html", "alert", "Vi phạm và tiền phạt"], ["thong-bao.html", "bell", "Thông báo", "notice"]],
      [["noi-quy.html", "rules", "Nội quy thư viện"], ["lien-he.html", "help", "Liên hệ hỗ trợ"]]
    ];
  }

  /* Menu "Dịch vụ" trên thanh chính */
  function serviceMenu(role) {
    if (role === "thuthu" || role === "admin") {
      return { label: "Nghiệp vụ", items: groups(role)[0].map(function (g) { return [g[0], g[2]]; }) };
    }
    return {
      label: "Dịch vụ",
      items: [
        ["dang-ky-the.html", "Thẻ thư viện"],
        ["shop.html", "Tra cứu và mượn sách"],
        ["sach-dang-muon.html", "Sách của tôi, gia hạn"],
        ["vi-pham.html", "Vi phạm và tiền phạt"],
        ["doc-tai-lieu.html", "Đọc tài liệu số"]
      ]
    };
  }

  function initials(name) {
    var words = String(name || "?").trim().split(/\s+/);
    return words[words.length - 1].charAt(0).toUpperCase();
  }

  function fixServiceMenu(user) {
    var buttons = document.querySelectorAll("#main-nav .navbar-nav > .nav-item.dropdown > .dropdown-toggle");
    var btn = Array.prototype.filter.call(buttons, function (b) { return b.textContent.trim() === "Dịch vụ"; })[0];
    if (!btn) return;
    var menu = btn.parentNode.querySelector(".dropdown-menu");
    var conf = serviceMenu(user ? user.role : "bandoc");
    btn.textContent = conf.label;
    menu.innerHTML = conf.items.map(function (it) {
      return '<li><a class="dropdown-item" href="' + it[0] + '"' + (it[0] === here ? ' aria-current="page"' : "") + ">" + esc(it[1]) + "</a></li>";
    }).join("");
  }

  function buildAvatar(user) {
    var role = user.role;
    var wrap = document.createElement("div");
    wrap.className = "dropdown acc";
    var list = groups(role).map(function (g) {
      return '<li class="acc-group"><ul>' + g.map(function (it) {
        return '<li><a class="acc-item" href="' + it[0] + '"' + (it[0] === here ? ' aria-current="page"' : "") + ">" +
          icon(it[1]) + "<span>" + esc(it[2]) + "</span>" + (it[3] === "notice" ? '<span class="acc-count" data-notice-count hidden></span>' : "") +
          "</a></li>";
      }).join("") + "</ul></li>";
    }).join("");
    wrap.innerHTML =
      '<button class="acc-btn" type="button" data-bs-toggle="dropdown" data-bs-auto-close="outside" aria-expanded="false" aria-label="Tài khoản: ' + esc(user.name) + '">' +
      '<span class="acc-avatar acc-avatar--' + esc(role) + '" aria-hidden="true">' + esc(initials(user.name)) + '<span class="acc-dot" data-notice-dot hidden></span></span>' +
      '<span class="acc-name" data-user-name>' + esc(user.name) + "</span>" +
      '<svg class="acc-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
      "</button>" +
      '<div class="dropdown-menu dropdown-menu-end acc-menu">' +
      '<div class="acc-head"><span class="acc-avatar acc-avatar--' + esc(role) + ' acc-avatar--lg" aria-hidden="true">' + esc(initials(user.name)) + "</span>" +
      '<span class="acc-who"><strong>' + esc(user.name) + "</strong><span>" + esc(user.email) + '</span><span class="acc-role">' +
      esc(ROLE_LABEL[role] || role) + (user.card && user.card.id ? " · Thẻ " + esc(user.card.id) : "") + "</span></span></div>" +
      '<ul class="acc-list">' + list + "</ul>" +
      '<button class="acc-logout" type="button" data-logout>' + icon("out") + "<span>Đăng xuất</span></button>" +
      "</div>";
    return wrap;
  }

  async function unreadNotices(user) {
    if (user.role !== "bandoc" || !window.Supabase || !window.Supabase.select) return;
    try {
      var rows = await window.Supabase.select("notifications?select=id&is_read=eq.false&limit=100");
      var n = Array.isArray(rows) ? rows.length : 0;
      document.querySelectorAll("[data-notice-dot]").forEach(function (el) { el.hidden = n === 0; });
      document.querySelectorAll("[data-notice-count]").forEach(function (el) { el.textContent = n > 99 ? "99+" : String(n); el.hidden = n === 0; });
    } catch (error) { /* chưa có bảng thông báo thì bỏ qua */ }
  }

  window.Auth.ready.then(function () {
    var user = window.Auth.current();
    fixServiceMenu(user);
    if (!user) return;

    var authLinks = document.querySelector(".header-auth");
    if (authLinks) authLinks.remove();
    var list = document.querySelector("#main-nav .navbar-nav");
    if (list) {
      Array.prototype.forEach.call(list.querySelectorAll('a[href^="dang-ky.html"], a[href^="dang-nhap.html"]'), function (a) {
        var item = a.closest("li.nav-item");
        if (item && item.parentNode === list) item.remove();
      });
    }

    var avatar = buildAvatar(user);
    var actions = document.querySelector(".header-actions");
    if (actions) actions.insertBefore(avatar, actions.firstChild);
    else if (list) { var li = document.createElement("li"); li.className = "nav-item"; li.appendChild(avatar); list.appendChild(li); }

    avatar.querySelector("[data-logout]").addEventListener("click", async function () {
      var result = await window.Auth.logout();
      if (!result.ok) window.alert(result.msg);
      window.location.href = "index.html";
    });
    unreadNotices(user);
  });
})();
