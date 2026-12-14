/* Menu tài khoản dùng chung cho các trang bạn đọc (đến khi có js/layout.js).
   Khi đã đăng nhập: thay hai mục "Đăng ký" và "Đăng nhập" ở thanh menu bằng menu tên người dùng.
   Cần nạp sau js/data.js và js/store.js, trước script riêng của trang. */
(function () {
  "use strict";

  if (!window.Auth) return;
  window.Auth.ready.then(function () {
  var user = window.Auth.current();
  if (!user) return;

  var list = document.querySelector("#main-nav .navbar-nav");
  if (!list) return;

  var authLinks = document.querySelector(".header-auth");
  if (authLinks) authLinks.remove();

  Array.prototype.forEach.call(list.querySelectorAll('a[href="dang-ky.html"], a[href="dang-nhap.html"]'), function (a) {
    var item = a.closest("li.nav-item");
    // Chỉ bỏ hai mục nằm trực tiếp trên thanh menu, không đụng tới mục trong menu thả xuống
    if (item && item.parentNode === list) item.remove();
  });

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var here = (location.pathname.split("/").pop() || "index.html");
  function current(href) { return href === here ? ' aria-current="page"' : ""; }

  var staff = user.role === "thuthu" || user.role === "admin";
  var li = document.createElement("li");
  li.className = "nav-item dropdown ms-lg-3";
  li.innerHTML =
    '<button class="nav-link dropdown-toggle" type="button" data-user-name data-bs-toggle="dropdown" aria-expanded="false">' +
    esc(user.name) + "</button>" +
    '<ul class="dropdown-menu dropdown-menu-end">' +
    (staff
      ? '<li><a class="dropdown-item" href="thu-thu.html"' + current("thu-thu.html") + ">Trang thủ thư</a></li>" +
        '<li><a class="dropdown-item" href="quan-ly-the.html"' + current("quan-ly-the.html") + ">Quản lý thẻ</a></li>" +
        '<li><a class="dropdown-item" href="duyet-muon.html"' + current("duyet-muon.html") + ">Mượn và gia hạn</a></li>" +
        '<li><a class="dropdown-item" href="quan-ly-sach.html"' + current("quan-ly-sach.html") + ">Quản lý sách</a></li>" +
        '<li><a class="dropdown-item" href="quan-ly-vi-pham.html"' + current("quan-ly-vi-pham.html") + ">Vi phạm và tiền phạt</a></li>" +
        '<li><a class="dropdown-item" href="dang-thong-bao.html"' + current("dang-thong-bao.html") + ">Đăng thông báo</a></li>" +
        '<li><a class="dropdown-item" href="nhat-ky.html"' + current("nhat-ky.html") + ">Nhật ký thao tác</a></li>" +
        (user.role === "admin" ? '<li><a class="dropdown-item" href="sao-luu.html"' + current("sao-luu.html") + ">Sao lưu dữ liệu</a></li>" : "")
      : '<li><a class="dropdown-item" href="ho-so.html"' + current("ho-so.html") + ">Hồ sơ cá nhân</a></li>" +
        '<li><a class="dropdown-item" href="doi-mat-khau.html"' + current("doi-mat-khau.html") + ">Đổi mật khẩu</a></li>" +
        '<li><a class="dropdown-item" href="dang-ky-the.html"' + current("dang-ky-the.html") + ">Thẻ thư viện của tôi</a></li>" +
        '<li><a class="dropdown-item" href="sach-dang-muon.html"' + current("sach-dang-muon.html") + ">Sách đang mượn</a></li>" +
        '<li><a class="dropdown-item" href="vi-pham.html"' + current("vi-pham.html") + ">Vi phạm và tiền phạt</a></li>" +
        '<li><a class="dropdown-item" href="thong-bao.html"' + current("thong-bao.html") + ">Thông báo của tôi</a></li>") +
    '<li><hr class="dropdown-divider"></li>' +
    '<li><button class="dropdown-item" type="button" data-logout>Đăng xuất</button></li>' +
    "</ul>";
  list.appendChild(li);

  li.querySelector("[data-logout]").addEventListener("click", async function () {
    var result = await window.Auth.logout();
    if (!result.ok) window.alert(result.msg);
    window.location.href = "index.html";
  });
  });
})();
