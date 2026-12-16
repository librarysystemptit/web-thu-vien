(function () {
  "use strict";

  var pageSize = 12;

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[char];
    });
  }

  function init() {
    var form = document.querySelector("[data-lib-filters]");
    var grid = document.querySelector("[data-lib-grid]");
    if (!form || !grid) return;

    var search = document.querySelector("[data-shop-search]");
    var sort = document.querySelector("[data-lib-sort]");
    var count = document.querySelector("[data-lib-result-count]");
    var chips = document.querySelector("[data-lib-chips]");
    var empty = document.querySelector("[data-lib-empty]");
    var pagination = document.querySelector("[data-lib-pagination]");
    var filterBadge = document.querySelector("[data-filter-badge]");
    var genreInputs = Array.prototype.slice.call(form.querySelectorAll('input[name="genre"]'));
    var typeInputs = Array.prototype.slice.call(form.querySelectorAll('input[name="type"]'));
    var stockInput = form.querySelector('input[name="stock"]');
    var page = 1;
    var timer;
    var initialParams = new URLSearchParams(window.location.search);

    if (search) search.value = initialParams.get("q") || "";
    if (sort && initialParams.get("sort")) {
      var initialSort = sort.querySelector('option[value="' + CSS.escape(initialParams.get("sort")) + '"]');
      if (initialSort) sort.value = initialParams.get("sort");
    }
    if (stockInput) stockInput.checked = initialParams.get("stock") === "1";
    var requestedType = initialParams.get("type");
    if (requestedType === "print" || requestedType === "digital") {
      var initialType = typeInputs.find(function (input) { return input.value === requestedType; });
      if (initialType) initialType.checked = true;
    }
    if (initialParams.get("page")) page = Math.max(1, Number(initialParams.get("page")) || 1);

    var requestedGenres = (initialParams.get("genre") || "").split(",").filter(Boolean);
    if (requestedGenres.length) {
      /* Thể loại cũ đã gộp vào "Khác": link cũ (?genre=poetry...) vẫn mở đúng nhóm */
      var mergedGenre = { crime: "other", sff: "other", poetry: "other", food: "other" }[requestedGenres[0]];
      if (mergedGenre) requestedGenres[0] = mergedGenre;
      var initialGenre = genreInputs.find(function (input) {
        return input.value === requestedGenres[0];
      });
      if (initialGenre) initialGenre.checked = true;
    }

    function selectedGenre() {
      return genreInputs.find(function (input) { return input.checked; }) || null;
    }

    function selectedType() {
      return typeInputs.find(function (input) { return input.checked; }) || null;
    }

    function categoryName(input) {
      var label = input && input.closest(".filter-option");
      var name = label && label.querySelector(".filter-name");
      return name ? name.textContent.trim() : "";
    }

    function updateGenreCounts() {
      genreInputs.forEach(function (input) {
        var output = form.querySelector('[data-genre-count="' + CSS.escape(input.value) + '"]');
        var response = window.LibraryServices.searchBooks("", {
          category: categoryName(input),
          pageSize: 1
        }, 1);
        if (output && response.ok) output.textContent = response.data.total;
      });
    }

    function updateURL() {
      var params = new URLSearchParams(window.location.search);
      var query = search ? search.value.trim() : "";
      var genre = selectedGenre();
      var type = selectedType();

      if (query) params.set("q", query);
      else params.delete("q");
      if (genre) params.set("genre", genre.value);
      else params.delete("genre");
      if (type) params.set("type", type.value);
      else params.delete("type");
      if (stockInput && stockInput.checked) params.set("stock", "1");
      else params.delete("stock");
      if (sort && sort.value !== "featured") params.set("sort", sort.value);
      else params.delete("sort");
      if (page > 1) params.set("page", String(page));
      else params.delete("page");

      var queryString = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (queryString ? "?" + queryString : ""));
    }

    function chip(label, key, value) {
      return '<button type="button" class="chip" data-lib-chip="' + key + '" data-value="' + escapeHTML(value) + '">'
        + escapeHTML(label)
        + '<span class="visually-hidden"> (bỏ bộ lọc)</span>'
        + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
        + "</button>";
    }

    function renderChips() {
      var list = [];
      var query = search ? search.value.trim() : "";
      var genre = selectedGenre();
      var type = selectedType();
      if (query) list.push(chip('"' + query + '"', "q", ""));
      if (genre) list.push(chip(categoryName(genre), "genre", genre.value));
      if (type) list.push(chip(categoryName(type), "type", type.value));
      if (stockInput && stockInput.checked) list.push(chip("Còn sách", "stock", ""));

      chips.innerHTML = list.join("");
      chips.hidden = list.length === 0;
      if (filterBadge) {
        var activeFilters = (genre ? 1 : 0) + (type ? 1 : 0) + (stockInput && stockInput.checked ? 1 : 0);
        filterBadge.textContent = String(activeFilters);
        filterBadge.hidden = activeFilters === 0;
      }
    }

    function coverPlaceholder(book) {
      var author = Array.isArray(book.authors) ? book.authors.join(", ") : "";
      return '<div class="cover cover--arch" data-lib-cover'
        + ' data-id="' + escapeHTML(book.id) + '"'
        + ' data-title="' + escapeHTML(book.title) + '"'
        + ' data-author="' + escapeHTML(author) + '"'
        + ' data-category="' + escapeHTML(book.category) + '"></div>';
    }

    function renderCards(books) {
      grid.innerHTML = books.map(function (book) {
        var authors = Array.isArray(book.authors) ? book.authors.join(", ") : "";
        var status = book.status === "Tài liệu số"
          ? "Tài liệu số"
          : (book.status === "Còn sách" ? "Còn sách (" + book.availableCount + " bản)" : "Hết bản");
        var statusClass = book.status === "Hết bản" ? "is-out" : "is-in";

        return '<div class="col"><article class="book-card">'
          + '<a class="book-card-cover" href="book.html?id=' + encodeURIComponent(book.id) + '" tabindex="-1" aria-hidden="true">'
          + coverPlaceholder(book) + "</a>"
          + '<div class="book-card-body">'
          + '<p class="book-card-genre">' + escapeHTML(book.category) + "</p>"
          + '<h3 class="book-card-title"><a href="book.html?id=' + encodeURIComponent(book.id) + '">' + escapeHTML(book.title) + "</a></h3>"
          + '<p class="book-card-author">' + escapeHTML(authors) + "</p>"
          + '<div class="book-card-foot"><p class="book-card-stock ' + statusClass + '">' + status + "</p>"
          + '<a class="btn btn-primary btn-sm" href="book.html?id=' + encodeURIComponent(book.id) + '">Xem chi tiết</a></div>'
          + "</div></article></div>";
      }).join("");

      paintLibraryCovers();
    }

    function paintLibraryCovers() {
      grid.querySelectorAll("[data-lib-cover]").forEach(function (cover) {
        var title = cover.dataset.title || "";
        var author = cover.dataset.author || "";
        var category = cover.dataset.category || "";
        var words = title.split(/\s+/).filter(Boolean).map(function (word) {
          return "<span>" + escapeHTML(word) + "</span>";
        }).join(" ");

        cover.classList.add("is-painted");
        cover.setAttribute("data-f", "serif");
        cover.setAttribute("style", window.LibraryServices.coverStyle(cover.dataset.id));
        cover.innerHTML = '<span class="cover-art"></span><span class="cover-text">'
          + '<span class="cover-kicker">' + escapeHTML(category) + "</span>"
          + '<span class="cover-title">' + words + "</span>"
          + '<span class="cover-author">' + escapeHTML(author) + "</span></span>";
      });
    }

    function renderPagination(totalPages, currentPage) {
      if (totalPages <= 1) {
        pagination.innerHTML = "";
        return;
      }

      var buttons = [];
      function addButton(label, targetPage, disabled, current) {
        buttons.push('<li class="page-item' + (disabled ? " disabled" : "") + (current ? " active" : "") + '">'
          + '<button class="page-link" type="button" data-lib-page="' + targetPage + '"'
          + (disabled ? " disabled" : "")
          + (current ? ' aria-current="page"' : "")
          + ' aria-label="' + (label === "‹" ? "Trang trước" : label === "›" ? "Trang sau" : "Trang " + label) + '">'
          + label + "</button></li>");
      }
      addButton("‹", currentPage - 1, currentPage === 1, false);
      for (var index = 1; index <= totalPages; index += 1) {
        addButton(String(index), index, false, index === currentPage);
      }
      addButton("›", currentPage + 1, currentPage === totalPages, false);
      pagination.innerHTML = buttons.join("");
    }

    function apply() {
      var genre = selectedGenre();
      var type = selectedType();
      var filters = {
        category: genre ? categoryName(genre) : "",
        docType: type ? type.value : "",
        availableOnly: !!(stockInput && stockInput.checked),
        pageSize: pageSize
      };
      var response = window.LibraryServices.searchBooks(search ? search.value : "", filters, page);

      if (!response.ok) {
        count.textContent = response.msg;
        grid.innerHTML = "";
        empty.hidden = false;
        pagination.innerHTML = "";
        updateURL();
        return;
      }

      var data = response.data;
      var books = data.items.slice();
      if (sort && sort.value !== "featured" && data.total > 0) {
        var allFilters = {
          category: filters.category,
          docType: filters.docType,
          availableOnly: filters.availableOnly,
          pageSize: data.total
        };
        var allResponse = window.LibraryServices.searchBooks(search ? search.value : "", allFilters, 1);
        if (!allResponse.ok) {
          count.textContent = allResponse.msg;
          grid.innerHTML = "";
          empty.hidden = false;
          pagination.innerHTML = "";
          updateURL();
          return;
        }
        books = allResponse.data.items.slice();
      }
      if (sort && sort.value === "title") {
        books.sort(function (a, b) { return a.title.localeCompare(b.title, "vi"); });
      } else if (sort && sort.value === "title-desc") {
        books.sort(function (a, b) { return b.title.localeCompare(a.title, "vi"); });
      } else if (sort && sort.value === "year-desc") {
        books.sort(function (a, b) { return (Number(b.year) || 0) - (Number(a.year) || 0); });
      }
      if (sort && sort.value !== "featured" && data.total > 0) {
        books = books.slice((data.page - 1) * pageSize, data.page * pageSize);
      }

      renderCards(books);
      empty.hidden = data.total > 0;
      var first = data.total ? (data.page - 1) * pageSize + 1 : 0;
      var last = Math.min(data.page * pageSize, data.total);
      count.textContent = "Hiển thị " + first + "–" + last + " trong tổng số " + data.total + " tài liệu";
      document.querySelectorAll("[data-show-results]").forEach(function (button) {
        button.textContent = data.total ? "Hiển thị " + data.total + " tài liệu" : "Không có kết quả";
      });
      renderChips();
      renderPagination(data.totalPages, data.page);
      page = data.page;
      updateURL();
    }

    function clearFilters() {
      form.reset();
      if (search) search.value = "";
      page = 1;
      apply();
    }

    form.addEventListener("input", function (event) {
      if (event.target.name === "genre" && event.target.checked) {
        genreInputs.forEach(function (input) {
          if (input !== event.target) input.checked = false;
        });
      }
      page = 1;
      apply();
    });
    form.addEventListener("submit", function (event) { event.preventDefault(); });

    if (search) {
      search.addEventListener("input", function () {
        window.clearTimeout(timer);
        timer = window.setTimeout(function () {
          page = 1;
          apply();
        }, 140);
      });
      var searchForm = search.closest("form");
      if (searchForm) searchForm.addEventListener("submit", function (event) {
        event.preventDefault();
        page = 1;
        apply();
      });
    }
    if (sort) sort.addEventListener("change", function () { page = 1; apply(); });

    document.addEventListener("click", function (event) {
      var clearButton = event.target.closest("[data-clear-filters], [data-lib-clear-filters]");
      if (clearButton) {
        clearFilters();
        return;
      }

      var chipButton = event.target.closest("[data-lib-chip]");
      if (chipButton) {
        if (chipButton.dataset.libChip === "q" && search) search.value = "";
        if (chipButton.dataset.libChip === "genre") {
          var selected = form.querySelector('input[name="genre"][value="' + CSS.escape(chipButton.dataset.value) + '"]');
          if (selected) selected.checked = false;
        }
        if (chipButton.dataset.libChip === "type") {
          var selectedTypeInput = form.querySelector('input[name="type"][value="' + CSS.escape(chipButton.dataset.value) + '"]');
          if (selectedTypeInput) selectedTypeInput.checked = false;
        }
        if (chipButton.dataset.libChip === "stock" && stockInput) stockInput.checked = false;
        page = 1;
        apply();
        count.focus();
        return;
      }

      var pageButton = event.target.closest("[data-lib-page]");
      if (pageButton && !pageButton.disabled) {
        page = Number(pageButton.dataset.libPage);
        apply();
        count.focus();
      }
    });

    updateGenreCounts();
    apply();
  }

  // Danh mục sách tải từ Supabase trước khi vẽ trang
  function start() { window.LibraryServices.loadCatalog().then(init); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
