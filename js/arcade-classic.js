/* Gridora — قسم الألعاب الكلاسيكية جوه محل الألعاب + فتح المحل من لينك مباشر */
(function () {
  if (window.__grClassicArcade) return;
  window.__grClassicArcade = 1;

  var GAMES = [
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

  function gameUrl(id) { return "https://" + id + ".sharena-afnan.workers.dev/"; }

  function openGame(id) {
    var u = gameUrl(id);
    var w = null;
    try { w = window.open(u, "_blank"); } catch (e) {}
    if (!w) { try { location.href = u; } catch (e2) {} }
  }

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
        var b = document.createElement("button");
        b.type = "button";
        b.setAttribute("data-game", g[0]);
        b.style.cssText = "display:flex;align-items:center;gap:8px;padding:10px;border-radius:12px;border:1px solid #3a4150;background:#161c26;color:#fff;font-family:inherit;font-weight:800;font-size:12.5px;line-height:1.3;cursor:pointer;text-align:right;min-height:46px";
        b.innerHTML = '<span style="font-size:19px;line-height:1">' + g[2] + '</span><span style="flex:1;min-width:0">' + g[1] + '</span>';
        b.addEventListener("click", function (ev) { ev.preventDefault(); ev.stopPropagation(); openGame(g[0]); });
        grid.appendChild(b);
      })(GAMES[i]);
    }
    box.appendChild(grid);
    var note = document.createElement("div");
    note.style.cssText = "font-size:10.5px;opacity:.55;line-height:1.7;margin-top:8px";
    note.textContent = "\u0627\u0644\u0623\u0644\u0639\u0627\u0628 \u0628\u062A\u0641\u062A\u062D \u0641\u064A \u062A\u0627\u0628 \u062C\u062F\u064A\u062F. \u0627\u0631\u062C\u0639\u064A \u0645\u0646 \u0632\u0631\u0627\u0631 \u00AB\uD83C\uDFD9\uFE0F \u0627\u0631\u062C\u0639\u064A \u0644\u0644\u0639\u0628\u0629\u00BB \u062C\u0648\u0647 \u0627\u0644\u0644\u0639\u0628\u0629 \u0648\u062A\u0631\u062C\u0639\u064A \u0647\u0646\u0627 \u0639\u0644\u0649 \u0637\u0648\u0644.";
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
