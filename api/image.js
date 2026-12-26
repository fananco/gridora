/* Gridora - image studio serverless function (Vercel style, Node 18+).
   Generates one image from a text prompt with Gemini's cheapest image model.
   The key stays server side; the browser only ever sees the finished picture.
   Repeat prompts come from a short cache so a demo cannot burn quota. */

const { applyCors, createRateLimiter } = require("./_shared.js");

const KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
const MODEL = process.env.GRIDORA_IMAGE_MODEL || "gemini-3.1-flash-image";
const CACHE = new Map();
const TTL = 30 * 60 * 1000;
const overLimit = createRateLimiter({ perIp: 10, windowMs: 10 * 60 * 1000, dailyMax: 150 });

module.exports = async function handler(req, res) {
  applyCors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body || "{}");
  } catch (e) {
    return res.status(400).json({ error: "bad json" });
  }
  const prompt = String((body && body.prompt) || "").trim().slice(0, 600);
  if (!prompt) return res.status(400).json({ error: "empty", message: "\u0627\u0643\u062a\u0628\u064a \u0648\u0635\u0641 \u0627\u0644\u0635\u0648\u0631\u0629 \u0627\u0644\u0644\u064a \u0639\u0627\u064a\u0632\u0627\u0647\u0627." });
  if (!KEY) {
    return res.status(503).json({ error: "no-key", message: "\u062e\u062f\u0645\u0629 \u0627\u0644\u0635\u0648\u0631 \u0645\u0634 \u0645\u062a\u0638\u0628\u0637\u0629 \u0639\u0644\u0649 \u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u062f\u0644\u0648\u0642\u062a\u064a." });
  }

  const hit = CACHE.get(prompt);
  if (hit && Date.now() - hit.at < TTL) {
    return res.status(200).json({ image: hit.image, mime: hit.mime, cached: true });
  }

  const over = overLimit(req);
  if (over) {
    return res.status(429).json({
      error: "limit",
      message:
        over === "day"
          ? "خدمة توليد الصور مشغولة جدًا النهاردة. جرّبي تاني بكرة."
          : "جرّبتي كتير في وقت قصير. استني شوية وجرّبي تاني.",
    });
  }

  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(MODEL) +
    ":generateContent";
  let json = null;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": KEY },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] }),
    });
    json = await r.json();
  } catch (e) {
    return res.status(502).json({ error: "network", message: "\u0645\u0634 \u0642\u062f\u0631\u062a \u0623\u0648\u0635\u0644 \u0644\u062e\u062f\u0645\u0629 \u0627\u0644\u0635\u0648\u0631. \u062c\u0631\u0628\u064a \u062a\u0627\u0646\u064a." });
  }

  if (json && json.error) {
    const code = json.error.code;
    if (code === 429 || /quota|RESOURCE_EXHAUSTED|rate/i.test(String(json.error.status || "") + " " + String(json.error.message || ""))) {
      return res.status(429).json({
        error: "quota",
        message: "\u0627\u0644\u0643\u0648\u062a\u0629 \u0628\u062a\u0627\u0639\u0629 \u062a\u0648\u0644\u064a\u062f \u0627\u0644\u0635\u0648\u0631 \u062e\u0644\u0635\u062a \u0645\u0624\u0642\u062a\u064b\u0627. \u062c\u0631\u0651\u0628\u064a \u062a\u0627\u0646\u064a \u0628\u0639\u062f \u0634\u0648\u064a\u0629.",
      });
    }
    return res.status(502).json({ error: "model", message: String(json.error.message || "").slice(0, 200) });
  }

  const parts = (json && json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
  const img = parts.filter(function (p) { return p && p.inlineData && p.inlineData.data; })[0];
  if (!img) {
    return res.status(502).json({ error: "empty", message: "\u0627\u0644\u0645\u0648\u062f\u064a\u0644 \u0645\u0627\u0631\u062c\u0639\u0634 \u0635\u0648\u0631\u0629. \u062c\u0631\u0628\u064a \u0648\u0635\u0641 \u062a\u0627\u0646\u064a." });
  }
  const out = { image: img.inlineData.data, mime: img.inlineData.mimeType || "image/png" };
  if (CACHE.size > 24) CACHE.clear();
  CACHE.set(prompt, { at: Date.now(), image: out.image, mime: out.mime });
  return res.status(200).json(out);
};
