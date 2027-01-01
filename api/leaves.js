"use strict";
const store = require("../lib/store");
const { sendJson, bodyOf } = require("../lib/http");

const KEY = "lichxn:leaves";

const LEAVE_TYPES = [
  "Nghỉ phép sáng chiều",
  "Nghỉ phép chiều",
  "Nghỉ sáng phép chiều bù",
  "Nghỉ chiều bù"
];

const DEFAULT_HOLIDAYS = [
  { date: "2027-01-01", name: "Tết Dương lịch" },
  { date: "2027-02-05", name: "Giao thừa Tết Đinh Mùi" },
  { date: "2027-02-06", name: "Mùng 1 Tết" },
  { date: "2027-02-07", name: "Mùng 2 Tết" },
  { date: "2027-02-08", name: "Mùng 3 Tết" },
  { date: "2027-04-16", name: "Giỗ Tổ Hùng Vương" },
  { date: "2027-04-30", name: "Giải phóng miền Nam" },
  { date: "2027-05-01", name: "Quốc tế Lao động" },
  { date: "2027-09-02", name: "Quốc khánh" }
];

function computeDeduction(leaveType) {
  const t = String(leaveType || "").toLowerCase();
  if (t.includes("sáng chiều") || t.includes("cả ngày")) return { phep: 1.0, bu: 0.0 };
  if (t.includes("sáng phép chiều bù")) return { phep: 0.5, bu: 0.5 };
  if (t.includes("chiều bù")) return { phep: 0.0, bu: 0.5 };
  if (t.includes("chiều") || t.includes("sáng")) return { phep: 0.5, bu: 0.0 };
  return { phep: 0.5, bu: 0.0 };
}

function ensureDoc(doc) {
  const out = doc && typeof doc === "object" ? doc : {};
  if (!out.grid || typeof out.grid !== "object") out.grid = {};
  if (!Array.isArray(out.requests)) out.requests = [];
  if (!out.balances || typeof out.balances !== "object") out.balances = {};
  if (!Array.isArray(out.holidays)) out.holidays = DEFAULT_HOLIDAYS;
  if (!out.compCredits || typeof out.compCredits !== "object") out.compCredits = {};
  if (!Array.isArray(out.auditLogs)) out.auditLogs = [];
  if (!out.accounts || typeof out.accounts !== "object") {
    out.accounts = {
      admin: {
        pass: process.env.ADMIN_PASSWORD || "123456",
        isAdmin: true,
        perms: {
          edit_schedule: true,
          manage_balances: true,
          approve_leave: true,
          delete_leave: true,
          manage_accounts: true
        }
      }
    };
  }
  out.leaveTypes = LEAVE_TYPES;
  return out;
}

function isAuthorized(doc, user, password, perm) {
  const adminPass = process.env.ADMIN_PASSWORD || "123456";
  if (password === adminPass && (!user || user === "admin")) return { ok: true, user: "admin" };
  if (user && doc.accounts[user] && doc.accounts[user].pass === password) {
    const acc = doc.accounts[user];
    if (acc.isAdmin || !perm || (acc.perms && acc.perms[perm])) {
      return { ok: true, user };
    }
    return { ok: false, message: "Tài khoản không có quyền thực hiện thao tác này!" };
  }
  // Fallback check by password matching any account with permission
  for (const [u, acc] of Object.entries(doc.accounts)) {
    if (acc.pass === password && (acc.isAdmin || !perm || (acc.perms && acc.perms[perm]))) {
      return { ok: true, user: u };
    }
  }
  return { ok: false, message: "Sai tài khoản/mật khẩu hoặc không đủ quyền!" };
}

function addLog(doc, actor, mod, action, detail) {
  doc.auditLogs.unshift({
    time: new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
    actor: actor || "Hệ thống",
    mod: mod || "Hệ thống",
    action: action || "",
    detail: detail || ""
  });
  if (doc.auditLogs.length > 500) doc.auditLogs.length = 500;
}

function settleAfter2359(doc) {
  // VN timezone UTC+7
  const nowMs = Date.now();
  let count = 0;
  for (const r of doc.requests) {
    if (r.status === "approved" && !r.deducted && r.leaveDate) {
      // 23:59:59+07:00
      const endMs = Date.parse(r.leaveDate + "T23:59:59+07:00");
      if (Number.isFinite(endMs) && nowMs > endMs) {
        const ded = computeDeduction(r.leaveType);
        if (!doc.balances[r.employee]) doc.balances[r.employee] = { phep: 12, bu: 0 };
        doc.balances[r.employee].phep = Math.round((doc.balances[r.employee].phep - ded.phep) * 10) / 10;
        doc.balances[r.employee].bu = Math.round((doc.balances[r.employee].bu - ded.bu) * 10) / 10;
        r.deducted = ded;
        r.deductedAt = new Date().toISOString();
        count++;
        addLog(
          doc,
          "Hệ thống (tự động sau 23:59)",
          "Trừ phép/bù",
          "Tự động trừ",
          `${r.employee} ngày ${r.leaveDate} (${r.leaveType}): -${ded.phep} phép, -${ded.bu} bù`
        );
      }
    }
  }
  return count;
}

module.exports = async (req, res) => {
  const method = String(req.method || "GET").toUpperCase();
  if (method === "GET") {
    const cur = await store.load(KEY);
    const doc = ensureDoc(cur.doc);
    const settled = settleAfter2359(doc);
    if (settled > 0) await store.save(KEY, cur.rev, doc);
    doc.requests = [...doc.requests].sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
    return sendJson(res, 200, { ok: true, rev: cur.rev, data: doc });
  }

  if (method === "POST") {
    const body = await bodyOf(req);
    const action = body.action || "grid_add";
    const cur = await store.load(KEY);
    const doc = ensureDoc(cur.doc);

    if (action === "settle_2359") {
      const settled = settleAfter2359(doc);
      if (settled > 0) await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, settled, data: doc });
    }

    if (action === "set_balances") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "manage_balances");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      const nextBalances = body.balances || {};
      for (const [emp, val] of Object.entries(nextBalances)) {
        const phep = Number(val && val.phep);
        const bu = Number(val && val.bu);
        doc.balances[emp] = {
          phep: Number.isFinite(phep) ? Math.round(phep * 10) / 10 : 0,
          bu: Number.isFinite(bu) ? Math.round(bu * 10) / 10 : 0
        };
      }
      addLog(doc, auth.user, "Ngày phép & Bù", "Cập nhật số dư", "Lưu bảng ngày phép / ngày bù");
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    if (action === "toggle_comp_credit") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "manage_balances");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      const dateStr = String(body.date || "").trim();
      const emp = String(body.employee || "").trim();
      if (!dateStr || !emp) return sendJson(res, 400, { ok: false, message: "Thiếu ngày hoặc nhân viên" });
      if (!doc.compCredits[dateStr]) doc.compCredits[dateStr] = {};
      if (!doc.balances[emp]) doc.balances[emp] = { phep: 12, bu: 0 };
      if (doc.compCredits[dateStr][emp]) {
        delete doc.compCredits[dateStr][emp];
        doc.balances[emp].bu = Math.round((doc.balances[emp].bu - 1) * 10) / 10;
        addLog(doc, auth.user, "Ngày được bù", "Hoàn tác -1 bù", `${emp} (${dateStr})`);
      } else {
        doc.compCredits[dateStr][emp] = { by: auth.user, at: new Date().toISOString() };
        doc.balances[emp].bu = Math.round((doc.balances[emp].bu + 1) * 10) / 10;
        addLog(doc, auth.user, "Ngày được bù", "Cộng +1 bù", `${emp} (${dateStr})`);
      }
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    if (action === "save_holidays") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "manage_balances");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      doc.holidays = Array.isArray(body.holidays) ? body.holidays : doc.holidays;
      addLog(doc, auth.user, "Ngày được bù", "Cập nhật ngày lễ", `Tổng ${doc.holidays.length} ngày lễ`);
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    if (action === "save_accounts") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "manage_accounts");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      if (body.accounts && typeof body.accounts === "object" && body.accounts.admin) {
        doc.accounts = body.accounts;
        addLog(doc, auth.user, "Tài khoản", "Cập nhật tài khoản/phân quyền", Object.keys(doc.accounts).join(", "));
        const rev = await store.save(KEY, cur.rev, doc);
        return sendJson(res, 200, { ok: true, rev, data: doc });
      }
      return sendJson(res, 400, { ok: false, message: "Không được xóa tài khoản admin!" });
    }

    if (action === "clear_audit") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "manage_accounts");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      doc.auditLogs = [];
      addLog(doc, auth.user, "Lịch sử", "Xóa nhật ký", "Admin đã xóa nhật ký trước đó");
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    if (action === "grid_add") {
      const weekKey = String(body.weekKey || "").trim();
      const cellKey = String(body.cellKey || "").trim();
      const employee = String(body.employee || "").trim();
      const leaveType = String(body.leaveType || "").trim();
      const leaveDate = String(body.leaveDate || "").trim();
      if (!weekKey || !cellKey || !employee) {
        return sendJson(res, 400, { ok: false, message: "Thiếu thông tin tuần, ngày hoặc nhân viên" });
      }
      if (!doc.grid[weekKey]) doc.grid[weekKey] = {};
      if (!Array.isArray(doc.grid[weekKey][cellKey])) doc.grid[weekKey][cellKey] = [];
      if (!doc.grid[weekKey][cellKey].includes(employee)) {
        doc.grid[weekKey][cellKey].push(employee);
      }
      if (!doc.balances[employee]) doc.balances[employee] = { phep: 12, bu: 0 };
      doc.requests.push({
        id: "LN-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        weekKey,
        cellKey,
        leaveDate,
        employee,
        leaveType: leaveType || "Nghỉ phép sáng chiều",
        status: "pending",
        approvedBy: "",
        rejectReason: "",
        deducted: null,
        createdAt: new Date().toISOString()
      });
      addLog(doc, employee, "Xin nghỉ", "Gửi đơn nghỉ", `${employee} — ${leaveDate || weekKey} (${leaveType})`);
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    if (action === "grid_delete") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "delete_leave");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      const weekKey = String(body.weekKey || "").trim();
      const cellKey = String(body.cellKey || "").trim();
      const employee = String(body.employee || "").trim();
      if (doc.grid[weekKey] && Array.isArray(doc.grid[weekKey][cellKey])) {
        doc.grid[weekKey][cellKey] = doc.grid[weekKey][cellKey].filter(n => n !== employee);
      }
      addLog(doc, auth.user, "Xin nghỉ", "Xóa khỏi lưới", `${employee} (${weekKey})`);
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    if (action === "decide") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "approve_leave");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      const id = String(body.id || "");
      const status = body.status === "approved" ? "approved" : (body.status === "rejected" ? "rejected" : "pending");
      const rejectReason = String(body.rejectReason || "").trim();
      if (status === "rejected" && !rejectReason) {
        return sendJson(res, 400, { ok: false, message: "Không duyệt bắt buộc phải nhập lý do!" });
      }
      const idx = doc.requests.findIndex(r => r.id === id);
      if (idx < 0) return sendJson(res, 404, { ok: false, message: "Không tìm thấy đơn" });
      const item = doc.requests[idx];
      const emp = item.employee;
      if (!doc.balances[emp]) doc.balances[emp] = { phep: 12, bu: 0 };

      // Refund only if previously deducted and now changed away from approved
      if (status !== "approved" && item.deducted) {
        doc.balances[emp].phep = Math.round((doc.balances[emp].phep + (item.deducted.phep || 0)) * 10) / 10;
        doc.balances[emp].bu = Math.round((doc.balances[emp].bu + (item.deducted.bu || 0)) * 10) / 10;
        item.deducted = null;
      }

      item.status = status;
      item.approvedBy = auth.user;
      item.rejectReason = status === "rejected" ? rejectReason : "";
      item.decidedAt = new Date().toISOString();

      // Only deduct immediately if leave date has already passed 23:59
      settleAfter2359(doc);

      addLog(doc, auth.user, "Xin nghỉ", status === "approved" ? "Duyệt đơn" : "Không duyệt", `${emp} — ${item.leaveDate || item.weekKey} (${item.leaveType})${rejectReason ? " | Lý do: " + rejectReason : ""}`);
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    if (action === "delete") {
      const auth = isAuthorized(doc, body.user, String(body.password || ""), "delete_leave");
      if (!auth.ok) return sendJson(res, 403, { ok: false, message: auth.message });
      const id = String(body.id || "");
      const target = doc.requests.find(r => r.id === id);
      if (target) {
        if (target.weekKey && target.cellKey && doc.grid[target.weekKey] && Array.isArray(doc.grid[target.weekKey][target.cellKey])) {
          doc.grid[target.weekKey][target.cellKey] = doc.grid[target.weekKey][target.cellKey].filter(n => n !== target.employee);
        }
        if (target.deducted && doc.balances[target.employee]) {
          doc.balances[target.employee].phep = Math.round((doc.balances[target.employee].phep + (target.deducted.phep || 0)) * 10) / 10;
          doc.balances[target.employee].bu = Math.round((doc.balances[target.employee].bu + (target.deducted.bu || 0)) * 10) / 10;
        }
        addLog(doc, auth.user, "Xin nghỉ", "Xóa đơn", `${target.employee} (${target.leaveDate || target.weekKey})`);
      }
      doc.requests = doc.requests.filter(r => r.id !== id);
      const rev = await store.save(KEY, cur.rev, doc);
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    return sendJson(res, 400, { ok: false, message: "Hành động không hợp lệ" });
  }

  return sendJson(res, 405, { ok: false, message: "Method not allowed" });
};
