/* Gridora — AI · shopkeeper client adapter.
   Two modes, both grounded in the same menu JSON through js/ai/menu-core.js:

     llm   : POST {shop, question, history, menu, menuData} to the configured endpoint.
             The server builds the fact card, asks the model to phrase only, then rejects
             any number that is not in the data (server-side guard).
     local : no endpoint / no network -> the same fact card is phrased by code, offline.

   The panel always shows which mode answered and whether the guard fired.            */
(function (root) {
  "use strict";
  var GRAI = (root.GRAI = root.GRAI || {});
  var core = GRAI.menuCore;

  function cfg() {
    return root.GRIDORA_AI || {};
  }

  function endpoint() {
    var q = "";
    try {
      q = new URLSearchParams(root.location.search).get("ai") || "";
    } catch (e) {}
    if (q) return q;
    var c = cfg();
    if (c.endpoint) return String(c.endpoint);
    try {
      var ls = root.localStorage.getItem("gridora-ai-endpoint");
      if (ls) return ls;
    } catch (e) {}
    /* our own serverless shopkeeper, unless the page is a static mirror */
    try {
      var h = (root.location && root.location.hostname) || "";
      /* the key lives only in the Vercel function; static hosts (GitHub Pages,
         local http.server) call that same function across origins. */
      if (/(^|\.)vercel\.app$/.test(h)) return "/api/shopkeeper";
      if (h) return "https://gridora-ai.vercel.app/api/shopkeeper";
    } catch (e) {}
    return "";
  }

  function debugOn() {
    try {
      return /(\?|&)ai=debug\b/.test(String((root.location && root.location.search) || ""));
    } catch (e) {
      return false;
    }
  }

  function llmEnabled() {
    return !!endpoint();
  }

  function menuData(shop) {
    if (!shop) return null;
    var idx = core.indexShop(shop);
    return {
      id: idx.id,
      name: idx.name,
      tag: idx.tag,
      addr: idx.addr,
      offer: idx.offer,
      npc: idx.npcName || (shop.npc && shop.npc.name) || "",
      cats: idx.cats.map(function (c) {
        return {
          cat: c.cat,
          items: c.items.map(function (i) {
            return { name: i.name, price: i.price, priceText: i.priceText };
          }),
        };
      }),
    };
  }

  function localAnswer(shop, question) {
    var res = core.resolve(shop, question);
    var text = core.phraseLocal(res, question);
    var action = core.orderAction ? core.orderAction(res, question) : null;
    var check = core.guard(text, res.allowedNumbers);
    if (!check.ok) {
      // the local answer is built from data, so this should never happen - fail safe anyway
      text = "معلش، مش لاقي المعلومة دي في بيانات المحل. تحب تسأل عن حاجة تانية من المنيو؟";
    }
    return { text: text, action: action, mode: "local", guard: check, facts: res };
  }

  /* ---------- mode chip inside the shop chat panel ---------- */

  var chip = null;
  function panel() {
    return document.querySelector(".sh-ask");
  }

  function badge(mode, guard) {
    var p = panel();
    if (!p) return;
    if (!chip || !chip.parentNode) {
      chip = document.createElement("div");
      chip.setAttribute("data-ai-mode", "1");
      chip.style.cssText =
        "display:block;margin:0 0 8px;padding:5px 10px;max-width:100%;box-sizing:border-box;" +
        "border-radius:12px;font-size:11px;font-weight:800;line-height:1.6;" +
        "font-family:inherit;direction:rtl;position:relative;z-index:2";
      p.insertBefore(chip, p.firstChild);
    }
    /* the mode chip names the stack, so it is a debugging aid only:
       it appears with ?ai=debug and never on the public page. */
    if (!debugOn()) { chip.style.display = "none"; return; }
    var llm = mode === "llm";
    var blocked = mode === "llm-blocked" || (guard && guard.ok === false);
    // solid, not translucent: the game prints its own note under the panel, the chip must stay readable
    chip.style.background = blocked ? "#2b1414" : llm ? "#0d2b27" : "#2a2210";
    chip.style.border = "1px solid " + (blocked ? "#ff5a4a88" : llm ? "#7fd6c488" : "#ffd16688");
    chip.style.color = blocked ? "#ffb3aa" : llm ? "#bff6ea" : "#ffe4a3";
    var label = blocked
      ? "🛡️ حماية الأسعار رفضت رقمًا مش موجود في المنيو — الرد اتبنى من بيانات المحل"
      : llm
        ? "☁️ رد من الموديل · الأسعار من منيو المحل (حماية على السيرفر)"
        : "🧠 ذكاء محلي على الجهاز — بدون إنترنت · بدون سيرفر";
    chip.textContent = label;
    chip.title = blocked
      ? "الأرقام المرفوضة: " + ((guard && guard.bad) || []).join("، ") + " — مفيش رقم بيطلع من غير بيانات المحل"
      : llm
        ? "الموديل بيصيغ الكلام بس. كل رقم لازم يكون موجود في بيانات المنيو."
        : "الرد اتبنى من ملف منيو المحل على جهازك: A* + استرجاع + قوالب كلام.";
  }

  /* ---------- voice input (Web Speech API, ar-EG) ---------- */

  function attachMic(p) {
    if (!p || p.querySelector("[data-gr-mic]")) return;
    var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!SR) return;
    var input = p.querySelector("[data-in]");
    var askBtn = p.querySelector("[data-btn]");
    if (!input || !askBtn || !askBtn.parentNode) return;

    var mic = document.createElement("button");
    mic.type = "button";
    mic.setAttribute("data-gr-mic", "1");
    mic.setAttribute("aria-label", "اتكلم بالصوت");
    mic.title = "اتكلم بالصوت (عربي مصري)";
    mic.textContent = "🎤";
    mic.style.cssText =
      "min-width:44px;padding:0 10px;border-radius:12px;border:1px solid #3a4150;" +
      "background:#121822;color:#fff;font-size:17px;cursor:pointer;" +
      "display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto";

    var rec = null;
    var listening = false;
    function setState(on) {
      listening = on;
      mic.textContent = on ? "⏹️" : "🎤";
      mic.style.borderColor = on ? "#ff6b6b" : "#3a4150";
      mic.style.background = on ? "#2f1519" : "#121822";
    }

    mic.addEventListener("click", function (ev) {
      ev.stopPropagation();
      if (listening && rec) {
        try { rec.stop(); } catch (e) {}
        return;
      }
      try {
        rec = new SR();
        rec.lang = "ar-EG";
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        setState(true);
        rec.onresult = function (e) {
          var txt = e.results && e.results[0] && e.results[0][0] ? String(e.results[0][0].transcript || "").trim() : "";
          if (txt) {
            input.value = txt;
            try { askBtn.click(); } catch (err) {}
          }
        };
        rec.onerror = function () { setState(false); };
        rec.onend = function () { setState(false); };
        rec.start();
      } catch (e) {
        setState(false);
      }
    });

    askBtn.parentNode.insertBefore(mic, askBtn);
  }

  /* show the mode as soon as a shop chat panel appears, before the first question */
  var seen = null;
  function watchPanel() {
    var p = panel();
    if (p && p !== seen) {
      seen = p;
      chip = null;
      badge(llmEnabled() ? "llm" : "local", null);
      attachMic(p);
    }
  }
  watchPanel();
  if (typeof MutationObserver !== "undefined" && document.documentElement) {
    var _moPending = false;
    var _mo = new MutationObserver(function () {
      if (_moPending) return;
      _moPending = true;
      var run = function () { _moPending = false; watchPanel(); };
      if (root.requestAnimationFrame) root.requestAnimationFrame(run);
      else root.setTimeout(run, 16);
    });
    _mo.observe(document.documentElement, { childList: true, subtree: true });
  } else if (root.setInterval) {
    root.setInterval(watchPanel, 900);
  }

  GRAI.shop = {
    llmEnabled: llmEnabled,
    endpoint: endpoint,
    menuData: menuData,
    localAnswer: localAnswer,
    answer: localAnswer,
    badge: badge,
    mode: function () {
      return llmEnabled() ? "llm" : "local";
    },
    setEndpoint: function (url) {
      try {
        if (url) root.localStorage.setItem("gridora-ai-endpoint", url);
        else root.localStorage.removeItem("gridora-ai-endpoint");
      } catch (e) {}
      seen = null;
    },
  };
})(typeof window !== "undefined" ? window : this);
