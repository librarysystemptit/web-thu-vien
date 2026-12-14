/* Trang thong-bao.html: thông báo của bạn đọc, lưu trên Supabase (bảng notifications).
   Thông báo được tạo khi thủ thư duyệt, kích hoạt, khóa, cấp lại thẻ... (xem supabase/migrations). */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var list = $("tb-list");
  var empty = $("tb-empty");
  var markAllBtn = $("tb-mark-all");
  var filterButtons = document.querySelectorAll(".tb-filter-btn");
  var activeFilter = "all";
  var items = [];

  function fmt(iso) {
    var d = new Date(iso);
    return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear() +
      " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function titleOf(message) {
    if (/được duyệt/.test(message)) return "Yêu cầu thẻ đã được duyệt";
    if (/kích hoạt/.test(message)) return "Thẻ thư viện đã được kích hoạt";
    if (/bị khóa/.test(message)) return "Thẻ bị khóa quyền mượn";
    if (/mở khóa/.test(message)) return "Thẻ đã được mở khóa";
    if (/cấp lại|cấp tại quầy/.test(message)) return "Thẻ thư viện mới";
    if (/từ chối/.test(message)) return "Yêu cầu thẻ bị từ chối";
    if (/hủy/.test(message)) return "Yêu cầu thẻ đã bị hủy";
    return "Thông báo từ thư viện";
  }

  function syncView() {
    var unread = 0, read = 0, visible = 0;
    items.forEach(function (item) {
      var isRead = item.getAttribute("data-read") === "true";
      if (isRead) read += 1; else unread += 1;
      item.classList.toggle("is-unread", !isRead);
      item.querySelector(".tb-status-badge").textContent = isRead ? "Đã đọc" : "Chưa đọc";
      var btn = item.querySelector(".tb-read-btn");
      btn.disabled = isRead;
      btn.textContent = isRead ? "Đã đọc" : "Đánh dấu đã đọc";
      var match = activeFilter === "all" || (activeFilter === "unread" && !isRead) || (activeFilter === "read" && isRead);
      item.hidden = !match;
      if (match) visible += 1;
    });
    document.querySelector('[data-count="all"]').textContent = items.length;
    document.querySelector('[data-count="unread"]').textContent = unread;
    document.querySelector('[data-count="read"]').textContent = read;
    empty.hidden = visible > 0;
    markAllBtn.disabled = unread === 0;
  }

  async function markRead(ids) {
    if (!ids.length) return;
    try {
      await window.Supabase.patch("notifications?id=in.(" + ids.join(",") + ")", { is_read: true });
    } catch (error) {
      console.error("Không cập nhật được trạng thái đã đọc:", error);
    }
  }

  function render(rows) {
    list.innerHTML = "";
    rows.forEach(function (n) {
      var article = document.createElement("article");
      article.className = "tb-item";
      article.setAttribute("data-id", n.id);
      article.setAttribute("data-read", n.is_read ? "true" : "false");
      article.innerHTML =
        '<div class="tb-item-body"><div class="tb-meta"><span class="tb-status-badge"></span><time class="tb-date"></time></div>' +
        '<h2 class="tb-item-title"></h2><p class="tb-item-desc"></p></div>' +
        '<button class="tb-read-btn" type="button"></button>';
      article.querySelector(".tb-date").textContent = fmt(n.created_at);
      article.querySelector(".tb-date").setAttribute("datetime", n.created_at);
      article.querySelector(".tb-item-title").textContent = titleOf(n.message);
      article.querySelector(".tb-item-desc").textContent = n.message;
      article.querySelector(".tb-read-btn").addEventListener("click", function () {
        article.setAttribute("data-read", "true");
        syncView();
        markRead([n.id]);
      });
      list.appendChild(article);
    });
    items = Array.prototype.slice.call(list.querySelectorAll(".tb-item"));
    if (!rows.length) empty.textContent = "Bạn chưa có thông báo nào.";
    syncView();
  }

  filterButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      activeFilter = btn.getAttribute("data-filter") || "all";
      filterButtons.forEach(function (b) { b.classList.toggle("is-active", b === btn); });
      if (items.length) empty.textContent = "Không có thông báo nào trong mục này.";
      syncView();
    });
  });
  markAllBtn.addEventListener("click", function () {
    var ids = [];
    items.forEach(function (item) {
      if (item.getAttribute("data-read") !== "true") ids.push(item.getAttribute("data-id"));
      item.setAttribute("data-read", "true");
    });
    syncView();
    markRead(ids);
  });

  window.PageGate.require(["bandoc"], "bạn đọc").then(async function (user) {
    if (!user) return;
    try {
      render(await window.Supabase.select("notifications?select=id,message,is_read,created_at&order=created_at.desc&limit=200") || []);
    } catch (error) {
      list.innerHTML = "";
      empty.textContent = "Không tải được thông báo: " + (error && error.message || "lỗi kết nối");
      empty.hidden = false;
    }
  });
})();
