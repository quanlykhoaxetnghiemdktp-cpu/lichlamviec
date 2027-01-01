"use strict";
const { send } = require("../lib/http");
const store = require("../lib/store");
module.exports = async (req, res) => {
  send(res, 200, "ok (" + (store.useMem ? "memory" : "redis") + ")", { "Content-Type": "text/plain; charset=utf-8" });
};
