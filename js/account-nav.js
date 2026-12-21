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
    home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
    swap: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
    shelf: '<path d="M4 4v16M9 4v16M14 6l4 14"/>',
    chat: '<path d="M4 5h16v11H9l-5 4Z"/><path d="M8 9h8M8 12h5"/>',
    news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
    log: '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>',
    back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    save: '<path d="M5 3h11l3 3v15H5Z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
    out: '<path d="M15 4h4v16h-4"/><path d="M10 17l5-5-5-5M15 12H3"/>',
    gauge: '<path d="M4 15a8 8 0 1 1 16 0"/><path d="m12 15 4-5"/><path d="M3 19h18"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a5.5 5.5 0 0 1 3.5 6"/>',
    shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6Z"/><path d="m9 12 2 2 4-4"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    report: '<path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M9 17v-3M12 17v-6M15 17v-2"/>'
  };
  function icon(name) {
    return '<svg class="acc-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICON[name] + "</svg>";
  }

  var ROLE_LABEL = { bandoc: "Bạn đọc", thuthu: "Thủ thư", admin: "Quản trị viên" };

  /* Trang nào thuộc mô-đun quyền nào (xem phan-quyen.html). Thiếu quyền "xem" thì ẩn menu và chặn trang. */
  var PAGE_MODULE = {
    "quan-ly-the.html": "the", "duyet-muon.html": "muon_tra", "muon-tai-quay.html": "muon_tra", "tra-sach.html": "muon_tra",
    "quan-ly-vi-pham.html": "vi_pham", "quan-ly-sach.html": "sach", "kiem-ke.html": "sach", "in-nhan.html": "sach", "dang-thong-bao.html": "thong_bao",
    "bao-cao-thang.html": "bao_cao", "nhat-ky.html": "nhat_ky",
    "ho-tro.html": "ho_tro",
    "sach-dang-muon.html": "muon_online", "doc-tai-lieu.html": "tai_lieu_so"
  };
  var ADMIN_PAGES = [
    ["admin.html", "gauge", "Tổng quan quản trị"],
    ["quan-ly-tai-khoan.html", "users", "Quản lý tài khoản"],
    ["phan-quyen.html", "shield", "Phân quyền"],
    ["tham-so.html", "sliders", "Tham số hệ thống"],
    ["bao-cao.html", "report", "Báo cáo thống kê"],
    ["nhat-ky.html", "log", "Nhật ký thao tác"],
    ["sao-luu.html", "save", "Sao lưu, phục hồi"]
  ];
  var perms = null; // null = chưa tải được (chưa chạy migration 008): không ẩn gì
  function canView(page) {
    var m = PAGE_MODULE[page];
    if (!m || !perms || !perms[m]) return true;
    return perms[m].view !== false;
  }

  /* Các nhóm mục trong menu ảnh đại diện, theo vai trò */
  function groups(role) {
    if (role === "thuthu" || role === "admin") {
      var work = [
        ["thu-thu.html", "home", "Trang thủ thư"],
        ["quan-ly-the.html", "card", "Quản lý thẻ"],
        ["duyet-muon.html", "swap", "Duyệt mượn, gia hạn"],
        ["muon-tai-quay.html", "book", "Mượn tại quầy"],
        ["tra-sach.html", "back", "Nhận sách trả"],
        ["quan-ly-sach.html", "shelf", "Quản lý sách"],
        ["kiem-ke.html", "shelf", "Kiểm kê kho"],
        ["quan-ly-vi-pham.html", "alert", "Vi phạm và tiền phạt"],
        ["ho-tro.html", "chat", "Hỗ trợ bạn đọc"],
        ["dang-thong-bao.html", "news", "Đăng thông báo"],
        ["bao-cao-thang.html", "chart", "Báo cáo tháng"],
        ["nhat-ky.html", "log", "Nhật ký thao tác"]
      ];
      if (role === "admin") {
        return [ADMIN_PAGES, work.filter(function (w) { return w[0] !== "nhat-ky.html"; }), [["doi-mat-khau.html", "key", "Đổi mật khẩu"]]];
      }
      return [work.filter(function (w) { return canView(w[0]); }), [["doi-mat-khau.html", "key", "Đổi mật khẩu"]]];
    }
    return [
      [["ho-so.html", "user", "Hồ sơ cá nhân"], ["dang-ky-the.html", "card", "Thẻ thư viện của tôi"], ["doi-mat-khau.html", "key", "Đổi mật khẩu"]],
      [["sach-dang-muon.html", "book", "Sách của tôi"], ["vi-pham.html", "alert", "Vi phạm và tiền phạt"], ["thong-bao.html", "bell", "Thông báo", "notice"]]
    ];
  }

  /* Menu "Dịch vụ" trên thanh chính */
  function serviceMenu(role) {
    if (role === "admin") {
      return { label: "Quản trị", items: ADMIN_PAGES.map(function (g) { return [g[0], g[2]]; }).concat([["thu-thu.html", "Nghiệp vụ thủ thư"]]) };
    }
    if (role === "thuthu") {
      return { label: "Nghiệp vụ", items: groups(role)[0].map(function (g) { return [g[0], g[2]]; }) };
    }
    return {
      label: "Dịch vụ",
      items: [
        ["dang-ky-the.html", "Thẻ thư viện"],
        ["shop.html", "Tra cứu và mượn sách"],
        ["sach-dang-muon.html", "Sách của tôi, gia hạn, đặt trước"],
        ["vi-pham.html", "Vi phạm và tiền phạt"],
        ["doc-tai-lieu.html", "Đọc tài liệu số"]
      ].filter(function (it) { return canView(it[0]); })
    };
  }

  function initials(name) {
    var words = String(name || "?").trim().split(/\s+/);
    return words[words.length - 1].charAt(0).toUpperCase();
  }

  function fixServiceMenu(user) {
    var buttons = document.querySelectorAll("#main-nav .navbar-nav > .nav-item.dropdown > .dropdown-toggle");
    var btn = Array.prototype.filter.call(buttons, function (b) { return /^(Dịch vụ|Nghiệp vụ|Quản trị)$/.test(b.textContent.trim()); })[0];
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

  /* Thanh bên của các trang làm việc: ẩn mục thiếu quyền; quản trị viên có thêm nhóm "Quản trị" */
  function fixSidebar(user) {
    document.querySelectorAll(".tth-func[href]").forEach(function (t) { if (!canView(t.getAttribute("href"))) t.hidden = true; });
    var side = document.querySelector(".qlt-side");
    if (!side) return;
    Array.prototype.forEach.call(side.querySelectorAll("a[href]"), function (a) {
      if (!canView(a.getAttribute("href"))) a.closest("li").hidden = true;
    });
    /* Trang dùng chung cho thủ thư và quản trị viên (nhat-ky.html): admin thấy thanh bên quản trị như các trang admin khác */
    if (user.role === "admin" && side.hasAttribute("data-shared")) {
      side.setAttribute("aria-label", "Menu quản trị");
      side.innerHTML = '<p class="qlt-side-title">Quản trị</p><ul>' + ADMIN_PAGES.map(function (p) {
        var cur = p[0] === here ? ' aria-current="page"' : "";
        return '<li><a href="' + p[0] + '"' + cur + ">" + esc(p[2] === "Tổng quan quản trị" ? "Tổng quan" : p[2]) + "</a></li>";
      }).join("") + '</ul><p class="qlt-side-title qlt-side-title--gap">Nghiệp vụ</p><ul><li><a href="thu-thu.html">Trang thủ thư</a></li></ul>';
      return;
    }
    if (user.role === "admin" && !side.querySelector('a[href="admin.html"]')) {
      var box = document.createElement("div");
      box.innerHTML = '<p class="qlt-side-title qlt-side-title--gap">Quản trị</p><ul>' + ADMIN_PAGES.map(function (p) {
        return '<li><a href="' + p[0] + '">' + esc(p[2]) + "</a></li>";
      }).join("") + "</ul>";
      while (box.firstChild) side.appendChild(box.firstChild);
    }
  }

  /* Trang thuộc mô-đun mà tài khoản không có quyền xem: thay nội dung bằng thông báo */
  function blockPage() {
    var main = document.getElementById("main");
    if (!main) return;
    /* Dải tiêu đề đầu trang (.page-head) cũng ẩn đi; khung nội dung là .container đầu tiên nằm ngoài dải đó */
    Array.prototype.forEach.call(main.querySelectorAll(".page-head"), function (el) { el.hidden = true; });
    var box = main.querySelector(".qlt-shell") || Array.prototype.find.call(main.querySelectorAll(".container"), function (el) {
      return !el.closest(".page-head");
    }) || main;
    Array.prototype.forEach.call(box.children, function (el) {
      if (!el.classList.contains("qlt-side")) { el.hidden = true; el.setAttribute("data-perm-hidden", ""); }
    });
    var div = document.createElement("div");
    div.className = "qlt-denied";
    div.setAttribute("role", "alert");
    div.innerHTML = '<h1 class="qlt-title">Chưa được cấp quyền</h1>' +
      '<p class="qlt-lead">Tài khoản của bạn chưa được quản trị viên cấp quyền xem trang này. Nếu cần sử dụng, hãy liên hệ quản trị viên.</p>' +
      '<a class="btn btn-primary" href="' + window.Auth.homeFor(window.Auth.current().role) + '">Về trang làm việc</a>';
    box.appendChild(div);
    // Script riêng của trang có thể bỏ ẩn nội dung sau đó: giữ nguyên trạng thái ẩn
    new MutationObserver(function () {
      box.querySelectorAll("[data-perm-hidden]").forEach(function (el) { if (!el.hidden) el.hidden = true; });
    }).observe(box, { attributes: true, subtree: true, attributeFilter: ["hidden"] });
  }

  async function loadPerms(user) {
    if (user.role === "admin" || !window.Supabase || !window.Supabase.rpc) return;
    try { perms = await window.Supabase.rpc("my_permissions", {}); } catch (error) { perms = null; }
    window.Auth.perms = perms;
  }

  window.Auth.can = function (module, action) {
    var user = window.Auth.current();
    if (!user) return false;
    if (user.role === "admin") return true;
    if (!perms || !perms[module]) return true;
    return !!perms[module][action || "view"];
  };

  /* Script riêng của trang nạp sau file này nên sẽ chờ tới khi quyền đã tải và trang đã được chặn (nếu cần) */
  var blocked = false;
  window.Auth.ready = window.Auth.ready.then(async function (value) {
    var user = window.Auth.current();
    if (user && user.mustChangePassword && here !== "doi-mat-khau.html") {
      window.location.replace("doi-mat-khau.html?bat-buoc=1");
      return value;
    }
    if (user) await loadPerms(user);
    if (user && !canView(here)) {
      blocked = true;
      // Trang bị chặn: không gọi các hàm nghiệp vụ của trang (máy chủ cũng sẽ từ chối)
      if (window.Supabase) window.Supabase.rpc = function () { return new Promise(function () {}); };
    }
    return value;
  });

  window.Auth.ready.then(async function () {
    var user = window.Auth.current();
    if (user && user.mustChangePassword && here !== "doi-mat-khau.html") return;
    fixServiceMenu(user);
    if (!user) return;
    fixSidebar(user);
    if (blocked) blockPage();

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
