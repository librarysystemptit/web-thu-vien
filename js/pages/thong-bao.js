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
  /* Tiêu đề rút ra từ nội dung thông báo (bảng notifications chỉ lưu nội dung).
     Xét theo chủ đề trước (mượn, gia hạn, phạt, thẻ) rồi mới đến kết quả. */
  var TITLES = [
    [/xử lý vi phạm|số lỗi về 0/i, [[/./, "Vi phạm đã được xử lý"]]],
    [/gia hạn/i, [[/chưa tự duyệt|chuyển thủ thư/, "Đơn gia hạn chờ thủ thư duyệt"], [/từ chối/, "Đơn gia hạn bị từ chối"], [/./, "Đã gia hạn sách"]]],
    [/yêu cầu mượn|đến quầy nhận sách|đã nhận sách/i, [[/tự hủy|hủy/, "Yêu cầu mượn đã bị hủy"], [/từ chối/, "Yêu cầu mượn bị từ chối"],
      [/chưa tự duyệt|chuyển thủ thư/, "Yêu cầu mượn chờ thủ thư duyệt"], [/đã nhận sách/, "Đã nhận sách"], [/./, "Yêu cầu mượn đã được duyệt"]]],
    [/vi phạm|tiền phạt|khoản phạt/i, [[/đã nhận .* tiền phạt|đã nhận .*khoản/, "Đã nhận tiền phạt"], [/./, "Vi phạm mới"]]],
    [/thẻ|phí làm thẻ/i, [[/chưa thanh toán phí|bị hủy|đã bị hủy/, "Yêu cầu thẻ đã bị hủy"], [/từ chối/, "Yêu cầu thẻ bị từ chối"],
      [/cần thủ thư kiểm tra/, "Yêu cầu thẻ chờ thủ thư duyệt"], [/tự động|đã duyệt/, "Yêu cầu thẻ đã được duyệt"],
      [/mở khóa/, "Thẻ đã được mở khóa"], [/bị khóa/, "Thẻ bị khóa quyền mượn"], [/cấp lại|cấp tại quầy/, "Thẻ thư viện mới"],
      [/kích hoạt|phí làm thẻ/, "Thẻ thư viện đã được kích hoạt"]]]
  ];
  function titleOf(message) {
    var text = String(message || "");
    for (var i = 0; i < TITLES.length; i++) {
      if (!TITLES[i][0].test(text)) continue;
      var rules = TITLES[i][1];
      for (var j = 0; j < rules.length; j++) if (rules[j][0].test(text)) return rules[j][1];
    }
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
