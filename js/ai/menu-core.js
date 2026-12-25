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

  function numFrom(text) {
    var m = String(text == null ? "" : text).match(/(\d+(?:[.,]\d+)?)/);
    return m ? parseFloat(m[1].replace(",", ".")) : null;
  }

  /* ---------- shop index ---------- */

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
        var q = qTokens[i];
        if (q === t || (q.length > 2 && t.indexOf(q) === 0) || (t.length > 2 && q.indexOf(t) === 0)) {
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
    { id: "menu", words: ["المنيو", "منيو", "قائمه", "menu", "انواع", "الاصناف", "اصناف"], phrases: ["عندكم ايه", "عندك ايه", "ايه عندكم", "ايه اللي عندك", "بتقدموا ايه"] },
    { id: "price", words: ["بكام", "بكم", "سعر", "اسعار", "ثمن", "كام", "price", "cost"], phrases: ["how much"] },
    { id: "availability", words: ["عندك", "عندكم", "متوفر", "متاح", "فيه", "موجود", "available", "stock"] },
    { id: "order", words: ["عايز", "عاوز", "اطلب", "هات", "اوردر", "طلب", "order"], phrases: ["ممكن اخد"] },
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

  function resolve(shop, question) {
    var idx = shop && shop.items ? shop : indexShop(shop);
    var matches = matchItems(idx, question, 4);
    var intent = detectIntent(question, matches);
    var prices = [];
    matches.forEach(function (m) {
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
    // every price printed on this menu is a fact: the guard only rejects invented ones
    idx.items.forEach(function (m) {
      if (typeof m.price === "number" && isFinite(m.price)) prices.push(m.price);
      var oldP = numFrom(m.oldPriceText);
      if (oldP != null) prices.push(oldP);
      numbersIn(m.name).forEach(function (n) {
        prices.push(n);
      });
    });

    return {
      intent: intent,
      shop: { id: idx.id, name: idx.name, tag: idx.tag, addr: idx.addr, offer: idx.offer, npcName: idx.npcName },
      matches: matches.map(function (m) {
        return { name: m.name, cat: m.cat, price: m.price, priceText: m.priceText };
      }),
      categories: idx.cats.map(function (c) {
        return { cat: c.cat, count: c.items.length };
      }),
      sample: idx.items.slice(0, 6).map(function (m) {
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
    if (res.intent === "menu") {
      if (!res.categories.length) return "منيو " + name + " لسه مش متسجل عندي في البيانات.";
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
          return x.name + cat + price;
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
              return m.name + " = " + (typeof m.price === "number" ? m.price : "غير مسجل") + " ج";
            })
            .join(" ؛ ")
      );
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
    detectIntent: detectIntent,
    resolve: resolve,
    guard: guard,
    numbersIn: numbersIn,
    phraseLocal: phraseLocal,
    factCard: factCard,
  };
});
