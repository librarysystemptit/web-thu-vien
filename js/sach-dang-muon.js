(function () {
  "use strict";

  var Store = window.Store;
  var CONST = window.CONST;

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function dateText(value) {
    return value ? Store.fmtDate(value) : "—";
  }

  function dateTimeText(value) {
    if (!value) return "—";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "—";
    var time = String(date.getHours()).padStart(2, "0") + ":" +
      String(date.getMinutes()).padStart(2, "0");
    return Store.fmtDate(value) + " " + time;
  }

  function addDetail(parent, label, value, className) {
    var line = element("p", className || "card-text mb-2");
    line.appendChild(element("strong", "", label + ": "));
    line.appendChild(document.createTextNode(value == null || value === "" ? "—" : String(value)));
    parent.appendChild(line);
  }

  function createCard(item) {
    var column = element("div", "col-12");
    var card = element("article", "card h-100");
    var body = element("div", "card-body");
    var authors = Array.isArray(item.authors) ? item.authors.join(", ") : "";
    body.appendChild(element("h2", "h5 card-title", item.title || "Không rõ tên sách"));
    addDetail(body, "Tác giả", authors);
    addDetail(body, "Mã vạch", item.barcode);
    card.appendChild(body);
    column.appendChild(card);
    return { column: column, body: body };
  }

  function renderBorrowing(items) {
    var list = document.querySelector('[data-loan-list="borrowing"]');
    var empty = document.querySelector('[data-loan-empty="borrowing"]');
    list.replaceChildren();
    items.forEach(function (item) {
      var card = createCard(item);
      var body = card.body;
      addDetail(body, "Ngày mượn", dateText(item.borrowDate));
      addDetail(body, "Hạn trả", dateText(item.dueDate));
      var dueLine = item.overdue
        ? element("p", "card-text text-danger fw-semibold",
          "Quá hạn " + item.overdueDays + " ngày")
        : element("p", "card-text text-success fw-semibold",
          "Còn " + item.daysLeft + " ngày");
      body.appendChild(dueLine);

      var renewalButton = element("button", "btn btn-outline-primary", "Gia hạn");
      renewalButton.type = "button";
      renewalButton.disabled = !item.canRenewCount || item.hasPendingRenewal;
      if (renewalButton.disabled) {
        var reason = item.hasPendingRenewal
          ? "Đã có đơn gia hạn đang chờ duyệt."
          : "Đã đủ số lần gia hạn cho phép.";
        renewalButton.setAttribute("aria-label", "Gia hạn: " + reason);
        addDetail(body, "Không thể gia hạn", reason, "small text-muted mb-2");
      }
      if (item.renewalNote) addDetail(body, "Gia hạn", item.renewalNote, "small text-muted mb-2");
      renewalButton.addEventListener("click", async function () {
        renewalButton.disabled = true;
        var response = await window.LibraryServices.requestRenewal(item.loanId);
        if (response.data && response.data.needLogin) {
          window.location.href = "dang-nhap.html?next=" +
            encodeURIComponent("sach-dang-muon.html");
          return;
        }
        var status = document.querySelector('[data-loan-status="borrowing"]');
        status.textContent = response.msg;
        if (response.ok) refreshLoans();
        else renewalButton.disabled = false;
      });
      body.appendChild(renewalButton);
      list.appendChild(card.column);
    });
    empty.hidden = items.length > 0;
  }

  function renderPending(items) {
    var list = document.querySelector('[data-loan-list="pending"]');
    var empty = document.querySelector('[data-loan-empty="pending"]');
    list.replaceChildren();
    items.forEach(function (item) {
      var card = createCard(item);
      var body = card.body;
      addDetail(body, "Ngày gửi", dateText(item.requestedAt));
      var statusText = item.status === CONST.LOAN_STATUS.APPROVED
        ? (item.autoApproved ? "Đã duyệt tự động, chờ bạn đến nhận" : "Thủ thư đã duyệt, chờ bạn đến nhận")
        : item.status === CONST.LOAN_STATUS.REJECTED ? "Bị từ chối" : "Chờ thủ thư duyệt";
      addDetail(body, "Trạng thái", statusText);
      if (item.status === CONST.LOAN_STATUS.PENDING && item.reasons && item.reasons.length) {
        addDetail(body, "Lý do chưa tự duyệt", item.reasons.join("; "), "small text-danger mb-2");
      }
      if (item.status === CONST.LOAN_STATUS.REJECTED) {
        addDetail(body, "Lý do từ chối", item.rejectReason, "small text-danger mb-2");
        list.appendChild(card.column);
        return;
      }
      if (item.status === CONST.LOAN_STATUS.APPROVED || item.holdUntil) {
        addDetail(body, "Hạn nhận sách", dateTimeText(item.holdUntil));
        if (item.expired) {
          body.appendChild(element("p", "card-text text-danger fw-semibold", "Đã quá hạn nhận"));
        } else if (item.hoursLeft != null) {
          body.appendChild(element("p", "card-text text-success fw-semibold",
            "Còn " + item.hoursLeft + " giờ"));
        }
      }

      var cancelButton = element("button", "btn btn-outline-secondary", "Hủy yêu cầu");
      cancelButton.type = "button";
      cancelButton.addEventListener("click", async function () {
        if (!window.confirm("Bạn có chắc muốn hủy yêu cầu mượn \"" +
            (item.title || "sách này") + "\" không?")) return;
        cancelButton.disabled = true;
        var response = await window.LibraryServices.cancelBorrowRequest(item.loanId);
        if (response.data && response.data.needLogin) {
          window.location.href = "dang-nhap.html?next=" +
            encodeURIComponent("sach-dang-muon.html");
          return;
        }
        document.querySelector('[data-loan-status="pending"]').textContent = response.msg;
        if (response.ok) refreshLoans();
        else cancelButton.disabled = false;
      });
      body.appendChild(cancelButton);
      list.appendChild(card.column);
    });
    empty.hidden = items.length > 0;
  }

  function renderHistory(items) {
    var list = document.querySelector('[data-loan-list="history"]');
    var empty = document.querySelector('[data-loan-empty="history"]');
    list.replaceChildren();
    items.forEach(function (item) {
      var card = createCard(item);
      var body = card.body;
      addDetail(body, "Ngày mượn", dateText(item.borrowDate));
      addDetail(body, "Hạn trả", dateText(item.dueDate));
      addDetail(body, "Ngày trả", dateText(item.returnedAt));
      body.appendChild(item.lateDays > 0
        ? element("p", "card-text text-danger fw-semibold", "Trễ " + item.lateDays + " ngày")
        : element("p", "card-text text-success fw-semibold", "Đúng hạn"));
      list.appendChild(card.column);
    });
    empty.hidden = items.length > 0;
  }

  /* Tab Đặt trước */
  async function refreshReservations() {
    var res = await window.LibraryServices.myReservations();
    var items = res.ok && Array.isArray(res.data) ? res.data : [];
    var list = document.querySelector('[data-loan-list="reserve"]');
    var empty = document.querySelector('[data-loan-empty="reserve"]');
    var status = document.querySelector('[data-loan-status="reserve"]');
    document.querySelector('[data-count="reserve"]').textContent = items.filter(function (r) { return r.status === "Đang chờ"; }).length;
    list.replaceChildren();
    if (!res.ok) { status.textContent = res.msg; return; }
    items.forEach(function (r) {
      var col = element("div", "col-12 col-md-6 col-lg-4");
      var card = element("article", "card h-100");
      var body = element("div", "card-body");
      var link = element("a", "", r.title);
      link.href = "book.html?id=" + encodeURIComponent(r.titleId);
      var h = element("h3", "h6 card-title");
      h.appendChild(link);
      body.appendChild(h);
      addDetail(body, "Ngày đặt", dateText(r.createdAt));
      addDetail(body, "Trạng thái", r.status + (r.status === "Đang chờ" ? " (vị trí " + r.position + ")" : ""));
      if (r.status === "Đã giữ sách" && r.holdUntil) addDetail(body, "Nhận sách trước", dateText(r.holdUntil));
      if (r.status === "Đang chờ") {
        var btn = element("button", "btn btn-outline-secondary btn-sm", "Hủy đặt trước");
        btn.type = "button";
        btn.addEventListener("click", async function () {
          btn.disabled = true;
          var out = await window.LibraryServices.cancelReservation(r.id);
          status.textContent = out.msg;
          if (out.ok) refreshReservations(); else btn.disabled = false;
        });
        body.appendChild(btn);
      }
      card.appendChild(body);
      col.appendChild(card);
      list.appendChild(col);
    });
    empty.hidden = items.length > 0;
  }

  function renderLoans(data) {
    document.querySelector('[data-count="borrowing"]').textContent = data.borrowing.length;
    document.querySelector('[data-count="pending"]').textContent = data.pending.length;
    document.querySelector('[data-count="history"]').textContent = data.history.length;
    renderBorrowing(data.borrowing);
    renderPending(data.pending);
    renderHistory(data.history);
  }

  async function refreshLoans() {
    var response = await window.LibraryServices.getMyLoans();
    if (!response.ok || !response.data) {
      document.querySelector("[data-page-message]").textContent = response.msg;
      return;
    }
    renderLoans(response.data);
  }

  function setupTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-loan-tab]"));
    function activate(tab, moveFocus) {
      tabs.forEach(function (item) {
        var selected = item === tab;
        var panel = document.getElementById(item.getAttribute("aria-controls"));
        item.classList.toggle("active", selected);
        item.setAttribute("aria-selected", selected ? "true" : "false");
        item.tabIndex = selected ? 0 : -1;
        panel.hidden = !selected;
        panel.classList.toggle("active", selected);
        panel.classList.toggle("show", selected);
      });
      if (moveFocus) tab.focus();
    }

    tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () { activate(tab, false); });
      tab.addEventListener("keydown", function (event) {
        var targetIndex = index;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          targetIndex = (index + 1) % tabs.length;
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          targetIndex = (index + tabs.length - 1) % tabs.length;
        } else if (event.key === "Home") {
          targetIndex = 0;
        } else if (event.key === "End") {
          targetIndex = tabs.length - 1;
        } else {
          return;
        }
        event.preventDefault();
        activate(tabs[targetIndex], true);
      });
    });
  }

  async function init() {
    await window.Auth.ready;
    var loginPage = "dang-nhap.html?next=" + encodeURIComponent("sach-dang-muon.html");
    var user = window.Auth.requireRole([CONST.ROLE.READER], loginPage);
    if (!user) return;

    setupTabs();
    var response = await window.LibraryServices.getMyLoans();
    if (!response.ok || !response.data) {
      document.querySelector("[data-page-message]").textContent = response.msg;
      return;
    }
    renderLoans(response.data);
    refreshReservations();
    if (location.hash === "#dat-truoc") document.getElementById("tab-reserve").click();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
