/* Kho dữ liệu nghiệp vụ thư viện (local) và xác thực Supabase. */
(function () {
  "use strict";
  var KEY = "thuvien_db_v1";
  var LEGACY_AUTH_KEYS = ["thuvien_session_v1", "thuvien_codes_v1", "thuvien_throttle_v1"];
  var C = window.CONST;
  var currentUser = null;
  var initializationError = null;

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function forgetLegacyAuth() {
    LEGACY_AUTH_KEYS.forEach(function (key) { localStorage.removeItem(key); });
  }

  var Store = {
    load: function () {
      var db = clone(window.SEED);
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        Object.keys(saved).forEach(function (key) {
          if (key !== "users" && key !== "activationCodes") db[key] = saved[key];
        });
        if (Array.isArray(saved.titles)) {
          var seedTitles = clone(window.SEED.titles || []);
          var savedTitleById = {};
          saved.titles.forEach(function (title) { savedTitleById[title.id] = title; });
          db.titles = seedTitles.map(function (title) { return savedTitleById[title.id] || title; })
            .concat(saved.titles.filter(function (title) {
              return !seedTitles.some(function (seedTitle) { return seedTitle.id === title.id; });
            }));
        }
        if (Array.isArray(saved.copies)) {
          var seedCopies = clone(window.SEED.copies || []);
          var savedCopyByBarcode = {};
          saved.copies.forEach(function (copy) { savedCopyByBarcode[copy.barcode] = copy; });
          db.copies = seedCopies.map(function (copy) { return savedCopyByBarcode[copy.barcode] || copy; })
            .concat(saved.copies.filter(function (copy) {
              return !seedCopies.some(function (seedCopy) { return seedCopy.barcode === copy.barcode; });
            }));
        }
        Store.save(db);
        if (Object.prototype.hasOwnProperty.call(saved, "users") ||
            Object.prototype.hasOwnProperty.call(saved, "activationCodes")) {
          Store.save(db);
        }
      } else {
        Store.save(db);
      }
      db.users = clone(window.SEED.users || []);
      forgetLegacyAuth();
      return db;
    },
    save: function (db) {
      var safe = clone(db);
      delete safe.users;
      delete safe.activationCodes;
      localStorage.setItem(KEY, JSON.stringify(safe));
    },
    reset: function () {
      localStorage.removeItem(KEY);
      forgetLegacyAuth();
      if (window.Supabase) window.Supabase.clearSession();
      currentUser = null;
    },
    nextId: function (list, prefix, pad) {
      var max = 0;
      (list || []).forEach(function (item) {
        var n = parseInt(String(item.id).replace(prefix, ""), 10);
        if (!isNaN(n) && n > max) max = n;
      });
      return prefix + String(max + 1).padStart(pad || 3, "0");
    },
    isOverdue: function (loan) {
      return loan.status === C.LOAN_STATUS.BORROWING && new Date(loan.dueDate) < new Date();
    },
    fmtDate: function (iso) {
      if (!iso) return "";
      var date = new Date(iso);
      return String(date.getDate()).padStart(2, "0") + "/" +
        String(date.getMonth() + 1).padStart(2, "0") + "/" + date.getFullYear();
    },
    fmtMoney: function (amount) { return Number(amount || 0).toLocaleString("vi-VN") + "đ"; }
  };

  function profileForApp(profile) {
    if (!profile) return null;
    return {
      id: profile.id,
      name: profile.full_name,
      email: profile.email,
      phone: profile.phone || "",
      role: profile.role,
      status: profile.status,
      createdAt: profile.created_at,
      birthDate: profile.birth_date || "",
      gender: profile.gender || "",
      hometown: profile.hometown || "",
      readerType: profile.reader_type || "",
      studentCode: profile.student_code || "",
      cardPhotoPath: profile.card_photo_path || "",
      mustChangePassword: !!profile.must_change_password
    };
  }

  /* Gắn thẻ thư viện (lưu trên Supabase) vào bạn đọc đang đăng nhập để các trang mượn sách đọc được.
     user.card = null nghĩa là chưa có thẻ; undefined nghĩa là chưa tải được. */
  async function loadCard(user) {
    if (!user || user.role !== C.ROLE.READER) return;
    try {
      var res = await window.Supabase.rpc("card_my");
      user.card = res && res.card ? res.card : null;
    } catch (error) {
      console.error("Không tải được thẻ thư viện từ Supabase:", error);
    }
  }

  /* Tài khoản bị quản trị viên khóa hoặc đã xóa: dừng ngay ở bước đăng nhập */
  var LOCKED_MSG = "Tài khoản của bạn đã bị khóa nên không thể đăng nhập. Vui lòng liên hệ thư viện (quầy thủ thư hoặc trang Liên hệ) để được hỗ trợ mở khóa.";
  var DELETED_MSG = "Tài khoản này đã ngừng sử dụng nên không thể đăng nhập. Vui lòng liên hệ thư viện nếu cần hỗ trợ.";
  var BLOCK_KEY = "thu-vien-dang-nhap-bi-chan";
  function blockedMsg(status) {
    if (status === C.USER_STATUS.LOCKED) return LOCKED_MSG;
    if (status === C.USER_STATUS.DELETED) return DELETED_MSG;
    return "";
  }

  function authError(error) {
    var message = String(error && error.message || "");
    var normalized = message.toLowerCase();
    if (normalized.indexOf("email not confirmed") !== -1 ||
        normalized.indexOf("email_not_confirmed") !== -1) {
      return "Tài khoản chưa được kích hoạt. Vui lòng kiểm tra email để xác nhận.";
    }
    if (normalized.indexOf("invalid login credentials") !== -1 ||
        normalized.indexOf("invalid_credentials") !== -1) {
      return "Email hoặc mật khẩu không đúng.";
    }
    if (normalized.indexOf("banned") !== -1) return LOCKED_MSG;
    if (normalized.indexOf("chưa cấu hình supabase") !== -1) return message;
    return message || "Không thể kết nối dịch vụ tài khoản. Vui lòng thử lại.";
  }

  /* Nhật ký đăng nhập, đăng xuất (lỗi ghi nhật ký không chặn việc đăng nhập) */
  async function logAuth(action, user) {
    try {
      var label = { bandoc: "Bạn đọc", thuthu: "Thủ thư", admin: "Quản trị viên" }[user.role] || user.role;
      await window.Supabase.rpc("log_my_activity", { p_action: action, p_detail: label + " " + user.email });
    } catch (error) { /* bỏ qua */ }
  }

  /* Khóa tạm khi đăng nhập sai nhiều lần (migration 009). Chưa chạy migration thì bỏ qua. */
  async function loginGuard(name, args, isPublic) {
    try {
      return await (isPublic ? window.Supabase.rpcPublic(name, args) : window.Supabase.rpc(name, args));
    } catch (error) { return null; }
  }
  function lockedMsg(state) {
    var until = state.until ? new Date(state.until) : null;
    return "Tài khoản đang bị khóa tạm do đăng nhập sai nhiều lần" +
      (until ? ". Vui lòng thử lại sau " + String(until.getHours()).padStart(2, "0") + ":" + String(until.getMinutes()).padStart(2, "0") : "") +
      " hoặc liên hệ quản trị viên để mở khóa.";
  }

  var Auth = {
    homeFor: function (role) {
      if (role === C.ROLE.ADMIN) return "admin.html";
      if (role === C.ROLE.LIBRARIAN) return "thu-thu.html";
      return "index.html";
    },
    current: function () { return currentUser; },
    refresh: async function () {
      var profile = await window.Supabase.getCurrentProfile();
      currentUser = profileForApp(profile);
      await loadCard(currentUser);
      return currentUser;
    },
    updateCurrent: function (profile) {
      var previous = currentUser;
      currentUser = profileForApp(profile);
      if (currentUser && previous && previous.id === currentUser.id && previous.card !== undefined) {
        currentUser.card = previous.card;
      }
      return currentUser;
    },
    reloadCard: async function () {
      await loadCard(currentUser);
      return currentUser ? currentUser.card : null;
    },
    getInitializationError: function () { return initializationError; },
    /* Thông báo bị khóa để lại khi hệ thống tự đăng xuất (đọc một lần) */
    takeBlockedMessage: function () {
      try {
        var msg = sessionStorage.getItem(BLOCK_KEY);
        sessionStorage.removeItem(BLOCK_KEY);
        return msg || "";
      } catch (error) { return ""; }
    },
    login: async function (email, password, options) {
      email = String(email || "").trim().toLowerCase();
      if (!email || !password) return { ok: false, msg: "Vui lòng nhập đầy đủ email và mật khẩu." };
      var lock = await loginGuard("login_check", { p_email: email }, true);
      if (lock && lock.locked) return { ok: false, msg: lockedMsg(lock) };
      try {
        try {
          await window.Supabase.signInWithPassword(email, password);
        } catch (error) {
          var msg = authError(error);
          if (/không đúng/.test(msg)) {
            var state = await loginGuard("login_failed", { p_email: email }, true);
            if (state && state.locked) return { ok: false, msg: lockedMsg(state) };
            if (state && state.remaining > 0 && state.remaining <= 2) msg += " Còn " + state.remaining + " lần thử trước khi tài khoản bị khóa tạm.";
          }
          currentUser = null;
          return { ok: false, msg: msg };
        }
        var after = await loginGuard("login_succeeded", {}, false);
        if (after && after.locked) {
          await window.Supabase.signOut().catch(function () {});
          currentUser = null;
          return { ok: false, msg: lockedMsg(after) };
        }
        var user = await Auth.refresh();
        if (!user) return { ok: false, msg: "Email hoặc mật khẩu không đúng." };
        if (user.status === C.USER_STATUS.PENDING) {
          await Auth.logout();
          return { ok: false, msg: "Tài khoản chưa được kích hoạt. Vui lòng xác nhận email." };
        }
        if (user.status !== C.USER_STATUS.ACTIVE) {
          await window.Supabase.signOut().catch(function () {});
          currentUser = null;
          return { ok: false, locked: true, msg: blockedMsg(user.status) || "Tài khoản không thể đăng nhập. Vui lòng liên hệ thư viện." };
        }
        if (!(options && options.silent)) logAuth("Đăng nhập", user);
        return {
          ok: true, user: user, mustChangePassword: user.mustChangePassword,
          home: user.mustChangePassword ? "doi-mat-khau.html?bat-buoc=1" : Auth.homeFor(user.role)
        };
      } catch (error) {
        currentUser = null;
        return { ok: false, msg: authError(error) };
      }
    },
    logout: async function () {
      if (currentUser) await logAuth("Đăng xuất", currentUser);
      try {
        await window.Supabase.signOut();
        return { ok: true, msg: "Đã đăng xuất." };
      } catch (error) {
        return { ok: false, msg: authError(error) };
      } finally {
        currentUser = null;
      }
    },
    requireRole: function (roles, loginPage) {
      var user = Auth.current();
      if (user && user.status === C.USER_STATUS.ACTIVE && roles.indexOf(user.role) === -1) {
        // Đã đăng nhập nhưng sai vai trò (ví dụ thủ thư mở trang của bạn đọc): về trang làm việc của mình
        window.location.replace(Auth.homeFor(user.role));
        return null;
      }
      if (!user || roles.indexOf(user.role) === -1 || user.status !== C.USER_STATUS.ACTIVE) {
        window.location.href = loginPage || "dang-nhap.html";
        return null;
      }
      return user;
    }
  };

  if (window.Supabase && window.Supabase.isConfigured()) {
    Auth.ready = Promise.resolve()
      .then(function () {
        window.Supabase.consumeAuthCallback();
        return Auth.refresh();
      })
      .then(async function (user) {
        /* Đang đăng nhập mà quản trị viên khóa hoặc xóa tài khoản: đăng xuất ngay ở lần mở trang tiếp theo
           và đưa về trang đăng nhập kèm thông báo */
        var msg = user ? blockedMsg(user.status) : "";
        if (!msg) return user;
        await window.Supabase.signOut().catch(function () {});
        currentUser = null;
        try { sessionStorage.setItem(BLOCK_KEY, msg); } catch (error) { /* bỏ qua */ }
        if (!/dang-nhap\.html$/.test(window.location.pathname)) window.location.replace("dang-nhap.html");
        return null;
      })
      .catch(function (error) {
        initializationError = error;
        currentUser = null;
        return null;
      });
  } else {
    Auth.ready = Promise.resolve(null);
  }

  window.Store = Store;
  window.Auth = Auth;
})();
