/* Gridora — قسم الألعاب الكلاسيكية جوه محل الألعاب + فتح المحل من لينك مباشر */
(function () {
  if (window.__grClassicArcade) return;
  window.__grClassicArcade = 1;

  var GAMES = [
    ["xo", "\u0625\u0643\u0633 \u0623\u0648 \u2014 \u0630\u0643\u0627\u0621 \u0645\u062D\u0644\u064A", "\uD83E\uDDE0"],
    ["pacman", "\u0628\u0627\u0643 \u0645\u0627\u0646", "\uD83D\uDFE1"],
    ["zuma", "\u0632\u0648\u0645\u0627", "\uD83D\uDD2E"],
    ["goldminer", "\u0645\u0646\u0642\u0651\u0628 \u0627\u0644\u0630\u0647\u0628", "\u26CF\uFE0F"],
    ["dinerdash", "\u062F\u064A\u0646\u0631 \u062F\u0627\u0634", "\uD83C\uDF7D\uFE0F"],
    ["cakemania", "\u0643\u064A\u0643 \u0645\u0627\u0646\u064A\u0627", "\uD83C\uDF82"],
    ["towerbloxx", "\u0628\u0631\u062C \u0627\u0644\u0637\u0648\u0628", "\uD83C\uDFD7\uFE0F"],
    ["icytower", "\u0628\u0631\u062C \u0627\u0644\u062A\u0644\u062C", "\uD83E\uDDCA"],
    ["feedingfrenzy", "\u0623\u0643\u0644\u064A \u0627\u0644\u0633\u0645\u0643", "\uD83D\uDC20"],
    ["temple-run", "\u062A\u0645\u0628\u0644 \u0631\u0627\u0646", "\uD83C\uDFC3"],
    ["mortal-kombat", "\u0645\u0648\u0631\u062A\u0627\u0644 \u0643\u0648\u0645\u0628\u0627\u062A", "\uD83E\uDD4A"]
  ];

  function gameUrl(id) { return "./games/" + id + ".html"; }

  function buildSection() {
    var box = document.createElement("div");
    box.setAttribute("data-classic", "1");
    box.style.cssText = "margin-top:14px";
    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;gap:8px;margin:4px 0 9px";
    head.innerHTML = '<span style="height:1px;flex:1;background:#3a4150"></span><span style="font-weight:900;font-size:12.5px;color:#ffd166;white-space:nowrap">\uD83D\uDD79\uFE0F \u0623\u0644\u0639\u0627\u0628 \u0643\u0644\u0627\u0633\u064A\u0643\u064A\u0629</span><span style="height:1px;flex:1;background:#3a4150"></span>';
    box.appendChild(head);
    var grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px";
    for (var i = 0; i < GAMES.length; i++) {
      (function (g) {
        var b = document.createElement("a");
        b.href = gameUrl(g[0]);
        b.target = "_blank";
        b.rel = "noopener";
        b.setAttribute("data-game", g[0]);
        b.style.cssText = "display:flex;align-items:center;gap:8px;padding:10px;border-radius:12px;border:1px solid #3a4150;background:#161c26;color:#fff;font-family:inherit;font-weight:800;font-size:12.5px;line-height:1.3;cursor:pointer;text-align:right;text-decoration:none;box-sizing:border-box;min-height:46px";
        b.innerHTML = '<span style="font-size:19px;line-height:1">' + g[2] + '</span><span style="flex:1;min-width:0">' + g[1] + '</span>';
        grid.appendChild(b);
      })(GAMES[i]);
    }
    box.appendChild(grid);
    var note = document.createElement("div");
    note.style.cssText = "font-size:10.5px;opacity:.55;line-height:1.7;margin-top:8px";
    note.textContent = "كل لعبة بتفتح في صفحة لوحدها. زر «العودة للمحل» بيرجعك لمحل الألعاب في جريدورا.";
    box.appendChild(note);
    return box;
  }

  function injectInto(el) {
    if (!el || el.querySelector("[data-classic]")) return;
    var sec = buildSection();
    var list = el.querySelector("[data-list]");
    if (list && list.parentNode === el) el.insertBefore(sec, list.nextSibling);
    else el.appendChild(sec);
  }

  /* Gridora AI — fix 1: the hub never starts a game by itself.
     Tapping away the shop's intro card can land on the first game row, so the
     list ignores taps for a moment after it is drawn, and nothing here ever
     calls a game on its own. */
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

  /* Gridora AI — fix 2: the hub's XO row opens the local AI board
     (minimax + alpha-beta, four levels) instead of the old in-game board. */
  var AI_GAMES = { xo: { url: "./games/xo.html", title: "إكس أو — ذكاء محلي" } };

  function openAiGame(desk, id) {
    var spec = AI_GAMES[id];
    if (!spec) return;
    var prev = desk.style.display;
    var wrap = document.createElement("div");
    wrap.setAttribute("data-ai-game", id);
    wrap.style.cssText = "position:fixed;inset:0;z-index:2147483600;background:#080a0e;display:flex;flex-direction:column;direction:rtl";
    var bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;gap:10px;padding:10px 12px;background:#101623;border-bottom:1px solid #232a33;flex:0 0 auto";
    var back = document.createElement("button");
    back.type = "button";
    back.setAttribute("data-ai-back", "1");
    back.textContent = "→ رجوع للألعاب";
    back.style.cssText = "border:2px solid #7fd6c4;background:rgba(9,22,20,.93);color:#dcfff6;border-radius:20px;padding:8px 14px;font-family:inherit;font-weight:800;font-size:13px;cursor:pointer;flex:0 0 auto";
    var ttl = document.createElement("div");
    ttl.textContent = spec.title;
    ttl.style.cssText = "font-weight:900;font-size:14px;color:#e6d9ff";
    bar.appendChild(back);
    bar.appendChild(ttl);
    var fr = document.createElement("iframe");
    fr.src = spec.url;
    fr.setAttribute("allow", "autoplay");
    fr.setAttribute("title", spec.title);
    fr.style.cssText = "flex:1;width:100%;border:0;display:block;background:#0c1119";
    wrap.appendChild(bar);
    wrap.appendChild(fr);
    document.body.appendChild(wrap);
    desk.style.display = "none";
    back.addEventListener("click", function () {
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      desk.style.display = prev;
    });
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
        openAiGame(el, "xo");
        return;
      }
      setTimeout(function () { isolateGame(el); }, 0);
    }, true);
  }

  /* Gridora AI — fix 3: a chosen game fills the screen on its own and its
     back button brings the list back. */
  function isolateGame(desk) {
    var root = (desk.closest && desk.closest(".sh-desk")) || desk;
    var frame = root.querySelector("iframe") || document.querySelector("iframe");
    if (!frame) return;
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
      try { var lst = api && api.shops; ok = !!(lst && lst.some && lst.some(function (s) { return s && s.id === want; })); } catch (e) {}
      if (ok) {
        clearInterval(iv2);
        try { api.enter(want); } catch (e) {}
        try { history.replaceState(null, "", location.pathname); } catch (e) {}
      } else if (n > 240) clearInterval(iv2);
    }, 250);
  }
  deepLink();
})();
