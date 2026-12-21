/* Gridora — shopkeeper serverless function (Vercel style, Node 18+).
   The model only understands and phrases. Every price, product and availability fact comes
   from the shop's menu JSON through js/ai/menu-core.js, and any number the model writes that
   is not in the data is rejected before it reaches the browser.

   Deploy:
     vercel --prod                (or any Node host that can run this handler)
   Env vars:
     GEMINI_API_KEY   required for LLM mode (free key from aistudio.google.com)
     GRIDORA_MODEL    optional, default gemini-2.0-flash
   Without a key the function answers from the local engine, so the demo still talks.     */

const path = require("path");
const fs = require("fs");
const core = require("../js/ai/menu-core.js");

let MENUS = {};
try {
  const raw = fs.readFileSync(path.join(__dirname, "..", "data", "shop-menus.json"), "utf8");
  const list = JSON.parse(raw);
  (Array.isArray(list) ? list : Object.values(list)).forEach(function (s) {
    if (s && s.id) MENUS[s.id] = s;
  });
} catch (e) {
  MENUS = {};
}

const MODEL = process.env.GRIDORA_MODEL || process.env.GEMINI_MODEL || "gemini-2.0-flash";
const KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GRIDORA_LLM_KEY || "";
const MOCK = process.env.GRIDORA_LLM_MOCK || ""; // "invent" | "good" — test hooks only

function cors(res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  res.setHeader("cache-control", "no-store");
}

function pickShop(body) {
  const id = String(body.shop || "");
  if (MENUS[id]) return MENUS[id];
  if (body.menuData && body.menuData.cats) return body.menuData;
  return { id: id, name: id, cats: [] };
}

const SYSTEM = [
  "أنت شخصية بائع مصري في محل حقيقي داخل لعبة Gridora.",
  "بتتكلم بالعامية المصرية، ردودك قصيرة (سطرين بحد أقصى) وودودة.",
  "قاعدة صارمة: كل رقم وكل سعر وكل منتج لازم يكون موجود حرفيًا في «بيانات المحل» اللي جاية.",
  "لو السؤال عن حاجة مش في البيانات، قول إنها مش موجودة في المنيو واسأله عن حاجة تانية.",
  "متخترعش أسعار ولا مواعيد ولا عروض. لو مش موجودة في البيانات قول إنك مش متأكد.",
].join("\n");

async function callGemini(facts, question, history, strict) {
  if (MOCK) {
    // test hook: "invent" returns a reply with a price that is NOT in the menu
    if (MOCK === "invent") return "تمام يا فندم، الطلب ده بـ 999 جنيه وواصل بكرة الصبح.";
    const m = facts.match(/=\s*(\d+(?:\.\d+)?)\s*ج/);
    return "أيوه عندنا، سعره " + (m ? m[1] : "") + " جنيه. تحب أجهزهولك؟";
  }
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(MODEL) +
    ":generateContent?key=" +
    encodeURIComponent(KEY);

  const turns = [];
  (history || []).slice(-6).forEach(function (h) {
    if (!h || !h.text) return;
    turns.push({ role: h.role === "model" ? "model" : "user", parts: [{ text: String(h.text).slice(0, 400) }] });
  });
  turns.push({
    role: "user",
    parts: [
      {
        text:
          "بيانات المحل:\n" +
          facts +
          "\n\nسؤال الزبون: " +
          question +
          (strict ? "\n\nممنوع تمامًا ذكر أي رقم مش موجود في بيانات المحل. لو محتاج رقم مش موجود، اعتذر." : ""),
      },
    ],
  });

  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: turns,
      generationConfig: { temperature: strict ? 0.2 : 0.5, maxOutputTokens: 220 },
    }),
  });
  const json = await res.json();
  const cand = json && json.candidates && json.candidates[0];
  const text =
    cand && cand.content && cand.content.parts
      ? cand.content.parts.map(function (p) { return p.text || ""; }).join("").trim()
      : "";
  if (!text) throw new Error("empty model reply: " + JSON.stringify(json).slice(0, 200));
  return text;
}

async function handle(body) {
  const shop = pickShop(body);
  const question = String(body.question || "").slice(0, 400);
  const idx = core.indexShop(shop);
  const res = core.resolve(idx, question);
  const facts = core.factCard(res, idx);
  const allowed = res.allowedNumbers;

  const local = {
    text: core.phraseLocal(res, question),
    mode: "local-server",
    model: null,
    guard: { ok: true, blocked: false, bad: [], numbers: [] },
    intent: res.intent,
  };

  if (!KEY && !MOCK) return local;

  let text = "";
  try {
    text = await callGemini(facts, question, body.history, false);
  } catch (e) {
    return Object.assign({}, local, { error: String(e && e.message).slice(0, 160) });
  }

  let check = core.guard(text, allowed);
  let retried = false;
  if (!check.ok) {
    retried = true;
    try {
      const second = await callGemini(facts, question, body.history, true);
      const check2 = core.guard(second, allowed);
      if (check2.ok) {
        text = second;
        check = check2;
      }
    } catch (e) {}
  }

  if (!check.ok) {
    // the model invented a price: drop it and answer from the data instead
    return {
      text: core.phraseLocal(res, question),
      mode: "llm-blocked",
      model: MODEL,
      guard: { ok: false, blocked: true, bad: check.bad, numbers: check.numbers, retried: retried },
      intent: res.intent,
      rejected: text.slice(0, 200),
    };
  }

  return {
    text: text,
    mode: "llm",
    model: MODEL,
    guard: { ok: true, blocked: false, bad: [], numbers: check.numbers, retried: retried },
    intent: res.intent,
  };
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body || "{}");
  } catch (e) {
    return res.status(400).json({ error: "bad json" });
  }
  try {
    const out = await handle(body || {});
    return res.status(200).json(out);
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message).slice(0, 200) });
  }
};

module.exports.handle = handle;
