"use strict";
/* Kho dữ liệu dùng chung trên Vercel (Upstash Redis REST).
 * Không có biến môi trường -> dùng bộ nhớ tạm (chỉ để chạy thử trên máy). */
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const TTL_SEC = 365 * 24 * 3600; // Lưu 1 năm cho lịch và đơn xin nghỉ

const CAS = `
local v = redis.call('GET', KEYS[1])
local r = '0'
if v then r = string.sub(v, 1, string.find(v, '|') - 1) end
if r ~= ARGV[1] then return 0 end
local n = tostring(tonumber(r) + 1)
redis.call('SET', KEYS[1], n .. '|' .. ARGV[2], 'EX', ARGV[3])
return tonumber(n)
`;

async function cmd(args) {
  const r = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: "Bearer " + TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const j = await r.json();
  if (j.error) throw new Error("Upstash: " + j.error);
  return j.result;
}

function parse(v) {
  if (!v) return { rev: 0, doc: null };
  const i = v.indexOf("|");
  return { rev: parseInt(v.slice(0, i), 10) || 0, doc: JSON.parse(v.slice(i + 1)) };
}

const memMap = new Map();
const useMem = !URL_ || !TOKEN;

async function load(key) {
  if (useMem) {
    const v = memMap.get(key);
    return v ? parse(v) : { rev: 0, doc: null };
  }
  return parse(await cmd(["GET", key]));
}

async function save(key, expectedRev, doc) {
  const body = JSON.stringify(doc);
  if (useMem) {
    const cur = memMap.has(key) ? parse(memMap.get(key)).rev : 0;
    if (cur !== expectedRev) return 0;
    memMap.set(key, (cur + 1) + "|" + body);
    return cur + 1;
  }
  return Number(await cmd(["EVAL", CAS, "1", key, String(expectedRev), body, String(TTL_SEC)]));
}

module.exports = { load, save, useMem };
