#!/usr/bin/env node
/* Apply the Gridora AI hooks to the bundled game script js/street.js.

   The game ships as one bundle, so the AI layer attaches to it at a few small, explicit
   points and nothing else is touched. Every hook is additive and marked with a comment.

   groups (default: npc,shop)
     npc    the pedestrian loop hands control to GRAI.street.stepPeds (A* agents),
            and the shop data (menus included) is exposed as window.__GR_SHOPDATA
     shop   the shop chat points at the configured endpoint (or the local engine when no
            endpoint is set), always creates the chat panel, sends the structured menu,
            shows the AI mode / price-guard badge and answers from the local engine when
            the model is unavailable
     arcade optional (--arcade-xo, off by default): the in-game XO card opens the new
            alpha-beta page instead of the old scripted board

   Usage:
     node tools/patch-street.js                    # npc + shop hooks
     node tools/patch-street.js --groups npc       # only the NPC hook
     node tools/patch-street.js --arcade-xo        # also swap the in-game XO entry
   Idempotent: safe to run more than once.                                              */
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const file = path.join(__dirname, "..", "js", "street.js");
let src = fs.readFileSync(file, "utf8");
const before = src.length;

function flag(name) {
  return args.indexOf(name) >= 0;
}
function groupArg() {
  const i = args.indexOf("--groups");
  if (i >= 0 && args[i + 1]) return args[i + 1].split(",").map((s) => s.trim());
  return ["npc", "shop"];
}

const PATCHES = {
  /* ---- npc group ---- */
  peds: {
    group: "npc",
    marker: "GRAI.street.stepPeds(l, C)",
    apply(s) {
      const start = s.indexOf("for (let te of l.peds)");
      if (start < 0) throw new Error("ped loop not found");
      const endMark = "(te.walk = 1));";
      const end = s.indexOf(endMark, start);
      if (end < 0) throw new Error("ped loop end not found");
      const block = s.slice(start, end + endMark.length);
      return (
        s.slice(0, start) +
        "if (!(window.GRAI && window.GRAI.street && window.GRAI.street.stepPeds(l, C))) {" +
        block +
        "}" +
        s.slice(end + endMark.length)
      );
    },
  },
  shops: {
    group: "npc",
    marker: "window.__GR_SHOPDATA = Ei",
    apply: (s) =>
      s.replace(
        'typeof window < "u" && (window.__city = Pt),',
        'typeof window < "u" && ((window.__city = Pt), (window.__GR_SHOPDATA = Ei)),'
      ),
  },

  /* ---- shop group ---- */
  endpoint: {
    group: "shop",
    marker: "Gridora AI: empty endpoint means local mode",
    apply: (s) =>
      s.replace(
        'var sd = "https://sharena-v3.sharena-afnan.workers.dev/api";',
        'var sd = (window.GRIDORA_AI && window.GRIDORA_AI.endpoint) || (function () { try { return new URLSearchParams(location.search).get("ai") || ""; } catch (e) { return ""; } })(); /* Gridora AI: empty endpoint means local mode */'
      ),
  },
  panel: {
    group: "shop",
    marker: "Gridora AI: chat panel always available",
    apply: (s) =>
      s.replace(
        'let v = { el: null, input: null, out: null, btn: null, hist: [], busy: !1 };\n  if (sd) {',
        'let v = { el: null, input: null, out: null, btn: null, hist: [], busy: !1 };\n  if (1) { /* Gridora AI: chat panel always available */'
      ),
  },
  "se-guard": {
    group: "shop",
    marker: 'throw new Error("gridora-local-mode")',
    apply: (s) =>
      s.replace(
        "  async function se(C, z, D) {\n    let re = D",
        '  async function se(C, z, D) {\n    if (!sd) throw new Error("gridora-local-mode");\n    let re = D'
      ),
  },
  "menu-data": {
    group: "shop",
    marker: "menuData: window.GRAI",
    apply: (s) =>
      s.replace(
        "menu: ce(l.shop) }, Ve.ms)",
        "menu: ce(l.shop), menuData: window.GRAI && window.GRAI.shop ? window.GRAI.shop.menuData(l.shop) : null }, Ve.ms)"
      ),
  },
  "badge-llm": {
    group: "shop",
    marker: "GRAI.shop.badge(D.mode",
    apply: (s) =>
      s.replace(
        "(v.hist.push({ role: \"user\", text: C }, { role: \"model\", text: D.text }),\n        (v.out.textContent = D.text),",
        "(v.hist.push({ role: \"user\", text: C }, { role: \"model\", text: D.text }),\n        (v.out.textContent = D.text),\n        window.GRAI && window.GRAI.shop && window.GRAI.shop.badge(D.mode, D.guard),"
      ),
  },
  "local-fallback": {
    group: "shop",
    marker: "GRAI.shop.localAnswer",
    apply(s) {
      const fn = s.indexOf("async function Te() {");
      if (fn < 0) throw new Error("Te() not found");
      const c = s.indexOf("} catch {", fn);
      const f = s.indexOf("} finally {", c);
      if (c < 0 || f < 0) throw new Error("catch/finally not found");
      const replacement =
        '} catch {\n      var __grLocal = window.GRAI && window.GRAI.shop ? window.GRAI.shop.localAnswer(l.shop, C) : null;\n      if (__grLocal) {\n        (v.hist.push({ role: "user", text: C }, { role: "model", text: __grLocal.text }),\n          (v.out.textContent = __grLocal.text),\n          (v.input.value = ""),\n          (v.lastQ = null),\n          window.GRAI.shop.badge("local", __grLocal.guard));\n      } else {\n        ((v.out.textContent =\n          "\\u0627\\u0644\\u0634\\u062E\\u0635\\u064A\\u0629 \\u0645\\u0634 \\u0628\\u062A\\u0631\\u062F \\u062F\\u0644\\u0648\\u0642\\u062A\\u064A. \\u062C\\u0631\\u0651\\u0628 \\u062A\\u0627\\u0646\\u064A \\u0643\\u0645\\u0627\\u0646 \\u0634\\u0648\\u064A\\u0629."),\n          (v.lastQ = C),\n          v.retryBtn && (v.retryBtn.style.display = "inline-block"));\n      }\n    ';
      return s.slice(0, c) + replacement + s.slice(f);
    },
  },

  /* ---- optional arcade group ---- */
  xo: {
    group: "arcade",
    marker: "games/xo.html",
    apply(s) {
      const start = s.indexOf("xo: `<!DOCTYPE");
      if (start < 0) throw new Error("xo template not found");
      const tail = "`,\n  snake: `<!DOCTYPE";
      const end = s.indexOf(tail, start);
      if (end < 0) throw new Error("xo template end not found");
      const stub =
        'xo: `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>\\u0625\\u0643\\u0633 \\u0623\\u0648</title>' +
        "<style>html,body{margin:0;height:100%;background:#0c1119;color:#efe9dc;font-family:Tahoma,sans-serif;" +
        "display:flex;align-items:center;justify-content:center;font-size:14px}</style></head><body>" +
        '<div>\\u0628\\u064A\\u0641\\u062A\\u062D \\u0625\\u0643\\u0633 \\u0623\\u0648 \\u2014 \\u0630\\u0643\\u0627\\u0621 \\u0645\\u062D\\u0644\\u064A\\u2026</div>' +
        '<script>location.replace("games/xo.html")<\\/script></body></html>';
      return s.slice(0, start) + stub + s.slice(end);
    },
  },
};

const wanted = groupArg();
if (flag("--arcade-xo") && wanted.indexOf("arcade") < 0) wanted.push("arcade");

const applied = [];
const skipped = [];
Object.keys(PATCHES).forEach((name) => {
  const p = PATCHES[name];
  if (wanted.indexOf(p.group) < 0) return;
  if (src.indexOf(p.marker) >= 0) {
    skipped.push(name);
    return;
  }
  const next = p.apply(src);
  if (next === src) throw new Error("patch did not apply: " + name);
  src = next;
  applied.push(name);
});

fs.writeFileSync(file, src);
console.log("patched js/street.js (groups: " + wanted.join(",") + ")");
console.log("  applied:", applied.join(", ") || "(none)");
if (skipped.length) console.log("  already:", skipped.join(", "));
console.log("  size:", before, "->", src.length);
