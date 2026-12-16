(function () {
  "use strict";

  var genreFilters = {
    "Văn học": "fiction",
    "Giáo trình – Tài liệu học tập": "textbooks",
    "Công nghệ – Tin học": "technology",
    "Khoa học tự nhiên": "nature",
    "Khoa học xã hội": "social-sciences",
    "Lịch sử": "history",
    "Tâm lý – Kỹ năng sống": "life-skills",
    "Kinh tế – Quản trị": "economics",
    "Ngoại ngữ": "languages",
    /* Thơ, Khoa học viễn tưởng, Trinh thám, Ẩm thực đã gộp vào "Khác" */
    "Trinh thám": "other",
    "Khoa học viễn tưởng": "other",
    "Thơ": "other",
    "Ẩm thực": "other",
    "Khác": "other"
  };

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function valueOrDash(value) {
    return value == null || value === "" ? "—" : String(value);
  }

  function showNotFound(root) {
    var section = element("section", "book-section");
    var container = element("div", "container");
    var alert = element("div", "alert alert-warning");
    alert.setAttribute("role", "alert");
    alert.appendChild(element("p", "mb-2", "Không tìm thấy tài liệu"));
    var link = element("a", "", "Quay về tìm sách");
    link.href = "shop.html";
    alert.appendChild(link);
    container.appendChild(alert);
    section.appendChild(container);
    root.replaceChildren(section);
  }

  function paintCover(node, title) {
    node.className = "cover cover--arch is-painted";
    node.setAttribute("data-f", "serif");
    node.setAttribute("style", window.LibraryServices.coverStyle(title.id));
    node.replaceChildren();

    var art = element("span", "cover-art");
    var coverText = element("span", "cover-text");
    var kicker = element("span", "cover-kicker", title.category);
    var titleText = element("span", "cover-title");
    String(title.title || "").split(/\s+/).filter(Boolean).forEach(function (word, index) {
      if (index) titleText.appendChild(document.createTextNode(" "));
      titleText.appendChild(element("span", "", word));
    });
    var author = element("span", "cover-author", (title.authors || []).join(", "));

    coverText.appendChild(kicker);
    coverText.appendChild(titleText);
    coverText.appendChild(author);
    node.appendChild(art);
    node.appendChild(coverText);
  }

  function renderDetails(root, title) {
    var authors = (title.authors || []).join(", ");
    var copies = Array.isArray(title.copies) ? title.copies : [];
    var shelves = [];
    copies.forEach(function (copy) {
      if (copy.shelf && shelves.indexOf(copy.shelf) === -1) shelves.push(copy.shelf);
    });
    var setText = function (selector, value) {
      var node = root.querySelector(selector);
      if (node) node.textContent = valueOrDash(value);
    };

    setText('[data-b="title"]', title.title);
    setText('[data-b="author"]', authors);
    setText('[data-b="blurb"]', title.summary);
    setText('[data-b="synopsis"]', title.summary);
    setText('[data-b="crumb"]', title.title);

    var genreLink = root.querySelector("[data-b-genre-link]");
    if (genreLink) {
      genreLink.textContent = valueOrDash(title.category);
      var genreFilter = genreFilters[title.category];
      genreLink.href = genreFilter
        ? "shop.html?genre=" + encodeURIComponent(genreFilter)
        : "shop.html";
    }

    var cover = root.querySelector("[data-detail-cover]");
    if (cover) paintCover(cover, title);

    var detailsBody = root.querySelector("[data-details]");
    if (detailsBody) {
      var rows = [
        ["Tác giả", authors],
        ["Nhà xuất bản", title.publisher],
        ["Năm xuất bản", title.year],
        ["ISBN", title.isbn],
        ["Thể loại", title.category],
        ["Giá bìa", Number(title.price) > 0 ? window.Store.fmtMoney(title.price) : "—"],
        ["Loại tài liệu", title.docType],
        ["Vị trí kệ", shelves.join(", ")]
      ];
      detailsBody.replaceChildren();
      rows.forEach(function (row) {
        var tr = document.createElement("tr");
        var heading = element("th", "", row[0]);
        heading.scope = "row";
        tr.appendChild(heading);
        tr.appendChild(element("td", "", valueOrDash(row[1])));
        detailsBody.appendChild(tr);
      });
    }

    document.title = valueOrDash(title.title) + " — Chi tiết tài liệu | Thư viện số";
    var description = document.querySelector('meta[name="description"]');
    if (description) description.content = valueOrDash(title.summary);
  }

  function displayStatus(title) {
    if (title.status === "Tài liệu số") return "Tài liệu số";
    if (title.status === "Còn sách") return "Còn sách (" + title.availableCount + " bản)";
    return "Hết bản";
  }

  function renderCopyState(root, title) {
    var copies = Array.isArray(title.copies) ? title.copies : [];
    var isDigital = !!title.digitalUrl && copies.length === 0;
    var statusNode = root.querySelector("[data-book-status]");
    var copyList = root.querySelector("[data-copy-list]");

    if (statusNode) {
      statusNode.textContent = displayStatus(title);
      statusNode.classList.toggle("is-out", title.status === "Hết bản");
    }

    if (copyList) {
      copyList.replaceChildren();
      copies.forEach(function (copy) {
        var item = element("li", "list-group-item px-0");
        var barcode = element("strong", "", valueOrDash(copy.barcode));
        item.appendChild(barcode);
        item.appendChild(document.createTextNode(" — " + valueOrDash(copy.status)));
        item.appendChild(document.createElement("br"));
        item.appendChild(element("span", "text-soft", "Vị trí kệ: " + valueOrDash(copy.shelf)));
        copyList.appendChild(item);
      });
      if (copyList.parentElement) copyList.parentElement.hidden = isDigital;
    }
  }

  function renderCopies(root, title) {
    var copies = Array.isArray(title.copies) ? title.copies : [];
    var isDigital = !!title.digitalUrl && copies.length === 0;
    var availableStatus = window.CONST.COPY_STATUS.AVAILABLE;
    var hasAvailableCopy = copies.some(function (copy) {
      return copy.status === availableStatus;
    });
    var statusNode = root.querySelector("[data-book-status]");
    var actions = root.querySelector("[data-book-actions]");
    var borrowMessage = root.querySelector("[data-borrow-message]");

    renderCopyState(root, title);

    if (!actions) return;
    actions.replaceChildren();

    if (!isDigital) {
      var borrowButton = element("button", "btn btn-primary btn-lg", hasAvailableCopy
        ? "Yêu cầu mượn"
        : "Đang được mượn");
      borrowButton.type = "button";
      borrowButton.disabled = !hasAvailableCopy;
      borrowButton.addEventListener("click", async function () {
        if (borrowButton.disabled) return;
        var originalLabel = borrowButton.textContent;
        borrowButton.disabled = true;
        borrowButton.textContent = "Đang gửi yêu cầu…";
        if (window.Auth && window.Auth.ready) await window.Auth.ready;
        var response = await window.LibraryServices.requestBorrow(title.id);
        if (response.data && response.data.needLogin) {
          var returnPath = "book.html?id=" + encodeURIComponent(title.id);
          window.location.href = "dang-nhap.html?next=" + encodeURIComponent(returnPath);
          return;
        }
        if (borrowMessage) {
          borrowMessage.textContent = response.msg;
          borrowMessage.classList.toggle("borrow-msg--warn", !!(response.data && response.data.flagged) || !response.ok);
          borrowMessage.classList.toggle("borrow-msg--ok", response.ok && !(response.data && response.data.flagged));
        }
        if (!response.ok) {
          borrowButton.disabled = false;
          borrowButton.textContent = originalLabel;
          return;
        }

        borrowButton.textContent = response.data && response.data.autoApproved ? "Đã duyệt, chờ nhận sách" : "Đã chuyển thủ thư duyệt";
        var refreshed = window.LibraryServices.getTitleDetail(title.id);
        if (!refreshed.ok || !refreshed.data) {
          if (borrowMessage) borrowMessage.textContent += " Không thể tải lại tình trạng bản sách.";
          return;
        }
        title = refreshed.data;
        renderCopyState(root, title);
      });
      var lendable = copies.some(function (copy) { return ["Đang mượn", "Đã giữ", "Bảo trì"].indexOf(copy.status) !== -1; });
      if (!hasAvailableCopy && lendable) {
        borrowButton.hidden = true;
        renderReserve(actions, borrowMessage, title);
      }
      actions.appendChild(borrowButton);
    }

    if (title.digitalUrl) {
      /* Mở trong trang Đọc tài liệu số (có kiểm tra đăng nhập) thay vì mở thẳng file PDF */
      var readLink = element("a", "btn btn-primary btn-lg", "Đọc trực tuyến");
      readLink.href = "doc-tai-lieu.html?id=" + encodeURIComponent(title.id);
      actions.appendChild(readLink);
    }
  }

  /* Hết bản trên kệ: cho đặt trước (hàng đợi). Khi có bản trả về, người đặt sớm nhất được giữ sách 48 giờ. */
  async function renderReserve(actions, message, title) {
    var btn = element("button", "btn btn-primary btn-lg", "Đặt trước");
    btn.type = "button";
    var info = element("p", "book-queue", "");
    actions.appendChild(btn);
    actions.parentNode.insertBefore(info, actions.nextSibling);
    async function refresh() {
      var q = await window.LibraryServices.reservationQueue(title.id);
      if (!q.ok || !q.data) { info.textContent = "Hiện hết bản trên kệ. Bạn có thể đặt trước để được giữ sách khi có người trả."; return; }
      var mine = q.data.mine;
      if (mine && mine.status === "Đang chờ") {
        btn.disabled = true;
        btn.textContent = "Đã đặt trước";
        info.innerHTML = "";
        info.append("Bạn đang ở vị trí " + mine.position + " trong hàng đợi. Xem hoặc hủy ở ");
        var a = element("a", "", "Sách của tôi");
        a.href = "sach-dang-muon.html#dat-truoc";
        info.append(a, ".");
      } else if (mine && mine.status === "Đã giữ sách") {
        btn.disabled = true;
        btn.textContent = "Sách đã được giữ cho bạn";
        info.textContent = "Bản " + mine.barcode + " đang được giữ cho bạn. Hãy đến quầy nhận sách.";
      } else {
        info.textContent = "Hiện hết bản trên kệ" + (q.data.waiting ? ", " + q.data.waiting + " người đang chờ" : "") +
          ". Đặt trước để được giữ sách khi có người trả.";
      }
    }
    btn.addEventListener("click", async function () {
      if (window.Auth && window.Auth.ready) await window.Auth.ready;
      if (!window.Auth.current()) {
        window.location.href = "dang-nhap.html?next=" + encodeURIComponent("book.html?id=" + title.id);
        return;
      }
      btn.disabled = true;
      var res = await window.LibraryServices.reserve(title.id);
      if (message) {
        message.textContent = res.msg;
        message.classList.toggle("borrow-msg--warn", !res.ok);
        message.classList.toggle("borrow-msg--ok", res.ok);
      }
      if (!res.ok) { btn.disabled = false; return; }
      refresh();
    });
    if (window.Auth && window.Auth.ready) await window.Auth.ready;
    refresh();
  }

  function renderRelated(root, title) {
    var list = root.querySelector("[data-related]");
    var section = root.querySelector("[data-related-section]");
    if (!list) return;

    list.replaceChildren();
    var response = window.LibraryServices.searchBooks("", {
      category: title.category,
      pageSize: 100
    }, 1);
    if (!response.ok) {
      list.appendChild(element("li", "shelf-item", response.msg));
      return;
    }

    var relatedTitles = response.data.items.filter(function (item) {
      return item.id !== title.id;
    }).slice(0, 6);

    if (!relatedTitles.length) {
      if (section) section.hidden = true;
      return;
    }

    relatedTitles.forEach(function (item) {
      var listItem = element("li", "shelf-item");
      var coverLink = element("a", "shelf-cover");
      coverLink.href = "book.html?id=" + encodeURIComponent(item.id);
      coverLink.tabIndex = -1;
      coverLink.setAttribute("aria-hidden", "true");
      var relatedCover = element("div", "cover cover--arch");
      relatedCover.setAttribute("aria-hidden", "true");
      paintCover(relatedCover, item);
      coverLink.appendChild(relatedCover);
      listItem.appendChild(coverLink);

      var heading = element("h3", "shelf-title");
      var link = element("a", "", item.title);
      link.href = "book.html?id=" + encodeURIComponent(item.id);
      heading.appendChild(link);
      listItem.appendChild(heading);
      listItem.appendChild(element("p", "shelf-author", (item.authors || []).join(", ")));
      var status = displayStatus(item);
      var statusClass = item.status === "Hết bản" ? "book-card-stock is-out" : "book-card-stock is-in";
      listItem.appendChild(element("p", statusClass, status));
      list.appendChild(listItem);
    });
  }

  function init() {
    var root = document.querySelector("[data-lib-book]");
    if (!root) return;

    var titleId = new URLSearchParams(window.location.search).get("id");
    if (!titleId) {
      showNotFound(root);
      return;
    }

    var response = window.LibraryServices.getTitleDetail(titleId);
    if (!response.ok || !response.data) {
      showNotFound(root);
      return;
    }

    var title = response.data;
    renderDetails(root, title);
    renderCopies(root, title);
    renderRelated(root, title);
  }

  // Danh mục sách tải từ Supabase trước khi vẽ trang
  function start() { window.LibraryServices.loadCatalog().then(init); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
