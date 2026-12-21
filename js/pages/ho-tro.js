/* Trang ho-tro.html (thủ thư): xem, trả lời, đóng yêu cầu liên hệ của bạn đọc (RPC support_list, support_reply). */
(function () {
  "use strict";

  var C = window.CONST;
  var LS = window.LibraryServices;
  var $ = function (id) { return document.getElementById(id); };
  var status = "Chờ xử lý";
  var items = [];
  var current = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function alertBox(type, text) {
    var box = $("ht-alert");
    box.className = "qlt-alert qlt-alert--" + type;
    box.textContent = text;
    box.hidden = !text;
  }
  function can(action) { return !window.Auth.can || window.Auth.can("ho_tro", action); }
  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    return d.toLocaleDateString("vi-VN") + " " + d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }
  function badge(s) {
    var cls = s === "Chờ xử lý" ? "qlt-badge--wait" : (s === "Đã trả lời" ? "qlt-badge--ok" : "qlt-badge--gray");
    return '<span class="qlt-badge ' + cls + '">' + esc(s) + "</span>";
  }
  function sender(r) {
    return esc(r.name) + (r.isGuest ? " (khách)" : "");
  }

  async function loadList() {
    var res = await LS.supportList(status);
    if (!res.ok) { alertBox("error", res.msg); return; }
    items = res.data.items || [];
    var counts = res.data.counts || {};
    Array.prototype.forEach.call(document.querySelectorAll("[data-count]"), function (el) {
      el.textContent = counts[el.getAttribute("data-count")] || 0;
    });
    $("ht-empty").hidden = items.length > 0;
    $("ht-rows").innerHTML = items.map(function (r) {
      return "<tr><td>" + esc(r.id) + "</td>" +
        '<td><span class="ht-sender">' + sender(r) + '</span><span class="ht-sub">' + esc(r.email) + "</span></td>" +
        '<td><span class="ht-sender">' + esc(r.subject) + '</span><span class="ht-sub">' + esc(r.topic) + "</span></td>" +
        "<td>" + esc(when(r.createdAt)) + "</td><td>" + badge(r.status) + "</td>" +
        '<td><button class="btn btn-outline-ink btn-sm" type="button" data-open="' + esc(r.id) + '">Xem</button></td></tr>';
    }).join("");
  }

  function openItem(id) {
    current = items.filter(function (r) { return r.id === id; })[0];
    if (!current) return;
    alertBox("", "");
    $("ht-list-card").hidden = true;
    $("ht-detail").hidden = false;
    $("ht-d-title").textContent = current.id + " · " + current.subject;
    var who = current.isGuest ? "Khách chưa đăng nhập" :
      (current.reader ? (current.reader.readerType || current.reader.role) + (current.reader.studentCode ? " " + current.reader.studentCode : "") +
        " · tài khoản " + current.reader.status : "Bạn đọc");
    $("ht-d-meta").innerHTML = sender(current) + " · " + esc(current.email) + " · " + esc(who) + "<br>" +
      esc(current.topic) + " · gửi lúc " + esc(when(current.createdAt)) + " · " + badge(current.status);
    $("ht-d-message").textContent = current.message;
    var old = $("ht-d-reply");
    old.hidden = !current.reply;
    old.textContent = current.reply ? "Đã trả lời (" + (current.repliedBy || "") + ", " + when(current.repliedAt) + "): " + current.reply : "";
    var closed = current.status === "Đã đóng";
    $("ht-form").hidden = closed || !can("edit");
    $("ht-reply").value = "";
    var note = $("ht-guest-note");
    note.hidden = !current.isGuest;
    if (current.isGuest) {
      note.innerHTML = 'Người gửi chưa đăng nhập nên không nhận được thông báo trên web. Hãy trả lời qua email <a href="mailto:' +
        esc(current.email) + "?subject=" + encodeURIComponent("Thư viện trả lời " + current.id + ": " + current.subject) + '">' +
        esc(current.email) + "</a>, sau đó ghi tóm tắt câu trả lời ở đây và đóng yêu cầu.";
    }
    $("ht-reply").focus();
  }

  function backToList() {
    current = null;
    $("ht-detail").hidden = true;
    $("ht-list-card").hidden = false;
  }

  async function send(close, withReply) {
    if (!current) return;
    var text = withReply ? $("ht-reply").value.trim() : "";
    if (withReply && !text) { alertBox("error", "Vui lòng nhập nội dung trả lời."); $("ht-reply").focus(); return; }
    var res = await LS.supportReply(current.id, text, close);
    if (!res.ok) { alertBox("error", res.msg); return; }
    backToList();
    alertBox("ok", res.msg);
    loadList();
  }

  function start() {
    var user = window.Auth && window.Auth.current();
    var ok = user && [C.ROLE.LIBRARIAN, C.ROLE.ADMIN].indexOf(user.role) !== -1 && user.status === C.USER_STATUS.ACTIVE;
    if (!ok) { $("ht-denied").hidden = false; return; }
    $("ht-root").hidden = false;
    $("ht-rows").addEventListener("click", function (e) {
      var b = e.target.closest("[data-open]");
      if (b) openItem(b.getAttribute("data-open"));
    });
    $("ht-back").addEventListener("click", function () { backToList(); alertBox("", ""); });
    $("ht-form").addEventListener("submit", function (e) { e.preventDefault(); send(false, true); });
    $("ht-send-close").addEventListener("click", function () { send(true, true); });
    $("ht-close").addEventListener("click", function () { send(true, false); });
    Array.prototype.forEach.call(document.querySelectorAll(".kk-tab"), function (b) {
      b.addEventListener("click", function () {
        status = b.getAttribute("data-status");
        Array.prototype.forEach.call(document.querySelectorAll(".kk-tab"), function (x) {
          x.classList.toggle("is-active", x === b);
          x.setAttribute("aria-selected", String(x === b));
        });
        backToList();
        loadList();
      });
    });
    loadList();
  }
  (window.Auth && window.Auth.ready ? window.Auth.ready : Promise.resolve()).then(start, start);
})();
