#!/usr/bin/env node
/* Extract the shops (with their real menus) out of the game bundle into
   data/shop-menus.json, so the shopkeeper server function validates against exactly the
   same data the game renders. Run it after the game's menu data changes.

   node tools/extract-menus.js                                                            */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "js", "street.js"), "utf8");

const start = src.indexOf("Ei = [");
if (start < 0) throw new Error("shop array not found in js/street.js");
let i = src.indexOf("[", start);
let depth = 0;
let inStr = null;
let out = "";
for (; i < src.length; i++) {
  const ch = src[i];
  const prev = src[i - 1];
  if (inStr) {
    out += ch;
    if (ch === inStr && prev !== "\\") inStr = null;
    continue;
  }
  if (ch === '"' || ch === "'" || ch === "`") {
    inStr = ch;
    out += ch;
    continue;
  }
  if (ch === "[") depth++;
  out += ch;
  if (ch === "]") {
    depth--;
    if (depth === 0) break;
  }
}

const shops = new Function("return " + out)();
if (!Array.isArray(shops) || !shops.length) throw new Error("could not parse shops");

const slim = shops.map((s) => ({
  id: s.id,
  name: s.name,
  tag: s.tag,
  addr: s.addr,
  offer: s.offer,
  npc: s.npc,
  menuCats: s.menuCats || null,
  products: s.products || null,
}));

fs.writeFileSync(path.join(root, "data", "shop-menus.json"), JSON.stringify(slim, null, 1));
const items = slim.reduce((n, s) => {
  const cats = s.menuCats || [];
  return n + cats.reduce((m, c) => m + (c.items ? c.items.length : 0), 0) + (s.products ? s.products.length : 0);
}, 0);
console.log("data/shop-menus.json:", slim.length, "shops,", items, "items");
console.log(slim.map((s) => s.id + "(" + (s.menuCats || []).length + " cats)").join(", "));
