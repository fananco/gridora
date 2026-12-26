/* Gridora — Character Gender Picker (ذكر / أنثى).
   Stores choice in localStorage ("gridora-gender"), exposes window.GRIDORA_PROFILE,
   injects a sleek selector into the "حسابي" modal, and gently adjusts masculine/feminine
   prompt copy inside that modal. */
(function (root) {
  "use strict";

  var KEY = "gridora-gender";

  function getGender() {
    try {
      if (root.__grGetAvatar) {
        var av = root.__grGetAvatar();
        if (av && typeof av.body === "number") return av.body === 0 ? "male" : "female";
      }
      var v = root.localStorage.getItem(KEY);
      return v === "male" ? "male" : "female";
    } catch (e) {
      return "female";
    }
  }

  function setGender(g) {
    var val = g === "male" ? "male" : "female";
    var bodyIdx = val === "male" ? 0 : 1;
    try {
      root.localStorage.setItem(KEY, val);
    } catch (e) {}
    /* Switch the ACTUAL moving 3D character model immediately */
    try {
      if (root.__grSetAvatar && root.__grGetAvatar) {
        var cur = root.__grGetAvatar() || {};
        root.__grSetAvatar(Object.assign({}, cur, { body: bodyIdx }));
      } else {
        var raw = root.localStorage.getItem("gr-avatar-v1");
        var obj = raw ? JSON.parse(raw) : {};
        obj.body = bodyIdx;
        root.localStorage.setItem("gr-avatar-v1", JSON.stringify(obj));
      }
    } catch (e) {}
    try {
      root.dispatchEvent(new CustomEvent("gridora:gender", { detail: { gender: val, body: bodyIdx } }));
    } catch (e) {}
    applyCopy();
    return val;
  }

  function applyCopy() {
    var male = getGender() === "male";
    var card = findAccountCard();
    if (!card) return;
    card.querySelectorAll("input[placeholder]").forEach(function (inp) {
      var p = inp.getAttribute("placeholder") || "";
      if (male && p === "اكتبي اسمك") inp.setAttribute("placeholder", "اكتب اسمك");
      if (!male && p === "اكتب اسمك") inp.setAttribute("placeholder", "اكتبي اسمك");
    });
    card.querySelectorAll("button").forEach(function (btn) {
      var t = (btn.textContent || "").trim();
      if (male) {
        if (t.indexOf("غيّري الصورة") >= 0) btn.textContent = btn.textContent.replace("غيّري الصورة", "غيّر الصورة");
        if (t.indexOf("رجّعي الصورة") >= 0) btn.textContent = btn.textContent.replace("رجّعي الصورة", "رجّع الصورة");
      } else {
        if (t.indexOf("غيّر الصورة") >= 0) btn.textContent = btn.textContent.replace("غيّر الصورة", "غيّري الصورة");
        if (t.indexOf("رجّع الصورة") >= 0) btn.textContent = btn.textContent.replace("رجّع الصورة", "رجّعي الصورة");
      }
    });
    var bar = card.querySelector("[data-gr-gender]");
    if (bar) {
      bar.querySelectorAll("button").forEach(function (b) {
        var on = b.getAttribute("data-g") === getGender();
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.style.background = on ? "#7fd6c4" : "#16202b";
        b.style.color = on ? "#081613" : "#dceef0";
        b.style.borderColor = on ? "#7fd6c4" : "#314252";
      });
    }
  }

  function findAccountCard() {
    var cards = document.querySelectorAll(".gr-card");
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (!c.querySelector("[data-x]")) continue;
      var txt = c.textContent || "";
      if (txt.indexOf("حسابي") >= 0 && (txt.indexOf("التحكم في المشي") >= 0 || txt.indexOf("اسم حسابك") >= 0)) {
        return c;
      }
    }
    return null;
  }

  function injectPicker() {
    var card = findAccountCard();
    if (!card || card.querySelector("[data-gr-gender]")) return;

    var wrap = document.createElement("div");
    wrap.setAttribute("data-gr-gender", "1");
    wrap.dir = "rtl";
    wrap.style.cssText =
      "margin:10px 0;padding:10px;border-radius:12px;border:1px solid #2b3b4a;" +
      "background:rgba(20,28,38,.45);display:flex;flex-direction:column;gap:8px";
    wrap.innerHTML =
      '<div style="font-size:13px;font-weight:800;color:#eaf7f5">الشخصية</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:nowrap">' +
      '<button type="button" data-g="male" style="flex:1;min-width:0;min-height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;flex-wrap:nowrap;white-space:nowrap;border-radius:10px;border:1px solid #314252;font-family:inherit;font-size:13.5px;font-weight:800;cursor:pointer"><span>👨</span><span>ذكر</span></button>' +
      '<button type="button" data-g="female" style="flex:1;min-width:0;min-height:40px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:6px;flex-wrap:nowrap;white-space:nowrap;border-radius:10px;border:1px solid #314252;font-family:inherit;font-size:13.5px;font-weight:800;cursor:pointer"><span>👩</span><span>أنثى</span></button>' +
      "</div>";

    wrap.querySelectorAll("button[data-g]").forEach(function (b) {
      b.addEventListener("click", function (ev) {
        ev.stopPropagation();
        setGender(b.getAttribute("data-g"));
      });
    });

    // Insert cleanly AFTER the modal's top header row (keeping the × close button in place!)
    var header = card.firstElementChild;
    if (header && header.nextSibling) {
      card.insertBefore(wrap, header.nextSibling);
    } else {
      card.appendChild(wrap);
    }
    applyCopy();
  }

  root.GRIDORA_PROFILE = {
    getGender: getGender,
    setGender: setGender,
    isMale: function () { return getGender() === "male"; },
  };

  function start() {
    injectPicker();
    if (typeof MutationObserver !== "undefined" && document.body) {
      var queued = false;
      new MutationObserver(function () {
        if (queued) return;
        queued = true;
        var run = function () { queued = false; injectPicker(); };
        if (root.requestAnimationFrame) root.requestAnimationFrame(run);
        else root.setTimeout(run, 32);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : this);
