/* Shared helpers for Gridora serverless functions (Vercel).
   Prefixed with "_" so Vercel does not expose this file as an HTTP endpoint. */

const DEFAULT_ORIGINS = new Set([
  "https://fananco.github.io",
  "https://gridora-ai.vercel.app",
]);

function extraOrigins() {
  const raw = process.env.GRIDORA_ALLOWED_ORIGINS || "";
  return raw
    .split(",")
    .map(function (s) { return s.trim().replace(/\/+$/, ""); })
    .filter(Boolean);
}

function isAllowedOrigin(origin) {
  if (!origin) return false;
  const o = String(origin).trim().replace(/\/+$/, "");
  if (DEFAULT_ORIGINS.has(o)) return true;
  if (extraOrigins().indexOf(o) >= 0) return true;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(o)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)) return true;
  return false;
}

function applyCors(req, res) {
  const origin = req && req.headers ? String(req.headers.origin || "") : "";
  if (isAllowedOrigin(origin)) {
    res.setHeader("access-control-allow-origin", origin);
  }
  res.setHeader("vary", "Origin");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  res.setHeader("cache-control", "no-store");
}

function ipOf(req) {
  const headers = (req && req.headers) || {};
  const f = String(headers["x-forwarded-for"] || "").split(",")[0].trim();
  return f || String(headers["x-real-ip"] || "") || "unknown";
}

function createRateLimiter(opts) {
  const perIp = opts.perIp || 30;
  const windowMs = opts.windowMs || 10 * 60 * 1000;
  const dailyMax = opts.dailyMax || 500;
  const hits = new Map();
  let day = { key: "", count: 0 };

  function prune(now) {
    if (hits.size <= 500) return;
    hits.forEach(function (arr, k) {
      const fresh = arr.filter(function (t) { return now - t < windowMs; });
      if (fresh.length) hits.set(k, fresh);
      else hits.delete(k);
    });
    if (hits.size > 1000) hits.clear();
  }

  return function overLimit(req) {
    const ip = ipOf(req);
    const now = Date.now();
    const today = new Date().toISOString().slice(0, 10);
    if (day.key !== today) day = { key: today, count: 0 };
    if (day.count >= dailyMax) return "day";
    const arr = (hits.get(ip) || []).filter(function (t) { return now - t < windowMs; });
    if (arr.length >= perIp) {
      hits.set(ip, arr);
      return "ip";
    }
    arr.push(now);
    hits.set(ip, arr);
    day.count++;
    prune(now);
    return "";
  };
}

module.exports = {
  isAllowedOrigin: isAllowedOrigin,
  applyCors: applyCors,
  ipOf: ipOf,
  createRateLimiter: createRateLimiter,
};
