#!/usr/bin/env node
/* Run api/shopkeeper.js as a plain local server (no Vercel needed) for testing.

   GRIDORA_LLM_MOCK=invent node tools/serve-ai.js     # fake model that invents a price
   GRIDORA_LLM_MOCK=good   node tools/serve-ai.js     # fake model that stays in the data
   node tools/serve-ai.js                             # real Gemini if GEMINI_API_KEY is set

   Then open the game with:  http://localhost:8000/?ai=http://localhost:8787/api/shopkeeper  */
const http = require("http");
const handler = require("../api/shopkeeper.js");

const port = process.env.PORT || 8787;

http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
      if (body.length > 1e6) req.destroy();
    });
    req.on("end", () => {
      req.body = body;
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (obj) => {
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.end(JSON.stringify(obj));
        return res;
      };
      handler(req, res);
    });
  })
  .listen(port, () => {
    console.log("gridora shopkeeper on http://localhost:" + port + "/api/shopkeeper");
    console.log("mode:", process.env.GRIDORA_LLM_MOCK ? "mock:" + process.env.GRIDORA_LLM_MOCK : process.env.GEMINI_API_KEY ? "gemini" : "local-server");
  });
