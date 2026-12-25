/* Gridora - speech serverless function (Vercel style, Node 18+).
   Turns one shop reply into a short spoken clip with Gemini's TTS voice, wrapped
   as a WAV so every browser can play it. The key stays on the server.

   The page treats this as the first link in a chain: server voice -> the device's
   own Arabic voice -> silence. Any failure here answers 200 with audio:null so the
   page moves on instead of waiting. */

const KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
const MODEL = process.env.GRIDORA_TTS_MODEL || "gemini-2.5-flash-preview-tts";
const VOICE = process.env.GRIDORA_TTS_VOICE || "Puck";
/* optional delivery instruction placed in front of every line, so a voice choice
   is two env vars and no code change */
const STYLE = process.env.GRIDORA_TTS_STYLE || "";

const MAX_TEXT = 320;
const PER_IP = 40;
const WINDOW_MS = 10 * 60 * 1000;
const DAILY_MAX = 600;

const HITS = new Map();
let day = { key: "", count: 0 };
const CACHE = new Map();
const TTL = 30 * 60 * 1000;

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
  if (day.count >= DAILY_MAX) return true;
  const arr = (HITS.get(ip) || []).filter(function (t) { return now - t < WINDOW_MS; });
  if (arr.length >= PER_IP) { HITS.set(ip, arr); return true; }
  arr.push(now);
  HITS.set(ip, arr);
  day.count++;
  if (HITS.size > 500) HITS.clear();
  return false;
}

/* raw 16-bit PCM at 24kHz -> a WAV the browser can play */
function wavFromPcm(b64, rate) {
  const pcm = Buffer.from(b64, "base64");
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]).toString("base64");
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ audio: null, error: "POST only" });

  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body || "{}");
  } catch (e) {
    return res.status(200).json({ audio: null, error: "bad json" });
  }
  const text = String((body && body.text) || "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  if (!text) return res.status(200).json({ audio: null, error: "empty" });
  if (!KEY) return res.status(200).json({ audio: null, error: "no-key" });

  const hit = CACHE.get(text);
  if (hit && Date.now() - hit.at < TTL) return res.status(200).json({ audio: hit.audio, mime: "audio/wav", cached: true });

  if (overLimit(ipOf(req))) return res.status(200).json({ audio: null, error: "limit" });

  let json = null;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(MODEL) + ":generateContent", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: (STYLE ? STYLE + "\n\n" : "") + text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
        },
      }),
    });
    json = await r.json();
  } catch (e) {
    return res.status(200).json({ audio: null, error: "network" });
  }

  if (!json || json.error) return res.status(200).json({ audio: null, error: "model" });
  const parts = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
  const p = parts.filter(function (x) { return x && x.inlineData && x.inlineData.data; })[0];
  if (!p) return res.status(200).json({ audio: null, error: "empty" });

  const mime = String(p.inlineData.mimeType || "audio/L16;rate=24000");
  const m = mime.match(/rate=(\d+)/);
  const rate = m ? parseInt(m[1], 10) : 24000;
  let audio;
  try {
    audio = wavFromPcm(p.inlineData.data, rate);
  } catch (e) {
    return res.status(200).json({ audio: null, error: "wrap" });
  }
  if (CACHE.size > 120) CACHE.clear();
  CACHE.set(text, { at: Date.now(), audio: audio });
  return res.status(200).json({ audio: audio, mime: "audio/wav" });
};
