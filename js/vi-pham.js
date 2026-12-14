/* Trang vi-pham.html: bạn đọc xem lỗi, khoản phạt và nộp phạt (dữ liệu trên Supabase, js/services/vi-pham.js).
   Thủ thư và quản trị viên được chuyển sang trang xử lý vi phạm quan-ly-vi-pham.html. */
(function () {
  "use strict";

  var C = window.CONST;
  var VP = window.ViPham;
  var q = function (sel) { return document.querySelector(sel); };
  var items = [];

  function money(n) { return window.Store.fmtMoney(n); }
  function date(iso) { return iso ? window.Store.fmtDate(iso) : "—"; }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function showError(text) {
    q("[data-vp-loading]").hidden = true;
    var box = q("[data-page-message]");
    box.textContent = text;
    box.hidden = false;
  }

  function describe(v) {
    var cell = el("td");
    cell.appendChild(el("strong", "d-block", v.type));
    cell.appendChild(el("span", "vp-sub", v.bookTitle));
    var bits = [date(v.createdAt)];
    if (v.type === "Trả trễ") bits.push("trễ " + v.daysLate + " ngày");
    if (v.type === "Hỏng nhẹ") bits.push(v.damagePct + "% giá bìa");
    cell.appendChild(el("span", "vp-sub", bits.join(" · ")));
    if (v.note) cell.appendChild(el("span", "vp-sub", v.note));
    return cell;
  }

  function strikeCell(v) {
    if (!v.strike) return el("td", "vp-sub", "Không tính");
    if (v.counted) {
      var td = el("td");
      td.appendChild(el("strong", "d-block", "1 lỗi"));
      td.appendChild(el("span", "vp-sub", "hết hiệu lực " + date(v.strikeExpiresAt)));
      return td;
    }
    return el("td", "vp-sub", v.strikeClearedAt ? "Đã được thủ thư xử lý" : "Đã hết hiệu lực");
  }

  function statusCell(v) {
    var td = el("td");
    if (v.fineStatus === C.FINE_STATUS.PAID) {
      td.appendChild(el("span", "vp-badge vp-badge--ok", v.fineAmount > 0 ? "Đã nộp" : "Không phạt tiền"));
      if (v.paidAt) td.appendChild(el("span", "vp-sub", date(v.paidAt) + (v.paidMethod ? " · " + v.paidMethod : "")));
      return td;
    }
    td.appendChild(el("span", v.payOverdue ? "vp-badge vp-badge--bad" : "vp-badge vp-badge--wait",
      v.payOverdue ? "Quá hạn nộp" : "Chưa nộp"));
    td.appendChild(el("span", "vp-sub", "Hạn nộp " + date(v.payDueAt)));
    if (v.reportedAt) td.appendChild(el("span", "vp-sub vp-sub--ok", "Đã báo chuyển khoản, chờ thủ thư xác nhận"));
    return td;
  }

  function renderSummary(data) {
    var max = data.maxStrikes || 3;
    q("[data-strike-count]").textContent = data.strikes + "/" + max;
    q("[data-strike-count]").classList.toggle("text-danger", data.strikes >= max);
    q("[data-strike-note]").textContent = "Đủ " + max + " lỗi sẽ bị khóa quyền mượn. Mỗi lỗi hết hiệu lực sau " +
      (data.strikeValidMonths || 12) + " tháng.";

    var unpaid = items.filter(function (v) { return v.fineStatus === C.FINE_STATUS.UNPAID && v.fineAmount > 0; });
    q("[data-unpaid-total]").textContent = money(data.unpaidTotal);
    q("[data-unpaid-total]").classList.toggle("text-danger", data.unpaidTotal > 0);
    q("[data-unpaid-note]").textContent = unpaid.length
      ? unpaid.length + " khoản cần nộp. Bấm \"Nộp phạt\" ở từng khoản để xem cách nộp."
      : "Không có khoản nào cần nộp.";

    var state = q("[data-borrow-state]");
    var note = q("[data-borrow-note]");
    if (!data.card) {
      state.textContent = "Chưa có thẻ";
      note.innerHTML = "";
      note.appendChild(document.createTextNode("Cần thẻ thư viện để mượn sách. "));
      var a = el("a", "", "Đăng ký thẻ");
      a.href = "dang-ky-the.html";
      note.appendChild(a);
    } else if (data.card.status === C.CARD_STATUS.LOCKED) {
      state.textContent = "Đang bị khóa";
      state.classList.add("text-danger");
      note.textContent = "Thẻ " + data.card.id + ". Lý do: " + (data.card.lockReason || "vi phạm nội quy") +
        ". Bạn vẫn đăng nhập và tra cứu sách được; thủ thư mở khóa sau khi xử lý xong.";
    } else {
      state.textContent = "Bình thường";
      note.textContent = "Thẻ " + data.card.id + " đang " + data.card.status.toLowerCase() + ".";
    }
  }

  function renderRows() {
    var body = q("[data-violation-rows]");
    body.replaceChildren();
    items.forEach(function (v) {
      var row = el("tr");
      row.appendChild(el("td", "vp-code", v.id));
      row.appendChild(describe(v));
      row.appendChild(strikeCell(v));
      row.appendChild(el("td", "fw-bold", money(v.fineAmount)));
      row.appendChild(statusCell(v));
      var act = el("td");
      if (v.fineStatus === C.FINE_STATUS.UNPAID && v.fineAmount > 0) {
        var btn = el("button", "btn btn-primary btn-sm", "Nộp phạt");
        btn.type = "button";
        btn.setAttribute("data-pay", v.id);
        act.appendChild(btn);
      }
      row.appendChild(act);
      // Nhãn cột để hiển thị dạng thẻ trên điện thoại (css/pages/vi-pham.css)
      ["Mã", "Vi phạm", "Số lỗi", "Tiền phạt", "Trạng thái", ""].forEach(function (label, i) {
        if (row.children[i]) row.children[i].setAttribute("data-label", label);
      });
      body.appendChild(row);
    });
    q("[data-violations-empty]").hidden = items.length > 0;
    q("[data-violations-table]").hidden = items.length === 0;
  }

  var current = null;
  function openPay(id) {
    current = items.filter(function (v) { return v.id === id; })[0];
    if (!current) return;
    var panel = q("[data-pay-panel]");
    q("[data-pay-id]").textContent = current.id;
    q("[data-pay-id-2]").textContent = current.id;
    q("[data-pay-amount]").textContent = money(current.fineAmount);
    q("[data-pay-code]").textContent = current.transferCode;
    q("[data-pay-due]").textContent = date(current.payDueAt) + (current.payOverdue ? " (đã quá hạn)" : "");
    var msg = q("[data-reported-msg]");
    var btn = q("[data-report-paid]");
    btn.hidden = !!current.reportedAt;
    btn.textContent = "Thanh toán " + money(current.fineAmount) + " (giả lập)";
    q("[data-paid-msg]").hidden = true;
    msg.hidden = !current.reportedAt;
    msg.textContent = current.reportedAt
      ? "Bạn đã báo chuyển khoản ngày " + date(current.reportedAt) + ". Thủ thư sẽ kiểm tra và xác nhận." : "";
    panel.hidden = false;
    panel.focus();
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function reportPaid() {
    if (!current) return;
    var btn = q("[data-report-paid]");
    btn.disabled = true;
    btn.textContent = "Đang xử lý thanh toán…";
    var res = await VP.payDemo(current.id);
    btn.disabled = false;
    if (!res.ok) { btn.textContent = "Thử thanh toán lại"; window.alert(res.msg); return; }
    var id = current.id;
    await load();
    q("[data-pay-panel]").hidden = true;
    var box = q("[data-paid-msg]");
    box.textContent = "Thanh toán thành công khoản " + id + " (" + money(res.data.fineAmount) + "). Khoản phạt đã chuyển sang Đã nộp.";
    box.hidden = false;
    box.focus();
  }

  async function load() {
    var res = await VP.my();
    if (!res.ok) { showError(res.msg); return false; }
    items = res.data.items || [];
    q("[data-vp-loading]").hidden = true;
    q("[data-vp-root]").hidden = false;
    renderSummary(res.data);
    renderRows();
    return true;
  }

  async function init() {
    await window.Auth.ready;
    var user = window.Auth.current();
    if (!user) {
      window.location.replace("dang-nhap.html?next=" + encodeURIComponent("vi-pham.html"));
      return;
    }
    if (user.role === C.ROLE.LIBRARIAN || user.role === C.ROLE.ADMIN) {
      window.location.replace("quan-ly-vi-pham.html");
      return;
    }
    q("[data-violation-rows]").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-pay]");
      if (btn) openPay(btn.getAttribute("data-pay"));
    });
    q("[data-report-paid]").addEventListener("click", reportPaid);
    await load();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
