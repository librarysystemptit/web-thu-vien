/* Trang nhat-ky.html: nhật ký thao tác thật trên Supabase (bảng activity_logs, hàm activity_log_list).
   Chỉ thủ thư và quản trị viên xem được; chỉ xem, không sửa hoặc xóa. */
(function () {
  "use strict";

  var ROLE_LABEL = { bandoc: "Bạn đọc", thuthu: "Thủ thư", admin: "Quản trị viên" };
  var $ = function (id) { return document.getElementById(id); };
  var rows = [];

  function pad(n) { return String(n).padStart(2, "0"); }
  function localDate(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function cell(text) { var td = document.createElement("td"); td.textContent = text; return td; }

  function render(logs) {
    var tbody = $("nk-tbody");
    tbody.innerHTML = "";
    logs.forEach(function (log) {
      var at = new Date(log.at);
      var selfAuth = !log.actorName && log.ok === false && log.userName; // đăng nhập sai: chưa có phiên đăng nhập
      var who = log.actorName || (selfAuth ? log.userName : "Hệ thống (tự động)");
      var whoEmail = log.actorName ? log.actorEmail : selfAuth ? log.userEmail : "";
      var role = ROLE_LABEL[log.actorRole] || (log.actorName || selfAuth ? "" : "Hệ thống");
      var tr = document.createElement("tr");
      tr.setAttribute("data-date", localDate(at));
      tr.setAttribute("data-user", [log.actorName, log.actorEmail, log.userName, log.userEmail].join(" "));
      tr.setAttribute("data-role", role);
      tr.setAttribute("data-action", log.action);
      var tdTime = cell(pad(at.getDate()) + "/" + pad(at.getMonth() + 1) + "/" + at.getFullYear());
      var hm = document.createElement("span"); hm.className = "nk-device"; hm.textContent = pad(at.getHours()) + ":" + pad(at.getMinutes());
      tdTime.appendChild(hm);
      tr.appendChild(tdTime);
      var tdWho = cell(who);
      if (whoEmail) { var em = document.createElement("span"); em.className = "nk-device nk-email"; em.textContent = whoEmail; tdWho.appendChild(em); }
      if (role) { var rl = document.createElement("span"); rl.className = "nk-device"; rl.textContent = role; tdWho.appendChild(rl); }
      tr.appendChild(tdWho);
      var tdAction = document.createElement("td");
      var badge = document.createElement("span");
      badge.className = "nk-badge";
      badge.textContent = log.action;
      tdAction.appendChild(badge);
      tr.appendChild(tdAction);
      var detail = log.detail || "";
      if (log.userName && log.userName !== log.actorName && !selfAuth) detail += (detail ? " · " : "") + "Tài khoản liên quan: " + log.userName;
      tr.appendChild(cell(detail));
      var tdIp = cell(log.ip || "—");
      if (log.device) { var dev = document.createElement("span"); dev.className = "nk-device"; dev.textContent = log.device; tdIp.appendChild(dev); }
      tr.appendChild(tdIp);
      var st = document.createElement("span");
      st.className = "nk-status " + (log.ok === false ? "is-fail" : "is-ok");
      st.textContent = log.ok === false ? "Thất bại" : "Thành công";
      tdAction.appendChild(document.createElement("br"));
      tdAction.appendChild(st);
      tbody.appendChild(tr);
    });
    rows = Array.prototype.slice.call(tbody.querySelectorAll("tr"));

    // Danh sách loại thao tác lấy theo dữ liệu thật
    var select = $("nk-action");
    var actions = logs.map(function (l) { return l.action; }).filter(function (a, i, all) { return all.indexOf(a) === i; }).sort();
    select.innerHTML = '<option value="">Tất cả thao tác</option>' + actions.map(function (a) {
      var o = document.createElement("option"); o.value = a; o.textContent = a; return o.outerHTML;
    }).join("");
    if (!$("nk-role").querySelector('option[value="Hệ thống"]')) {
      var o = document.createElement("option"); o.value = "Hệ thống"; o.textContent = "Hệ thống (tự động)";
      $("nk-role").appendChild(o);
    }
    applyFilter();
  }

  function applyFilter() {
    var from = $("nk-from").value, to = $("nk-to").value;
    var u = $("nk-user").value.trim().toLowerCase();
    var r = $("nk-role").value;
    var a = $("nk-action").value;
    var visible = 0;
    rows.forEach(function (row) {
      var day = row.getAttribute("data-date");
      var ok = (!from || day >= from) && (!to || day <= to) &&
        (!u || row.getAttribute("data-user").toLowerCase().indexOf(u) !== -1) &&
        (!r || row.getAttribute("data-role") === r) &&
        (!a || row.getAttribute("data-action") === a);
      row.hidden = !ok;
      if (ok) visible += 1;
    });
    $("nk-empty").hidden = visible > 0;
    $("nk-count").textContent = "Hiển thị " + visible + " trên " + rows.length + " thao tác.";
  }

  ["nk-from", "nk-to", "nk-role", "nk-action"].forEach(function (id) { $(id).addEventListener("change", applyFilter); });
  $("nk-user").addEventListener("input", applyFilter);
  $("nk-reset").addEventListener("click", function () {
    $("nk-from").value = ""; $("nk-to").value = ""; $("nk-user").value = ""; $("nk-role").value = ""; $("nk-action").value = "";
    applyFilter();
  });

  window.PageGate.require(["thuthu", "admin"], "thủ thư và quản trị viên").then(async function (user) {
    if (!user) return;
    try {
      render(await window.Supabase.rpc("activity_log_list", { p_limit: 1000 }) || []);
    } catch (error) {
      var msg = String(error && error.message || "");
      if (/activity_log_list|PGRST202|schema cache/i.test(msg)) {
        msg = "Chưa cài hàm nhật ký trên Supabase. Hãy chạy supabase/migrations/202612140003_activity_log_list.sql.";
      }
      $("nk-tbody").innerHTML = "";
      $("nk-empty").textContent = "Không tải được nhật ký: " + msg;
      $("nk-empty").hidden = false;
    }
  });
})();
