/* Số liệu quy định trên trang Nội quy, Giới thiệu, Hướng dẫn: lấy theo tham số hệ thống (RPC settings_public).
   Mỗi số nằm trong <span data-qd="tên tham số">; không tải được thì giữ số viết sẵn. */
(function () {
  "use strict";
  var MONEY = { card_fee: 1, card_reissue_fee: 1, fine_per_day: 1 };
  var nodes = document.querySelectorAll("[data-qd]");
  if (!nodes.length || !window.Supabase || !window.Supabase.rpcPublic) return;
  window.Supabase.rpcPublic("settings_public").then(function (s) {
    if (!s || typeof s !== "object") return;
    Array.prototype.forEach.call(nodes, function (el) {
      var key = el.getAttribute("data-qd");
      if (s[key] == null) return;
      var n = Number(s[key]);
      el.textContent = MONEY[key] ? n.toLocaleString("vi-VN") + "đ" : String(n);
    });
  }).catch(function () { /* chưa chạy migration 012: giữ số viết sẵn */ });
})();
