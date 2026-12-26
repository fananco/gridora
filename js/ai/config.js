/* Gridora — AI settings.
   Leave endpoint empty to run the shopkeeper fully offline (local menu engine).
   To switch to LLM mode, deploy api/shopkeeper.js (Vercel) or worker/shopkeeper-worker.js
   (Cloudflare) and put its URL below. You can also try a URL without editing this file:
   https://fananco.github.io/gridora/?ai=https://YOUR-ENDPOINT/api/shopkeeper        */
window.GRIDORA_AI = {
  endpoint: "",
  model: "gemini-3.5-flash-lite",
};
