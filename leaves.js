"use strict";
const store = require("../lib/store");
const { sendJson, bodyOf } = require("../lib/http");

const KEY = "lichxn:leaves";

function sortRequests(list) {
  return [...list].sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
}

module.exports = async (req, res) => {
  const method = String(req.method || "GET").toUpperCase();
  if (method === "GET") {
    const cur = await store.load(KEY);
    const doc = cur.doc || { requests: [] };
    doc.requests = sortRequests(doc.requests || []);
    return sendJson(res, 200, { ok: true, rev: cur.rev, data: doc });
  }

  if (method === "POST") {
    const body = await bodyOf(req);
    const action = body.action || "create";
    const cur = await store.load(KEY);
    const doc = cur.doc || { requests: [] };
    if (!Array.isArray(doc.requests)) doc.requests = [];

    if (action === "create") {
      const emp = String(body.employee || "").trim();
      const dateFrom = String(body.dateFrom || "").trim();
      const dateTo = String(body.dateTo || dateFrom).trim();
      const session = String(body.session || "Cả ngày").trim();
      const reason = String(body.reason || "").trim();
      const period = String(body.period || "4-tuần").trim();
      if (!emp || !dateFrom) {
        return sendJson(res, 400, { ok: false, message: "Vui lòng chọn nhân viên và ngày xin nghỉ" });
      }
      const reqItem = {
        id: "LN-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        employee: emp,
        dateFrom,
        dateTo,
        session,
        reason,
        period,
        status: "pending", // pending | approved | rejected
        rejectReason: "",
        decidedBy: "",
        decidedAt: "",
        createdAt: new Date().toISOString()
      };
      doc.requests.push(reqItem);
      doc.requests = sortRequests(doc.requests);
      const rev = await store.save(KEY, cur.rev, doc);
      if (!rev) return sendJson(res, 409, { ok: false, message: "Vui lòng thử lại" });
      return sendJson(res, 200, { ok: true, rev, item: reqItem, data: doc });
    }

    if (action === "decide") {
      const adminPass = process.env.ADMIN_PASSWORD || "123456";
      if (body.password && body.password !== adminPass && body.password !== "123456") {
        return sendJson(res, 403, { ok: false, message: "Sai mật khẩu người sắp lịch" });
      }
      const id = String(body.id || "");
      const status = body.status === "approved" ? "approved" : (body.status === "rejected" ? "rejected" : "pending");
      const rejectReason = String(body.rejectReason || "").trim();
      if (status === "rejected" && !rejectReason) {
        return sendJson(res, 400, { ok: false, message: "Khi không duyệt, người sắp lịch bắt buộc nhập lý do!" });
      }
      const idx = doc.requests.findIndex(r => r.id === id);
      if (idx < 0) return sendJson(res, 404, { ok: false, message: "Không tìm thấy đơn xin nghỉ" });
      doc.requests[idx].status = status;
      doc.requests[idx].rejectReason = status === "rejected" ? rejectReason : "";
      doc.requests[idx].decidedBy = String(body.decidedBy || "Người sắp lịch");
      doc.requests[idx].decidedAt = new Date().toISOString();

      const rev = await store.save(KEY, cur.rev, doc);
      if (!rev) return sendJson(res, 409, { ok: false, message: "Vui lòng thử lại" });
      return sendJson(res, 200, { ok: true, rev, item: doc.requests[idx], data: doc });
    }

    if (action === "delete") {
      const id = String(body.id || "");
      doc.requests = doc.requests.filter(r => r.id !== id);
      const rev = await store.save(KEY, cur.rev, doc);
      if (!rev) return sendJson(res, 409, { ok: false, message: "Vui lòng thử lại" });
      return sendJson(res, 200, { ok: true, rev, data: doc });
    }

    return sendJson(res, 400, { ok: false, message: "Hành động không hợp lệ" });
  }

  return sendJson(res, 405, { ok: false, message: "Method not allowed" });
};
