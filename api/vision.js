/* Gridora - vision booth serverless function (Vercel style, Node 18+).
   Same request and response contract the booth already speaks:
     POST { mode: "cat" | "plant", image: <base64, no data: prefix>, mime }
     ->   { ok: true, ...fields }  |  { ok: false, reason: "..." }
   The Gemini key stays on the server. Both live origins may call it.

   Abuse protection, because this takes a picture straight from a browser:
   - a hard size cap on the base64 payload,
   - a per-IP sliding window,
   - a daily ceiling for the whole instance, so one person cannot burn the quota. */

const KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
const MODEL = process.env.GRIDORA_VISION_MODEL || "gemini-3.5-flash-lite";

const MAX_B64 = 1_400_000;      // ~1 MB of JPEG
const PER_IP = 20;              // requests
const WINDOW_MS = 10 * 60 * 1000;
const DAILY_MAX = 400;

const HITS = new Map();         // ip -> [timestamps]
let day = { key: "", count: 0 };

const FIELDS = {
  cat: ["breed", "breedEn", "ageEstimate", "ageStage", "coat", "traits", "food", "grooming", "health"],
  plant: ["name", "scientific", "family", "light", "water", "soil", "temperature", "petSafe", "visibleIssues"],
};

function cors(res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  res.setHeader("cache-control", "no-store");
}

function ipOf(req) {
  const f = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return f || String(req.headers["x-real-ip"] || "") || "unknown";
}

function overLimit(ip) {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (day.key !== today) day = { key: today, count: 0 };
  if (day.count >= DAILY_MAX) return "day";
  const arr = (HITS.get(ip) || []).filter(function (t) { return now - t < WINDOW_MS; });
  if (arr.length >= PER_IP) { HITS.set(ip, arr); return "ip"; }
  arr.push(now);
  HITS.set(ip, arr);
  day.count++;
  if (HITS.size > 500) HITS.clear();
  return "";
}

function prompt(mode) {
  const keys = FIELDS[mode];
  if (mode === "cat") {
    return (
      "حلل صورة القطة دي. رد بـ JSON فقط بالمفاتيح: " +
      keys.join(", ") +
      ", confidence (رقم من 0 إلى 1), alternatives (مصفوفة أسماء سلالات محتملة), tips (مصفوفة 2-3 نصايح قصيرة)." +
      " كل القيم نص عربي بسيط ما عدا breedEn بالإنجليزي و confidence رقم. لو الصورة مش قطة، خلي breed يساوي \"\" و confidence 0."
    );
  }
  return (
    "حلل صورة النبات دي. رد بـ JSON فقط بالمفاتيح: " +
    keys.join(", ") +
    ", confidence (رقم من 0 إلى 1), alternatives (مصفوفة أسماء محتملة), tips (مصفوفة 2-3 نصايح قصيرة)." +
    " كل القيم نص عربي بسيط ما عدا scientific و family بالإنجليزي و confidence رقم. لو الصورة مش نبات، خلي name يساوي \"\" و confidence 0."
  );
}

function clean(mode, obj) {
  const out = { ok: true };
  const keys = FIELDS[mode];
  keys.forEach(function (k) {
    const v = obj[k];
    if (typeof v === "string") out[k] = v.slice(0, 400);
  });
  if (typeof obj.confidence === "number") out.confidence = Math.max(0, Math.min(1, obj.confidence));
  if (Array.isArray(obj.alternatives)) out.alternatives = obj.alternatives.slice(0, 4).map(function (x) { return String(x).slice(0, 80); });
  if (Array.isArray(obj.tips)) out.tips = obj.tips.slice(0, 4).map(function (x) { return String(x).slice(0, 200); });
  const main = mode === "cat" ? out.breed : out.name;
  if (!main) return { ok: false, reason: "مش شايف " + (mode === "cat" ? "قطة" : "نبات") + " واضح في الصورة. جرّبي صورة أقرب وأوضح." };
  return out;
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false, reason: "POST only" });

  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body || "{}");
  } catch (e) {
    return res.status(400).json({ ok: false, reason: "bad json" });
  }
  const mode = body && body.mode === "plant" ? "plant" : "cat";
  const image = String((body && body.image) || "");
  const mime = String((body && body.mime) || "image/jpeg").slice(0, 40);

  if (!image) return res.status(200).json({ ok: false, reason: "مفيش صورة وصلت. جرّبي تصوري تاني." });
  if (image.length > MAX_B64) {
    return res.status(200).json({ ok: false, reason: "الصورة كبيرة أوي. جرّبي صورة أصغر." });
  }
  if (!KEY) {
    return res.status(200).json({ ok: false, reason: "خدمة التعرف على الصور مش متظبطة على السيرفر دلوقتي." });
  }

  const over = overLimit(ipOf(req));
  if (over) {
    return res.status(200).json({
      ok: false,
      reason:
        over === "day"
          ? "خدمة التعرف مشغولة جدًا النهاردة. جرّبي تاني بكرة."
          : "جرّبتي كتير في وقت قصير. استني شوية وجرّبي تاني.",
    });
  }

  let json = null;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(MODEL) + ":generateContent", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": KEY },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: prompt(mode) }, { inlineData: { mimeType: mime, data: image } }],
          },
        ],
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
      }),
    });
    json = await r.json();
  } catch (e) {
    return res.status(200).json({ ok: false, reason: "النت قطع وأنا ببص على الصورة. جرّبي تاني." });
  }

  if (json && json.error) {
    const code = json.error.code;
    const quota = code === 429 || /quota|RESOURCE_EXHAUSTED|rate/i.test(String(json.error.status || "") + " " + String(json.error.message || ""));
    return res.status(200).json({
      ok: false,
      reason: quota
        ? "الكوتة بتاعة التعرف على الصور خلصت مؤقتًا. جرّبي تاني بعد شوية."
        : "مش قادر أتعرف على الصورة دلوقتي. جرّبي تاني.",
    });
  }

  const parts = (json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
  const text = parts.map(function (p) { return p && p.text ? p.text : ""; }).join("").trim();
  let obj = null;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { obj = JSON.parse(m[0]); } catch (e2) { obj = null; } }
  }
  if (!obj) return res.status(200).json({ ok: false, reason: "مش قادر أتعرف على الصورة دلوقتي. جرّبي تاني." });
  return res.status(200).json(clean(mode, obj));
};
