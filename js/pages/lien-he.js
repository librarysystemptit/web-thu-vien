/* Trang lien-he.html: gửi yêu cầu hỗ trợ cho thủ thư (RPC support_create) và xem các yêu cầu đã gửi (support_my).
   Khách chưa đăng nhập (ví dụ tài khoản bị khóa) vẫn gửi được; thủ thư trả lời qua email.
   Chọn sẵn loại vấn đề bằng ?van-de=the | muon-tra | vi-pham | tai-khoan | tai-lieu-so */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var form = $("lh-contact-form");
  if (!form || !window.LibraryServices) return;
  var LS = window.LibraryServices;
  var TOPICS = {
    "the": "Thẻ thư viện", "muon-tra": "Mượn, trả, gia hạn", "vi-pham": "Vi phạm, tiền phạt",
    "tai-khoan": "Tài khoản, đăng nhập", "tai-lieu-so": "Tài liệu số"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return d.toLocaleDateString("vi-VN") + " " + d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }
  function showResult(ok, text) {
    var box = $("lh-result");
    box.textContent = text;
    box.classList.add("is-visible");
    box.classList.toggle("is-error", !ok);
  }

  var wanted = TOPICS[new URLSearchParams(location.search).get("van-de")];
  if (wanted) $("lh-topic").value = wanted;

  function user() { return window.Auth && window.Auth.current ? window.Auth.current() : null; }

  async function loadMine() {
    var u = user();
    if (!u) { $("lh-mine").hidden = true; return; }
    var res = await LS.supportMy();
    if (!res.ok) { $("lh-mine").hidden = true; return; }
    var items = res.data || [];
    $("lh-mine").hidden = false;
    $("lh-mine-list").innerHTML = items.length ? items.map(function (r) {
      var cls = r.status === "Chờ xử lý" ? "lh-st--wait" : (r.status === "Đã trả lời" ? "lh-st--ok" : "lh-st--closed");
      return '<article class="lh-req">' +
        '<div class="lh-req-head"><span class="lh-req-id">' + esc(r.id) + '</span>' +
        '<span class="lh-st ' + cls + '">' + esc(r.status) + '</span></div>' +
        '<h3 class="lh-req-title">' + esc(r.subject) + '</h3>' +
        '<p class="lh-req-meta">' + esc(r.topic) + " · gửi lúc " + esc(when(r.createdAt)) + "</p>" +
        '<p class="lh-req-msg">' + esc(r.message) + "</p>" +
        (r.reply ? '<div class="lh-req-reply"><strong>Thủ thư ' + esc(r.repliedBy || "") + " trả lời (" + esc(when(r.repliedAt)) +
          "):</strong> " + esc(r.reply) + "</div>" : "") +
        "</article>";
    }).join("") : '<p class="lh-hint mb-0">Bạn chưa gửi yêu cầu nào.</p>';
  }

  function fillUser() {
    var u = user();
    if (!u) return;
    $("lh-name").value = u.name || "";
    $("lh-email").value = u.email || "";
    $("lh-name").readOnly = true;
    $("lh-email").readOnly = true;
    $("lh-who").textContent = "Bạn đang gửi bằng tài khoản " + (u.email || "") +
      ". Câu trả lời của thủ thư sẽ hiện ở mục Thông báo và ở danh sách bên dưới.";
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    var data = {
      name: $("lh-name").value.trim(), email: $("lh-email").value.trim(), topic: $("lh-topic").value,
      subject: $("lh-subject").value.trim(), message: $("lh-message").value.trim()
    };
    if (!data.name || !data.email || !data.subject || !data.message) {
      showResult(false, "Vui lòng nhập đầy đủ họ tên, email, chủ đề và nội dung.");
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.email)) { showResult(false, "Email không hợp lệ."); $("lh-email").focus(); return; }
    if (data.message.length < 10) { showResult(false, "Nội dung cần ít nhất 10 ký tự để thủ thư hiểu rõ vấn đề."); $("lh-message").focus(); return; }
    var btn = $("lh-send");
    btn.disabled = true;
    var res = await LS.supportCreate(data);
    btn.disabled = false;
    showResult(res.ok, res.msg);
    if (!res.ok) return;
    $("lh-subject").value = "";
    $("lh-message").value = "";
    loadMine();
  });

  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(function () {
    fillUser();
    loadMine();
  }, function () {});
})();
