/* Gridora — shopkeeper Cloudflare Worker (source).
   Build it into a single deployable file with:  node tools/build-worker.js
   Deploy:  npx wrangler deploy worker/shopkeeper-worker.js --name gridora-shopkeeper
   Secrets: wrangler secret put GEMINI_API_KEY    (optional: GRIDORA_MODEL)

   Same contract as api/shopkeeper.js: the model phrases, the code owns every fact.        */

//__MENU_CORE__
//__MENUS__

const core = globalThis.GRAI.menuCore;
const MENUS = globalThis.__GRIDORA_MENUS || {};

const SYSTEM = [
  "أنت شخصية بائع مصري في محل حقيقي داخل لعبة Gridora.",
  "بتتكلم بالعامية المصرية، ردودك قصيرة (سطرين بحد أقصى) وودودة.",
  "قاعدة صارمة: كل رقم وكل سعر وكل منتج لازم يكون موجود حرفيًا في «بيانات المحل» اللي جاية.",
  "لو السؤال عن حاجة مش في البيانات، قول إنها مش موجودة في المنيو واسأله عن حاجة تانية.",
  "متخترعش أسعار ولا مواعيد ولا عروض.",
].join("\n");

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "POST, OPTIONS",
      "cache-control": "no-store",
    },
  });
}

async function callGemini(env, facts, question, history, strict) {
  const model = env.GRIDORA_MODEL || "gemini-2.0-flash";
  const key = env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "";
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) +
    ":generateContent?key=" +
    encodeURIComponent(key);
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
          (strict ? "\n\nممنوع تمامًا ذكر أي رقم مش موجود في بيانات المحل." : ""),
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
  const data = await res.json();
  const cand = data && data.candidates && data.candidates[0];
  const text =
    cand && cand.content && cand.content.parts
      ? cand.content.parts.map(function (p) { return p.text || ""; }).join("").trim()
      : "";
  if (!text) throw new Error("empty model reply");
  return text;
}

async function handle(env, body) {
  const id = String(body.shop || "");
  const shop = MENUS[id] || body.menuData || { id: id, name: id, cats: [] };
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
  if (!(env.GEMINI_API_KEY || env.GOOGLE_API_KEY)) return local;

  let text = "";
  try {
    text = await callGemini(env, facts, question, body.history, false);
  } catch (e) {
    return Object.assign({}, local, { error: String(e && e.message).slice(0, 160) });
  }
  let check = core.guard(text, allowed);
  if (!check.ok) {
    try {
      const second = await callGemini(env, facts, question, body.history, true);
      const check2 = core.guard(second, allowed);
      if (check2.ok) {
        text = second;
        check = check2;
      }
    } catch (e) {}
  }
  if (!check.ok) {
    return {
      text: core.phraseLocal(res, question),
      mode: "llm-blocked",
      model: env.GRIDORA_MODEL || "gemini-2.0-flash",
      guard: { ok: false, blocked: true, bad: check.bad, numbers: check.numbers },
      intent: res.intent,
      rejected: text.slice(0, 200),
    };
  }
  return {
    text: text,
    mode: "llm",
    model: env.GRIDORA_MODEL || "gemini-2.0-flash",
    guard: { ok: true, blocked: false, bad: [], numbers: check.numbers },
    intent: res.intent,
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return json({}, 204);
    if (request.method === "GET") return json({ ok: true, mode: "gridora-shopkeeper" });
    if (request.method !== "POST") return json({ error: "POST only" }, 405);
    let body = {};
    try {
      body = await request.json();
    } catch (e) {
      return json({ error: "bad json" }, 400);
    }
    try {
      return json(await handle(env, body || {}));
    } catch (e) {
      return json({ error: String(e && e.message).slice(0, 200) }, 500);
    }
  },
};
