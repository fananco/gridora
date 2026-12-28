/* Gridora — In-game Arcade Hub (all classic & AI games open INSIDE Gridora, zero external tabs).
   All games run locally offline with built-in AI engines (Minimax/Negamax + alpha-beta pruning). */
(function () {
  if (window.__grClassicArcade) return;
  window.__grClassicArcade = 1;

  // [id, title, emoji, hasLocalAI]
  var GAMES = [
    ["xo", "إكس أو — Minimax", "🧠", 1],
    ["connect4", "أربعة في صف — Alpha-Beta", "🔴", 1],
    ["pacman", "باك مان", "🟡", 0],
    ["zuma", "زوما", "🔮", 0],
    ["goldminer", "منقّب الذهب", "⛏️", 0],
    ["dinerdash", "دينر داش", "🍽️", 0],
    ["cakemania", "كيك مانيا", "🎂", 0],
    ["towerbloxx", "برج الطوب", "🏗️", 0],
    ["icytower", "برج التلج", "🧊", 0],
    ["feedingfrenzy", "أكلي السمك", "🐠", 0],
    ["temple-run", "تمبل ران", "🏃", 0],
    ["mortal-kombat", "مورتال كومبات", "🥊", 1]
  ];

  function gameUrl(id) { return "./games/" + encodeURIComponent(id) + ".html?embed=1&v=p11"; }

  var activeOverlay = null;

  function hideInnerBack(fr, closeFn) {
    try {
      var doc = fr.contentDocument || (fr.contentWindow && fr.contentWindow.document);
      if (!doc) return;
      var back = doc.getElementById("gridora-back");
      if (back) back.style.display = "none";
      var overBack = doc.getElementById("bOverBack");
      if (overBack && !overBack.__grHooked) {
        overBack.__grHooked = 1;
        overBack.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          closeFn();
        }, true);
      }
      var links = doc.querySelectorAll('a[href*="place=arcade"],a[href="../"],a[href="../index.html"]');
      for (var i = 0; i < links.length; i++) {
        var a = links[i];
        if (a.__grHooked) continue;
        a.__grHooked = 1;
        a.style.display = "none";
        a.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          closeFn();
        }, true);
      }
    } catch (e) {}
  }

  function openInGame(desk, spec) {
    if (activeOverlay && activeOverlay.parentNode) {
      activeOverlay.parentNode.removeChild(activeOverlay);
      activeOverlay = null;
    }
    var prevDisplay = desk ? desk.style.display : "";
    var wrap = document.createElement("div");
    wrap.setAttribute("data-ai-game", spec.id);
    wrap.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100dvh;z-index:2147483600;background:#080a0e;" +
      "display:flex;flex-direction:column;direction:rtl;overflow:hidden";

    var bar = document.createElement("div");
    bar.style.cssText =
      "display:flex;align-items:center;gap:8px;padding:8px 12px;padding-top:max(8px,env(safe-area-inset-top));" +
      "background:#101623;border-bottom:1px solid #263244;flex:0 0 auto;min-height:50px;box-sizing:border-box";

    var back = document.createElement("button");
    back.type = "button";
    back.setAttribute("data-ai-back", "1");
    back.textContent = "→ رجوع للألعاب";
    back.style.cssText =
      "border:2px solid #7fd6c4;background:rgba(9,22,20,.93);color:#dcfff6;border-radius:18px;" +
      "padding:7px 13px;font-family:inherit;font-weight:800;font-size:13px;cursor:pointer;flex:0 0 auto;white-space:nowrap";

    var ttl = document.createElement("div");
    ttl.textContent = spec.title;
    ttl.style.cssText = "font-weight:900;font-size:13.5px;color:#e6d9ff;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";

    var badge = document.createElement("span");
    badge.textContent = spec.ai ? "ذكاء محلي • بدون نت" : "يعمل بدون نت";
    badge.style.cssText =
      "font-size:10.5px;font-weight:800;color:#bff6ea;background:rgba(127,214,196,.12);" +
      "border:1px solid rgba(127,214,196,.4);border-radius:999px;padding:3px 9px;white-space:nowrap;flex:0 0 auto";

    bar.appendChild(back);
    bar.appendChild(ttl);
    bar.appendChild(badge);

    var fr = document.createElement("iframe");
    fr.src = spec.url;
    fr.setAttribute("allow", "autoplay; fullscreen");
    fr.setAttribute("title", spec.title);
    fr.style.cssText = "flex:1;width:100%;height:100%;border:0;display:block;background:#0c1119";

    wrap.appendChild(bar);
    wrap.appendChild(fr);
    document.body.appendChild(wrap);
    if (desk) desk.style.display = "none";
    activeOverlay = wrap;

    var winAwarded = false;
    var winBanner = null;
    var checkTimers = [];

    function onMsg(ev) {
      if (ev.source !== fr.contentWindow || !ev.data) return;
      if (ev.data.gridoraCloseGame || ev.data.gridoraCloseVenue) {
        close();
        return;
      }
      if (ev.data.gridoraWin && !winAwarded) {
        winAwarded = true;
        try {
          var A = window.__city && window.__city.arcadeApi;
          if (A && (A.winInto || A.winNow)) {
            winBanner = document.createElement("div");
            winBanner.style.cssText =
              "position:fixed;inset:0;z-index:2147483610;background:rgba(0,0,0,.68);display:flex;align-items:center;" +
              "justify-content:center;padding:16px;direction:rtl";
            var card = document.createElement("div");
            card.style.cssText =
              "background:#141a28;color:#fff;border:1px solid #466e69;border-radius:20px;padding:14px 12px 18px;width:min(380px,94%);" +
              "display:flex;flex-direction:column;align-items:center;box-shadow:0 24px 60px rgba(0,0,0,.7)";
            winBanner.appendChild(card);
            document.body.appendChild(winBanner);
            var closeWin = function () {
              if (winBanner && winBanner.parentNode) winBanner.parentNode.removeChild(winBanner);
              winBanner = null;
              winAwarded = false;
            };
            if (A.winInto) A.winInto(card, spec.title, closeWin);
            else A.winNow(spec.title);
            var doneBtn = document.createElement("button");
            doneBtn.type = "button";
            doneBtn.textContent = "كمّل لعب";
            doneBtn.style.cssText =
              "margin-top:10px;border:1px solid #7fd6c4;border-radius:12px;padding:9px 20px;background:#10262a;color:#dcfff6;" +
              "font-family:inherit;font-weight:800;font-size:13.5px;cursor:pointer";
            doneBtn.onclick = closeWin;
            card.appendChild(doneBtn);
          }
        } catch (e) {}
      }
    }

    function onKey(ev) {
      if (ev.key === "Escape") close();
    }

    function close() {
      for (var t = 0; t < checkTimers.length; t++) clearTimeout(checkTimers[t]);
      window.removeEventListener("message", onMsg);
      window.removeEventListener("keydown", onKey);
      if (winBanner && winBanner.parentNode) winBanner.parentNode.removeChild(winBanner);
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      if (activeOverlay === wrap) activeOverlay = null;
      if (desk) desk.style.display = prevDisplay;
    }

    fr.addEventListener("load", function () {
      hideInnerBack(fr, close);
      checkTimers.push(setTimeout(function () { hideInnerBack(fr, close); }, 250));
      checkTimers.push(setTimeout(function () { hideInnerBack(fr, close); }, 900));
    });
    window.addEventListener("message", onMsg);
    window.addEventListener("keydown", onKey);
    back.addEventListener("click", close);
  }

  function buildSection(desk) {
    var box = document.createElement("div");
    box.setAttribute("data-classic", "1");
    box.style.cssText = "margin-top:14px";
    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;gap:8px;margin:4px 0 9px";
    head.innerHTML =
      '<span style="height:1px;flex:1;background:#3a4150"></span>' +
      '<span style="font-weight:900;font-size:12.5px;color:#ffd166;white-space:nowrap">🕹️ ألعاب كلاسيكية وذكاء محلي</span>' +
      '<span style="height:1px;flex:1;background:#3a4150"></span>';
    box.appendChild(head);

    var grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px";
    for (var i = 0; i < GAMES.length; i++) {
      (function (g) {
        var b = document.createElement("button");
        b.type = "button";
        b.setAttribute("data-game", g[0]);
        b.style.cssText =
          "display:flex;align-items:center;gap:8px;padding:10px;border-radius:12px;border:1px solid " +
          (g[3] ? "#466e69" : "#3a4150") +
          ";background:" + (g[3] ? "#132325" : "#161c26") +
          ";color:#fff;font-family:inherit;font-weight:800;font-size:12px;line-height:1.3;cursor:pointer;" +
          "text-align:right;box-sizing:border-box;min-height:48px;width:100%";
        b.innerHTML =
          '<span style="font-size:19px;line-height:1;flex:0 0 auto">' + g[2] + "</span>" +
          '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">' + g[1] + "</span>";
        b.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          openInGame(desk, { id: g[0], url: gameUrl(g[0]), title: g[1], ai: !!g[3] });
        });
        grid.appendChild(b);
      })(GAMES[i]);
    }
    box.appendChild(grid);
    var note = document.createElement("div");
    note.style.cssText = "font-size:10.5px;opacity:.65;line-height:1.7;margin-top:8px;color:#bff6ea";
    note.textContent = "كل الألعاب بتشتغل جوه جريدورا مباشرة ومن غير أي موقع خارجي — مع خوارزميات ذكاء محلي (Minimax / Alpha-Beta) شغالة بدون نت.";
    box.appendChild(note);
    return box;
  }

  function injectInto(el) {
    if (!el || el.querySelector("[data-classic]")) return;
    var sec = buildSection(el);
    var list = el.querySelector("[data-list]");
    if (list && list.parentNode === el) el.insertBefore(sec, list.nextSibling);
    else el.appendChild(sec);
  }

  /* Guard hub briefly so closing the shop intro card never accidentally launches a game. */
  var HUB_ARM_MS = 600;
  function guardHub(el) {
    var list = el.querySelector("[data-list]");
    if (!list || list.getAttribute("data-gr-guard") === "1") return;
    list.setAttribute("data-gr-guard", "1");
    var armedAt = Date.now();
    list.addEventListener("click", function (e) {
      if (Date.now() - armedAt < HUB_ARM_MS) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
  }

  function routeHub(el) {
    var list = el.querySelector("[data-list]");
    if (!list || list.getAttribute("data-gr-route") === "1") return;
    list.setAttribute("data-gr-route", "1");
    list.addEventListener("click", function (e) {
      var btn = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!btn || !list.contains(btn)) return;
      if (/إكس\s*أو/.test(btn.innerText || "")) {
        e.preventDefault();
        e.stopPropagation();
        openInGame(el, { id: "xo", url: gameUrl("xo"), title: "إكس أو — Minimax", ai: true });
        return;
      }
      setTimeout(function () { isolateGame(el); }, 0);
    }, true);
  }

  function isolateGame(desk) {
    var root = (desk.closest && desk.closest(".sh-desk")) || desk;
    var frame = root.querySelector("iframe") || document.querySelector("iframe");
    if (!frame) return;
    /* Built-in street.js games already mount inside a fullscreen overlay with
       their own top "↩ رجوع للمحل" header bar; hiding siblings hid that button. */
    if (frame.closest && frame.closest(".gr-b")) return;
    if (!root.contains(frame)) root = document.body;
    var hidden = [];
    var node = frame;
    while (node && node !== root) {
      var parent = node.parentNode;
      if (!parent) break;
      var sibs = [].slice.call(parent.children);
      for (var i = 0; i < sibs.length; i++) {
        var c = sibs[i];
        if (c === node || c.style.display === "none") continue;
        if (c.querySelector && c.querySelector('[data-close],a[href*="place=arcade"]')) continue;
        hidden.push(c);
        c.style.display = "none";
      }
      node = parent;
    }
    if (!hidden.length) return;
    var iv = setInterval(function () {
      if (root.contains(frame)) return;
      clearInterval(iv);
      for (var j = 0; j < hidden.length; j++) hidden[j].style.display = "";
    }, 400);
  }

  function patchArcade() {
    var api = window.__city;
    if (!api || !api.arcadeApi) return false;
    var A = api.arcadeApi;
    if (A.__grClassicWrapped) return true;
    var orig = A.renderHub;
    if (typeof orig !== "function") return false;
    A.renderHub = function (el, opts) {
      var out = orig.apply(this, arguments);
      try { injectInto(el); } catch (e) {}
      try { guardHub(el); } catch (e) {}
      try { routeHub(el); } catch (e) {}
      return out;
    };
    A.__grClassicWrapped = 1;
    return true;
  }

  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    if (patchArcade() || tries > 240) clearInterval(iv);
  }, 250);

  function deepLink() {
    var q = "";
    try { q = String(location.search || ""); } catch (e) { return; }
    var m = /[?&](?:place|shop)=([A-Za-z0-9_-]+)/.exec(q);
    if (!m) return;
    var want = m[1];
    var n = 0;
    var iv2 = setInterval(function () {
      n++;
      var api = window.__city;
      var ok = false;
      try {
        var lst = api && api.shops;
        ok = !!(lst && lst.some && lst.some(function (s) { return s && s.id === want; }));
      } catch (e) {}
      if (ok) {
        clearInterval(iv2);
        try { api.enter(want); } catch (e) {}
        try { history.replaceState(null, "", location.pathname); } catch (e) {}
      } else if (n > 240) clearInterval(iv2);
    }, 250);
  }
  deepLink();
})();
