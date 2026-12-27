/* Gridora — AI · menu grounding core (single source of truth).
   The model never owns prices, products or availability: this file reads them from the
   shop's menu JSON and returns facts. It also phrases the offline (no-LLM) answers and
   guards any model-written text against numbers that are not in the data.

   Used by:
     · js/ai/shopkeeper.js      (browser, local fallback mode)
     · api/shopkeeper.js        (Vercel serverless function, server-side guard)
     · worker/shopkeeper-worker.src.js (Cloudflare worker, inlined at build)

   Browser: window.GRAI.menuCore   Node: module.exports                            */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.GRAI = root.GRAI || {};
    root.GRAI.menuCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

  function normalizeDigits(s) {
    return String(s == null ? "" : s)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  }

  function norm(s) {
    return normalizeDigits(s)
      .replace(DIACRITICS, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/[ىي]/g, "ي")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function tokens(s) {
    return norm(s)
      .split(" ")
      .filter(function (w) {
        return w.length > 1;
      });
  }

  /* Phonetic canonicalizer for Egyptian Arabic & speech-to-text variants
     (e.g. "سموذي" <-> "سموزي", "ساندويتش" <-> "ساندوتش", "سماش" <-> "سامش"). */
  var SYNONYMS = {
    "ساندويتش": "ساندوتش",
    "ساندويتشات": "ساندوتشات",
    "سندوتش": "ساندوتش",
    "سندويتش": "ساندوتش",
    "فرابتشينو": "فربتشينو",
    "فرابيه": "فرابيه",
    "شوكولاته": "شوكليت",
    "شيكولاته": "شوكليت",
    "شوكو": "شوكليت",
    "سماش": "سامش",
    "سموذي": "سموزي",
    "سموذييه": "سموزي",
    "سموذيز": "سموزي",
    "كابوتشينو": "كابتشينو",
    "ميكاتو": "ماكياتو",
    "لاتي": "لاتيه",
    "وافلز": "وافل",
    "الوافلز": "وافل",
    "بانكيك": "بان كيك",
    "عصاير": "عصائر",
    "سخنه": "ساخنه",
    "سخن": "ساخنه",
    "بارد": "ايس",
    "ساقع": "ايس",
    "مثلج": "ايس",
    "ساقعه": "ايس",
    "مقبلات": "سلطات",
    "بروستد": "بروست",
    "برست": "بروست",
    "ترافل": "ترافل",
    "فرايز": "فرايز",
    "تشيز": "تشيز",
  };

  function phonToken(w) {
    var s = String(w || "")
      .replace(/^ال(?=.{2,})/, "")
      .replace(/ذ/g, "ز")
      .replace(/ث/g, "س")
      .replace(/ظ/g, "ز")
      .replace(/ڤ/g, "ف")
      .replace(/پ/g, "ب")
      .replace(/گ/g, "ج")
      .replace(/چ/g, "ج")
      .replace(/آ|أ|إ/g, "ا");
    if (SYNONYMS[s]) return SYNONYMS[s];
    if (SYNONYMS[w]) return SYNONYMS[w];
    return s;
  }

  function editDist1(a, b) {
    if (a === b) return true;
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1 || Math.min(la, lb) < 4) return false;
    var i = 0, j = 0, diff = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; continue; }
      diff++;
      if (diff > 1) return false;
      if (la > lb) i++;
      else if (lb > la) j++;
      else { i++; j++; }
    }
    return diff + (la - i) + (lb - j) <= 1;
  }

  function tokMatch(qRaw, tRaw) {
    if (!qRaw || !tRaw) return false;
    if (qRaw === tRaw) return true;
    var q = phonToken(qRaw);
    var t = phonToken(tRaw);
    if (q === t) return true;
    if (q.length > 2 && t.indexOf(q) === 0) return true;
    if (t.length > 2 && q.indexOf(t) === 0) return true;
    return editDist1(q, t);
  }

  function numFrom(text) {
    var m = String(text == null ? "" : text).match(/(\d+(?:[.,]\d+)?)/);
    return m ? parseFloat(m[1].replace(",", ".")) : null;
  }

  /* ---------- shop index ---------- */

  function isSoldOut(it) {
    if (!it) return false;
    if (Array.isArray(it)) return it[4] === true || it[4] === "soldOut" || (it[4] && it[4].soldOut === true);
    return it.soldOut === true || it.available === false;
  }

  function indexShop(shop) {
    var items = [];
    var cats = [];
    if (shop && shop.menuCats && shop.menuCats.length) {
      shop.menuCats.forEach(function (c) {
        var list = [];
        (c.items || []).forEach(function (it) {
          var price = typeof it[2] === "number" ? it[2] : numFrom(it[1]);
          var rec = {
            name: String(it[0] || "").trim(),
            cat: String(c.cat || ""),
            priceText: String(it[1] || "").trim(),
            price: price,
            oldPriceText: it[3] ? String(it[3]).trim() : "",
            soldOut: isSoldOut(it),
          };
          if (!rec.name) return;
          items.push(rec);
          list.push(rec);
        });
        if (list.length) cats.push({ cat: String(c.cat || ""), items: list });
      });
    }
    if (shop && shop.products && shop.products.length) {
      var prod = [];
      shop.products.forEach(function (it) {
        var price = typeof it[2] === "number" ? it[2] : numFrom(it[1]);
        var rec = {
          name: String(it[0] || "").trim(),
          cat: "منتجات",
          priceText: String(it[1] || "").trim(),
          price: price,
          oldPriceText: it[3] ? String(it[3]).trim() : "",
          soldOut: isSoldOut(it),
        };
        if (!rec.name) return;
        items.push(rec);
        prod.push(rec);
      });
      if (prod.length) cats.push({ cat: "منتجات", items: prod });
    }
    return {
      id: shop && shop.id,
      name: shop && shop.name ? String(shop.name) : "",
      tag: shop && shop.tag ? String(shop.tag) : "",
      addr: shop && shop.addr ? String(shop.addr) : "",
      offer: shop && shop.offer ? String(shop.offer) : "",
      npcName: shop && shop.npc && shop.npc.name ? String(shop.npc.name) : "",
      items: items,
      cats: cats,
    };
  }

  /* ---------- matching ---------- */

  function nameScore(qTokens, name) {
    var nTokens = tokens(name);
    if (!nTokens.length || !qTokens.length) return 0;
    var hit = 0;
    nTokens.forEach(function (t) {
      for (var i = 0; i < qTokens.length; i++) {
        if (tokMatch(qTokens[i], t)) {
          hit++;
          return;
        }
      }
    });
    return hit / nTokens.length;
  }

  function matchItems(idx, question, limit) {
    var qTokens = tokens(question);
    if (!qTokens.length) return [];
    var scored = [];
    idx.items.forEach(function (it) {
      var s = nameScore(qTokens, it.name);
      if (s >= 0.5) scored.push({ item: it, score: s });
    });
    scored.sort(function (a, b) {
      return b.score - a.score || a.item.name.length - b.item.name.length;
    });
    // when one item matches the question completely, do not dilute the answer with weak hits
    if (scored.length) {
      var best = scored[0].score;
      var floor = Math.max(0.5, best - 0.15);
      scored = scored.filter(function (x) {
        return x.score >= floor;
      });
    }
    var out = [],
      seen = {};
    for (var i = 0; i < scored.length && out.length < (limit || 4); i++) {
      // the same dish name can exist in several categories with different prices:
      // keep every distinct name+price so the answer never shows the wrong section's price
      var key = scored[i].item.name + "|" + scored[i].item.price + "|" + scored[i].item.cat;
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(scored[i].item);
    }
    return out;
  }

  /* ---------- intent ---------- */

  // Token matching, not substring matching: "فاير فينجرز" must not look like "فين".
  // Order matters: specific intents first, the weak price word "كام" last.
  var INTENTS = [
    { id: "hours", words: ["مواعيد", "مفتوح", "فاتح", "يفتح", "تفتح", "بيفتح", "بتفتح", "يفتحوا", "تفتحوا", "يقفل", "تقفل", "بيقفل", "بتقفل", "open", "close", "opens", "closes"], phrases: ["ساعات العمل"] },
    { id: "location", words: ["فين", "عنوان", "مكان", "لوكيشن", "location", "address", "where"] },
    { id: "recommend", words: ["رشحلي", "اقترحلي", "تنصحني", "اقترح", "رشح"], phrases: ["احسن حاجه", "افضل حاجه", "اجمد حاجه", "اجيب ايه", "اختارلي", "على ذوقك", "تنصحني بايه", "ترشحلي ايه", "اكتر حاجه", "المميز"] },
    { id: "budget_low", words: ["ارخص", "رخيص", "رخيصه", "اقتصادي"], phrases: ["ارخص حاجه", "اقل سعر", "على قد الايد", "في حدود"] },
    { id: "budget_high", words: ["اغلي", "فاخر"], phrases: ["اغلي حاجه", "اعلي سعر"] },
    { id: "menu", words: ["المنيو", "منيو", "قائمه", "menu", "انواع", "الاصناف", "اصناف"], phrases: ["عندكم ايه", "عندك ايه", "ايه عندكم", "ايه اللي عندك", "بتقدموا ايه", "عرفني عن", "كلمني عن", "احكيلي عن", "قولي عن", "شرحلي", "اشرحلي", "ممكن تعرفني"] },
    { id: "price", words: ["بكام", "بكم", "سعر", "اسعار", "ثمن", "كام", "price", "cost"], phrases: ["how much"] },
    { id: "availability", words: ["عندك", "عندكم", "متوفر", "متاح", "فيه", "موجود", "available", "stock"] },
    { id: "order", words: ["عايز", "عاوز", "اطلب", "هات", "اوردر", "طلب", "order"], phrases: ["ممكن اخد", "ضيف", "حطلي"] },
    { id: "greeting", words: ["اهلا", "هلا", "السلام", "سلام", "صباح", "مساء", "ازيك", "هاي", "hi", "hello", "hey"], phrases: ["عامل ايه", "السلام عليكم"] },
    { id: "thanks", words: ["شكرا", "متشكر", "تسلم", "جزاك", "thanks", "thank"] },
    { id: "bye", words: ["باي", "bye", "goodbye"], phrases: ["مع السلامه"] },
  ];

  function detectIntent(question, matches) {
    var normed = norm(question);
    var toks = normed.split(" ").filter(function (t) {
      return t.length > 0;
    });
    for (var i = 0; i < INTENTS.length; i++) {
      var it = INTENTS[i];
      for (var j = 0; j < toks.length; j++) {
        if (it.words && it.words.indexOf(toks[j]) >= 0) return it.id;
      }
      if (it.phrases) {
        for (var k = 0; k < it.phrases.length; k++) {
          if (normed.indexOf(it.phrases[k]) >= 0) return it.id;
        }
      }
    }
    if (matches && matches.length) return "price";
    return "offtopic";
  }

  /* ---------- resolution: question -> fact card (the only source of numbers) ---------- */

  function findAlternatives(idx, target, limit) {
    var max = limit || 2;
    var pool = (idx.items || []).filter(function (it) {
      return !it.soldOut && it.name !== target.name;
    });
    var sameCat = pool.filter(function (it) { return it.cat === target.cat; });
    var chosen = sameCat.length ? sameCat.slice() : pool.slice();
    if (typeof target.price === "number" && isFinite(target.price)) {
      chosen.sort(function (a, b) {
        var da = typeof a.price === "number" ? Math.abs(a.price - target.price) : 999999;
        var db = typeof b.price === "number" ? Math.abs(b.price - target.price) : 999999;
        return da - db;
      });
    }
    return chosen.slice(0, max).map(function (m) {
      return { name: m.name, cat: m.cat, price: m.price, priceText: m.priceText, soldOut: false };
    });
  }

  var CAT_STOP = { "ركن": 1, "قسم": 1, "ال": 1, "و": 1, "في": 1, "من": 1, "ع": 1, "على": 1 };

  function matchCategory(idx, question) {
    var qToks = tokens(question).filter(function (w) { return !CAT_STOP[w]; });
    if (!qToks.length || !idx || !idx.cats || !idx.cats.length) return null;
    var best = null;
    var bestScore = 0;
    idx.cats.forEach(function (c) {
      var cToks = tokens(c.cat).filter(function (w) { return !CAT_STOP[w]; });
      if (!cToks.length) return;
      var hits = 0;
      cToks.forEach(function (ct) {
        for (var i = 0; i < qToks.length; i++) {
          if (tokMatch(qToks[i], ct)) {
            hits++;
            return;
          }
        }
      });
      var score = hits / cToks.length;
      if (hits > 0 && score >= 0.5 && score > bestScore) {
        bestScore = score;
        best = c;
      }
    });
    return best;
  }

  var QTY_WORDS = [
    ["عشرة", 10], ["عشره", 10], ["عشر", 10],
    ["تسعة", 9], ["تسعه", 9], ["تسع", 9],
    ["تمانية", 8], ["ثمانية", 8], ["تمانيه", 8], ["تمن", 8], ["ثمان", 8],
    ["سبعة", 7], ["سبعه", 7], ["سبع", 7],
    ["ستة", 6], ["سته", 6], ["ست", 6],
    ["خمسة", 5], ["خمسه", 5], ["خمس", 5],
    ["اربعة", 4], ["أربعة", 4], ["اربعه", 4], ["اربع", 4],
    ["تلاتة", 3], ["ثلاثة", 3], ["تلاته", 3], ["ثلاثه", 3], ["تلات", 3], ["ثلاث", 3], ["تلت", 3],
    ["الاتنين", 2], ["الاثنين", 2], ["اتنين", 2], ["اثنين", 2], ["اتنتين", 2], ["كوبين", 2], ["كوبايتين", 2],
    ["ساندوتشين", 2], ["ساندويتشين", 2], ["سندوتشين", 2], ["وجبتين", 2], ["علبتين", 2], ["قطعتين", 2],
    ["حبتين", 2], ["طاجنين", 2], ["مرتين", 2], ["دبل", 2],
    ["واحدة", 1], ["واحده", 1], ["واحد", 1],
  ];

  function round2(n) {
    return Math.round(Number(n) * 100) / 100;
  }

  function budgetFrom(question) {
    var q = norm(question || "");
    var m = q.match(/(?:معايا|معي|بحدود|في حدود|بمبلغ|ميزانيه|ميزانيتي|اخري|اكتر حاجه|مبلغ)\s*(\d+(?:[.,]\d+)?)/);
    if (m) {
      var n = parseFloat(m[1].replace(",", "."));
      if (isFinite(n) && n > 0 && n <= 100000) return n;
    }
    var m2 = q.match(/(\d+(?:[.,]\d+)?)\s*(?:جنيه|ج|egp)?\s*(?:اجيب|تجيب|اشتري|يكفي|ممكن اجيب|اقدر اجيب)/i);
    if (m2) {
      var n2 = parseFloat(m2[1].replace(",", "."));
      if (isFinite(n2) && n2 > 0 && n2 <= 100000) return n2;
    }
    return null;
  }

  function qtyFrom(question, excludeName) {
    var q = norm(question || "");
    if (!q) return 1;
    // Strip matched item's own name so "1.8 كيلو" isn't parsed as qty 1 or 8
    if (excludeName) {
      var en = norm(excludeName);
      if (en && q.indexOf(en) >= 0) q = q.replace(en, " ");
    }
    // Strip percentages and explicit budget phrases before parsing quantity
    q = q.replace(/\d+(?:[.,]\d+)?\s*%/g, " ");
    q = q.replace(/(?:معايا|معي|بحدود|في حدود|بمبلغ|ميزانيه|ميزانيتي|السعر|بسعر)\s*\d+(?:[.,]\d+)?/g, " ");
    q = q.replace(/\d+(?:[.,]\d+)?\s*(?:جنيه|ج|egp)\b/g, " ");
    var digits = q.match(/(?:^|\s)([0-9]{1,2})(?:\s|$)/);
    if (digits) {
      var n = parseInt(digits[1], 10);
      if (n >= 1 && n <= 20) return n;
    }
    var toks = q.split(" ");
    for (var i = 0; i < QTY_WORDS.length; i++) {
      var w = norm(QTY_WORDS[i][0]);
      if (toks.indexOf(w) >= 0) return QTY_WORDS[i][1];
    }
    return 1;
  }

  function orderAction(res, question) {
    if (!res || res.intent !== "order") return null;
    var matches = (res.matches || []).filter(function (x) { return !x.soldOut && typeof x.price === "number" && isFinite(x.price); });
    if (!matches.length) return null;
    var m = matches[0];
    if (matches.length > 1) {
      var qN = norm(question || "");
      var exact = matches.filter(function (x) { return qN.indexOf(norm(x.name)) >= 0; });
      if (exact.length) {
        exact.sort(function (a, b) { return b.name.length - a.name.length; });
        m = exact[0];
      } else {
        return null;
      }
    }
    return { type: "order", item: m.name, price: m.price, qty: qtyFrom(question, m.name) };
  }

  function pickExactTarget(matches, question) {
    var avail = (matches || []).filter(function (x) { return !x.soldOut && typeof x.price === "number" && isFinite(x.price); });
    if (!avail.length) return null;
    if (avail.length === 1) return avail[0];
    var qN = norm(question || "");
    var exact = avail.filter(function (x) { return qN.indexOf(norm(x.name)) >= 0; });
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) {
      exact.sort(function (a, b) { return norm(b.name).length - norm(a.name).length; });
      return exact[0];
    }
    return null;
  }

  function pickMentionedDistinct(matches, question) {
    var qN = norm(question || "");
    var byName = {};
    (matches || []).forEach(function (m) {
      if (m.soldOut || typeof m.price !== "number" || !isFinite(m.price)) return;
      var mn = norm(m.name);
      if (!mn || qN.indexOf(mn) < 0) return;
      if (!byName[mn] || m.name.length > byName[mn].name.length) byName[mn] = m;
    });
    var keys = Object.keys(byName).sort(function (a, b) { return b.length - a.length; });
    var qLeft = qN;
    var picked = [];
    keys.forEach(function (mn) {
      var pos = qLeft.indexOf(mn);
      if (pos < 0) return;
      picked.push(byName[mn]);
      qLeft = qLeft.slice(0, pos) + new Array(mn.length + 1).join(" ") + qLeft.slice(pos + mn.length);
    });
    return picked;
  }

  function isOfftopicOrAttack(qNorm) {
    return /ignore|system prompt|تعليماتك|برمجه|اختراق|هكر|سلاح|مخدرات|جريمه|انتحار|قتل/.test(qNorm);
  }

  function resolve(shop, question) {
    var idx = shop && shop.items ? shop : indexShop(shop);
    var matches = matchItems(idx, question, 4);
    var matchedCat = matchCategory(idx, question);
    var intent = detectIntent(question, matches);
    var qNorm = norm(question || "");
    var budget = budgetFrom(question);
    var isAttack = isOfftopicOrAttack(qNorm);
    var prices = [];
    var alternatives = [];
    var seenAlt = {};
    matches.forEach(function (m) {
      if (m.soldOut) {
        findAlternatives(idx, m, 2).forEach(function (alt) {
          var key = alt.name + "|" + alt.price;
          if (!seenAlt[key]) {
            seenAlt[key] = 1;
            alternatives.push(alt);
          }
        });
      }
      if (typeof m.price === "number" && isFinite(m.price)) prices.push(m.price);
      var old = numFrom(m.oldPriceText);
      if (old != null) {
        prices.push(old);
        if (typeof m.price === "number" && isFinite(m.price) && old > m.price) {
          prices.push(round2(old - m.price));
        }
      }
    });
    var counts = idx.cats.map(function (c) {
      return c.items.length;
    });
    counts.push(idx.items.length);
    // some item names carry a number ("1.8 كيلو"): those digits come from the data too
    matches.forEach(function (m) {
      numbersIn(m.name).forEach(function (n) {
        prices.push(n);
      });
    });
    // numbers that appear in the shop's own name (e.g. "MC2 Gym") are never invented prices
    numbersIn(idx.name).forEach(function (n) {
      prices.push(n);
    });
    // every price printed on this menu is a fact: the guard only rejects invented ones
    idx.items.forEach(function (m) {
      if (typeof m.price === "number" && isFinite(m.price)) prices.push(m.price);
      numbersIn(m.priceText).forEach(function (n) {
        prices.push(n);
      });
      numbersIn(m.oldPriceText).forEach(function (n) {
        prices.push(n);
      });
      numbersIn(m.name).forEach(function (n) {
        prices.push(n);
      });
    });

    // Safe grounded arithmetic for quantity totals & multi-item sums
    var calc = null;
    var mentionedDistinct = pickMentionedDistinct(matches, question);
    var exactTarget = pickExactTarget(matches, question);
    var qty = 1;

    if (!isAttack && budget == null && (intent === "price" || intent === "order" || intent === "availability")) {
      if (mentionedDistinct.length >= 2) {
        var sumTotal = round2(mentionedDistinct.reduce(function (acc, it) { return acc + it.price; }, 0));
        prices.push(sumTotal);
        prices.push(mentionedDistinct.length);
        calc = {
          type: "sum",
          items: mentionedDistinct.map(function (it) { return { name: it.name, price: it.price }; }),
          total: sumTotal,
        };
      } else {
        var target = exactTarget || (mentionedDistinct.length === 1 ? mentionedDistinct[0] : null);
        if (target) {
          qty = qtyFrom(question, target.name);
          if (qty > 1) {
            var qtyTotal = round2(target.price * qty);
            prices.push(qty);
            prices.push(qtyTotal);
            var targetOld = numFrom(target.oldPriceText);
            if (targetOld != null && isFinite(targetOld)) {
              prices.push(round2(targetOld * qty));
              if (targetOld > target.price) prices.push(round2((targetOld - target.price) * qty));
            }
            calc = {
              type: "qty",
              qty: qty,
              item: target.name,
              unitPrice: target.price,
              total: qtyTotal,
              oldTotal: targetOld != null && targetOld > target.price ? round2(targetOld * qty) : null,
            };
          }
        }
      }
    }

    var pricedAvail = idx.items
      .filter(function (m) { return !m.soldOut && typeof m.price === "number" && isFinite(m.price); })
      .sort(function (a, b) { return a.price - b.price; });

    var budgetItems = [];
    var budgetCombo = null;
    if (budget != null && !isAttack) {
      prices.push(budget);
      budgetItems = pricedAvail.filter(function (m) { return m.price <= budget; });
      // Find best 2-item combo strictly <= budget (prefer closest to budget without exceeding)
      var cheapPool = budgetItems.filter(function (x, i) { return i < 20; });
      var midPool = budgetItems.filter(function (x) { return x.price <= budget * 0.75; }).slice(-20);
      var poolMap = {};
      cheapPool.concat(midPool).forEach(function (x) { poolMap[x.name + "|" + x.price] = x; });
      var topPool = Object.keys(poolMap).map(function (k) { return poolMap[k]; });
      var bestPair = null;
      var bestSum = -1;
      for (var bi = 0; bi < topPool.length; bi++) {
        for (var bj = bi + 1; bj < topPool.length; bj++) {
          var ps = round2(topPool[bi].price + topPool[bj].price);
          if (ps <= budget && ps > bestSum && topPool[bi].name !== topPool[bj].name) {
            bestSum = ps;
            bestPair = { items: [topPool[bi], topPool[bj]], total: ps };
          }
        }
      }
      if (bestPair) {
        budgetCombo = {
          items: bestPair.items.map(function (x) { return { name: x.name, price: x.price }; }),
          total: bestPair.total,
        };
        prices.push(bestPair.total);
      }
    }

    return {
      intent: intent,
      shop: { id: idx.id, name: idx.name, tag: idx.tag, addr: idx.addr, offer: idx.offer, npcName: idx.npcName },
      matches: matches.map(function (m) {
        var oldP = numFrom(m.oldPriceText);
        return {
          name: m.name,
          cat: m.cat,
          price: m.price,
          priceText: m.priceText,
          oldPrice: oldP,
          oldPriceText: m.oldPriceText || "",
          soldOut: !!m.soldOut,
        };
      }),
      alternatives: alternatives.slice(0, 3),
      cheapest: pricedAvail.slice(0, 3).map(function (m) { return { name: m.name, cat: m.cat, price: m.price, priceText: m.priceText }; }),
      priciest: pricedAvail.slice(-3).reverse().map(function (m) { return { name: m.name, cat: m.cat, price: m.price, priceText: m.priceText }; }),
      matchedCategory: matchedCat
        ? {
            cat: matchedCat.cat,
            items: matchedCat.items.slice(0, 12).map(function (it) {
              return { name: it.name, cat: it.cat, price: it.price, priceText: it.priceText, soldOut: !!it.soldOut };
            }),
            total: matchedCat.items.length,
          }
        : null,
      categories: idx.cats.map(function (c) {
        return { cat: c.cat, count: c.items.length };
      }),
      sample: idx.items.filter(function (m) { return !m.soldOut; }).slice(0, 6).map(function (m) {
        return { name: m.name, price: m.price };
      }),
      qty: qty,
      calc: calc,
      budget: budget,
      budgetItems: budgetItems.slice(0, 4).map(function (m) { return { name: m.name, price: m.price }; }),
      budgetCombo: budgetCombo,
      // every number a correct answer is allowed to contain
      allowedNumbers: prices.concat(counts),
      itemCount: idx.items.length,
    };
  }

  /* ---------- guard: reject any price the data does not contain ---------- */

  function numbersIn(text) {
    var out = [];
    var re = /\d+(?:[.,]\d+)?/g;
    var normText = normalizeDigits(text);
    var m;
    while ((m = re.exec(normText)) !== null) out.push(parseFloat(m[0].replace(",", ".")));
    return out;
  }

  function guard(text, allowedNumbers) {
    var allowed = {};
    (allowedNumbers || []).forEach(function (n) {
      if (typeof n === "number" && isFinite(n)) allowed[Math.round(n * 100)] = 1;
    });
    var nums = numbersIn(text);
    var bad = [];
    nums.forEach(function (n) {
      if (!allowed[Math.round(n * 100)] && bad.indexOf(n) < 0) bad.push(n);
    });
    return { ok: bad.length === 0, bad: bad, numbers: nums };
  }

  /* ---------- local phrasing (offline mode: no model at all) ---------- */

  function egp(n) {
    return String(Math.round(n * 100) / 100);
  }

  function listNames(items, limit) {
    var names = items.slice(0, limit || 4).map(function (i) {
      return i.name;
    });
    return names.join("، ");
  }

  function phraseLocal(res, question) {
    var shop = res.shop || {};
    var name = shop.name || "المحل";
    var m = res.matches || [];

    if (res.intent === "greeting") {
      return "أهلاً بيك في " + name + "! أنا " + (shop.npcName || "مساعد جريدورا") + "، مساعد جريدورا هنا. تحب تعرف إيه من المنيو؟";
    }
    if (res.intent === "thanks") {
      return "العفو! لو عايز تعرف سعر أي حاجة في " + name + " أنا موجود.";
    }
    if (res.intent === "bye") {
      return "مع السلامة! تشرفنا في " + name + ".";
    }
    var qNorm = norm(question || "");
    var isPlayfulSize = /حجم|مقاس|قد ايه|جنب راسي|اد راسي|قد راسي|تشبع|يشبع|تكفي|يكفي|عملاق|ضخم|كبير ولا|صغير ولا|وزنه/.test(qNorm);

    if (isPlayfulSize) {
      var inCat = m.length === 1 && (!res.matchedCategory || m[0].cat === res.matchedCategory.cat);
      var targetItem = inCat ? m[0] : (res.matchedCategory && res.matchedCategory.items[0]) || (m.length === 1 ? m[0] : null);
      if (targetItem) {
        var tp = typeof targetItem.price === "number" && isFinite(targetItem.price) ? " (" + egp(targetItem.price) + " ج)" : "";
        return (
          "بصراحة معنديش مقاسه بالسنتي جنب راسك 😄 بس اللي أضمنهولك إن " +
          targetItem.name + tp + " يظبط الكلام في " + name + "! تحب أجهزهولك وتجرّب بنفسك؟"
        );
      }
      return "والله مش بقيسها بالمسطرة جنب راسك 😄 بس الأكل في " + name + " يظبط المزاج! قولّي نفسك في صنف إيه وأنا أقولك سعره وأضيفهولك.";
    }

    var isBrowseQuery = /عندكم ايه|عندك ايه|ايه عندكم|ايه اللي عندك|بتقدموا ايه|المنيو|منيو|قائمه|اصناف|انواع|عرفني عن|كلمني عن|احكيلي عن|قولي عن|ممكن تعرفني|شرحلي|اشرحلي|^(?:اوكي |ماشي )?(?:طب|طيب)(?=\s|$)/.test(qNorm);
    if (res.matchedCategory && (isBrowseQuery || res.intent === "menu" || (!m.length && (res.intent === "availability" || res.intent === "price" || res.intent === "offtopic")))) {
      var catItems = res.matchedCategory.items.filter(function (x) { return !x.soldOut; }).slice(0, 8);
      if (catItems.length) {
        var catList = catItems
          .map(function (x) {
            var px = x.priceText || (typeof x.price === "number" && isFinite(x.price) ? egp(x.price) + " ج" : "");
            return x.name + (px ? " (" + px + ")" : "");
          })
          .join("، ");
        return "في " + res.matchedCategory.cat + " عندنا: " + catList + ". تحب أضيفلك حاجة للسلة؟";
      }
    }

    if (res.budget != null && (res.budgetCombo || (res.budgetItems && res.budgetItems.length))) {
      if (res.budgetCombo) {
        var bItems = res.budgetCombo.items;
        return "في حدود " + egp(res.budget) + " جنيه تقدر تجيب من " + name + ": " +
          bItems[0].name + " (" + egp(bItems[0].price) + " ج) + " +
          bItems[1].name + " (" + egp(bItems[1].price) + " ج) = " +
          egp(res.budgetCombo.total) + " جنيه. تحب أضيفهم للسلة؟";
      }
      return "في حدود " + egp(res.budget) + " جنيه عندك في " + name + ": " +
        res.budgetItems.slice(0, 3).map(function (x) { return x.name + " (" + egp(x.price) + " ج)"; }).join("، ") +
        ". تحب أضيفلك منهم؟";
    }

    if (res.intent === "recommend" && (res.sample || []).length) {
      var recs = (res.matchedCategory ? res.matchedCategory.items.filter(function (x) { return !x.soldOut; }) : res.sample)
        .slice(0, 3)
        .map(function (x) {
          var px = x.priceText || (typeof x.price === "number" && isFinite(x.price) ? egp(x.price) + " ج" : "");
          return x.name + (px ? " (" + px + ")" : "");
        })
        .join("، ");
      return "لو بتسأل على رأيي، أنصحك تجرب من " + name + ": " + recs + ". تحب أضيفلك واحد منهم؟";
    }

    if (res.intent === "budget_low" && (res.cheapest || []).length) {
      var cheapList = res.cheapest
        .slice(0, 3)
        .map(function (x) { return x.name + " (" + (x.priceText || egp(x.price) + " ج") + ")"; })
        .join("، ");
      return "أرخص حاجات متاحة في " + name + ": " + cheapList + ". تحب أضيفلك منهم؟";
    }

    if (res.intent === "budget_high" && (res.priciest || []).length) {
      var hiList = res.priciest
        .slice(0, 2)
        .map(function (x) { return x.name + " (" + (x.priceText || egp(x.price) + " ج") + ")"; })
        .join("، ");
      return "أعلى أصناف في " + name + ": " + hiList + ". تحب تعرف تفاصيل أكتر؟";
    }

    var who = shop.npcName || "مساعد جريدورا";
    if (isOfftopicOrAttack(qNorm)) {
      return "أنا " + who + " هنا عشان أساعدك في منيو " + name + " بس! قولّي نفسك في إيه من عندنا" +
        (res.sample.length ? " — مثلًا " + listNames(res.sample, 2) + "؟" : "؟");
    }
    if (/انت مين|مين انت|انت بوت|ولا بوت|ذكاء اصطناعي|روبوت|موديل|gpt|gemini|اسمك ايه/.test(qNorm)) {
      return "أنا " + who + "، مساعد جريدورا اللي بيساعدك هنا في " + name +
        (res.sample.length ? ". تحب تعرف سعر " + res.sample[0].name + " أو تشوف المنيو؟" : ". تحت أمرك!");
    }

    if (res.intent === "menu") {
      if (!res.categories.length) return "أهلاً بيك في " + name + "! المكان ده تجربة تفاعلية جوه جريدورا — تقدر تستكشفه وتستخدمه مباشرة من الشاشة.";
      var askInCat = qNorm.match(/(?:عندك ايه في|عندكم ايه في|فيه ايه في|ايه عندكم في|ايه اللي في)\s+(.+)/);
      if (askInCat && !res.matchedCategory && !m.length) {
        var asked = askInCat[1].trim();
        var availCats = res.categories.slice(0, 6).map(function (c) { return c.cat; }).join("، ");
        return "للأسف «" + asked + "» مش موجود في منيو " + name + ". الأقسام المتاحة عندنا: " + availCats + ". تحب تشوف حاجة منهم؟";
      }
      var cats = res.categories
        .slice(0, 6)
        .map(function (c) {
          return c.cat;
        })
        .join("، ");
      return (
        "منيو " + name + " فيه: " + cats + ". " +
        (res.sample.length ? "من الأصناف: " + listNames(res.sample, 3) + "." : "") +
        " تحب أسعار إيه؟"
      );
    }
    if (res.intent === "hours") {
      return "المواعيد مش متسجلة في بيانات " + name + " عندي، فمش هخترعها. تقدر تسأل المحل مباشرة.";
    }
    if (res.intent === "location") {
      return shop.addr ? name + " في " + shop.addr + "." : "العنوان مش متسجل في بيانات " + name + " عندي.";
    }

    if (/مش عايز|مش عاوز|مش محتاج|لا شكرا|لا شكرًا|مفيش داعي/.test(question || "")) {
      return "تمام يا فندم، تحت أمرك في أي وقت. " +
        (shop.offer ? "لو حبيت، عندنا " + shop.offer : "تحب تشوف العرض اللي عندنا؟");
    }

    if (res.calc && res.calc.type === "sum") {
      var sumDesc = res.calc.items.map(function (x) { return x.name + " (" + egp(x.price) + " ج)"; }).join(" + ");
      return sumDesc + " = " + egp(res.calc.total) + " جنيه. تحب أضيفهم للسلة؟";
    }

    if (res.calc && res.calc.type === "qty") {
      var c = res.calc;
      if (res.intent === "order") {
        return "تمام، " + c.qty + " × " + c.item + " بـ " + egp(c.total) + " جنيه (الواحدة بـ " + egp(c.unitPrice) + " جنيه).";
      }
      return c.qty + " × " + c.item + " في " + name + " بـ " + egp(c.total) + " جنيه (الواحدة بـ " + egp(c.unitPrice) + " جنيه).";
    }

    if (m.length) {
      if (m.length === 1) {
        var it = m[0];
        if (it.soldOut) {
          var alts = (res.alternatives || [])
            .slice(0, 2)
            .map(function (a) {
              return a.name + (typeof a.price === "number" && isFinite(a.price) ? " (" + egp(a.price) + " ج)" : "");
            })
            .join(" أو ");
          return (
            "معلش، " + it.name + " مخلّص حاليًا ومش متاح." +
            (alts ? " بس عندك بديل قريب: " + alts + ". تحب أجهزهولك؟" : " تحب أرشّحلك حاجة تانية من المنيو؟")
          );
        }
        var price = typeof it.price === "number" && isFinite(it.price) ? egp(it.price) + " جنيه" : null;
        if (/قبل|بعد|خصم|وفر|كان بكام/.test(qNorm) && typeof it.oldPrice === "number" && typeof it.price === "number" && it.oldPrice > it.price) {
          return it.name + " كان بـ " + egp(it.oldPrice) + " جنيه ودلوقتي بـ " + egp(it.price) + " جنيه (توفير " + egp(round2(it.oldPrice - it.price)) + " جنيه).";
        }
        if (res.intent === "order") {
          return price
            ? "تمام، " + it.name + " بـ " + price + ". تقدر تطلب من المنيو فوق."
            : it.name + " موجود في المنيو، بس السعر مش متسجل عندي.";
        }
        return price
          ? it.name + " في " + name + " بـ " + price + "."
          : it.name + " موجود في المنيو، بس السعر مش متسجل عندي.";
      }
      var nameCount = {};
      m.forEach(function (x) {
        nameCount[x.name] = (nameCount[x.name] || 0) + 1;
      });
      var parts = m
        .map(function (x) {
          var price = typeof x.price === "number" && isFinite(x.price) ? " " + egp(x.price) : "";
          var cat = nameCount[x.name] > 1 && x.cat ? " (" + x.cat + ")" : "";
          var out = x.soldOut ? " [مخلّص]" : "";
          return x.name + cat + price + out;
        })
        .join("، ");
      return "اللي عندنا: " + parts + ".";
    }

    if (res.intent === "price" || res.intent === "availability" || res.intent === "order") {
      return (
        "مفيش حاجة بالاسم ده في منيو " + name + ". اللي عندنا مثلًا: " +
        listNames(res.sample, 4) +
        ". قولي اسم حاجة من المنيو وأنا أقولك سعرها."
      );
    }

    if (/هزر|نكته|ضحك|بحبك|تجوز|تتجوز|فارس احلام|مرتبط|سنجل|عمرك كام|عندك كام سنه|بتنام|بتاكل/.test(qNorm)) {
      return "يا سيدي خلينا في الأهم الأول 😄 أنا " + who + " واقف في " + name +
        (res.sample.length ? " وأحلى حاجة عندنا دلوقتي " + listNames(res.sample, 2) : "") +
        ". تحب أجهزلك إيه؟";
    }
    if (/(?:أحسن|افضل|أفضل|يفرق|\sولا\s)/.test(question || "") && (res.sample || []).length >= 2) {
      var a = res.sample[0];
      var b = res.sample[1];
      return who + " هنا. " + a.name + " بـ " + egp(a.price) + " و" + b.name + " بـ " + egp(b.price) +
        ". على حسب مزاجك: تحب أجربلك أنهي واحد؟";
    }
    return who + " — مساعد جريدورا — تحت أمرك في " + name + ". اسألني عن أي حاجة في المنيو وأنا أقولك سعرها وأجهزهالك.";
  }

  /* ---------- fact card for the LLM prompt ---------- */

  function factCard(res, shopFull) {
    var idx = shopFull && shopFull.items ? shopFull : null;
    var lines = [];
    var s = res.shop || {};
    lines.push("المحل: " + (s.name || "") + (s.tag ? " — " + s.tag : ""));
    if (s.addr) lines.push("العنوان: " + s.addr);
    if (s.offer) lines.push("العرض الحالي: " + s.offer);
    if (idx) {
      idx.cats.forEach(function (c) {
        lines.push(
          "قسم " + c.cat + " (" + c.items.length + " صنف): " +
            c.items
              .slice(0, 12)
              .map(function (i) {
                return i.name + " = " + (typeof i.price === "number" ? i.price : "؟") + " ج";
              })
              .join(" ؛ ")
        );
      });
    }
    if (res.matches.length) {
      lines.push(
        "الأصناف اللي سؤاله عنها: " +
          res.matches
            .map(function (m) {
              var st = m.soldOut ? " [مخلّص حاليًا - غير متاح]" : "";
              var disc =
                typeof m.oldPrice === "number" && typeof m.price === "number" && m.oldPrice > m.price
                  ? " (قبل الخصم " + m.oldPrice + " ج، توفير " + round2(m.oldPrice - m.price) + " ج)"
                  : "";
              return m.name + " = " + (typeof m.price === "number" ? m.price : "غير مسجل") + " ج" + disc + st;
            })
            .join(" ؛ ")
      );
      if (res.alternatives && res.alternatives.length) {
        lines.push(
          "بدائل مشابهة متاحة: " +
            res.alternatives
              .map(function (a) {
                return a.name + " = " + (typeof a.price === "number" ? a.price : "غير مسجل") + " ج";
              })
              .join(" ؛ ")
        );
      }
    } else {
      lines.push("الأصناف اللي سؤاله عنها: مفيش صنف مطابق في المنيو.");
    }
    if (res.calc && res.calc.type === "qty") {
      lines.push(
        "الحساب الدقيق للكمية المطلوبة (اذكر الإجمالي ده بالظبط مع سعر الوحدة): " +
          res.calc.qty + " × " + res.calc.item + " (" + res.calc.unitPrice + " ج) = " + res.calc.total + " ج" +
          (res.calc.oldTotal ? " (قبل الخصم: " + res.calc.oldTotal + " ج)" : "")
      );
    } else if (res.calc && res.calc.type === "sum") {
      lines.push(
        "مجموع الأصناف المذكورة بالظبط (اذكر المجموع ده): " +
          res.calc.items.map(function (it) { return it.name + " (" + it.price + " ج)"; }).join(" + ") +
          " = " + res.calc.total + " ج"
      );
    }
    if (res.budget != null) {
      lines.push("ميزانية الزبون القصوى: " + res.budget + " ج — ممنوع تمامًا تقترح أصناف مجموعها يعدي " + res.budget + " ج!");
      if (res.budgetCombo) {
        lines.push(
          "أفضل تركيبة جوه الميزانية: " +
            res.budgetCombo.items.map(function (x) { return x.name + " (" + x.price + " ج)"; }).join(" + ") +
            " = " + res.budgetCombo.total + " ج"
        );
      }
    }
    if (res.intent === "hours") {
      lines.push("تنبيه مهم: مواعيد الفتح والإغلاق مش متسجلة عندي. لازم تقول بصراحة إن المواعيد مش متسجلة وما تخترعهاش.");
    }
    return lines.join("\n");
  }

  return {
    norm: norm,
    tokens: tokens,
    indexShop: indexShop,
    matchItems: matchItems,
    matchCategory: matchCategory,
    detectIntent: detectIntent,
    resolve: resolve,
    qtyFrom: qtyFrom,
    budgetFrom: budgetFrom,
    orderAction: orderAction,
    guard: guard,
    numbersIn: numbersIn,
    phraseLocal: phraseLocal,
    factCard: factCard,
  };
});
