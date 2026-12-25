/* Gridora AI: render resolution and surface detail for the 3D map.
   Own file. Remove the script tag in map3d.html and everything reverts.
   Why: the page renders with antialias off at a pixel ratio capped at 1.6,
   so on a 2x+ phone screen every rendered pixel covers ~1.75 device pixels
   and edges look blocky. This raises the ratio, adapts it down if frames
   get slow, sharpens texture filtering at grazing angles, and gives the
   flat surfaces a normal map derived from their own detail canvas. */
(function () {
  "use strict";
  var CAP = 2.0;        // ceiling for the render ratio
  var FLOOR = 1.15;     // never go below this
  var FALLBACK = 1.35;  // the single step down, taken at most once per session
  var SLOW_MS = 26;     // median frame above this counts as too slow
  var NORMAL_MAX_TEX = 5;
  var NORMAL_MAX_PX = 1024;
  var state = { ratio: null, adjusts: 0, textures: 0, normals: 0, median: null };

  function api() { return window.__GRIDORA_3D__ || null; }

  function setRatio(r) {
    var a = api(); if (!a || !a.renderer) return;
    var renderer = a.renderer, cv = renderer.domElement;
    r = Math.max(FLOOR, Math.min(CAP, Math.round(r * 100) / 100));
    state.ratio = r;
    window.__GRIDORA_PIXEL_CAP__ = r;   // the page's own resize handler reads this
    renderer.setPixelRatio(r);
    renderer.setSize(cv.clientWidth || window.innerWidth, cv.clientHeight || window.innerHeight, false);
    window.__GRIDORA_Q__ = state;
  }

  function sharpenFiltering() {
    var a = api(); if (!a || !a.renderer || !a.scene) return;
    var maxA = Math.min(a.renderer.capabilities.getMaxAnisotropy() || 1, 8);
    var seen = {}, n = 0;
    a.scene.traverse(function (o) {
      if (!o.isMesh) return;
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i]; if (!m) continue;
        var keys = ["map", "emissiveMap", "roughnessMap", "alphaMap"];
        for (var k = 0; k < keys.length; k++) {
          var t = m[keys[k]];
          if (!t || seen[t.uuid]) continue;
          seen[t.uuid] = 1; n++;
          if (t.anisotropy !== maxA) { t.anisotropy = maxA; t.needsUpdate = true; }
        }
      }
    });
    state.textures = n;
    window.__GRIDORA_Q__ = state;
  }

  function normalFromCanvas(src, strength) {
    var w = src.width, h = src.height;
    if (!w || !h || w * h > 1024 * 1024) return null;
    var data;
    try { data = src.getContext("2d").getImageData(0, 0, w, h).data; } catch (e) { return null; }
    var lum = new Float32Array(w * h);
    for (var i = 0, p = 0; i < lum.length; i++, p += 4) {
      lum[i] = (data[p] * 0.299 + data[p + 1] * 0.587 + data[p + 2] * 0.114) / 255;
    }
    var out = document.createElement("canvas"); out.width = w; out.height = h;
    var ctx = out.getContext("2d"), img = ctx.createImageData(w, h), o = img.data;
    for (var y = 0; y < h; y++) {
      var yu = ((y - 1 + h) % h) * w, yd = ((y + 1) % h) * w, yr = y * w;
      for (var x = 0; x < w; x++) {
        var xl = (x - 1 + w) % w, xr = (x + 1) % w;
        var dx = (lum[yr + xr] - lum[yr + xl]) * strength;
        var dy = (lum[yd + x] - lum[yu + x]) * strength;
        var nx = -dx, ny = -dy, len = Math.sqrt(nx * nx + ny * ny + 1) || 1;
        var q = (yr + x) * 4;
        o[q] = (nx / len * 0.5 + 0.5) * 255;
        o[q + 1] = (ny / len * 0.5 + 0.5) * 255;
        o[q + 2] = (1 / len * 0.5 + 0.5) * 255;
        o[q + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  function addSurfaceDetail() {
    var a = api(); if (!a || !a.scene) return;
    var built = {}, count = 0;
    a.scene.traverse(function (o) {
      if (!o.isMesh || count >= NORMAL_MAX_TEX) return;
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i];
        if (!m || m.normalMap || !m.map) continue;
        var img = m.map.image;
        if (!img || !img.getContext) continue;
        var w = img.width, h = img.height;
        if (w < 256 || h < 256 || w > NORMAL_MAX_PX || h > NORMAL_MAX_PX) continue;
        var key = w + "x" + h + ":" + m.map.uuid;
        var canvas = built[key];
        if (canvas === undefined) { canvas = normalFromCanvas(img, 1.6); built[key] = canvas; if (canvas) count++; }
        if (!canvas) continue;
        var nt = m.map.clone();
        nt.image = canvas;
        nt.needsUpdate = true;
        try { nt.colorSpace = ""; } catch (e) {}
        m.normalMap = nt;
        if (m.normalScale && m.normalScale.set) m.normalScale.set(0.5, 0.5);
        m.needsUpdate = true;
      }
    });
    state.normals = count;
    window.__GRIDORA_Q__ = state;
  }

  function medianFrame(ms) {
    return new Promise(function (resolve) {
      var times = [], last = 0, t0 = performance.now();
      function tick(t) {
        if (last) times.push(t - last);
        last = t;
        if (t - t0 < ms) requestAnimationFrame(tick);
        else {
          if (!times.length) return resolve(null);
          times.sort(function (x, y) { return x - y; });
          resolve(times[Math.floor(times.length / 2)]);
        }
      }
      requestAnimationFrame(tick);
    });
  }

  function watch() {
    // One decision per session, made early while he is still, and only ever downward.
    // Re-sizing the drawing buffer while he plays is what caused the black flashes,
    // so after this single measurement the resolution never changes again.
    var samples = [], last = 0, t0 = 0, decided = false, moved = false, start = null;
    function tick(t) {
      if (!t0) t0 = t;
      if (last) samples.push(t - last);
      last = t;
      if (decided) { requestAnimationFrame(tick); return; }
      if (window.__GRIDORA_Q_LOCK__) { samples = []; t0 = t; requestAnimationFrame(tick); return; }
      try {
        var pl = api() && api().player;
        if (pl && pl.pos) {
          if (!start) start = { x: pl.pos.x, z: pl.pos.z };
          if (Math.hypot(pl.pos.x - start.x, pl.pos.z - start.z) > 0.4) moved = true;
        }
      } catch (e) {}
      if (t - t0 >= 1200) {
        if (samples.length >= 3) {
          samples.sort(function (x, y) { return x - y; });
          var med = samples[Math.floor(samples.length / 2)];
          state.median = Math.round(med * 10) / 10;
          if (med > SLOW_MS) {
            if (!moved) { setRatio(FALLBACK); state.adjusts++; }
            state.skipped = moved ? "moving" : null;
          }
          decided = true;
        }
        samples = []; t0 = t;
        window.__GRIDORA_Q__ = state;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function start() {
    var a = api();
    if (!a || !a.renderer || !a.scene) { setTimeout(start, 200); return; }
    var forced = /[?&]qdetail=1/.test(location.search);
    setRatio(Math.min(window.devicePixelRatio || 1, CAP));
    // Decide the expensive extras from how this device actually runs at the new
    // resolution: on a slow phone the sharper resolution is the win, and the
    // filtering and normal maps stay off rather than dragging the frame rate down.
    setTimeout(function () {
      medianFrame(1200).then(function (med) {
        state.median = med === null ? null : Math.round(med * 10) / 10;
        state.fast = forced || (med !== null && med <= 24);
        state.detail = state.fast ? "on" : "off";
        if (state.fast) { sharpenFiltering(); addSurfaceDetail(); }
        window.__GRIDORA_Q__ = state;
        if (state.fast) setTimeout(sharpenFiltering, 4000);
      });
    }, 1200);
    watch();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
