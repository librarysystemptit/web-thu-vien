/* Supabase Auth, profiles, Storage và Edge Functions dùng fetch thuần. */
(function () {
  "use strict";

  var config = window.SUPABASE_CONFIG || {};
  var SESSION_KEY = "supabase_auth_session_v1";
  var apiUrl = String(config.url || "").replace(/\/+$/, "");

  function isConfigured() {
    return /^https?:\/\/[^/]+$/.test(apiUrl) && !!String(config.anonKey || "").trim();
  }

  function requireConfig() {
    if (!isConfigured()) {
      throw new Error("Chưa cấu hình Supabase URL và anon/publishable key trong js/supabase-config.js.");
    }
  }

  function errorMessage(data, fallback) {
    return data && (data.msg || data.message || data.error_description || data.error) || fallback;
  }

  async function request(path, options) {
    requireConfig();
    var opts = options || {};
    var headers = new Headers(opts.headers || {});
    headers.set("apikey", config.anonKey);
    if (opts.token) headers.set("Authorization", "Bearer " + opts.token);
    else if (!headers.has("Authorization")) headers.set("Authorization", "Bearer " + config.anonKey);
    if (opts.body != null && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

    var response = await fetch(apiUrl + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body == null ? undefined : JSON.stringify(opts.body)
    });
    var raw = await response.text();
    var data = raw ? JSON.parse(raw) : null;
    if (!response.ok) throw new Error(errorMessage(data, "Không thể kết nối Supabase (HTTP " + response.status + ")."));
    return data;
  }

  function readSession() {
    var raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      window.sessionStorage.removeItem(SESSION_KEY);
      throw new Error("Phiên đăng nhập lưu trong tab bị lỗi. Vui lòng đăng nhập lại.");
    }
  }

  function saveSession(data) {
    if (!data || !data.access_token || !data.refresh_token) return null;
    var session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Number(data.expires_at) || Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
      token_type: data.token_type || "bearer"
    };
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  function clearSession() {
    window.sessionStorage.removeItem(SESSION_KEY);
  }

  async function getSession() {
    requireConfig();
    var session = readSession();
    if (!session) return null;
    if (session.expires_at > Math.floor(Date.now() / 1000) + 60) return session;
    try {
      var refreshed = await request("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: { refresh_token: session.refresh_token }
      });
      return saveSession(refreshed);
    } catch (error) {
      clearSession();
      throw error;
    }
  }

  async function withSession(path, options) {
    var session = await getSession();
    if (!session) throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    var opts = options || {};
    opts.token = session.access_token;
    return request(path, opts);
  }

  async function getProfile(userId) {
    var query = "?select=*&id=eq." + encodeURIComponent(userId);
    var rows = await withSession("/rest/v1/profiles" + query);
    if (!Array.isArray(rows) || !rows.length) {
      throw new Error("Không tìm thấy hồ sơ Supabase. Hãy kiểm tra migration profiles và trigger tạo hồ sơ.");
    }
    return rows[0];
  }

  function profileByIdentifier(identifier) {
    var normalized = String(identifier || "").trim().toLowerCase();
    if (!normalized) throw new Error("Vui lòng nhập email hoặc số điện thoại.");
    return normalized;
  }

  var Supabase = {
    isConfigured: isConfigured,
    requireConfig: requireConfig,
    clearSession: clearSession,
    consumeAuthCallback: function () {
      var hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      var accessToken = hash.get("access_token");
      var refreshToken = hash.get("refresh_token");
      if (!accessToken || !refreshToken) return false;
      saveSession({
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: hash.get("expires_in"),
        expires_at: hash.get("expires_at"),
        token_type: hash.get("token_type")
      });
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      return true;
    },
    getSession: getSession,
    /* Gọi hàm RPC trong Supabase (supabase/migrations/202612140001_library_cards.sql) */
    rpc: function (name, args) {
      return withSession("/rest/v1/rpc/" + encodeURIComponent(name), { method: "POST", body: args || {} });
    },
    /* Đọc / sửa bảng qua REST khi đã đăng nhập (RLS của Supabase quyết định được thấy dòng nào) */
    select: function (pathAndQuery) {
      return withSession("/rest/v1/" + pathAndQuery);
    },
    patch: function (pathAndQuery, body) {
      return withSession("/rest/v1/" + pathAndQuery, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: body });
    },
    /* Gọi RPC khi chưa đăng nhập (chỉ các hàm cấp quyền cho anon, ví dụ mã OTP demo) */
    rpcPublic: function (name, args) {
      return request("/rest/v1/rpc/" + encodeURIComponent(name), { method: "POST", body: args || {} });
    },
    getCurrentProfile: async function () {
      var session = await getSession();
      if (!session) return null;
      var user = await request("/auth/v1/user", { token: session.access_token });
      return getProfile(user.id);
    },
    signUp: async function (email, password, metadata) {
      var redirectUrl = new URL("dang-nhap.html", window.location.href).href;
      var data = await request("/auth/v1/signup?redirect_to=" + encodeURIComponent(redirectUrl), {
        method: "POST",
        body: {
          email: email,
          password: password,
          data: metadata || {}
        }
      });
      if (data && data.access_token) saveSession(data);
      return data;
    },
    signInWithPassword: async function (email, password) {
      var data = await request("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: { email: email, password: password }
      });
      saveSession(data);
      return data;
    },
    verifySignupCode: async function (email, token) {
      var data = await request("/auth/v1/verify", {
        method: "POST",
        body: { email: email, token: token, type: "signup" }
      });
      saveSession(data);
      return data;
    },
    resendSignupCode: function (email) {
      return request("/auth/v1/resend", {
        method: "POST",
        body: { type: "signup", email: email }
      });
    },
    signOut: async function () {
      try {
        var session = await getSession();
        if (session) await request("/auth/v1/logout", { method: "POST", token: session.access_token });
      } finally {
        clearSession();
      }
    },
    updateProfile: async function (fields) {
      var user = await withSession("/auth/v1/user");
      var allowed = ["full_name", "phone", "birth_date", "gender", "hometown", "reader_type", "student_code", "card_photo_path"];
      var payload = {};
      Object.keys(fields || {}).forEach(function (key) {
        if (allowed.indexOf(key) !== -1) payload[key] = fields[key];
      });
      var rows = await withSession("/rest/v1/profiles?id=eq." + encodeURIComponent(user.id), {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: payload
      });
      if (!Array.isArray(rows) || !rows.length) throw new Error("Không thể cập nhật hồ sơ Supabase.");
      return rows[0];
    },
    updatePassword: async function (password) {
      return withSession("/auth/v1/user", { method: "PUT", body: { password: password } });
    },
    uploadCardPhoto: async function (dataUrl) {
      var user = await withSession("/auth/v1/user");
      var match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
      if (!match) throw new Error("Ảnh thẻ không đúng định dạng JPEG.");
      var bytes = Uint8Array.from(atob(match[1]), function (char) { return char.charCodeAt(0); });
      var path = user.id + "/" + crypto.randomUUID() + ".jpg";
      var session = await getSession();
      var response = await fetch(apiUrl + "/storage/v1/object/reader-card-photos/" + path, {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "image/jpeg",
          "x-upsert": "false"
        },
        body: bytes
      });
      var raw = await response.text();
      var data = raw ? JSON.parse(raw) : null;
      if (!response.ok) throw new Error(errorMessage(data, "Không tải được ảnh thẻ lên Supabase Storage."));
      await Supabase.updateProfile({ card_photo_path: path });
      return path;
    },
    requestPasswordOtp: function (identifier) {
      return Supabase.invokePasswordOtp({ action: "request", identifier: profileByIdentifier(identifier) });
    },
    verifyPasswordOtp: function (identifier, code) {
      return Supabase.invokePasswordOtp({ action: "verify", identifier: profileByIdentifier(identifier), code: String(code || "").trim() });
    },
    resetPasswordWithTicket: function (ticket, password) {
      return Supabase.invokePasswordOtp({ action: "reset", ticket: ticket, password: password });
    },
    invokePasswordOtp: async function (body) {
      requireConfig();
      var response = await fetch(apiUrl + "/functions/v1/password-otp", {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          Authorization: "Bearer " + config.anonKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      });
      var raw = await response.text();
      var data = raw ? JSON.parse(raw) : null;
      if (!response.ok) throw new Error(errorMessage(data, "Dịch vụ xác thực mã chưa sẵn sàng."));
      return data;
    }
  };

  window.Supabase = Supabase;
})();
