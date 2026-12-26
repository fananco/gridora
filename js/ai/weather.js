/* Gridora — Live Weather for New Damietta (Open-Meteo API, free, no API key).
   Shows a compact weather pill on the street scene, expands a short forecast popover,
   and renders clear animated day/night, sun, clouds, wind, rain, storm, and fog effects.
   Automatically hides inside shops so interiors stay clean. */
(function (root) {
  "use strict";

  var LAT = 31.44;
  var LON = 31.68;
  var CACHE_KEY = "gridora-weather-v1";
  var MODE_KEY = "gridora-weather-mode-v1";
  var CACHE_TTL = 15 * 60 * 1000;
  var URL =
    "https://api.open-meteo.com/v1/forecast?latitude=" +
    LAT +
    "&longitude=" +
    LON +
    "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,is_day" +
    "&hourly=temperature_2m,weather_code&forecast_days=1&timezone=Africa%2FCairo";

  function describe(code, isDay) {
    if (code === 0) return isDay ? { label: "مشمس", icon: "☀️", fx: "sun" } : { label: "صافي ليلاً", icon: "🌙", fx: "night" };
    if (code === 1 || code === 2) return isDay ? { label: "غائم جزئيًا", icon: "⛅", fx: "cloudy" } : { label: "غيوم ليلية", icon: "🌙", fx: "night" };
    if (code === 3) return { label: "غائم", icon: "☁️", fx: "cloudy" };
    if (code === 45 || code === 48) return { label: "ضباب", icon: "🌫️", fx: "fog" };
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { label: "ممطر", icon: "🌧️", fx: "rain" };
    if (code >= 71 && code <= 77) return { label: "بارد جدًا", icon: "❄️", fx: "rain" };
    if (code >= 95) return { label: "عاصف", icon: "⛈️", fx: "storm" };
    return isDay ? { label: "معتدل", icon: "🌤️", fx: "sun" } : { label: "هادئ ليلاً", icon: "🌙", fx: "night" };
  }

  function readCache() {
    try {
      var raw = root.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || !obj.at || !obj.data) return null;
      return obj;
    } catch (e) {
      return null;
    }
  }

  function writeCache(data) {
    try {
      root.localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: data }));
    } catch (e) {}
  }

  function getOverride() {
    try {
      return root.localStorage.getItem(MODE_KEY) || "live";
    } catch (e) {
      return "live";
    }
  }

  function setOverride(m) {
    try {
      root.localStorage.setItem(MODE_KEY, m);
    } catch (e) {}
  }

  var state = { data: null, override: getOverride(), open: false, inShop: false };

  var badge, pop, fxCanvas, fxCtx, rafId = 0, tick = 0, lastMob = 0;
  var isMobile = (function () {
    try { return (root.innerWidth <= 768) || (navigator.maxTouchPoints > 1 && root.innerWidth <= 1024); } catch (e) { return false; }
  })();
  var drops = [], clouds = [], windLines = [], stars = [], fogBands = [];

  function seedParticles(w, h) {
    var k = isMobile ? 0.45 : 1;
    drops = [];
    for (var i = 0; i < Math.round(110 * k); i++) {
      drops.push({
        x: Math.random() * (w + 140),
        y: Math.random() * h,
        len: 14 + Math.random() * 16,
        speed: 9 + Math.random() * 9,
      });
    }
    clouds = [];
    for (var c = 0; c < Math.round(7 * k); c++) {
      clouds.push({
        x: Math.random() * (w + 260) - 130,
        y: 26 + Math.random() * Math.min(200, h * 0.28),
        r: 42 + Math.random() * 48,
        speed: 0.32 + Math.random() * 0.45,
        alpha: 0.22 + Math.random() * 0.16,
      });
    }
    windLines = [];
    for (var wl = 0; wl < Math.round(22 * k); wl++) {
      windLines.push({
        x: Math.random() * w,
        y: 50 + Math.random() * (h - 90),
        len: 60 + Math.random() * 110,
        speed: 7 + Math.random() * 8,
        alpha: 0.18 + Math.random() * 0.24,
      });
    }
    stars = [];
    for (var st = 0; st < Math.round(55 * k); st++) {
      stars.push({
        x: Math.random() * w,
        y: Math.random() * Math.min(260, h * 0.42),
        r: 0.9 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
      });
    }
    fogBands = [];
    for (var fb = 0; fb < Math.round(5 * k) + 1; fb++) {
      fogBands.push({
        x: Math.random() * w - w * 0.2,
        y: (h / 5) * fb + 30,
        w: w * 0.75 + Math.random() * w * 0.35,
        h: 70 + Math.random() * 60,
        speed: 0.35 + Math.random() * 0.4,
      });
    }
  }

  function ensureStyles() {
    if (document.getElementById("gr-weather-css")) return;
    var s = document.createElement("style");
    s.id = "gr-weather-css";
    s.textContent =
      "#gr-wx-badge{position:fixed;top:max(12px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:2147483400;" +
      "display:inline-flex;align-items:center;gap:6px;height:32px!important;min-height:32px!important;padding:0 12px!important;border-radius:16px!important;" +
      "border:1px solid rgba(127,214,196,.42);background:rgba(10,16,28,.9);color:#eafaf6;" +
      "font:800 12.5px/1 Cairo,system-ui,sans-serif;cursor:pointer;" +
      "box-shadow:0 8px 20px -12px #000;touch-action:manipulation;white-space:nowrap}" +
      "#gr-wx-badge:hover{border-color:#7fd6c4}" +
      "#gr-wx-pop{position:fixed;top:calc(max(12px,env(safe-area-inset-top)) + 44px);left:50%;transform:translateX(-50%);" +
      "z-index:2147483500;width:min(340px,calc(100vw - 24px));max-height:calc(100dvh - 80px);overflow-y:auto;padding:12px;border-radius:16px;direction:rtl;" +
      "border:1px solid rgba(127,214,196,.38);background:rgba(12,18,29,.97);color:#f3faf8;" +
      "font-family:Cairo,system-ui,sans-serif;box-shadow:0 20px 44px -14px #000;display:none;box-sizing:border-box}" +
      "#gr-wx-pop .wx-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}" +
      "#gr-wx-pop .wx-close{all:unset;cursor:pointer;width:26px;height:26px;border-radius:8px;background:rgba(255,255,255,.1);color:#e7f9f5;display:inline-flex;align-items:center;justify-content:center;font-weight:900;font-size:15px}" +
      "#gr-wx-pop .wx-meta{font-size:12px;color:#b8d6d0;display:flex;gap:10px;margin-bottom:10px;flex-wrap:wrap}" +
      "#gr-wx-pop .wx-hours{display:flex;gap:6px;overflow-x:auto;padding-bottom:6px;margin-bottom:10px}" +
      "#gr-wx-pop .wx-h{flex:0 0 auto;min-width:54px;text-align:center;padding:6px 4px;border-radius:10px;" +
      "background:rgba(255,255,255,.06);font-size:11.5px;line-height:1.45}" +
      "#gr-wx-pop .wx-modes{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}" +
      "#gr-wx-pop .wx-modes button{min-height:34px;padding:0 6px;border-radius:9px;font-size:11.5px;" +
      "font-weight:800;font-family:inherit;border:1px solid #30424c;background:#16222c;color:#d6eee9;cursor:pointer}" +
      "#gr-wx-pop .wx-modes button.on{background:#7fd6c4;color:#081613;border-color:#7fd6c4}" +
      "#gr-wx-fx{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:10005}" +
      "@media(max-width:640px){" +
      "#gr-wx-badge{top:calc(env(safe-area-inset-top,0px) + 126px);right:10px;left:auto;transform:none;height:30px;font-size:11.5px;padding:0 10px}" +
      "#gr-wx-pop{top:calc(env(safe-area-inset-top,0px) + 162px);left:10px;right:10px;width:auto;transform:none;max-height:calc(100dvh - 180px)}" +
      "}";
    document.head.appendChild(s);
  }

  function currentFx() {
    if (state.inShop) return "none";
    if (state.override && state.override !== "live") return state.override;
    if (!state.data || !state.data.current) return "none";
    var cur = state.data.current;
    var fx = describe(cur.weather_code, cur.is_day).fx;
    if ((fx === "sun" || fx === "cloudy") && cur.wind_speed_10m >= 18) return "wind";
    return fx;
  }

  function ensureCanvas() {
    if (fxCanvas) return;
    fxCanvas = document.createElement("canvas");
    fxCanvas.id = "gr-wx-fx";
    fxCtx = fxCanvas.getContext("2d");
    document.body.appendChild(fxCanvas);
    function resize() {
      fxCanvas.width = root.innerWidth || 800;
      fxCanvas.height = root.innerHeight || 600;
      seedParticles(fxCanvas.width, fxCanvas.height);
    }
    resize();
    root.addEventListener("resize", resize);
  }

  function drawCloud(ctx, x, y, r, alpha) {
    ctx.fillStyle = "rgba(220,232,245," + alpha + ")";
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.arc(x + r * 0.55, y - r * 0.18, r * 0.72, 0, Math.PI * 2);
    ctx.arc(x + r * 1.15, y, r * 0.58, 0, Math.PI * 2);
    ctx.arc(x + r * 0.58, y + r * 0.14, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawWind(ctx, w, h, strong) {
    ctx.strokeStyle = strong ? "rgba(215,240,255,0.42)" : "rgba(205,230,245,0.28)";
    ctx.lineWidth = strong ? 2 : 1.4;
    ctx.lineCap = "round";
    for (var i = 0; i < windLines.length; i++) {
      var wl = windLines[i];
      ctx.globalAlpha = wl.alpha * (strong ? 1.25 : 1);
      ctx.beginPath();
      ctx.moveTo(wl.x, wl.y);
      ctx.quadraticCurveTo(wl.x - wl.len * 0.5, wl.y - 5, wl.x - wl.len, wl.y + 2);
      ctx.stroke();
      wl.x -= wl.speed * (strong ? 1.65 : 1);
      if (wl.x < -wl.len) {
        wl.x = w + wl.len + Math.random() * 120;
        wl.y = 50 + Math.random() * (h - 90);
      }
    }
    ctx.globalAlpha = 1;
  }

  function renderFx(ts) {
    if (!fxCanvas || !fxCtx) return;
    if (isMobile) {
      var gap = 45;
      if (ts && lastMob && ts - lastMob < gap) { rafId = root.requestAnimationFrame(renderFx); return; }
      lastMob = ts || 0;
    }
    tick++;
    var fx = currentFx();
    var w = fxCanvas.width, h = fxCanvas.height;
    fxCtx.clearRect(0, 0, w, h);

    if (fx === "none") { rafId = 0; return; }

    var animate = false;

    if (fx === "sun") {
      var g = fxCtx.createRadialGradient(w * 0.84, h * 0.14, 16, w * 0.84, h * 0.14, Math.max(w, h) * 0.52);
      g.addColorStop(0, "rgba(255,228,125,0.42)");
      g.addColorStop(0.35, "rgba(255,205,95,0.16)");
      g.addColorStop(1, "rgba(255,205,95,0)");
      fxCtx.fillStyle = g;
      fxCtx.fillRect(0, 0, w, h);
      fxCtx.fillStyle = "rgba(255,244,185,0.72)";
      fxCtx.beginPath();
      fxCtx.arc(w * 0.84, h * 0.14, 28 + Math.sin(tick * 0.04) * 3, 0, Math.PI * 2);
      fxCtx.fill();
      animate = true;
    }

    if (fx === "night") {
      // Soft indigo wash ONLY in the upper sky so shops, signs and streetlights stay 100% vibrant!
      var ng = fxCtx.createLinearGradient(0, 0, 0, h * 0.36);
      ng.addColorStop(0, "rgba(10,20,58,0.42)");
      ng.addColorStop(0.55, "rgba(10,20,58,0.12)");
      ng.addColorStop(1, "rgba(10,20,58,0)");
      fxCtx.fillStyle = ng;
      fxCtx.fillRect(0, 0, w, h * 0.36);
      // twinkling stars tucked in the upper sky
      for (var s = 0; s < stars.length; s++) {
        var st = stars[s];
        if (st.y > h * 0.24) continue;
        var a = 0.4 + 0.55 * Math.abs(Math.sin(tick * 0.025 + st.phase));
        fxCtx.fillStyle = "rgba(240,248,255," + a.toFixed(2) + ")";
        fxCtx.beginPath();
        fxCtx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        fxCtx.fill();
      }
      // soft moon in top-right sky
      var mg = fxCtx.createRadialGradient(w * 0.84, h * 0.11, 6, w * 0.84, h * 0.11, 90);
      mg.addColorStop(0, "rgba(245,250,255,0.92)");
      mg.addColorStop(0.22, "rgba(190,220,255,0.28)");
      mg.addColorStop(1, "rgba(190,220,255,0)");
      fxCtx.fillStyle = mg;
      fxCtx.beginPath();
      fxCtx.arc(w * 0.84, h * 0.11, 90, 0, Math.PI * 2);
      fxCtx.fill();
      // subtle night clouds strictly in the top sky band so signs stay crisp
      if (state.override === "live" && state.data && state.data.current && state.data.current.weather_code >= 1) {
        for (var nc = 0; nc < 3; nc++) {
          var cln = clouds[nc];
          drawCloud(fxCtx, cln.x, Math.min(cln.y, h * 0.12), cln.r * 0.85, 0.08);
          cln.x += cln.speed * 0.55;
          if (cln.x > w + cln.r * 2) cln.x = -cln.r * 2;
        }
      }
      animate = true;
    }

    if (fx === "cloudy") {
      var cg = fxCtx.createLinearGradient(0, 0, 0, h * 0.30);
      cg.addColorStop(0, "rgba(140,165,195,0.16)");
      cg.addColorStop(1, "rgba(140,165,195,0)");
      fxCtx.fillStyle = cg;
      fxCtx.fillRect(0, 0, w, h * 0.30);
      for (var c = 0; c < clouds.length; c++) {
        var cl = clouds[c];
        drawCloud(fxCtx, cl.x, Math.min(cl.y, h * 0.16), cl.r * 0.9, Math.min(cl.alpha, 0.22));
        cl.x += cl.speed;
        if (cl.x > w + cl.r * 2) cl.x = -cl.r * 2.2;
      }
      animate = true;
    }

    if (fx === "wind") {
      drawWind(fxCtx, w, h, true);
      for (var wc = 0; wc < 4; wc++) {
        var wcl = clouds[wc];
        drawCloud(fxCtx, wcl.x, wcl.y, wcl.r * 0.9, 0.16);
        wcl.x += wcl.speed * 2.8;
        if (wcl.x > w + wcl.r * 2) wcl.x = -wcl.r * 2.2;
      }
      animate = true;
    }

    if (fx === "fog") {
      fxCtx.fillStyle = "rgba(210,222,232,0.26)";
      fxCtx.fillRect(0, 0, w, h);
      for (var fb = 0; fb < fogBands.length; fb++) {
        var f = fogBands[fb];
        var fg = fxCtx.createLinearGradient(f.x, f.y, f.x + f.w, f.y);
        fg.addColorStop(0, "rgba(230,238,245,0)");
        fg.addColorStop(0.5, "rgba(230,238,245,0.22)");
        fg.addColorStop(1, "rgba(230,238,245,0)");
        fxCtx.fillStyle = fg;
        fxCtx.fillRect(f.x, f.y, f.w, f.h);
        f.x += f.speed;
        if (f.x > w + 40) f.x = -f.w;
      }
      animate = true;
    }

    if (fx === "rain" || fx === "storm") {
      // Keep the rain tint in the upper sky only so shops and streetlights stay bright
      var rg = fxCtx.createLinearGradient(0, 0, 0, h * 0.45);
      rg.addColorStop(0, fx === "storm" ? "rgba(8,14,30,0.32)" : "rgba(14,26,44,0.18)");
      rg.addColorStop(1, "rgba(14,26,44,0)");
      fxCtx.fillStyle = rg;
      fxCtx.fillRect(0, 0, w, h * 0.45);
      if (fx === "storm" && tick % 240 === 0) {
        fxCtx.fillStyle = "rgba(235,245,255,0.28)";
        fxCtx.fillRect(0, 0, w, h);
      }
      if (fx === "storm") drawWind(fxCtx, w, h, true);
      fxCtx.strokeStyle = fx === "storm" ? "rgba(195,225,255,0.62)" : "rgba(180,225,255,0.48)";
      fxCtx.lineWidth = fx === "storm" ? 1.8 : 1.35;
      fxCtx.beginPath();
      for (var i = 0; i < drops.length; i++) {
        var d = drops[i];
        fxCtx.moveTo(d.x, d.y);
        fxCtx.lineTo(d.x - (fx === "storm" ? 6 : 3), d.y + d.len);
        d.x -= fx === "storm" ? 5.2 : 2.6;
        d.y += d.speed * (fx === "storm" ? 1.45 : 1);
        if (d.y > h) { d.y = -20; d.x = Math.random() * (w + 140); }
        if (d.x < -30) d.x = w + 30;
      }
      fxCtx.stroke();
      animate = true;
    }

    rafId = animate ? root.requestAnimationFrame(renderFx) : 0;
  }

  function kickFx() {
    ensureCanvas();
    if (rafId) { root.cancelAnimationFrame(rafId); rafId = 0; }
    renderFx();
  }

  function renderUI() {
    if (!badge || !pop) return;
    if (state.inShop) {
      badge.style.display = "none";
      pop.style.display = "none";
      state.open = false;
      kickFx();
      return;
    }
    badge.style.display = "inline-flex";
    var cur = state.data && state.data.current;
    var ov = state.override;
    var info;
    if (ov !== "live") {
      var map = {
        sun: { label: "نهار مشمس (معاينة)", icon: "☀️" },
        cloudy: { label: "غيوم (معاينة)", icon: "☁️" },
        wind: { label: "رياح (معاينة)", icon: "💨" },
        rain: { label: "مطر (معاينة)", icon: "🌧️" },
        storm: { label: "عاصف (معاينة)", icon: "⛈️" },
        fog: { label: "ضباب (معاينة)", icon: "🌫️" },
        night: { label: "ليل (معاينة)", icon: "🌙" },
      };
      info = map[ov] || { label: "حقيقي", icon: "🌤️" };
    } else if (cur) {
      info = describe(cur.weather_code, cur.is_day);
    } else {
      info = { label: "دمياط الجديدة", icon: "🌤️" };
    }

    var tempTxt = cur && typeof cur.temperature_2m === "number" ? Math.round(cur.temperature_2m) + "°C" : "--";
    badge.textContent = info.icon + " " + tempTxt + " · " + info.label;

    var hoursHtml = "";
    if (state.data && state.data.hourly && state.data.hourly.time) {
      var times = state.data.hourly.time;
      var temps = state.data.hourly.temperature_2m || [];
      var codes = state.data.hourly.weather_code || [];
      var nowHour = new Date().getHours();
      var start = 0;
      for (var i = 0; i < times.length; i++) {
        var hh = parseInt(String(times[i]).slice(11, 13), 10);
        if (hh >= nowHour) { start = i; break; }
      }
      for (var j = start; j < Math.min(times.length, start + 6); j++) {
        var hLabel = String(times[j]).slice(11, 16);
        var hrNum = parseInt(hLabel.slice(0, 2), 10);
        var hd = describe(codes[j], hrNum >= 6 && hrNum < 18);
        var ht = typeof temps[j] === "number" ? Math.round(temps[j]) + "°" : "--";
        hoursHtml += '<div class="wx-h"><div>' + hLabel + "</div><div>" + hd.icon + "</div><b>" + ht + "</b></div>";
      }
    }

    var modes = [
      ["live", "حقيقي"],
      ["sun", "مشمس"],
      ["cloudy", "غيوم"],
      ["wind", "رياح"],
      ["rain", "مطر"],
      ["storm", "عاصف"],
      ["fog", "ضباب"],
      ["night", "ليل"],
    ];
    var modesHtml = modes
      .map(function (m) {
        return '<button type="button" data-wx-m="' + m[0] + '" class="' + (state.override === m[0] ? "on" : "") + '">' + m[1] + "</button>";
      })
      .join("");

    var hum = cur && cur.relative_humidity_2m != null ? "💧 الرطوبة: " + cur.relative_humidity_2m + "%" : "";
    var wind = cur && cur.wind_speed_10m != null ? "💨 الرياح: " + Math.round(cur.wind_speed_10m) + " كم/س" : "";
    var dn = cur ? (cur.is_day ? "☀️ نهار الآن" : "🌙 ليل الآن") : "";

    pop.innerHTML =
      '<div class="wx-head"><strong>طقس دمياط الجديدة</strong>' +
      '<span style="display:inline-flex;align-items:center;gap:8px">' +
      '<span style="font-size:12px;opacity:.85">' + info.icon + " " + tempTxt + "</span>" +
      '<button type="button" class="wx-close" data-wx-close aria-label="إغلاق">×</button>' +
      "</span></div>" +
      '<div class="wx-meta">' +
      (dn ? "<span>" + dn + "</span>" : "") +
      (hum ? "<span>" + hum + "</span>" : "") +
      (wind ? "<span>" + wind + "</span>" : "") +
      (!cur ? "<span>غير متصل — جاري عرض آخر بيانات</span>" : "") +
      "</div>" +
      (hoursHtml ? '<div class="wx-hours">' + hoursHtml + "</div>" : "") +
      '<div style="font-size:11px;opacity:.75;margin-bottom:6px">جرّب واختبر أي حالة جو هنا:</div>' +
      '<div class="wx-modes">' + modesHtml + "</div>";

    var closeBtn = pop.querySelector("[data-wx-close]");
    if (closeBtn) {
      closeBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        state.open = false;
        renderUI();
      });
    }

    pop.querySelectorAll("[data-wx-m]").forEach(function (btn) {
      btn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        state.override = btn.getAttribute("data-wx-m") || "live";
        setOverride(state.override);
        renderUI();
        kickFx();
      });
    });

    pop.style.display = state.open ? "block" : "none";
    placeBadge();
    kickFx();
  }

  function placeBadge() {
    if (!badge || !pop) return;
    if (root.innerWidth <= 640) {
      var anchorBottom = 152;
      var refs = [document.querySelector("button[data-grm-open]"), document.querySelector("#mp-launch")];
      for (var i = 0; i < refs.length; i++) {
        var el = refs[i];
        if (!el || getComputedStyle(el).display === "none") continue;
        var rc = el.getBoundingClientRect();
        if (rc.height > 0 && rc.bottom + 8 > anchorBottom) anchorBottom = Math.round(rc.bottom + 8);
      }
      badge.style.top = anchorBottom + "px";
      badge.style.right = "10px";
      badge.style.left = "auto";
      badge.style.transform = "none";
      var bRect = badge.getBoundingClientRect();
      var popTop = bRect.height > 0 ? Math.round(bRect.bottom + 8) : anchorBottom + 42;
      pop.style.top = popTop + "px";
      pop.style.left = "10px";
      pop.style.right = "10px";
      pop.style.width = "auto";
      pop.style.transform = "none";
    } else {
      badge.style.top = "";
      badge.style.right = "";
      badge.style.left = "";
      badge.style.transform = "";
      pop.style.top = "";
      pop.style.left = "";
      pop.style.right = "";
      pop.style.width = "";
      pop.style.transform = "";
    }
  }

  function isObstructed() {
    var mode = document.body.dataset.grMode || "";
    if (mode && mode !== "city") return true;
    var exitBtn = document.getElementById("gr-shop-exit");
    if (exitBtn && exitBtn.style.display !== "none") return true;
    if (document.querySelector(".gr-backdrop")) return true;
    if (!mode) {
      var btns = document.querySelectorAll("button");
      for (var i = 0; i < btns.length; i++) {
        if ((btns[i].textContent || "").trim() === "ابدأ اللعب" && btns[i].offsetParent !== null) return true;
      }
    }
    return false;
  }

  function syncInShop() {
    var hide = isObstructed();
    if (hide !== state.inShop) {
      state.inShop = hide;
      renderUI();
    } else if (!hide) {
      placeBadge();
    }
  }

  function fetchWeather() {
    var cached = readCache();
    if (cached) {
      state.data = cached.data;
      renderUI();
      if (Date.now() - cached.at < CACHE_TTL) return;
    }
    if (!root.fetch) return;
    root
      .fetch(URL)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && j.current) {
          state.data = j;
          writeCache(j);
          renderUI();
        }
      })
      .catch(function () {});
  }

  function init() {
    ensureStyles();
    badge = document.createElement("button");
    badge.id = "gr-wx-badge";
    badge.type = "button";
    badge.setAttribute("aria-label", "حالة الطقس في دمياط الجديدة");
    badge.addEventListener("click", function (ev) {
      ev.stopPropagation();
      state.open = !state.open;
      renderUI();
    });
    pop = document.createElement("div");
    pop.id = "gr-wx-pop";
    pop.addEventListener("click", function (ev) { ev.stopPropagation(); });
    document.addEventListener("click", function () {
      if (state.open) { state.open = false; renderUI(); }
    });
    document.body.appendChild(badge);
    document.body.appendChild(pop);

    root.addEventListener("resize", placeBadge);
    syncInShop();
    renderUI();
    fetchWeather();

    if (typeof MutationObserver !== "undefined" && document.body) {
      var queued = false;
      new MutationObserver(function () {
        if (queued) return;
        queued = true;
        var run = function () { queued = false; syncInShop(); };
        if (root.requestAnimationFrame) root.requestAnimationFrame(run);
        else root.setTimeout(run, 50);
      }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "data-gr-mode"] });
    }
    root.setInterval(fetchWeather, CACHE_TTL);
  }

  root.GRIDORA_WEATHER = {
    getData: function () { return state.data; },
    getFx: currentFx,
    setMode: function (m) { state.override = m || "live"; setOverride(state.override); renderUI(); },
    refresh: fetchWeather,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(typeof window !== "undefined" ? window : this);
