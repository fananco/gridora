#!/usr/bin/env node
/* Build worker/shopkeeper-worker.js from worker/shopkeeper-worker.src.js by inlining
   the shared menu core and the extracted shop menus, so the worker deploys as one file.

   node tools/build-worker.js                                                          */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "worker", "shopkeeper-worker.src.js"), "utf8");
const coreSrc = fs.readFileSync(path.join(root, "js", "ai", "menu-core.js"), "utf8");
const menusPath = path.join(root, "data", "shop-menus.json");
const menus = fs.existsSync(menusPath) ? JSON.parse(fs.readFileSync(menusPath, "utf8")) : [];
const byId = {};
(Array.isArray(menus) ? menus : Object.values(menus)).forEach((s) => {
  if (s && s.id) byId[s.id] = s;
});

const out = src
  .replace("//__MENU_CORE__", "/* ---- js/ai/menu-core.js (inlined) ---- */\n" + coreSrc)
  .replace("//__MENUS__", "/* ---- data/shop-menus.json (inlined) ---- */\nglobalThis.__GRIDORA_MENUS = " + JSON.stringify(byId) + ";");

fs.writeFileSync(path.join(root, "worker", "shopkeeper-worker.js"), out);
console.log("worker/shopkeeper-worker.js written:", out.length, "bytes,", Object.keys(byId).length, "shops");
