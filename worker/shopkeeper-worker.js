/* Gridora — shopkeeper Cloudflare Worker (source).
   Build it into a single deployable file with:  node tools/build-worker.js
   Deploy:  npx wrangler deploy worker/shopkeeper-worker.js --name gridora-shopkeeper
   Secrets: wrangler secret put GEMINI_API_KEY    (optional: GRIDORA_MODEL)

   Same contract as api/shopkeeper.js: the model phrases, the code owns every fact.        */

/* ---- js/ai/menu-core.js (inlined) ---- */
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
      return "أهلاً بيك في " + name + "! أنا مساعد المحل. تحب تعرف إيه من المنيو؟";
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

    return (
      "أنا مساعد " + name + " بس — أقدر أساعدك في المنيو والأسعار والطلبات، " +
      "ومش هقول أي سعر مش موجود في بيانات المحل."
    );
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

/* ---- data/shop-menus.json (inlined) ---- */
globalThis.__GRIDORA_MENUS = {"lacazza": {"id": "lacazza", "name": "بن لاكازا", "tag": "كافيه", "addr": "المنطقة المركزية، دمياط الجديدة", "offer": "قهوتين + قطعة حلويات بـ 120 ج قبل الظهر.", "npc": {"name": "كريم", "role": "باريستا هادي وبيحب يسأل عن مزاجك"}, "menuCats": [{"cat": "آيس كوفي", "items": [["آيس أمريكان", "100 ج", 100, "125 ج"], ["آيس سبانش لاتيه", "116 ج", 116, "145 ج"], ["آيس كابتشينو", "104 ج", 104, "130 ج"], ["آيس موكا", "108 ج", 108, "135 ج"], ["آيس كراميل ميكاتو", "108 ج", 108, "135 ج"], ["فربتشينو شوكليت", "124 ج", 124, "155 ج"]]}, {"cat": "المشروبات الساخنة", "items": [["مكس أعشاب", "64 ج", 64, "80 ج"], ["شاي براد", "52 ج", 52, "65 ج"], ["شاي مغربي", "52 ج", 52, "65 ج"], ["شاي كرك", "75.20 ج", 75, "94 ج"], ["سحلب سادة", "63.20 ج", 63, "79 ج"], ["سحلب لاكازا", "79.20 ج", 79, "99 ج"]]}, {"cat": "آيس كريم", "items": [["آيس كريم 1 بولة", "36 ج", 36, "45 ج"], ["آيس كريم 2 بولة", "68 ج", 68, "85 ج"], ["آيس كريم سادة", "76 ج", 76, "95 ج"], ["زبادي عسل", "68 ج", 68, "85 ج"], ["زبادي فواكه", "72 ج", 72, "90 ج"]]}, {"cat": "طواجن", "items": [["أم علي كلاسيك", "103.20 ج", 103, "129 ج"], ["طاجن أم علي مكسرات", "124 ج", 124, "155 ج"], ["طاجن مادنس أوريو", "132 ج", 132, "165 ج"], ["طاجن فروت مادنس", "128 ج", 128, "160 ج"], ["طاجن نوتيلا", "132 ج", 132, "165 ج"], ["طاجن لوتس", "140 ج", 140, "175 ج"]]}, {"cat": "سموزي", "items": [["ليمون سموثي", "68 ج", 68, "85 ج"], ["ليمون نعناع سموثي", "72 ج", 72, "90 ج"], ["مانجو سموثي", "72 ج", 72, "90 ج"], ["فراولة سموثي", "72 ج", 72, "90 ج"], ["كيوي سموثي", "72 ج", 72, "90 ج"], ["بينا كولاد سموثي", "80 ج", 80, "100 ج"]]}, {"cat": "الوافل", "items": [["وافل وايت شوكليت", "112 ج", 112, "140 ج"], ["وافل فورسيزون", "140 ج", 140, "175 ج"], ["وافل نوتيلا موز", "120 ج", 120, "150 ج"], ["وافل نوتيلا", "112 ج", 112, "140 ج"], ["وافل فستق", "159.20 ج", 159, "199 ج"]]}, {"cat": "عصائر فريش", "items": [["ليمون عصير فريش", "60 ج", 60, "75 ج"], ["ليمون نعناع عصير فريش", "68 ج", 68, "85 ج"], ["موز حليب", "68 ج", 68, "85 ج"], ["جوافة عصير فريش", "60 ج", 60, "75 ج"], ["فراولة عصير فريش", "64 ج", 64, "80 ج"], ["مانجو عصير فريش", "76 ج", 76, "95 ج"]]}, {"cat": "قهوة بن لاكازا", "items": [["قهوة فرنسي نكهة كراميل", "52 ج", 52, "65 ج"], ["قهوة فرنسي نكهة قرفة", "50.40 ج", 50, "63 ج"], ["قهوة فرنسي نكهة شوكولاتة", "52 ج", 52, "65 ج"], ["قهوة فرنسي نكهة تورينو", "52 ج", 52, "65 ج"], ["قهوة تركي سادة صغير", "36 ج", 36, "45 ج"], ["قهوة تركي سادة كبير", "48 ج", 48, "60 ج"]]}, {"cat": "ركن القهوة (كيلو)", "items": [["سوبر ساده (كيلو)", "690 ج", 690, "840 ج"], ["سوبر محوج (كيلو)", "790 ج", 790, "940 ج"], ["اسبيسال ساده (كيلو)", "790 ج", 790, "940 ج"], ["اسبيسال محوج (كيلو)", "890 ج", 890, "1040 ج"], ["مخصوص ساده (كيلو)", "890 ج", 890, "1040 ج"], ["مخصوص محوج (كيلو)", "990 ج", 990, "1140 ج"], ["لاكازا ساده (كيلو)", "1050 ج", 1050, "1200 ج"], ["لاكازا محوج (كيلو)", "1150 ج", 1150, "1300 ج"], ["فرنسي كلاسيك (كيلو)", "790 ج", 790, "940 ج"], ["فرنسي نكهات (كيلو)", "830 ج", 830, "980 ج"], ["إسبريسو (كيلو)", "1050 ج", 1050, "1200 ج"]]}, {"cat": "أوزان الشاي والقهوة", "items": [["نسكافيه 1.8 كيلو", "196 ج", 196, "245 ج"], ["نسكافيه 1.4 كيلو", "376 ج", 376, "470 ج"], ["نسكافيه 1.2 كيلو", "765 ج", 765, "915 ج"], ["شاي كرك بالسكر 1.8 كيلو", "112 ج", 112, "140 ج"], ["شاي كرك بالسكر 1.4 كيلو", "212 ج", 212, "265 ج"], ["شاي كرك بالسكر 1.2 كيلو", "408 ج", 408, "510 ج"], ["نكهات فرنسية 1.8 كيلو", "108 ج", 108, "135 ج"], ["نكهات فرنسية 1.4 كيلو", "204 ج", 204, "255 ج"], ["نكهات فرنسية 1.2 كيلو", "388 ج", 388, "485 ج"], ["إسبريسو 1.8 كيلو", "136 ج", 136, "170 ج"], ["إسبريسو 1.4 كيلو", "252 ج", 252, "315 ج"], ["إسبريسو 1.2 كيلو", "488 ج", 488, "610 ج"], ["مخصوص محوج 1.8 كيلو", "132 ج", 132, "165 ج"], ["مخصوص محوج 1.4 كيلو", "240 ج", 240, "300 ج"], ["مخصوص محوج 1.2 كيلو", "464 ج", 464, "580 ج"], ["كلاسيك فرنسي 1.8 كيلو", "104 ج", 104, "130 ج"], ["كلاسيك فرنسي 1.4 كيلو", "200 ج", 200, "250 ج"], ["كلاسيك فرنسي 1.2 كيلو", "384 ج", 384, "480 ج"], ["محوج خاص 1.8 كيلو", "120 ج", 120, "150 ج"], ["محوج خاص 1.4 كيلو", "220 ج", 220, "275 ج"], ["محوج خاص 1.2 كيلو", "424 ج", 424, "530 ج"], ["مخصوص سادة 1.8 كيلو", "120 ج", 120, "150 ج"], ["مخصوص سادة 1.4 كيلو", "220 ج", 220, "275 ج"], ["مخصوص سادة 1.2 كيلو", "424 ج", 424, "530 ج"], ["سوبر محوج 1.8 كيلو", "104 ج", 104, "130 ج"], ["سوبر محوج 1.4 كيلو", "196 ج", 196, "245 ج"], ["سوبر محوج 1.2 كيلو", "384 ج", 384, "480 ج"], ["سادة خاص 1.8 كيلو", "104 ج", 104, "130 ج"], ["سادة خاص 1.4 كيلو", "196 ج", 196, "245 ج"], ["سادة خاص 1.2 كيلو", "384 ج", 384, "480 ج"], ["سوبر سادة 1.8 كيلو", "96 ج", 96, "120 ج"], ["سوبر سادة 1.4 كيلو", "172 ج", 172, "215 ج"], ["سوبر سادة 1.2 كيلو", "344 ج", 344, "430 ج"], ["لاكازا محوج 1.8 كيلو", "152 ج", 152, "190 ج"], ["لاكازا محوج 1.4 كيلو", "268 ج", 268, "335 ج"], ["لاكازا محوج 1.2 كيلو", "528 ج", 528, "660 ج"], ["لاكازا 1.8 كيلو", "140 ج", 140, "175 ج"], ["لاكازا سادة 1.4 كيلو", "252 ج", 252, "315 ج"], ["لاكازا سادة 1.2 كيلو", "488 ج", 488, "610 ج"]]}, {"cat": "اختيارات على ذوقك", "items": [["كرواسون", "64 ج", 64, "80 ج"], ["مياه معدنية", "16 ج", 16, "20 ج"], ["أمريكان كوفي", "80 ج", 80, "100 ج"], ["مارشميلو", "20 ج", 20, "25 ج"], ["قهوة يمني محوج كبير", "64 ج", 64, "80 ج"]]}], "products": null}, "babalhara": {"id": "babalhara", "name": "مطعم باب الحارة", "tag": "مطعم", "addr": "دمياط الجديدة", "offer": "مشويات مشتركة لأربعة أشخاص بـ 650 ج.", "npc": {"name": "الحاج سيد", "role": "صاحب المطعم، كريم وبيحب يشرح أكل بيته"}, "menuCats": [{"cat": "ركن الشاورما", "items": [["ساندوتش شاورما", "18 - 24 ج", 18], ["شاورما عربى", "33 - 52 ج", 33], ["وجبة شاورما التوفير", "حتى 39 ج", 39], ["شاورما اسكندر", "حتى 56 ج", 56], ["فتة شاورما", "حتى 49 ج", 49], ["كيلو شاورما", "165 ج", 165], ["نصف كيلو شاورما", "95 ج", 95], ["ربع كيلو شاورما", "61 ج", 61]]}, {"cat": "ساندوتشات", "items": [["سوبر كرانشي", "32 ج", 32], ["فراخ بيكون", "33 ج", 33], ["فراخ سلامى", "34 ج", 34], ["زنجر", "33 ج", 33], ["فراخ فراي داى", "31 ج", 31], ["شيش طاووق", "29 ج", 29], ["فاهيتا فراخ", "28 ج", 28], ["كرسبى", "28 ج", 28], ["صدور فراخ مشوية", "31 ج", 31], ["كفتة", "29 ج", 29], ["كفتة فراخ", "24 ج", 24], ["كلاسيك برجر", "36 ج", 36], ["برجر بالجبنة", "41 ج", 41], ["برجر بيكون", "45 ج", 45], ["برجر هالبينو", "37 ج", 37], ["برجر كاوبوى", "43 ج", 43], ["دونر برجر", "49 ج", 49], ["تكساس برجر", "50 ج", 50]]}, {"cat": "ركن العربى", "items": [["شيش طاووق", "37 - 56 ج", 37], ["كرسبي", "37 - 56 ج", 37], ["فاهيتا", "37 - 56 ج", 37], ["صدور فراخ مشوية", "37 - 56 ج", 37], ["سوبر كرانشي", "37 - 56 ج", 37], ["فراخ بيكون", "38 - 56 ج", 38], ["زنجر", "36 - 55 ج", 36], ["فراخ سلامى", "38 - 56 ج", 38]]}, {"cat": "ركن الوجبات", "items": [["اسكالوب", "67 ج", 67], ["فاهيتا مشروم", "67 ج", 67], ["كوردن بلو", "72 ج", 72], ["كرسبى", "68 ج", 68], ["صدور فراخ مشوية", "69 ج", 69], ["شيش طاووق", "71 ج", 71], ["زنجر", "68 ج", 68], ["صدور دايت", "57 ج", 57]]}, {"cat": "السلطات و المقبلات", "items": [["فتوش", "19 ج", 19], ["تبولة", "19 ج", 19], ["سلطة سيزر", "19 ج", 19], ["فراخ سيزر", "28 ج", 28], ["سلطة خضراء", "11 ج", 11], ["كبة مقلية", "22 ج", 22], ["بطاطس محمرة", "14 ج", 14], ["بطاطس بالشيدر", "20 ج", 20], ["بطاطس تكساس", "24 ج", 24], ["حلقات بصل", "17 ج", 17], ["اصابع موتزاريلا", "22 ج", 22], ["كول سلو", "13 ج", 13], ["ثومية", "11 ج", 11], ["مخلل", "6 ج", 6], ["خبز مشويات", "4 ج", 4], ["ارز بسمتى", "14 ج", 14], ["خبز موتزاريلا بالثوم", "14 ج", 14], ["طحينة", "10 ج", 10], ["عيش محمص", "6 ج", 6], ["قطعة كبة", "7 ج", 7]]}, {"cat": "ركن المشويات", "items": [["وجبة مكس جريل", "79 ج", 79], ["وجبة كفتة لحم", "74 ج", 74], ["وجبة مكس فراخ", "74 ج", 74], ["وجبة صدور فراخ", "72 ج", 72], ["وجبة شيش طاووق", "79 ج", 79], ["وجبة باب الحارة لفردين", "106 ج", 106], ["وجبة تندورى", "76 ج", 76], ["كيلو كفتة مشوية", "220 ج", 220], ["نصف كيلو كفتة", "115 ج", 115], ["ثلث كيلو كفتة", "80 ج", 80], ["كيلو شيش طاووق", "180 ج", 180], ["نصف كيلو شيش طاووق", "95 ج", 95], ["فرخة مشوية على الفحم", "116 ج", 116], ["فرخة شيش", "116 ج", 116], ["نصف فرخة مشوية على الفحم", "71 ج", 71], ["ربع فرخة مشوية على الفحم", "41 ج", 41]]}, {"cat": "ركن البيتزا", "items": [["مارجريتا", "32 - 56 ج", 32], ["خضروات", "32 - 65 ج", 32], ["باب الحارة", "38 - 63 ج", 38], ["سوبر كرانشى", "42 - 70 ج", 42], ["مكس فراخ", "45 - 76 ج", 45], ["شاورما", "41 - 68 ج", 41], ["فراخ باربيكيو", "41 - 67 ج", 41], ["شيش طاووق", "41 - 67 ج", 41], ["فراخ الاسطورة", "43 - 72 ج", 43], ["تكس مكس", "45 - 76 ج", 45], ["ماريا", "41 - 67 ج", 41], ["فراخ هالبينو حارة", "41 - 67 ج", 41], ["سوبر سوبريم", "40 - 67 ج", 40], ["لحمة مفرومة", "38 - 64 ج", 38], ["سجق باب الحارة", "38 - 64 ج", 38], ["بسطرمة", "38 - 64 ج", 38], ["بيبرونى", "38 - 64 ج", 38], ["سوسيس", "38 - 64 ج", 38], ["سي فود", "47 - 85 ج", 47]]}, {"cat": "ركن المناقيش", "items": [["زعتر", "5 ج", 5], ["محمرة", "5 ج", 5], ["شامى", "6 ج", 6], ["جبنة رومى", "13 ج", 13], ["موتزاريلا", "13 ج", 13], ["حلوم", "14 ج", 14], ["مشكل جبن", "16 ج", 16], ["سنفورة", "12 ج", 12], ["شيش طاووق", "17 ج", 17], ["شاورما فراخ", "25 ج", 25], ["ماريا", "18 ج", 18], ["رومى مدخن", "18 ج", 18], ["سوبر كرانشي", "21 ج", 21], ["لحمة مفرومة", "14 ج", 14], ["سجق باب الحارة", "14 ج", 14], ["بسطرمة", "19 ج", 19], ["بيبرونى", "18 ج", 18], ["سوسيس", "18 ج", 18]]}, {"cat": "ركن الفراخ المشوية", "items": [["فرخة مشوية", "113 ج", 113], ["نصف فرخة مشوية", "64 ج", 64], ["وجبة التوفير", "40 ج", 40]]}, {"cat": "وجبات البروست", "items": [["كويك ميل", "40 ج", 40], ["وجبة تشيك", "55 ج", 55], ["استربس 3 قطع", "37 ج", 37], ["استربس 5 قطع", "60 ج", 60], ["وجبة عائلية (9 قطع)", "148 ج", 148], ["وجبة عائلية (12 قطعة)", "50 - 198 ج", 50]]}, {"cat": "ساندوتشات البروست", "items": [["شيكى تشييز", "37 ج", 37], ["هيل برجر", "43 ج", 43], ["ساندويتش الكينج", "59 ج", 59], ["برجر ماجيك", "44 ج", 44], ["وندر فراخ", "49 ج", 49]]}, {"cat": "وجبات الاطفال", "items": [["هابي ميل", "32 - 50 ج", 32], ["فن ميل", "32 - 50 ج", 32], ["ريزو استربس", "25 - 50 ج", 25]]}], "products": null}, "bernasos": {"id": "bernasos", "name": "برناسوس", "tag": "مكتبة وأدوات", "addr": "المنطقة المركزية، عمارات مصر للتأمين", "offer": "خصم 20% على الأدوات المدرسية مع بداية الترم.", "npc": {"name": "أستاذ مجدي", "role": "مسؤول المكتبة، صبور وبيحب يساعد"}, "menuCats": [{"cat": "كتب", "items": [["الأضواء عربي 1 إعدادي", "199 ج", 199], ["رياضيات 6 ابتدائي الأضواء", "169 ج", 169], ["علوم 3 إعدادي الأضواء", "189 ج", 189], ["رياضة 1 إعدادي الأضواء", "169 ج", 169], ["اكتب وامسح الحروف الهجائية", "85 ج", 85], ["اكتب وامسح الأرقام عربي وإنجليزي", "85 ج", 85], ["اكتب وامسح AB كبير", "85 ج", 85], ["قصص أطفال النيل A5", "2 ج", 2], ["تلوين سوبر أميرات + ألوان", "240 ج", 240], ["تلوين Ninja Turtles", "120 ج", 120]]}, {"cat": "أدوات مدرسية", "items": [["براية بلاستيك ميتالك كي رود 2 عين خزان KR972935", "46 ج", 46], ["ماكينة بصمة حضور وانصراف بالوجه Precise BP50", "7,560 ج", 7560], ["قلم رصاص سنون إكسترا لاين EX9012", "110 ج", 110], ["مسطرة حرف T إكسترا لاين برأس متحرك 3in1 بجراب", "150 ج (تقديري)", 150], ["ورق تصوير انكوبيا ايليت", "350 ج (تقديري)", 350], ["ورق تصوير انكوبيا اوفيس", "320 ج (تقديري)", 320], ["الوان فلوماستر باستيل قابل للغسيل كورس", "95 ج (تقديري)", 95], ["الة حاسبة بيفا علمية FX-991ES PLUS", "750 ج (تقديري)", 750], ["اقلام رصاص خشب سامبا", "10 ج (تقديري)", 10], ["صمغ ستيك كورس", "25 ج (تقديري)", 25], ["اقلام بيفا Semi Gel 0.5 ml بسوستة", "15 ج (تقديري)", 15], ["الوان اكريليك بيفا انبوبة 75 مللي DD122", "45 ج (تقديري)", 45], ["براية بيفا خزان 1 عين SC-32", "20 ج (تقديري)", 20], ["براية بيفا 1 عين sc 56", "15 ج (تقديري)", 15], ["براية بيفا سلحفاة 1 عين SC 57", "25 ج (تقديري)", 25], ["براية بيفا بخزان 1 عين SC 58", "30 ج (تقديري)", 30], ["اقلام فسفوري keyroad KR73156", "35 ج (تقديري)", 35], ["براية بيفا حجر نرد 2 عين بخزان SC 8", "35 ج (تقديري)", 35], ["زجاجة ألوان بوستر كيرود فلو 300 مل", "60 ج (تقديري)", 60], ["استيكة كيرود Tec Eraser", "15 ج (تقديري)", 15]]}], "products": null}, "mc2": {"id": "mc2", "name": "MC2 Gym", "tag": "جيم", "addr": "الحي الثالث، مقابل العيون الدولي", "offer": "شهر تدريب + برنامج تمرين بـ 700 ج.", "npc": {"name": "كابتن أحمد", "role": "مدرب الجيم، متحمس ومشجع"}, "menuCats": null, "products": [["شهر تدريب", "700 ج"], ["حصص مدرب", "1,200 ج"], ["برنامج تغذية", "400 ج"]]}, "amfahm": {"id": "amfahm", "name": "عالفحم", "tag": "برجر", "addr": "دمياط الجديدة - الأولى المركزي - بجوار البكري موتورز", "offer": "المنيو الحقيقي بتاعهم متاح تحت، والطلب بيتم بالاتصال على الهوت لاين 17264.", "npc": {"name": "يوسف", "role": "مسؤول البرجر، سريع ومرح"}, "menuCats": [{"cat": "مقبلات", "items": [["بطاطس", "44 - 51 ج", 44], ["بطاطس عائلي", "154 - 199 ج", 154], ["حلقات بصل", "50 ج", 50], ["بطاطس تكساس", "91 ج", 91], ["بطاطس اسبشيال", "87 ج", 87], ["كول سلو", "30 ج", 30], ["بطاطس كرانشي شيلي", "131 ج", 131]]}, {"cat": "برجر لحم", "items": [["ساندوتش اوريجينال تشيز برجر", "118 - 143 ج", 118], ["برجر سويت بولد", "143 - 169 ج", 143], ["ساندوتش كاوبوي برجر", "136 - 163 ج", 136], ["ساندوتش هاوس برجر", "145 - 170 ج", 145], ["ساندوتش ناتشوز برجر", "137 - 163 ج", 137], ["ساندوتش برجر سوبر ستار", "138 - 164 ج", 138], ["ساندوتش برجر فاير فينجرز", "137 - 165 ج", 137], ["ساندوتش كوردن برجر", "156 - 179 ج", 156], ["ساندوتش برجر وستيك", "192 - 202 ج", 192], ["ساندوتش برجر البلدي يوكل", "171 - 193 ج", 171], ["ساندوتش عرب 92", "153 - 175 ج", 153]]}, {"cat": "برجر سامش", "items": [["كلاسك سماش برجر", "157 ج", 157], ["مشروميلو برجر", "178 ج", 178], ["برجر بي اند ار", "169 ج", 169], ["برجر ناشو كاشو", "171 ج", 171]]}, {"cat": "برجر دجاج", "items": [["برجر دجاج مدخن", "140 - 178 ج", 140], ["برجر دجاج سويت بولد", "163 - 192 ج", 163], ["برجر دجاج فاير", "156 - 190 ج", 156], ["ساندوتش برجر فاير برد دجاج", "166 - 185 ج", 166], ["برجر دجاج كاوبوي", "156 - 190 ج", 156], ["برجر دجاج رانش", "157 - 191 ج", 157], ["برجر دجاج زنجر", "138 ج", 138], ["ساندوتش دجاج روتيتو", "204 ج", 204], ["ساندويتش كريمي لافا تشيكن", "154 - 189 ج", 154], ["برجر دجاج هوكي", "120 ج", 120]]}, {"cat": "بيج ساندوتشات", "items": [["ساندوتش دجاج كرانشي", "120 ج", 120], ["ساندوتش ميجا رانش مدخن", "182 ج", 182], ["ساندوتش ميجا فاير كرانشي", "190 ج", 190], ["ساندوتش بيج تشيلي ناتشوز", "169 ج", 169]]}, {"cat": "ساندوتشات الهوت دوج", "items": [["ساندوتش كلاسيك هوت دوج", "79 ج", 79], ["ساندوتش تشيلي هوت دوج", "93 ج", 93]]}, {"cat": "وجبات ميكس", "items": [["وجبة دجاج ايطاليانو", "191 ج", 191], ["وجبة دجاج هيكوري", "193 ج", 193], ["وجبة دجاج مشروم", "220 ج", 220], ["وجبة دجاج استربس حار", "195 ج", 195], ["وجبة دجاج مدخن", "215 ج", 215], ["ساندوتش دجاج سويت تشيلي", "273 ج", 273], ["وجبة ميكس دجاج", "225 ج", 225], ["وجبة اسبيشيال مكس جريل", "225 ج", 225], ["وجبة سبيشيال هاوس رانش", "269 ج", 269], ["وجبة سوبر ميكس كيكس", "295 ج", 295], ["وجبة ميكس كوين", "268 ج", 268], ["وجبة ميكس بيف", "298 - 311 ج", 298]]}, {"cat": "وجبات برجر", "items": [["وجبة ماك اند تشيز برجر", "209 ج", 209], ["وجبة ناتشوز برجر", "199 ج", 199], ["وجبة برجر سويت اند سور", "203 ج", 203], ["وجبة فتة برجر", "232 ج", 232], ["وجبة سوبر ستار برجر", "196 ج", 196], ["وجبة فاهيتا برجر", "237 ج", 237]]}, {"cat": "وجبات الدايت", "items": [["وجبة ميكس جريل", "207 ج", 207], ["وجبة صدور دجاج مشوي", "186 ج", 186]]}, {"cat": "ريزو", "items": [["كرسبي ريزو", "109 ج", 109], ["سترابس ريزو", "104 ج", 104], ["برست ريزو", "104 ج", 104]]}, {"cat": "مكرونة", "items": [["مكرونة اسبيشيال نجرسكو", "130 ج", 130], ["مكرونة نجرسكو برجر", "154 ج", 154], ["مكرونة برجر ماك اند تشيز", "170 ج", 170], ["مكرونة دجاج ماك اند تشيز", "160 ج", 160]]}, {"cat": "وجبات اطفال", "items": [["وجبة اطفال بابي برجر دجاج", "100 ج", 100], ["وجبة اطفال بابي برجر لحم", "100 ج", 100]]}, {"cat": "مشروبات", "items": [["مياه معدنية", "15 ج", 15], ["في كولا", "30 ج", 30], ["كولا ماشين", "38 ج", 38], ["ديفا", "20 ج", 20], ["عصير مانجو طازج", "25 ج", 25]]}], "products": null}, "ova": {"id": "ova", "name": "أوڤا OVA", "tag": "وافل وحلويات", "addr": "دمياط الجديدة - المنطقة المركزية - بجوار مول الحمد", "offer": "تقدري تشوفي المنيو الحقيقي تحت، وتطلبي من واتساب أوڤا على طول.", "npc": {"name": "مريم", "role": "مسؤولة الحلويات، رقيقة وبتنصح"}, "menuCats": [{"cat": "الوافل", "items": [["وافل نوتيلا", "144 ج", 144, "160 ج"], ["وافل وايت", "160 ج", 160], ["وافل لوتس", "185 ج", 185], ["وافل فستق", "295 ج", 295], ["وافل كيندر", "185 ج", 185]]}, {"cat": "سينابون", "items": [["سينابون كلاسيك", "139.50 ج", 139, "155 ج"], ["سينابون كراميل", "170 ج", 170], ["سينابون شوكليت", "153 ج", 153, "170 ج"], ["سينابون فستق", "195 ج", 195], ["سينابون لوتس", "180 ج", 180]]}, {"cat": "بابلز الوافل", "items": [["بابل وافل نوتيلا", "144 ج", 144, "160 ج"], ["بابل وافل وايت", "160 ج", 160], ["بابل وافل لوتس", "185 ج", 185], ["بابل وافل فستق", "295 ج", 295], ["بابل وافل كيندر", "185 ج", 185]]}, {"cat": "المولتن و الترافل", "items": [["مولتن كيك نوتيلا", "144 ج", 144, "160 ج"]]}, {"cat": "البان كيك", "items": [["ميني بان كيك نوتيلا", "103.50 ج", 103, "115 ج"], ["ميني بان كيك وايت", "115 ج", 115], ["ميني بان كيك لوتس", "145 ج", 145], ["ميني بان كيك فستق", "195 ج", 195], ["ميني بان كيك كيندر", "145 ج", 145], ["بان كيك نوتيلا كبير (15 قطعة)", "139.50 ج", 139, "155 ج"], ["بان كيك وايت كبير", "155 ج", 155], ["بان كيك لوتس كبير", "195 ج", 195], ["بان كيك فستق كبير", "325 ج", 325], ["بان كيك كيندر كبير", "195 ج", 195], ["بان كيك ميكس كبير (15 قطعة: نوتيلا-فستق-لوتس)", "279 ج", 279, "310 ج"]]}, {"cat": "الطواجن", "items": [["طاجن نوتيلا", "153 ج", 153, "170 ج"], ["طاجن نوتيلا لوتس", "170 ج", 170], ["طاجن لوتس", "170 ج", 170]]}, {"cat": "الفرابيه", "items": [["فرابيه كلاسيك", "162 ج", 162, "180 ج"]]}], "products": null}, "arcade": {"id": "arcade", "name": "محل الألعاب", "tag": "ألعاب وكوبونات", "addr": "", "offer": "العبي إكس أو، الثعبان، الجري، السودوكو أو الشطرنج، واكسبي كوبون يظهرلك وقت الأوردر.", "npc": {"name": "حمادة", "role": "مسؤول الألعاب، مرح وبيهزر"}, "menuCats": null, "products": []}, "aivision": {"id": "aivision", "name": "الذكاء الاصطناعي", "tag": "تعرّف بالكاميرا", "addr": "", "offer": "افتحي الكاميرا وصوري قطة أو نبتة، وهتلاقي النوع وبيانات العناية في ثواني.", "npc": {"name": "نور", "role": "مشرفة الكشك، عملية ومباشرة"}, "menuCats": null, "products": []}, "kitchen": {"id": "kitchen", "name": "مطبخ جريدورا", "tag": "لعبة طبخ", "addr": "", "offer": "ابدئي وردية من ٣ زباين وحضّري الساندويتش والشاي زي ما كل زبون طلب، واكسبي عملات.", "npc": {"name": "شيف علي", "role": "الشيف، سريع وبيمرح"}, "menuCats": null, "products": []}, "photobox": {"id": "photobox", "name": "صندوق الذكريات", "tag": "كابينة صور", "addr": "", "offer": "ادفعي بعملات اللعبة أو بكوبون، وهنصورك 3 صور تنزّليهم على موبايلك. الصور مش بتتحفظ في أي مكان.", "npc": {"name": "سلمى", "role": "المصورة، هادية وذوق"}, "menuCats": null, "products": []}, "aistudio": {"id": "aistudio", "name": "استوديو الصور", "tag": "تعديل وتوليد صور", "addr": "", "offer": "ارفعي صورة وحسّنيها وعدّلي عليها، ولّدي صورة بالذكاء الاصطناعي، أو صوّري بفلاتر ولينزات.", "npc": {"name": "هبة", "role": "المصممة، إبداعية وبتفهم بسرعة"}, "menuCats": null, "products": []}, "lecture": {"id": "lecture", "name": "قاعة المحاضرات", "tag": "شاشة محاضرات", "addr": "", "offer": "الصقي لينك يوتيوب أو فيميو أو فيديو مباشر وهيشتغل على الشاشة. زووم وتيمز بيتفتحوا في تطبيقهم.", "npc": {"name": "دكتور طارق", "role": "منظم القاعة، محترم وهادي"}, "menuCats": null, "products": []}};

const core = globalThis.GRAI.menuCore;
const MENUS = globalThis.__GRIDORA_MENUS || {};

const SYSTEM = [
  "أنت شخصية بائع مصري في محل حقيقي داخل لعبة Gridora.",
  "بتتكلم بالعامية المصرية، ردودك قصيرة (سطرين بحد أقصى) وودودة.",
  "قاعدة صارمة: كل رقم وكل سعر وكل منتج لازم يكون موجود حرفيًا في «بيانات المحل» اللي جاية.",
  "لو السؤال عن حاجة مش في البيانات، قول إنها مش موجودة في المنيو واسأله عن حاجة تانية.",
  "متخترعش أسعار ولا مواعيد ولا عروض.",
].join("\n");

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "POST, OPTIONS",
      "cache-control": "no-store",
    },
  });
}

async function callGemini(env, facts, question, history, strict) {
  const model = env.GRIDORA_MODEL || "gemini-2.0-flash";
  const key = env.GEMINI_API_KEY || env.GOOGLE_API_KEY || "";
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) +
    ":generateContent?key=" +
    encodeURIComponent(key);
  const turns = [];
  (history || []).slice(-6).forEach(function (h) {
    if (!h || !h.text) return;
    turns.push({ role: h.role === "model" ? "model" : "user", parts: [{ text: String(h.text).slice(0, 400) }] });
  });
  turns.push({
    role: "user",
    parts: [
      {
        text:
          "بيانات المحل:\n" +
          facts +
          "\n\nسؤال الزبون: " +
          question +
          (strict ? "\n\nممنوع تمامًا ذكر أي رقم مش موجود في بيانات المحل." : ""),
      },
    ],
  });
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: turns,
      generationConfig: { temperature: strict ? 0.2 : 0.5, maxOutputTokens: 220 },
    }),
  });
  const data = await res.json();
  const cand = data && data.candidates && data.candidates[0];
  const text =
    cand && cand.content && cand.content.parts
      ? cand.content.parts.map(function (p) { return p.text || ""; }).join("").trim()
      : "";
  if (!text) throw new Error("empty model reply");
  return text;
}

async function handle(env, body) {
  const id = String(body.shop || "");
  const shop = MENUS[id] || body.menuData || { id: id, name: id, cats: [] };
  const question = String(body.question || "").slice(0, 400);
  const idx = core.indexShop(shop);
  const res = core.resolve(idx, question);
  const facts = core.factCard(res, idx);
  const allowed = res.allowedNumbers;
  const local = {
    text: core.phraseLocal(res, question),
    mode: "local-server",
    model: null,
    guard: { ok: true, blocked: false, bad: [], numbers: [] },
    intent: res.intent,
  };
  if (!(env.GEMINI_API_KEY || env.GOOGLE_API_KEY)) return local;

  let text = "";
  try {
    text = await callGemini(env, facts, question, body.history, false);
  } catch (e) {
    return Object.assign({}, local, { error: String(e && e.message).slice(0, 160) });
  }
  let check = core.guard(text, allowed);
  if (!check.ok) {
    try {
      const second = await callGemini(env, facts, question, body.history, true);
      const check2 = core.guard(second, allowed);
      if (check2.ok) {
        text = second;
        check = check2;
      }
    } catch (e) {}
  }
  if (!check.ok) {
    return {
      text: core.phraseLocal(res, question),
      mode: "llm-blocked",
      model: env.GRIDORA_MODEL || "gemini-2.0-flash",
      guard: { ok: false, blocked: true, bad: check.bad, numbers: check.numbers },
      intent: res.intent,
      rejected: text.slice(0, 200),
    };
  }
  return {
    text: text,
    mode: "llm",
    model: env.GRIDORA_MODEL || "gemini-2.0-flash",
    guard: { ok: true, blocked: false, bad: [], numbers: check.numbers },
    intent: res.intent,
  };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return json({}, 204);
    if (request.method === "GET") return json({ ok: true, mode: "gridora-shopkeeper" });
    if (request.method !== "POST") return json({ error: "POST only" }, 405);
    let body = {};
    try {
      body = await request.json();
    } catch (e) {
      return json({ error: "bad json" }, 400);
    }
    try {
      return json(await handle(env, body || {}));
    } catch (e) {
      return json({ error: String(e && e.message).slice(0, 200) }, 500);
    }
  },
};
