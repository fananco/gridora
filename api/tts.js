/* Gridora - speech serverless function (Vercel style, Node 18+).
   Primary voice: Google Cloud Text-to-Speech (ar-XA-Chirp3-HD-Charon, MP3, rate 1.05).
   Backup plan:   Returns { audio: null, fallback: "device", error } so the browser
                  immediately uses the device's local Arabic TTS (speechSynthesis).

   Env vars:
     GOOGLE_TTS_API_KEY   Google Cloud TTS API key (fallback: GOOGLE_API_KEY / GEMINI_API_KEY)
     GRIDORA_TTS_VOICE    optional, default ar-XA-Chirp3-HD-Charon
     GRIDORA_TTS_RATE     optional, default 1.05 (0.25 .. 4.0)
     GRIDORA_TTS_LANG     optional, default ar-XA                                          */

const { applyCors, createRateLimiter } = require("./_shared.js");

const KEY = process.env.GOOGLE_TTS_API_KEY || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "";
const DEFAULT_VOICE = process.env.GRIDORA_TTS_VOICE || "ar-XA-Chirp3-HD-Charon";
const DEFAULT_LANG = process.env.GRIDORA_TTS_LANG || "ar-XA";
const DEFAULT_RATE = (function () {
  const n = Number(process.env.GRIDORA_TTS_RATE);
  return isFinite(n) && n >= 0.25 && n <= 4.0 ? n : 1.05;
})();

const MAX_TEXT = 320;
const overLimit = createRateLimiter({ perIp: 40, windowMs: 10 * 60 * 1000, dailyMax: 600 });
const CACHE = new Map();
const TTL = 30 * 60 * 1000;

function pickVoice(requested) {
  const v = String(requested || "").trim();
  if (/^ar-[A-Za-z0-9-]+$/.test(v)) return v;
  return DEFAULT_VOICE;
}

module.exports = async function handler(req, res) {
  applyCors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ audio: null, fallback: "device", error: "POST only" });

  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body || "{}");
  } catch (e) {
    return res.status(200).json({ audio: null, fallback: "device", error: "bad json" });
  }
  const text = String((body && body.text) || "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  if (!text) return res.status(200).json({ audio: null, fallback: "device", error: "empty" });
  if (!KEY) return res.status(200).json({ audio: null, fallback: "device", error: "no-key" });

  const voice = pickVoice(body && body.voice);
  const ck = voice + "|" + DEFAULT_RATE + "|" + text;
  const hit = CACHE.get(ck);
  if (hit && Date.now() - hit.at < TTL) {
    return res.status(200).json({ audio: hit.audio, mime: "audio/mpeg", voice: voice, cached: true });
  }

  if (overLimit(req)) return res.status(200).json({ audio: null, fallback: "device", error: "limit" });

  let status = 0;
  let json = null;
  try {
    const r = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": KEY },
      body: JSON.stringify({
        input: { text: text },
        voice: { languageCode: DEFAULT_LANG, name: voice },
        audioConfig: { audioEncoding: "MP3", speakingRate: DEFAULT_RATE },
      }),
    });
    status = r.status;
    json = await r.json();
  } catch (e) {
    return res.status(200).json({ audio: null, fallback: "device", error: "network" });
  }

  if (!json || json.error || status >= 400) {
    const code = (json && json.error && json.error.code) || status;
    const msg = String((json && json.error && json.error.message) || "");
    const quota = code === 429 || /quota|RESOURCE_EXHAUSTED|rate/i.test(msg);
    return res.status(200).json({
      audio: null,
      fallback: "device",
      error: quota ? "quota" : "tts-" + (code || "err"),
    });
  }

  const audio = String(json.audioContent || "");
  if (!audio) return res.status(200).json({ audio: null, fallback: "device", error: "empty" });

  if (CACHE.size > 150) CACHE.clear();
  CACHE.set(ck, { at: Date.now(), audio: audio });
  return res.status(200).json({ audio: audio, mime: "audio/mpeg", voice: voice });
};
