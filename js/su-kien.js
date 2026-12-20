/* Sự kiện thư viện: định dạng ngày giờ, khung đăng ký tham gia.
   Dùng ở trang chủ (mục Sự kiện) và trang Tin tức (chi tiết một sự kiện). */
(function () {
  "use strict";

  var DOW = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
  var DOW_SHORT = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
  function pad(n) { return String(n).padStart(2, "0"); }

  function parts(iso) {
    var d = new Date(iso);
    return {
      month: "Th" + (d.getMonth() + 1),
      day: String(d.getDate()),
      dowShort: DOW_SHORT[d.getDay()],
      time: pad(d.getHours()) + ":" + pad(d.getMinutes()),
      date: pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear(),
      full: pad(d.getHours()) + ":" + pad(d.getMinutes()) + ", " + DOW[d.getDay()] + " " + pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear()
    };
  }
  function isUpcoming(post) { return !!post.eventAt && new Date(post.eventAt) > new Date(); }
  function seatsText(post) {
    if (!post.capacity) return "Không giới hạn chỗ";
    var left = Math.max(post.capacity - (post.registered || 0), 0);
    return left ? "Còn " + left + "/" + post.capacity + " chỗ" : "Đã đủ chỗ";
  }

  /* Khung đăng ký trong trang chi tiết sự kiện */
  function registerBox(post, onChange) {
    var box = document.createElement("section");
    box.className = "ev-register";
    box.setAttribute("aria-label", "Đăng ký tham gia sự kiện");

    function msg(ok, text) {
      var m = box.querySelector(".ev-msg");
      m.hidden = !text;
      m.className = "ev-msg " + (ok ? "is-ok" : "is-error");
      m.textContent = text || "";
    }

    function render() {
      var user = window.Auth && window.Auth.current && window.Auth.current();
      var p = parts(post.eventAt);
      var info = '<h3 class="ev-title">Thông tin sự kiện</h3><ul class="ev-info">' +
        "<li><strong>Thời gian:</strong> " + p.full + "</li>" +
        "<li><strong>Địa điểm:</strong> <span data-loc></span></li>" +
        "<li><strong>Số chỗ:</strong> " + seatsText(post) + "</li></ul>";
      var body = "";
      if (!isUpcoming(post)) {
        body = '<p class="ev-note">Sự kiện đã diễn ra.</p>';
      } else if (!user) {
        body = '<p class="ev-note">Đăng nhập để đăng ký tham gia (miễn phí).</p>' +
          '<a class="btn btn-primary" href="dang-nhap.html?next=' + encodeURIComponent("tin-tuc.html?id=" + post.id) + '">Đăng nhập để đăng ký</a>';
      } else {
        var full = post.capacity && (post.capacity - (post.registered || 0) + (post.mySeats || 0)) <= 0;
        var maxSeats = post.capacity ? Math.min(4, post.capacity - (post.registered || 0) + (post.mySeats || 0)) : 4;
        var options = "";
        for (var i = 1; i <= Math.max(maxSeats, 1); i++) options += '<option value="' + i + '"' + (i === (post.mySeats || 1) ? " selected" : "") + ">" + i + "</option>";
        body = (post.mySeats ? '<p class="ev-note ev-note--ok">Bạn đã đăng ký <strong>' + post.mySeats + " chỗ</strong>.</p>" : "") +
          (full && !post.mySeats ? '<p class="ev-note">Sự kiện đã đủ chỗ.</p>' :
          '<form class="ev-form"><label class="form-label" for="ev-seats-' + post.id + '">Số chỗ</label>' +
          '<select class="form-select" id="ev-seats-' + post.id + '">' + options + "</select>" +
          '<button class="btn btn-primary" type="submit">' + (post.mySeats ? "Cập nhật số chỗ" : "Đăng ký tham gia") + "</button>" +
          (post.mySeats ? '<button class="btn btn-outline-ink" type="button" data-cancel>Hủy đăng ký</button>' : "") + "</form>");
      }
      box.innerHTML = info + body + '<p class="ev-msg" role="status" hidden></p>';
      box.querySelector("[data-loc]").textContent = post.location || "";

      var form = box.querySelector(".ev-form");
      if (form) {
        form.addEventListener("submit", async function (e) {
          e.preventDefault();
          var seats = Number(form.querySelector("select").value);
          var res = await window.LibraryServices.eventRegister(post.id, seats);
          if (res.ok) { post.mySeats = seats; post.registered = res.data.registered; render(); }
          msg(res.ok, res.msg);
          if (res.ok && onChange) onChange(post);
        });
        var cancel = form.querySelector("[data-cancel]");
        if (cancel) cancel.addEventListener("click", async function () {
          if (!window.confirm("Hủy đăng ký tham gia sự kiện này?")) return;
          var res = await window.LibraryServices.eventCancel(post.id);
          if (res.ok) { post.mySeats = null; post.registered = res.data.registered; render(); }
          msg(res.ok, res.msg);
          if (res.ok && onChange) onChange(post);
        });
      }
    }
    render();
    return box;
  }

  window.LibraryEvents = { parts: parts, isUpcoming: isUpcoming, seatsText: seatsText, registerBox: registerBox };
})();
