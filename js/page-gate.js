/* Chặn trang theo vai trò. Dùng: PageGate.require(["thuthu", "admin"], "thủ thư hoặc quản trị viên").then(function (user) { ... })
   Không đủ quyền: ẩn nội dung trang (trừ phần tiêu đề) và hiện hộp yêu cầu đăng nhập. Cần nạp sau js/store.js. */
(function () {
  "use strict";

  function deny(who, user) {
    var main = document.getElementById("main");
    if (!main) return;
    var container = main.querySelector(".container") || main;
    Array.prototype.forEach.call(container.children, function (el, i) {
      if (i > 0) el.hidden = true; // giữ lại khối tiêu đề đầu trang
    });
    var box = document.createElement("div");
    box.className = "page-denied";
    box.setAttribute("role", "alert");
    var page = location.pathname.split("/").pop() || "index.html";
    box.innerHTML = "<p><strong>Trang này chỉ dành cho " + who + ".</strong> " +
      (user ? "Tài khoản bạn đang dùng không có quyền truy cập." : "Vui lòng đăng nhập để tiếp tục.") + "</p>" +
      '<a class="btn btn-primary" href="dang-nhap.html?next=' + encodeURIComponent(page) + '">' +
      (user ? "Đăng nhập tài khoản khác" : "Đăng nhập") + "</a>";
    container.appendChild(box);
  }

  window.PageGate = {
    require: function (roles, who) {
      var ready = window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve(null);
      return ready.then(function () {
        var user = window.Auth && window.Auth.current();
        var ok = user && user.status === "Hoạt động" && (!roles || roles.indexOf(user.role) !== -1);
        if (!ok) { deny(who, user); return null; }
        return user;
      }, function () { deny(who, null); return null; });
    }
  };
})();
