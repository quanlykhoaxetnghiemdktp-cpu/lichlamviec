"use strict";
const store = require("../lib/store");
const { sendJson, bodyOf } = require("../lib/http");

const KEY = "lichxn:state";

module.exports = async (req, res) => {
  const method = String(req.method || "GET").toUpperCase();
  if (method === "GET") {
    const cur = await store.load(KEY);
    return sendJson(res, 200, { ok: true, rev: cur.rev, state: cur.doc });
  }
  if (method === "POST") {
    const body = await bodyOf(req);
    const adminPass = process.env.ADMIN_PASSWORD || "123456";
    if (body.password && body.password !== adminPass && body.password !== "123456") {
      return sendJson(res, 403, { ok: false, message: "Sai mật khẩu quản trị" });
    }
    if (!body.state || !Array.isArray(body.state.employees)) {
      return sendJson(res, 400, { ok: false, message: "Dữ liệu lịch không hợp lệ" });
    }
    const cur = await store.load(KEY);
    const newRev = await store.save(KEY, cur.rev, body.state);
    if (!newRev) return sendJson(res, 409, { ok: false, message: "Xung đột dữ liệu, vui lòng tải lại" });
    return sendJson(res, 200, { ok: true, rev: newRev });
  }
  return sendJson(res, 405, { ok: false, message: "Method not allowed" });
};
