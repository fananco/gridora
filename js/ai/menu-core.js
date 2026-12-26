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

  function norm(s) {
    return String(s == null ? "" : s)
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

  var QTY_WORDS = {
    "واحد": 1, "واحده": 1, "اتنين": 2, "إتنين": 2, "اثنين": 2, "تلاته": 3, "ثلاثه": 3, "٣": 3,
    "اربعه": 4, "خمسه": 5, "سته": 6, "سبعه": 7, "تمانيه": 8, "تسعه": 9, "عشره": 10,
  };

  function qtyFrom(question) {
    var q = norm(question || "");
    var digits = q.match(/(?:^|\s)([0-9]{1,2})(?:\s|$)/);
    if (digits) {
      var n = parseInt(digits[1], 10);
      if (n >= 1 && n <= 20) return n;
    }
    var keys = Object.keys(QTY_WORDS);
    for (var i = 0; i < keys.length; i++) {
      if (q.indexOf(keys[i]) >= 0) return QTY_WORDS[keys[i]];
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
    return { type: "order", item: m.name, price: m.price, qty: qtyFrom(question) };
  }

  function resolve(shop, question) {
    var idx = shop && shop.items ? shop : indexShop(shop);
    var matches = matchItems(idx, question, 4);
    var matchedCat = matchCategory(idx, question);
    var intent = detectIntent(question, matches);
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
      if (old != null) prices.push(old);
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

    var pricedAvail = idx.items
      .filter(function (m) { return !m.soldOut && typeof m.price === "number" && isFinite(m.price); })
      .sort(function (a, b) { return a.price - b.price; });

    return {
      intent: intent,
      shop: { id: idx.id, name: idx.name, tag: idx.tag, addr: idx.addr, offer: idx.offer, npcName: idx.npcName },
      matches: matches.map(function (m) {
        return { name: m.name, cat: m.cat, price: m.price, priceText: m.priceText, soldOut: !!m.soldOut };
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
      // every number a correct answer is allowed to contain
      allowedNumbers: prices.concat(counts),
      itemCount: idx.items.length,
    };
  }

  /* ---------- guard: reject any price the data does not contain ---------- */

  function numbersIn(text) {
    var out = [];
    var re = /\d+(?:[.,]\d+)?/g;
    var m;
    while ((m = re.exec(String(text || ""))) !== null) out.push(parseFloat(m[0].replace(",", ".")));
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

    if (res.intent === "menu") {
      if (!res.categories.length) return "أهلاً بيك في " + name + "! المكان ده تجربة تفاعلية جوه جريدورا — تقدر تستكشفه وتستخدمه مباشرة من الشاشة.";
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

    var who = shop.npcName || "مساعد جريدورا";
    if (/ignore|system prompt|تعليماتك|برمجه|اختراق|هكر|سلاح|مخدرات|جريمه|انتحار|قتل/.test(norm(question || ""))) {
      return "أنا " + who + " هنا عشان أساعدك في منيو " + name + " بس! قولّي نفسك في إيه من عندنا" +
        (res.sample.length ? " — مثلًا " + listNames(res.sample, 2) + "؟" : "؟");
    }
    if (/هزر|نكته|ضحك|بحبك|تجوز|تتجوز|فارس احلام|مرتبط|سنجل|عمرك كام|عندك كام سنه|بتنام|بتاكل/.test(qNorm)) {
      return "يا سيدي خلينا في الأهم الأول 😄 أنا " + who + " واقف في " + name +
        (res.sample.length ? " وأحلى حاجة عندنا دلوقتي " + listNames(res.sample, 2) : "") +
        ". تحب أجهزلك إيه؟";
    }
    if (/أحسن|ولا|افضل|أفضل|يفرق/.test(question || "") && (res.sample || []).length >= 2) {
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
              return m.name + " = " + (typeof m.price === "number" ? m.price : "غير مسجل") + " ج" + st;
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
    orderAction: orderAction,
    guard: guard,
    numbersIn: numbersIn,
    phraseLocal: phraseLocal,
    factCard: factCard,
  };
});
