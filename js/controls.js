/* Gridora — إعدادات التحكم في المشي (وحدة مستقلة، نسخة 2: من غير زرار في عمود الأزرار) */
(function () {
  "use strict";
  if (window.__grControlsLoaded) return;
  window.__grControlsLoaded = true;

  var KEY = "gr-controls-v1";
  var MODE = "tap";
  try {
    var saved = localStorage.getItem(KEY);
    if (saved === "joy" || saved === "tap") MODE = saved;
  } catch (e) {}

  function saveMode(m) {
    MODE = m;
    try { localStorage.setItem(KEY, m); } catch (e) {}
    render();
    if (window.__city && window.__city.toast) {
      try { window.__city.toast(m === "joy" ? "أسلوب التحكم: عصا التحكم" : "أسلوب التحكم: لمس الشاشة"); } catch (e) {}
    }
  }

  /* ---------- أزرار الأصدقاء جوه المحل متبقاش فوق العنوان ---------- */
  var style = document.createElement("style");
  style.textContent =
    "body[data-mp-inside] #r #mp-launch{display:none !important}" +
    "#r #mp-launch{z-index:22 !important}";
  document.head.appendChild(style);

  /* ---------- العصا (تحت على اليمين، فوق أزرار العربية والدخول) ---------- */
  var ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  var held = {};

  function pressKey(k) {
    if (held[k]) return;
    held[k] = true;
    try { window.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k, bubbles: true, cancelable: true })); } catch (e) {}
  }
  function releaseOne(k) {
    if (!held[k]) return;
    held[k] = false;
    try { window.dispatchEvent(new KeyboardEvent("keyup", { key: k, code: k, bubbles: true, cancelable: true })); } catch (e) {}
  }
  function releaseAll() {
    for (var i = 0; i < ARROWS.length; i++) releaseOne(ARROWS[i]);
  }

  var pad = document.createElement("div");
  pad.setAttribute("data-gr-pad", "");
  pad.dir = "ltr";
  pad.style.cssText =
    "position:fixed;right:14px;bottom:150px;width:112px;height:112px;z-index:24;display:none;touch-action:none;user-select:none;-webkit-user-select:none;";
  pad.innerHTML =
    '<div data-base style="position:absolute;inset:0;border-radius:50%;background:rgba(12,16,22,0.5);border:2px solid rgba(127,214,196,0.45);box-shadow:0 10px 26px -14px #000, inset 0 0 22px rgba(127,214,196,0.1);">' +
    '<div data-knob style="position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:rgba(127,214,196,0.88);box-shadow:0 4px 12px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#08110f;font-size:17px;font-weight:900;">✥</div>' +
    "</div>";

  var base = pad.querySelector("[data-base]");
  var knob = pad.querySelector("[data-knob]");
  var active = null;

  function setVec(dx, dy) {
    var r = 42;
    var len = Math.sqrt(dx * dx + dy * dy);
    if (len > r) { dx = (dx / len) * r; dy = (dy / len) * r; }
    knob.style.transform = "translate(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px)";
    var t = r * 0.34;
    if (dx < -t) pressKey("ArrowLeft"); else if (dx > t) pressKey("ArrowRight"); else { releaseOne("ArrowLeft"); releaseOne("ArrowRight"); }
    if (dy < -t) pressKey("ArrowUp"); else if (dy > t) pressKey("ArrowDown"); else { releaseOne("ArrowUp"); releaseOne("ArrowDown"); }
  }
  function resetKnob() {
    knob.style.transform = "translate(0px,0px)";
    releaseAll();
  }

  base.addEventListener("pointerdown", function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    active = ev.pointerId;
    try { base.setPointerCapture(ev.pointerId); } catch (e) {}
    var r = base.getBoundingClientRect();
    setVec(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
  });
  base.addEventListener("pointermove", function (ev) {
    if (active === null || ev.pointerId !== active) return;
    ev.preventDefault();
    ev.stopPropagation();
    var r = base.getBoundingClientRect();
    setVec(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
  });
  function endTouch(ev) {
    if (active === null) return;
    if (ev && ev.pointerId !== undefined && ev.pointerId !== active) return;
    active = null;
    resetKnob();
  }
  base.addEventListener("pointerup", endTouch);
  base.addEventListener("pointercancel", endTouch);
  base.addEventListener("pointerleave", endTouch);
  window.addEventListener("blur", function () { active = null; resetKnob(); });

  function mapOpen() {
    var o = document.getElementById("gr-3d-overlay");
    return !!(o && o.getClientRects().length);
  }
  function panelOpen() {
    try {
      var kids = document.querySelectorAll("#r > div");
      for (var i = 0; i < kids.length; i++) {
        var d = kids[i];
        if (d === pad) continue;
        var st = getComputedStyle(d);
        if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") continue;
        if (parseInt(st.zIndex || "0", 10) < 13) continue;
        if (!d.getClientRects().length) continue;
        var rr = d.getBoundingClientRect();
        if (rr.height < 200) continue;
        if (d.querySelector(".gr-agent") && !d.querySelector(".gr-card")) continue;
        return true;
      }
    } catch (e) {}
    return false;
  }
  function syncPad() {
    var show = false;
    try {
      show = MODE === "joy" && !!(window.__city && window.__city.mode && window.__city.mode() === "city") && !mapOpen() && !panelOpen();
    } catch (e) {}
    pad.style.display = show ? "block" : "none";
    if (!show) { active = null; resetKnob(); }
  }
  setInterval(syncPad, 220);

  /* ---------- قسم «التحكم في المشي» جوه لوحة حسابي ---------- */
  var section = null;

  function buildSection() {
    var d = document.createElement("div");
    d.setAttribute("data-gr-controls-section", "");
    d.dir = "rtl";
    d.style.cssText = "margin:2px 0 12px;padding:10px;border-radius:12px;background:#0f141c;border:1px solid #2c3442;font-family:inherit";
    d.innerHTML =
      '<div style="font-size:13.5px;font-weight:800;margin-bottom:8px">🎮 التحكم في المشي</div>' +
      '<div style="display:flex;gap:8px">' +
      '<button type="button" data-mode="tap" style="flex:1;min-width:0;padding:9px 6px;border-radius:10px;border:1px solid #3a4150;background:#151a24;color:#fff;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer">لمس الشاشة</button>' +
      '<button type="button" data-mode="joy" style="flex:1;min-width:0;padding:9px 6px;border-radius:10px;border:1px solid #3a4150;background:#151a24;color:#fff;font-family:inherit;font-size:13px;font-weight:800;cursor:pointer">عصا التحكم</button>' +
      "</div>" +
      '<div style="font-size:11px;opacity:.62;line-height:1.7;margin-top:7px">بيتحفظ على جهازك. على الكمبيوتر: الأسهم أو WASD.</div>';
    var paths = document.createElement("div");
    paths.style.cssText = "margin-top:10px;padding-top:9px;border-top:1px solid #232a36";
    paths.innerHTML =
      '<div style="display:flex;align-items:center;gap:8px">' +
      '<span style="flex:1;font-size:12.5px;font-weight:800">خط مسارات الوكلاء</span>' +
      '<button type="button" data-gr-paths style="min-width:74px;padding:7px 10px;border-radius:9px;border:1px solid #3a4150;background:#151a24;color:#fff;font-family:inherit;font-size:12px;font-weight:800;cursor:pointer">مقفول</button>' +
      '</div>' +
      '<div style="font-size:10.5px;opacity:.6;line-height:1.6;margin-top:6px">الخط المتقطع اللي بيوضح مسار كل وكيل. مقفول افتراضيًا، وبيتحفظ على جهازك.</div>';
    d.appendChild(paths);
    var pbtn = paths.querySelector("[data-gr-paths]");
    function paintPaths() {
      var on = false;
      try { on = !!(window.GRAI && window.GRAI.street && window.GRAI.street.pathsOn && window.GRAI.street.pathsOn()); } catch (e) {}
      pbtn.textContent = on ? "مفتوح" : "مقفول";
      pbtn.style.background = on ? "#7fd6c4" : "#151a24";
      pbtn.style.color = on ? "#08110f" : "#fff";
      pbtn.style.borderColor = on ? "#7fd6c4" : "#3a4150";
    }
    pbtn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      try { if (window.GRAI && window.GRAI.street && window.GRAI.street.togglePaths) window.GRAI.street.togglePaths(); } catch (e) {}
      paintPaths();
    });
    paintPaths();
    setInterval(paintPaths, 1200);

    var btns = d.querySelectorAll("[data-mode]");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        saveMode(this.getAttribute("data-mode"));
      });
    }
    return d;
  }

  function render() {
    if (!section) return;
    var btns = section.querySelectorAll("[data-mode]");
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].getAttribute("data-mode") === MODE;
      btns[i].style.background = on ? "#7fd6c4" : "#151a24";
      btns[i].style.color = on ? "#08110f" : "#fff";
      btns[i].style.borderColor = on ? "#7fd6c4" : "#3a4150";
    }
  }

  function accountPanel() {
    var kids = document.querySelectorAll("#r > div");
    for (var i = 0; i < kids.length; i++) {
      var d = kids[i];
      if (d === pad) continue;
      if (d.querySelector("[data-gr-controls-section]")) return d.querySelector(".gr-card") || d;
      var st = getComputedStyle(d);
      if (st.display === "none" || !d.getClientRects().length) continue;
      var txt = d.innerText || "";
      if (txt.indexOf("حسابي") === -1) continue;
      if (txt.indexOf("اسم حسابك") === -1 && txt.indexOf("الصورة") === -1) continue;
      var card = d.querySelector(".gr-card");
      if (card) return card;
      var inner = d;
      for (var k = 0; k < 4; k++) {
        var kids = inner.children;
        if (kids.length === 1 && (kids[0].innerText || "").indexOf("اسم حسابك") !== -1) inner = kids[0];
        else break;
      }
      return inner;
    }
    return null;
  }

  function mountSection() {
    var panel = accountPanel();
    if (!panel) return;
    if (!section) { section = buildSection(); }
    if (section.parentNode !== panel) {
      var anchor = panel.children.length >= 2 ? panel.children[1] : null;
      if (anchor) panel.insertBefore(section, anchor);
      else panel.appendChild(section);
      render();
    }
  }
  setInterval(mountSection, 400);

  function boot() {
    var r = document.getElementById("r");
    if (!r) return setTimeout(boot, 300);
    r.appendChild(pad);
    syncPad();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();


  /* ---------- زرار «الأصدقاء» وزرار «الخريطة» يفضلوا ظاهرين على الشارع ---------- */
  var PILLS = "#mp-launch, button[data-grm-open]";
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

  function grIcon(kind) {
    if (kind === "friends")
      return '<svg viewBox="0 0 24 24" width="19" height="19" fill="#04140a"><circle cx="9" cy="8.2" r="3.4"/><path d="M9 13.2c-3.4 0-5.9 2-5.9 4.6 0 .7.6 1.2 1.2 1.2h9.4c.7 0 1.2-.5 1.2-1.2 0-2.6-2.5-4.6-5.9-4.6z"/><circle cx="17.4" cy="9.4" r="2.6"/><path d="M16.4 13.6c2.8 0 5 1.7 5 4 0 .6-.5 1.1-1.1 1.1h-2.1c.1-.4.2-.9.2-1.4 0-1.4-.6-2.6-1.6-3.5z"/></svg>';
    return '<svg viewBox="0 0 24 24" width="19" height="19" fill="#04140a"><path d="M9.2 3.1 3.6 5.3c-.4.2-.6.5-.6.9v13.3c0 .6.6 1 1.1.8l5.1-2 5.4 2c.2.1.4.1.6 0l5.2-2.2c.4-.2.6-.5.6-.9V3.9c0-.6-.6-1-1.1-.8l-5.1 2-5.4-2c-.2-.1-.4-.1-.6 0zM10 5.2l4 1.5v12.1l-4-1.5V5.2z"/></svg>';
  }
  function makeRound(el, kind) {
    if (!el || el.getAttribute("data-gr-round")) return;
    el.setAttribute("data-gr-round", kind);
    var st = el.style;
    st.setProperty("width", "44px", "important");
    st.setProperty("height", "44px", "important");
    st.setProperty("min-width", "44px", "important");
    st.setProperty("min-height", "44px", "important");
    st.setProperty("border-radius", "50%", "important");
    st.setProperty("padding", "0", "important");
    st.setProperty("margin", "0", "important");
    st.setProperty("font-size", "0", "important");
    st.setProperty("line-height", "0", "important");
    st.setProperty("color", "transparent", "important");
    st.setProperty("background", "transparent", "important");
    st.setProperty("border", "0", "important");
    st.setProperty("box-shadow", "none", "important");
    st.setProperty("overflow", "visible", "important");
    st.setProperty("align-items", "center", "important");
    st.setProperty("justify-content", "center", "important");
    var sp = document.createElement("span");
    sp.setAttribute("data-gr-ico", "1");
    sp.style.cssText = "position:absolute;left:3px;top:3px;width:34px;height:34px;border-radius:50%;border:2px solid #1DB954;background:#1DB954;display:flex;align-items:center;justify-content:center;pointer-events:none;";
    sp.innerHTML = grIcon(kind);
    el.appendChild(sp);
  }

  function syncPills() {
    var grMode = document.body.dataset.grMode || "";
    var hideAll = !grMode || grMode === "intro" || grMode === "interior" || grMode === "welcome";
    var open = backdropOpen();
    var inside = document.body.hasAttribute("data-mp-inside");
    var els = document.querySelectorAll(PILLS);
    if (hideAll) {
      for (var h = 0; h < els.length; h++) {
        els[h].style.setProperty("display", "none", "important");
        els[h].style.setProperty("visibility", "hidden", "important");
        els[h].setAttribute("data-gr-mode-hide", "1");
      }
      return;
    }
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.getAttribute("data-gr-mode-hide")) {
        el.style.setProperty("display", "flex", "important");
        el.style.setProperty("visibility", "visible", "important");
        el.removeAttribute("data-gr-mode-hide");
      }
      if (open) {
        if (el.getAttribute("data-gr-vis")) {
          el.style.removeProperty("visibility");
          el.removeAttribute("data-gr-vis");
        }
      } else if (getComputedStyle(el).visibility === "hidden") {
        el.style.setProperty("visibility", "visible", "important");
        el.setAttribute("data-gr-vis", "1");
      }
    }
    var f = document.querySelector("#mp-launch");
    var m = document.querySelector("button[data-grm-open]");
    if (f) {
      if (inside) {
        f.style.setProperty("display", "none", "important");
        f.setAttribute("data-gr-hide", "1");
      } else if (f.getAttribute("data-gr-hide")) {
        f.style.setProperty("display", "flex", "important");
        f.removeAttribute("data-gr-hide");
      }
    }
    var mob = window.innerWidth <= 640;
    var sz = mob ? 38 : 44;
    if (f) {
      makeRound(f, "friends");
      f.style.setProperty("width", sz + "px", "important");
      f.style.setProperty("height", sz + "px", "important");
      f.style.setProperty("min-width", sz + "px", "important");
      f.style.setProperty("min-height", sz + "px", "important");
      var fi = f.querySelector("[data-gr-ico]");
      if (fi) { fi.style.width = (mob ? 32 : 34) + "px"; fi.style.height = (mob ? 32 : 34) + "px"; }
    }
    if (m) {
      makeRound(m, "map");
      m.style.setProperty("width", sz + "px", "important");
      m.style.setProperty("height", sz + "px", "important");
      m.style.setProperty("min-width", sz + "px", "important");
      m.style.setProperty("min-height", sz + "px", "important");
      var mi = m.querySelector("[data-gr-ico]");
      if (mi) { mi.style.width = (mob ? 32 : 34) + "px"; mi.style.height = (mob ? 32 : 34) + "px"; }
    }
    var av = document.querySelector('#r button[aria-label="حسابي"]');
    var topPx = mob ? 92 : 104;
    if (av) {
      var ar = av.getBoundingClientRect();
      if (ar.height > 20) topPx = Math.round(ar.top);
    }
    if (f) {
      f.style.setProperty("top", topPx + "px", "important");
      f.style.setProperty("bottom", "auto", "important");
      f.style.setProperty("right", (mob ? 52 : 60) + "px", "important");
      f.style.setProperty("left", "auto", "important");
      f.style.setProperty("transform", "none", "important");
    }
    if (m) {
      var vv = window.visualViewport;
      var visH = vv && vv.height ? vv.height : window.innerHeight;
      var visTop = vv && vv.offsetTop ? vv.offsetTop : 0;
      m.__grBase = visTop + visH - topPx - sz;
      m.style.setProperty("top", topPx + "px", "important");
      m.style.setProperty("bottom", "auto", "important");
      m.style.setProperty("right", "8px", "important");
      m.style.setProperty("left", "auto", "important");
      m.style.setProperty("transform", "none", "important");
    }
  }
  syncPills();
  setInterval(syncPills, 200);

  window.__grControls = {
    mode: function () { return MODE; },
    setMode: saveMode,
    padVisible: function () { return pad.style.display === "block"; },
  };
})();
