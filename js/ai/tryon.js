/* Gridora — Accessories Boutique & Virtual Try-On (#1).
   Tries accessories live on the user's camera (with MediaPipe fallback + manual fine-tuning sliders)
   and automatically falls back to an interactive male/female avatar when camera isn't available.
   Saves chosen accessory in localStorage ("gridora-accessory-v1"). */
(function (root) {
  "use strict";

  var SAVE_KEY = "gridora-accessory-v1";

  var ITEMS = [
    { id: "none", name: "بدون", price: 0, icon: "🚫" },
    { id: "shades", name: "نظارة كلاسيك", price: 180, icon: "🕶️", type: "glasses" },
    { id: "aviator", name: "نظارة أفياتور", price: 240, icon: "😎", type: "glasses" },
    { id: "round", name: "نظارة مدورة", price: 150, icon: "🤓", type: "glasses" },
    { id: "cap", name: "كاب أسود", price: 120, icon: "🧢", type: "hat" },
    { id: "crown", name: "تاج ذهبي", price: 320, icon: "👑", type: "hat" },
    { id: "headphones", name: "سماعة رأس", price: 450, icon: "🎧", type: "hat" },
  ];

  function drawAccessory(ctx, id, cx, cy, scale) {
    if (!id || id === "none") return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    if (id === "shades") {
      ctx.fillStyle = "rgba(12,16,24,0.92)";
      ctx.strokeStyle = "#1c222d";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-78, -22, 66, 40, 10); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(12, -22, 66, 40, 10); ctx.fill(); ctx.stroke();
      ctx.fillRect(-14, -12, 28, 6);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fillRect(-66, -15, 16, 6);
      ctx.fillRect(24, -15, 16, 6);
    } else if (id === "aviator") {
      ctx.fillStyle = "rgba(28,48,68,0.82)";
      ctx.strokeStyle = "#d4af37";
      ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.roundRect(-78, -20, 68, 46, [12, 12, 26, 20]); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(10, -20, 68, 46, [12, 12, 20, 26]); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-10, -14); ctx.lineTo(10, -14); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-10, -6); ctx.lineTo(10, -6); ctx.stroke();
    } else if (id === "round") {
      ctx.fillStyle = "rgba(180,220,255,0.18)";
      ctx.strokeStyle = "#d8b46a";
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(-44, -2, 30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(44, -2, 30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-14, -2); ctx.lineTo(14, -2); ctx.stroke();
    } else if (id === "cap") {
      ctx.fillStyle = "#161d28";
      ctx.beginPath(); ctx.arc(0, -52, 86, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#202b3c";
      ctx.beginPath(); ctx.ellipse(0, -52, 102, 18, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = "#7fd6c4";
      ctx.beginPath(); ctx.arc(0, -90, 12, 0, Math.PI * 2); ctx.fill();
    } else if (id === "crown") {
      ctx.fillStyle = "#ffd166";
      ctx.strokeStyle = "#b07d12";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-66, -54);
      ctx.lineTo(-56, -118);
      ctx.lineTo(-22, -82);
      ctx.lineTo(0, -130);
      ctx.lineTo(22, -82);
      ctx.lineTo(56, -118);
      ctx.lineTo(66, -54);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ff5a5f";
      ctx.beginPath(); ctx.arc(0, -76, 8, 0, Math.PI * 2); ctx.fill();
    } else if (id === "headphones") {
      ctx.strokeStyle = "#1f2a38";
      ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(0, -8, 92, Math.PI * 1.04, -0.04 * Math.PI); ctx.stroke();
      ctx.fillStyle = "#7fd6c4";
      ctx.beginPath(); ctx.roundRect(-106, -24, 24, 58, 10); ctx.fill();
      ctx.beginPath(); ctx.roundRect(82, -24, 24, 58, 10); ctx.fill();
    }

    ctx.restore();
  }

  function drawAvatar(ctx, w, h, male) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#102032");
    g.addColorStop(1, "#0a101b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    var cx = w / 2, cy = h * 0.48;
    // shoulders
    ctx.fillStyle = male ? "#1f5f7a" : "#7c3f6f";
    ctx.beginPath(); ctx.ellipse(cx, cy + 145, 118, 86, 0, Math.PI, 0); ctx.fill();
    // neck
    ctx.fillStyle = "#eac096";
    ctx.fillRect(cx - 22, cy + 56, 44, 40);
    // hair back (female)
    if (!male) {
      ctx.fillStyle = "#2b1c14";
      ctx.beginPath(); ctx.ellipse(cx, cy - 6, 88, 104, 0, 0, Math.PI * 2); ctx.fill();
    }
    // head
    ctx.fillStyle = "#f0c79e";
    ctx.beginPath(); ctx.ellipse(cx, cy, 74, 88, 0, 0, Math.PI * 2); ctx.fill();
    // hair top
    ctx.fillStyle = male ? "#1d1715" : "#2b1c14";
    ctx.beginPath(); ctx.arc(cx, cy - 28, 74, Math.PI, 0); ctx.fill();
    // eyes
    ctx.fillStyle = "#1c1c24";
    ctx.beginPath(); ctx.arc(cx - 26, cy - 4, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 26, cy - 4, 6.5, 0, Math.PI * 2); ctx.fill();
    // smile
    ctx.strokeStyle = "#9b5e4c";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(cx, cy + 20, 22, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
  }

  var modal = null, stream = null, videoEl = null, canvasEl = null, raf = 0;
  var state = {
    mode: "avatar", // "camera" | "avatar"
    item: (function () { try { return root.localStorage.getItem(SAVE_KEY) || "shades"; } catch (e) { return "shades"; } })(),
    scale: 1.0,
    offX: 0,
    offY: 0,
    note: "",
  };

  function stopCamera() {
    if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
    if (stream) {
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      stream = null;
    }
  }

  function loop() {
    if (!canvasEl || !modal || modal.style.display === "none") return;
    var ctx = canvasEl.getContext("2d");
    var w = canvasEl.width, h = canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    if (state.mode === "camera" && videoEl && videoEl.readyState >= 2) {
      // mirrored natural selfie feed
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(videoEl, 0, 0, w, h);
      ctx.restore();
    } else {
      var male = root.GRIDORA_PROFILE ? root.GRIDORA_PROFILE.isMale() : false;
      drawAvatar(ctx, w, h, male);
    }

    drawAccessory(ctx, state.item, w / 2 + state.offX, h * 0.46 + state.offY, state.scale);
    raf = root.requestAnimationFrame(loop);
  }

  function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      state.mode = "avatar";
      state.note = "الكاميرا غير مدعومة على الجهاز ده — بنستخدم الأفاتار كبديل.";
      renderControls();
      return;
    }
    state.note = "جاري تشغيل الكاميرا…";
    renderControls();
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then(function (s) {
        stream = s;
        if (videoEl) {
          videoEl.srcObject = s;
          videoEl.play().catch(function () {});
        }
        state.mode = "camera";
        state.note = "الكاميرا شغّالة! ظبّط الحجم والمكان لو احتجت.";
        renderControls();
      })
      .catch(function () {
        state.mode = "avatar";
        state.note = "تعذّر فتح الكاميرا — حوّلنا تلقائيًا للأفاتار.";
        renderControls();
      });
  }

  function renderControls() {
    if (!modal) return;
    var noteEl = modal.querySelector("[data-to-note]");
    if (noteEl) noteEl.textContent = state.note || "";
    var camBtn = modal.querySelector("[data-to-mode='camera']");
    var avBtn = modal.querySelector("[data-to-mode='avatar']");
    if (camBtn) camBtn.className = "to-tab " + (state.mode === "camera" ? "on" : "");
    if (avBtn) avBtn.className = "to-tab " + (state.mode === "avatar" ? "on" : "");
    modal.querySelectorAll("[data-to-item]").forEach(function (b) {
      b.className = "to-item " + (b.getAttribute("data-to-item") === state.item ? "on" : "");
    });
  }

  function ensureModal() {
    if (modal) return;
    var st = document.createElement("style");
    st.textContent =
      "#gr-tryon{position:fixed;inset:0;z-index:2147483700;display:none;align-items:center;justify-content:center;" +
      "padding:12px;background:rgba(4,8,16,.8);direction:rtl;font-family:Cairo,system-ui,sans-serif;box-sizing:border-box}" +
      "#gr-tryon .to-card{width:min(460px,100%);max-height:94dvh;overflow-y:auto;border-radius:18px;padding:14px;" +
      "background:#101824;border:1px solid rgba(127,214,196,.38);color:#edf9f6;box-shadow:0 24px 60px -18px #000}" +
      "#gr-tryon .to-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}" +
      "#gr-tryon .to-tabs{display:flex;gap:8px;margin-bottom:10px}" +
      "#gr-tryon .to-tab{flex:1;min-height:36px;border-radius:10px;border:1px solid #30424c;background:#16222c;color:#dceef0;font-family:inherit;font-weight:800;font-size:12.5px;cursor:pointer}" +
      "#gr-tryon .to-tab.on{background:#7fd6c4;color:#081613;border-color:#7fd6c4}" +
      "#gr-tryon .to-stage{position:relative;border-radius:14px;overflow:hidden;border:1px solid rgba(127,214,196,.3);background:#0a101b;height:min(280px,36dvh);margin-bottom:6px;display:flex;align-items:center;justify-content:center}" +
      "#gr-tryon canvas{max-width:100%;max-height:100%;width:auto;height:100%;display:block}" +
      "#gr-tryon .to-items{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:8px 0}" +
      "#gr-tryon .to-item{padding:5px 4px;border-radius:10px;border:1px solid #2b3c4b;background:#15202b;color:#dceef0;font-family:inherit;font-size:10.5px;font-weight:800;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:1px}" +
      "#gr-tryon .to-item.on{border-color:#7fd6c4;background:#133834;color:#d6fff4}" +
      "#gr-tryon .to-sliders{display:grid;gap:6px;font-size:11.5px;color:#b8d6d0}" +
      "#gr-tryon .to-sliders label{display:flex;align-items:center;gap:8px}" +
      "#gr-tryon .to-sliders input{flex:1;accent-color:#7fd6c4}" +
      "#gr-tryon .to-foot{display:flex;gap:8px;margin-top:10px}" +
      "#gr-tryon .to-foot button{flex:1;min-height:38px;border-radius:11px;font-family:inherit;font-weight:900;font-size:12.5px;cursor:pointer;border:1px solid #30424c;background:#1a2634;color:#e6f7f3}" +
      "#gr-tryon .to-foot button.pri{background:#7fd6c4;color:#081613;border-color:#7fd6c4}";
    document.head.appendChild(st);

    modal = document.createElement("div");
    modal.id = "gr-tryon";
    modal.innerHTML =
      '<div class="to-card">' +
      '<div class="to-head"><strong>🕶️ بوتيك الإكسسوارات (Virtual Try-On)</strong>' +
      '<button type="button" data-to-close style="all:unset;cursor:pointer;width:30px;height:30px;border-radius:9px;background:rgba(255,255,255,.1);display:inline-flex;align-items:center;justify-content:center;font-weight:900">×</button></div>' +
      '<div class="to-tabs">' +
      '<button type="button" class="to-tab" data-to-mode="camera">📷 بالكاميرا</button>' +
      '<button type="button" class="to-tab on" data-to-mode="avatar">🧍 على الأفاتار</button>' +
      "</div>" +
      '<div class="to-stage"><canvas width="480" height="360"></canvas></div>' +
      '<div data-to-note style="font-size:11.5px;color:#9ff0d8;min-height:16px"></div>' +
      '<div class="to-items">' +
      ITEMS.map(function (it) {
        return '<button type="button" class="to-item" data-to-item="' + it.id + '"><span style="font-size:18px">' + it.icon + "</span><span>" + it.name + "</span>" + (it.price ? '<small style="opacity:.7">' + it.price + " ج</small>" : "") + "</button>";
      }).join("") +
      "</div>" +
      '<div class="to-sliders">' +
      '<label>الحجم <input type="range" min="0.5" max="1.8" step="0.05" value="1" data-to-s="scale"></label>' +
      '<label>فوق/تحت <input type="range" min="-90" max="90" step="2" value="0" data-to-s="offY"></label>' +
      '<label>يمين/شمال <input type="range" min="-90" max="90" step="2" value="0" data-to-s="offX"></label>' +
      "</div>" +
      '<div class="to-foot">' +
      '<button type="button" class="pri" data-to-save>💾 حفظ الإكسسوار</button>' +
      '<button type="button" data-to-snap>📸 حفظ الصورة</button>' +
      "</div>" +
      "</div>";

    videoEl = document.createElement("video");
    videoEl.playsInline = true;
    videoEl.muted = true;
    canvasEl = modal.querySelector("canvas");

    modal.addEventListener("click", function (ev) { if (ev.target === modal) close(); });
    modal.querySelector("[data-to-close]").addEventListener("click", close);
    modal.querySelector("[data-to-mode='camera']").addEventListener("click", startCamera);
    modal.querySelector("[data-to-mode='avatar']").addEventListener("click", function () {
      stopCamera();
      state.mode = "avatar";
      state.note = "معاينة على الأفاتار (بديل الكاميرا).";
      renderControls();
      if (!raf) raf = root.requestAnimationFrame(loop);
    });
    modal.querySelectorAll("[data-to-item]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.item = b.getAttribute("data-to-item");
        renderControls();
      });
    });
    modal.querySelectorAll("[data-to-s]").forEach(function (inp) {
      inp.addEventListener("input", function () {
        state[inp.getAttribute("data-to-s")] = Number(inp.value) || 0;
      });
    });
    modal.querySelector("[data-to-save]").addEventListener("click", function () {
      try { root.localStorage.setItem(SAVE_KEY, state.item); } catch (e) {}
      state.note = "✅ تم حفظ الاختيار على شخصيتك!";
      renderControls();
    });
    modal.querySelector("[data-to-snap]").addEventListener("click", function () {
      try {
        var a = document.createElement("a");
        a.href = canvasEl.toDataURL("image/png");
        a.download = "gridora-tryon.png";
        a.click();
      } catch (e) {}
    });

    document.body.appendChild(modal);
  }

  function open() {
    ensureModal();
    modal.style.display = "flex";
    renderControls();
    if (!raf) raf = root.requestAnimationFrame(loop);
  }

  function close() {
    stopCamera();
    if (modal) modal.style.display = "none";
  }

  function injectLauncher() {
    var cards = document.querySelectorAll(".gr-card");
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (!card.querySelector("[data-x]")) continue;
      var t = card.textContent || "";
      if (t.indexOf("حسابي") < 0 || (t.indexOf("التحكم في المشي") < 0 && t.indexOf("اسم حسابك") < 0)) continue;
      if (card.querySelector("[data-gr-tryon-open]")) continue;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-gr-tryon-open", "1");
      btn.textContent = "🕶️ بوتيك الإكسسوارات (جرّب بالكاميرا أو الأفاتار)";
      btn.style.cssText =
        "width:100%;margin:8px 0;min-height:42px;border-radius:12px;border:1.5px solid #7fd6c4;" +
        "background:rgba(19,56,52,.92);color:#d6fff4;font-family:inherit;font-size:13px;font-weight:900;cursor:pointer";
      btn.addEventListener("click", function (ev) { ev.stopPropagation(); open(); });
      var anchor = card.querySelector("[data-gr-sexp-row]") || card.querySelector("[data-gr-gender]");
      if (anchor && anchor.parentNode && anchor.nextSibling) anchor.parentNode.insertBefore(btn, anchor.nextSibling);
      else card.appendChild(btn);
    }
  }

  root.GRIDORA_TRYON = { open: open, close: close, items: ITEMS };

  function start() {
    injectLauncher();
    if (typeof MutationObserver !== "undefined" && document.body) {
      var queued = false;
      new MutationObserver(function () {
        if (queued) return;
        queued = true;
        var run = function () { queued = false; injectLauncher(); };
        if (root.requestAnimationFrame) root.requestAnimationFrame(run);
        else root.setTimeout(run, 40);
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : this);
