/* Gridora — Interactive Shop Experience (#2).
   Turns entering a shop into an interactive floor:
     · 4 Tables (sit down -> waiter walks over and brings the menu)
     · Cashier counter (tap to open menu & order directly)
     · Chef station (live order preparation indicator)
   Enabled by default with a toggle inside the "حسابي" modal so users can
   switch between the interactive floor and the classic direct interface anytime. */
(function (root) {
  "use strict";

  var KEY = "gridora-shop-exp-v1";

  function isEnabled() {
    try {
      var v = root.localStorage.getItem(KEY);
      return v === null ? true : v === "1";
    } catch (e) {
      return true;
    }
  }

  function setEnabled(on) {
    try {
      root.localStorage.setItem(KEY, on ? "1" : "0");
    } catch (e) {}
    syncUI();
    updateToggleUI();
  }

  var state = {
    spot: "entry",   // "entry" | "cashier" | "chef" | "table-1".."table-4"
    waiterMsg: "",
    waiterBusy: false,
    minimized: false,
    chefStatus: "جاهز للطلب",
    timer: null,
  };

  var bar = null;

  function backdropOpen() {
    var bs = document.querySelectorAll(".gr-backdrop");
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (!b.getClientRects().length) continue;
      var cs = getComputedStyle(b);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
      return true;
    }
    return false;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function ensureStyles() {
    if (document.getElementById("gr-shop-exp-css")) return;
    var s = document.createElement("style");
    s.id = "gr-shop-exp-css";
    s.textContent =
      "#gr-sexp{position:fixed;left:50%;transform:translateX(-50%);bottom:196px;z-index:2147482600;" +
      "width:min(510px,calc(100vw - 140px));box-sizing:border-box;direction:rtl;" +
      "background:rgba(12,18,28,.94);border:1px solid rgba(127,214,196,.38);border-radius:16px;" +
      "padding:8px 10px;color:#edf9f6;font-family:Cairo,system-ui,sans-serif;" +
      "box-shadow:0 16px 36px -18px #000;display:none}" +
      "#gr-sexp.min{width:auto;padding:0;background:none;border:0;box-shadow:none}" +
      "#gr-sexp .sx-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}" +
      "#gr-sexp .sx-title{font-size:12px;font-weight:900;color:#9ff0d8}" +
      "#gr-sexp .sx-btn{all:unset;cursor:pointer;padding:3px 9px;border-radius:9px;" +
      "background:rgba(255,255,255,.09);color:#e6f7f3;font-size:11px;font-weight:800}" +
      "#gr-sexp .sx-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:5px}" +
      "#gr-sexp .sx-spot{all:unset;cursor:pointer;display:flex;flex-direction:column;align-items:center;" +
      "justify-content:center;gap:2px;padding:5px 3px;border-radius:10px;text-align:center;" +
      "border:1px solid #2b3c4b;background:#15202b;color:#dceef0;font-size:10.5px;font-weight:800;" +
      "transition:transform .1s,border-color .15s,background .15s}" +
      "#gr-sexp .sx-spot:active{transform:scale(.95)}" +
      "#gr-sexp .sx-spot.on{border-color:#7fd6c4;background:#133834;color:#d6fff4}" +
      "#gr-sexp .sx-spot i{font-style:normal;font-size:16px;line-height:1}" +
      "#gr-sexp .sx-msg{margin-top:6px;padding:6px 9px;border-radius:10px;background:rgba(127,214,196,.12);" +
      "border:1px solid rgba(127,214,196,.28);font-size:11.5px;line-height:1.45;display:flex;flex-wrap:wrap;" +
      "align-items:center;justify-content:space-between;gap:6px}" +
      "#gr-sexp .sx-acts{display:flex;gap:6px;flex-wrap:wrap}" +
      "#gr-sexp .sx-act{all:unset;cursor:pointer;padding:4px 9px;border-radius:8px;font-size:11px;" +
      "font-weight:900;background:#7fd6c4;color:#081613}" +
      "#gr-sexp .sx-act.alt{background:#233242;color:#e6f7f3;border:1px solid #3c5165}" +
      "#gr-sexp .sx-pill{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;" +
      "height:34px;padding:0 12px;border-radius:17px;border:1.5px solid #7fd6c4;" +
      "background:rgba(9,22,20,.94);color:#dcfff6;font-size:12px;font-weight:900;" +
      "box-shadow:0 8px 18px -10px #000}" +
      "body[data-gr-mode='intro'] #gr-sexp,body[data-gr-mode='city'] #gr-sexp{display:none!important}" +
      "body:has(.sh-menu[style*='display: block']) #gr-sexp," +
      "body:has(.sh-menu[style*='display:block']) #gr-sexp{left:calc(50% + 54px);width:min(430px,max(240px,calc(100vw - 836px)))}" +
      "@media(max-width:640px){" +
      "#gr-sexp{left:50%;bottom:140px;width:calc(100vw - 16px);padding:7px 8px;border-radius:14px}" +
      "#gr-sexp .sx-grid{grid-template-columns:repeat(3,1fr);gap:4px}" +
      "#gr-sexp .sx-spot{padding:4px 3px;font-size:10px}" +
      "#gr-sexp .sx-spot i{font-size:15px}" +
      "#gr-sexp .sx-msg{margin-top:5px;padding:5px 8px;font-size:11px}" +
      "body:has(.sh-menu[style*='display: block']) #gr-sexp," +
      "body:has(.sh-menu[style*='display:block']) #gr-sexp{display:none!important}" +
      "}";
    document.head.appendChild(s);
  }

  function positionBar() {
    if (!bar || bar.style.display === "none") return;
    if (root.innerWidth > 640) {
      bar.style.bottom = "";
      return;
    }
    var ask = document.querySelector(".sh-ask");
    if (ask && ask.getClientRects().length) {
      var cs = getComputedStyle(ask);
      if (cs.display !== "none" && cs.visibility !== "hidden") {
        var r = ask.getBoundingClientRect();
        if (r.height > 0 && r.top > 120) {
          bar.style.bottom = Math.max(10, Math.round(root.innerHeight - r.top + 8)) + "px";
          return;
        }
      }
    }
    bar.style.bottom = "10px";
  }

  function openShopMenu() {
    var btn = document.querySelector("[data-menu]");
    var menu = document.querySelector(".sh-menu");
    if (menu && getComputedStyle(menu).display !== "none") return;
    if (btn) btn.click();
    else if (menu) menu.style.display = "block";
  }

  function focusChat() {
    var inp = document.querySelector(".sh-ask [data-in]");
    var ask = document.querySelector(".sh-ask");
    if (ask) ask.style.display = "block";
    if (inp) {
      try { inp.focus(); } catch (e) {}
    }
  }

  function selectSpot(id) {
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    state.spot = id;

    if (id === "cashier") {
      state.waiterBusy = false;
      state.waiterMsg = "أنت عند الكاشير الآن — تقدر تطلب مباشرة أو تسأل عن أي صنف.";
      renderBar();
      openShopMenu();
      return;
    }

    if (id === "chef") {
      state.waiterBusy = false;
      state.waiterMsg = "👨‍🍳 ركن الشيف: " + state.chefStatus + ". أول ما تختار طلبك هيبدأ تجهيزه هنا فورًا!";
      renderBar();
      return;
    }

    if (id.indexOf("table-") === 0) {
      var num = id.replace("table-", "");
      state.waiterBusy = true;
      state.waiterMsg = "🪑 قعدت على ترابيزة " + num + "… الجارسون جاي لك بالمنيو حالا.";
      renderBar();
      state.timer = setTimeout(function () {
        state.timer = null;
        state.waiterBusy = false;
        state.waiterMsg = "🧑‍🍳 الجارسون على ترابيزة " + num + ": نوّرتنا! المنيو معاك، تحب أساعدك في الطلب؟";
        renderBar();
      }, 650);
    }
  }

  function triggerOrderCooking(itemName) {
    state.chefStatus = "🔥 جاري تحضير " + (itemName || "طلبك");
    if (state.spot === "chef" || bar) renderBar();
    setTimeout(function () {
      state.chefStatus = "✅ طلبك جاهز بالهنا والشفا!";
      renderBar();
    }, 3500);
  }

  function renderBar() {
    if (!bar) return;
    if (state.minimized) {
      bar.className = "min";
      bar.innerHTML = '<button type="button" class="sx-pill" data-sx-open>🪑 الصالة والترابيزات</button>';
      var ob = bar.querySelector("[data-sx-open]");
      if (ob) ob.addEventListener("click", function (ev) { ev.stopPropagation(); state.minimized = false; renderBar(); });
      return;
    }

    bar.className = "";
    var spots = [
      ["chef", "👨‍🍳", "الشيف"],
      ["cashier", "🧾", "الكاشير"],
      ["table-1", "🪑", "ترابيزة 1"],
      ["table-2", "🪑", "ترابيزة 2"],
      ["table-3", "🪑", "ترابيزة 3"],
      ["table-4", "🪑", "ترابيزة 4"],
    ];

    var grid = spots
      .map(function (sp) {
        return (
          '<button type="button" class="sx-spot ' + (state.spot === sp[0] ? "on" : "") + '" data-sx="' + sp[0] + '">' +
          "<i>" + sp[1] + "</i><span>" + sp[2] + "</span></button>"
        );
      })
      .join("");

    var msgHtml = state.waiterMsg
      ? '<div class="sx-msg"><span>' + esc(state.waiterMsg) + "</span>" +
        (state.waiterBusy
          ? ""
          : '<span class="sx-acts">' +
            '<button type="button" class="sx-act" data-sx-menu>افتح المنيو</button>' +
            '<button type="button" class="sx-act alt" data-sx-chat>اسأل المساعد</button>' +
            "</span>") +
        "</div>"
      : "";

    bar.innerHTML =
      '<div class="sx-head">' +
      '<span class="sx-title">تجربة المحل التفاعلية · اختار مكانك</span>' +
      '<button type="button" class="sx-btn" data-sx-min>تصغير</button>' +
      "</div>" +
      '<div class="sx-grid">' + grid + "</div>" +
      msgHtml;

    bar.querySelectorAll("[data-sx]").forEach(function (b) {
      b.addEventListener("click", function (ev) {
        ev.stopPropagation();
        selectSpot(b.getAttribute("data-sx"));
      });
    });
    var minBtn = bar.querySelector("[data-sx-min]");
    if (minBtn) minBtn.addEventListener("click", function (ev) { ev.stopPropagation(); state.minimized = true; renderBar(); });
    var mBtn = bar.querySelector("[data-sx-menu]");
    if (mBtn) mBtn.addEventListener("click", function (ev) { ev.stopPropagation(); openShopMenu(); });
    var cBtn = bar.querySelector("[data-sx-chat]");
    if (cBtn) cBtn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      if (root.innerWidth <= 640) { state.minimized = true; renderBar(); }
      focusChat();
    });
    positionBar();
  }

  function syncUI() {
    ensureStyles();
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "gr-sexp";
      bar.addEventListener("click", function (ev) { ev.stopPropagation(); });
      document.body.appendChild(bar);
    }
    var mode = document.body.dataset.grMode || "";
    var active = isEnabled() && mode === "interior" && !backdropOpen();
    bar.style.display = active ? "block" : "none";
    if (active && !bar.innerHTML) {
      state.spot = "entry";
      state.waiterMsg = "أهلاً بيك جوه المحل! اختار ترابيزة يقعد عليها الجارسون يجيلك بالمنيو، أو روح للكاشير مباشرة.";
      renderBar();
    } else if (active) {
      positionBar();
    }
  }

  /* ---------- Settings toggle inside "حسابي" modal ---------- */

  function findAccountCard() {
    var cards = document.querySelectorAll(".gr-card");
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (!c.querySelector("[data-x]")) continue;
      var t = c.textContent || "";
      if (t.indexOf("حسابي") >= 0 && (t.indexOf("التحكم في المشي") >= 0 || t.indexOf("اسم حسابك") >= 0)) return c;
    }
    return null;
  }

  function updateToggleUI() {
    var btn = document.querySelector("[data-gr-sexp-tog]");
    if (!btn) return;
    var on = isEnabled();
    btn.textContent = on ? "مفعّلة" : "مقفولة (مباشر)";
    btn.style.background = on ? "#7fd6c4" : "#1c2734";
    btn.style.color = on ? "#081613" : "#dceef0";
    btn.style.borderColor = on ? "#7fd6c4" : "#3a4d60";
  }

  function injectToggle() {
    var card = findAccountCard();
    if (!card || card.querySelector("[data-gr-sexp-row]")) return;
    var row = document.createElement("div");
    row.setAttribute("data-gr-sexp-row", "1");
    row.dir = "rtl";
    row.style.cssText =
      "margin:10px 0;padding:10px;border-radius:12px;border:1px solid #2b3b4a;" +
      "background:rgba(20,28,38,.45);display:flex;align-items:center;justify-content:space-between;gap:10px";
    row.innerHTML =
      '<div style="min-width:0">' +
      '<div style="font-size:13px;font-weight:800;color:#eaf7f5">التجربة التفاعلية جوه المحل</div>' +
      '<div style="font-size:11px;opacity:.7;line-height:1.5">ترابيزات وجارسون وشيف وكاشير (اقفلها للواجهة المباشرة)</div>' +
      "</div>" +
      '<button type="button" data-gr-sexp-tog style="flex:0 0 auto;min-height:36px;padding:0 12px;border-radius:10px;' +
      'border:1px solid #3a4d60;font-family:inherit;font-size:12px;font-weight:900;cursor:pointer"></button>';
    row.querySelector("[data-gr-sexp-tog]").addEventListener("click", function (ev) {
      ev.stopPropagation();
      setEnabled(!isEnabled());
    });
    var gender = card.querySelector("[data-gr-gender]");
    if (gender && gender.parentNode && gender.nextSibling) {
      gender.parentNode.insertBefore(row, gender.nextSibling);
    } else {
      card.appendChild(row);
    }
    updateToggleUI();
  }

  function start() {
    ensureStyles();
    syncUI();
    injectToggle();
    if (typeof MutationObserver !== "undefined" && document.body) {
      var queued = false;
      new MutationObserver(function () {
        if (queued) return;
        queued = true;
        var run = function () { queued = false; syncUI(); injectToggle(); };
        if (root.requestAnimationFrame) root.requestAnimationFrame(run);
        else root.setTimeout(run, 40);
      }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-gr-mode"] });
    }
    root.addEventListener("resize", positionBar);
    if (typeof ResizeObserver !== "undefined") {
      var observedAsk = null;
      var ro = new ResizeObserver(function () { positionBar(); });
      var attachRO = function () {
        var ask = document.querySelector(".sh-ask");
        if (ask && ask !== observedAsk) {
          if (observedAsk) try { ro.unobserve(observedAsk); } catch (e) {}
          observedAsk = ask;
          ro.observe(ask);
        }
      };
      attachRO();
      if (typeof MutationObserver !== "undefined" && document.body) {
        new MutationObserver(attachRO).observe(document.body, { childList: true, subtree: true });
      }
    }
    // Watch for cart increments inside the menu so the chef updates live!
    document.addEventListener("click", function (ev) {
      var t = ev.target;
      if (t && t.closest && t.closest("[data-inc]")) {
        triggerOrderCooking("الطلب");
      }
    });
  }

  root.GRIDORA_SHOP_EXP = {
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    selectSpot: selectSpot,
    notifyOrder: triggerOrderCooking,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : this);
