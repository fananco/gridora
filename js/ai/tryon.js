/* Gridora — Live AR Virtual Try-On Boutique (#1 v2).
   100% client-side, zero server, zero upload, lazy-loaded MediaPipe Tasks Vision:
     · PoseLandmarker (lite) tracks shoulders/torso/hips for real T-shirts & Hoodies
     · FaceLandmarker tracks head/forehead/eyes/temples for Caps & Glasses
     · Upload ANY real product photo (JPG/PNG/WebP): instant edge flood-fill background
       removal + alpha feathering + auto tight crop + lighting/shadow blend + EMA smoothing!
     · Seamless fallback to male/female upper-body avatar when camera isn't available. */
(function (root) {
  "use strict";

  var SAVE_KEY = "gridora-accessory-v1";
  var MP_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs";
  var MP_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm";
  var POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";
  var FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task";

  var BUILTIN = [
    { id: "none", name: "بدون", icon: "🚫", type: "none" },
    { id: "tee", name: "تيشرت", icon: "👕", type: "shirt" },
    { id: "hoodie", name: "هودي", icon: "🧥", type: "hoodie" },
    { id: "cap", name: "كاب", icon: "🧢", type: "cap" },
    { id: "shades", name: "نظارة", icon: "🕶️", type: "glasses" },
    { id: "aviator", name: "أفياتور", icon: "😎", type: "glasses" },
    { id: "round", name: "مدورة", icon: "🤓", type: "glasses" },
    { id: "crown", name: "تاج", icon: "👑", type: "cap" },
    { id: "headphones", name: "سماعة", icon: "🎧", type: "cap" },
  ];

  var TYPES = [
    { id: "shirt", label: "تيشرت", icon: "👕" },
    { id: "hoodie", label: "هودي", icon: "🧥" },
    { id: "cap", label: "كاب", icon: "🧢" },
    { id: "glasses", label: "نظارة", icon: "🕶️" },
  ];

  /* ---------- Built-in illustrated garment sprites (work with AR & Avatar!) ---------- */
  var spriteCache = {};
  function makeBuiltinSprite(id) {
    if (spriteCache[id]) return spriteCache[id];
    var c = document.createElement("canvas");
    c.width = 400; c.height = 400;
    var ctx = c.getContext("2d");
    ctx.clearRect(0, 0, 400, 400);

    if (id === "tee") {
      // Modern Gridora teal/charcoal T-shirt
      var g = ctx.createLinearGradient(0, 60, 0, 360);
      g.addColorStop(0, "#1d303c"); g.addColorStop(1, "#111b23");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(135, 62);
      ctx.quadraticCurveTo(200, 108, 265, 62);
      ctx.lineTo(318, 76); ctx.lineTo(384, 152); ctx.lineTo(334, 198);
      ctx.lineTo(300, 162); ctx.lineTo(298, 362); ctx.lineTo(102, 362);
      ctx.lineTo(100, 162); ctx.lineTo(66, 198); ctx.lineTo(16, 152);
      ctx.lineTo(82, 76); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#7fd6c4"; ctx.lineWidth = 5; ctx.stroke();
      // collar rib
      ctx.strokeStyle = "rgba(127,214,196,0.55)"; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(138, 66); ctx.quadraticCurveTo(200, 114, 262, 66); ctx.stroke();
      // subtle chest logo
      ctx.fillStyle = "#7fd6c4";
      ctx.font = "900 32px Cairo, system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.fillText("GRIDORA", 200, 192);
      ctx.fillStyle = "#ffd166"; ctx.fillRect(156, 206, 88, 5);
    } else if (id === "hoodie") {
      var gh = ctx.createLinearGradient(0, 30, 0, 380);
      gh.addColorStop(0, "#242834"); gh.addColorStop(1, "#14161f");
      ctx.fillStyle = gh;
      // low collar hood curve (never covers the face!)
      ctx.beginPath();
      ctx.moveTo(132, 82); ctx.quadraticCurveTo(200, 128, 268, 82);
      ctx.lineTo(256, 62); ctx.quadraticCurveTo(200, 88, 144, 62);
      ctx.closePath(); ctx.fill();
      // torso + long sleeves
      ctx.fillStyle = gh;
      ctx.beginPath();
      ctx.moveTo(128, 72);
      ctx.quadraticCurveTo(200, 128, 272, 72);
      ctx.lineTo(324, 88); ctx.lineTo(382, 264); ctx.lineTo(328, 276);
      ctx.lineTo(298, 178); ctx.lineTo(304, 366); ctx.lineTo(96, 366);
      ctx.lineTo(102, 178); ctx.lineTo(72, 276); ctx.lineTo(18, 264);
      ctx.lineTo(76, 88); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#3f4a5c"; ctx.lineWidth = 4; ctx.stroke();
      // kangaroo pocket
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.beginPath();
      ctx.moveTo(132, 278); ctx.lineTo(268, 278);
      ctx.lineTo(280, 336); ctx.lineTo(120, 336); ctx.closePath(); ctx.fill();
      // drawstrings
      ctx.strokeStyle = "#e8eef2"; ctx.lineWidth = 4.5; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(176, 114); ctx.lineTo(174, 182); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(224, 114); ctx.lineTo(228, 176); ctx.stroke();
      // ribbed hem & cuffs
      ctx.fillStyle = "#191c26";
      ctx.fillRect(98, 348, 204, 18);
    } else if (id === "cap") {
      ctx.fillStyle = "#161d28";
      ctx.beginPath(); ctx.arc(200, 224, 128, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#202b3c";
      ctx.beginPath(); ctx.ellipse(200, 226, 166, 34, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = "#7fd6c4";
      ctx.beginPath(); ctx.arc(200, 100, 16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(200, 224, 120, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else if (id === "crown") {
      ctx.fillStyle = "#ffd166"; ctx.strokeStyle = "#b07d12"; ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(76, 286); ctx.lineTo(94, 152); ctx.lineTo(154, 226);
      ctx.lineTo(200, 114); ctx.lineTo(246, 226); ctx.lineTo(306, 152);
      ctx.lineTo(324, 286); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ff5a5f"; ctx.beginPath(); ctx.arc(200, 240, 18, 0, Math.PI * 2); ctx.fill();
    } else if (id === "headphones") {
      ctx.strokeStyle = "#1f2a38"; ctx.lineWidth = 26; ctx.lineCap = "round";
      ctx.beginPath(); ctx.arc(200, 210, 146, Math.PI * 1.04, -0.04 * Math.PI); ctx.stroke();
      ctx.fillStyle = "#7fd6c4";
      ctx.beginPath(); ctx.roundRect(30, 182, 46, 112, 20); ctx.fill();
      ctx.beginPath(); ctx.roundRect(324, 182, 46, 112, 20); ctx.fill();
    } else if (id === "shades") {
      ctx.fillStyle = "rgba(12,16,24,0.94)"; ctx.strokeStyle = "#1c222d"; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.roundRect(38, 150, 144, 90, 22); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(218, 150, 144, 90, 22); ctx.fill(); ctx.stroke();
      ctx.fillRect(180, 174, 40, 16);
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.fillRect(62, 168, 36, 14); ctx.fillRect(242, 168, 36, 14);
    } else if (id === "aviator") {
      ctx.fillStyle = "rgba(28,48,68,0.82)"; ctx.strokeStyle = "#d4af37"; ctx.lineWidth = 12;
      ctx.beginPath(); ctx.roundRect(36, 146, 148, 108, [26, 26, 58, 44]); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(216, 146, 148, 108, [26, 26, 44, 58]); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(182, 166); ctx.lineTo(218, 166); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(184, 184); ctx.lineTo(216, 184); ctx.stroke();
    } else if (id === "round") {
      ctx.fillStyle = "rgba(180,220,255,0.22)"; ctx.strokeStyle = "#d8b46a"; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.arc(124, 200, 68, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(276, 200, 68, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(192, 198); ctx.lineTo(208, 198); ctx.stroke();
    }

    var cropped = cropAlpha(c);
    spriteCache[id] = cropped;
    return cropped;
  }

  /* ---------- Fast Client-Side Background Removal + Auto Crop ---------- */
  function cropAlpha(srcCanvas) {
    var w = srcCanvas.width, h = srcCanvas.height;
    var ctx = srcCanvas.getContext("2d");
    var data = ctx.getImageData(0, 0, w, h).data;
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 20) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) return srcCanvas;
    var pad = 2;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
    var out = document.createElement("canvas");
    out.width = maxX - minX + 1;
    out.height = maxY - minY + 1;
    out.getContext("2d").drawImage(srcCanvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }

  function colorDist(r1, g1, b1, r2, g2, b2) {
    var dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  function processProductImage(img, tol, doRemoveBg) {
    var maxSide = 480;
    var sc = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    var w = Math.max(1, Math.round((img.naturalWidth || img.width) * sc));
    var h = Math.max(1, Math.round((img.naturalHeight || img.height) * sc));
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);

    if (!doRemoveBg) return c;

    var id = ctx.getImageData(0, 0, w, h);
    var d = id.data;
    // Check if already transparent PNG (sample corners)
    var corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + (w - 1)) * 4];
    var alphaSum = 0;
    for (var k = 0; k < corners.length; k++) alphaSum += d[corners[k] + 3];
    if (alphaSum / 4 < 200) return cropAlpha(c);

    // Median RGB of corners as background color reference
    var rs = [], gs = [], bs = [];
    for (var k2 = 0; k2 < corners.length; k2++) {
      rs.push(d[corners[k2]]); gs.push(d[corners[k2] + 1]); bs.push(d[corners[k2] + 2]);
    }
    rs.sort(function (a, b) { return a - b; });
    gs.sort(function (a, b) { return a - b; });
    bs.sort(function (a, b) { return a - b; });
    var br = (rs[1] + rs[2]) / 2, bg = (gs[1] + gs[2]) / 2, bb = (bs[1] + bs[2]) / 2;

    // Edge flood-fill (protects white logos/text inside a dark hoodie or shirt!)
    var n = w * h;
    var vis = new Uint8Array(n);
    var queue = new Int32Array(n);
    var head = 0, tail = 0;
    var soft = tol + 18;

    function push(idx) {
      if (vis[idx]) return;
      var p = idx * 4;
      var dist = colorDist(d[p], d[p + 1], d[p + 2], br, bg, bb);
      if (dist <= tol) {
        vis[idx] = 1;
        d[p + 3] = 0;
        queue[tail++] = idx;
      } else if (dist <= soft) {
        vis[idx] = 2;
        var a = Math.round(((dist - tol) / (soft - tol)) * 255);
        d[p + 3] = Math.min(d[p + 3], a);
      }
    }

    for (var x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (var y = 0; y < h; y++) { push(y * w); push(y * w + (w - 1)); }

    while (head < tail) {
      var cur = queue[head++];
      var cx = cur % w, cy = (cur - cx) / w;
      if (cx > 0) push(cur - 1);
      if (cx + 1 < w) push(cur + 1);
      if (cy > 0) push(cur - w);
      if (cy + 1 < h) push(cur + w);
    }

    ctx.putImageData(id, 0, 0);
    return cropAlpha(c);
  }

  /* ---------- Lazy MediaPipe Loader (0 KB until user enables camera) ---------- */
  var mp = { mod: null, vision: null, pose: null, face: null, loadingPose: false, loadingFace: false, err: "" };

  function loadMpVision() {
    if (mp.vision) return Promise.resolve(mp.vision);
    return import(MP_BUNDLE).then(function (m) {
      mp.mod = m;
      return m.FilesetResolver.forVisionTasks(MP_WASM);
    }).then(function (v) {
      mp.vision = v;
      return v;
    });
  }

  function ensurePose() {
    if (mp.pose) return Promise.resolve(mp.pose);
    if (mp.loadingPose) return null;
    mp.loadingPose = true;
    state.trackMsg = "جاري تحميل تتبّع الجسم (Pose AR)…";
    renderStatus();
    return loadMpVision().then(function (v) {
      return mp.mod.PoseLandmarker.createFromOptions(v, {
        baseOptions: { modelAssetPath: POSE_MODEL, delegate: "GPU" },
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: 0.45,
        minTrackingConfidence: 0.45,
      }).catch(function () {
        return mp.mod.PoseLandmarker.createFromOptions(v, {
          baseOptions: { modelAssetPath: POSE_MODEL, delegate: "CPU" },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      });
    }).then(function (inst) {
      mp.pose = inst;
      mp.loadingPose = false;
      state.trackMsg = "Pose AR جاهز — قف قدام الكاميرا وهيلبس مع حركتك";
      renderStatus();
      return inst;
    }).catch(function () {
      mp.loadingPose = false;
      mp.err = "تعذّر تحميل تتبّع الجسم — الوضع اليدوي شغّال.";
      state.trackMsg = mp.err;
      renderStatus();
      return null;
    });
  }

  function ensureFace() {
    if (mp.face) return Promise.resolve(mp.face);
    if (mp.loadingFace) return null;
    mp.loadingFace = true;
    state.trackMsg = "جاري تحميل تتبّع الوجه (Face AR)…";
    renderStatus();
    return loadMpVision().then(function (v) {
      return mp.mod.FaceLandmarker.createFromOptions(v, {
        baseOptions: { modelAssetPath: FACE_MODEL, delegate: "GPU" },
        runningMode: "VIDEO",
        numFaces: 1,
        minFaceDetectionConfidence: 0.45,
        minTrackingConfidence: 0.45,
      }).catch(function () {
        return mp.mod.FaceLandmarker.createFromOptions(v, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate: "CPU" },
          runningMode: "VIDEO",
          numFaces: 1,
          minFaceDetectionConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
      });
    }).then(function (inst) {
      mp.face = inst;
      mp.loadingFace = false;
      state.trackMsg = "Face AR جاهز — حرّك راسك وشوفه بيتحرك معاك";
      renderStatus();
      return inst;
    }).catch(function () {
      mp.loadingFace = false;
      mp.err = "تعذّر تحميل تتبّع الوجه — الوضع اليدوي شغّال.";
      state.trackMsg = mp.err;
      renderStatus();
      return null;
    });
  }

  /* ---------- State & Smoothing ---------- */
  var modal = null, stream = null, videoEl = null, canvasEl = null, raf = 0;
  var lightCanvas = document.createElement("canvas");
  lightCanvas.width = 16; lightCanvas.height = 16;
  var lightCtx = lightCanvas.getContext("2d");

  var state = {
    mode: "avatar",       // "camera" | "avatar"
    mirror: true,
    item: (function () { try { return root.localStorage.getItem(SAVE_KEY) || "tee"; } catch (e) { return "tee"; } })(),
    customImg: null,      // raw HTMLImageElement
    customSprite: null,   // processed transparent cropped canvas
    customType: "shirt",  // "shirt" | "hoodie" | "cap" | "glasses"
    removeBg: true,
    bgTol: 38,
    scale: 1.0,
    offX: 0,
    offY: 0,
    opacity: 0.96,
    note: "",
    trackMsg: "",
    tracking: false,
    lastVideoTime: -1,
    lastFoundAt: 0,
    lastLightAt: 0,
    ambientBright: 1.0,
    pose: { cx: 0, cy: 0, w: 0, h: 0, ang: 0, yaw: 1, init: false },
  };

  function activeType() {
    if (state.item === "custom" && state.customSprite) return state.customType;
    var found = BUILTIN.find(function (b) { return b.id === state.item; });
    return found ? found.type : "none";
  }

  function activeSprite() {
    if (state.item === "custom") return state.customSprite;
    if (state.item === "none") return null;
    return makeBuiltinSprite(state.item);
  }

  function smoothAngle(prev, next, alpha) {
    var diff = Math.atan2(Math.sin(next - prev), Math.cos(next - prev));
    return prev + diff * alpha;
  }

  function applyEma(cx, cy, w, h, ang, yaw) {
    var p = state.pose;
    var a = p.init ? 0.36 : 1;
    p.cx = p.init ? p.cx + (cx - p.cx) * a : cx;
    p.cy = p.init ? p.cy + (cy - p.cy) * a : cy;
    p.w = p.init ? p.w + (w - p.w) * a : w;
    p.h = p.init ? p.h + (h - p.h) * a : h;
    p.ang = p.init ? smoothAngle(p.ang, ang, a) : ang;
    p.yaw = p.init ? p.yaw + (yaw - p.yaw) * a : yaw;
    p.init = true;
    state.lastFoundAt = performance.now();
    state.tracking = true;
  }

  function drawCover(ctx, video, cw, ch, mirror) {
    var vw = video.videoWidth || 640, vh = video.videoHeight || 480;
    var cr = cw / ch, vr = vw / vh;
    var sw, sh, sx, sy;
    if (vr > cr) {
      sh = vh; sw = vh * cr;
      sx = (vw - sw) / 2; sy = 0;
    } else {
      sw = vw; sh = vw / cr;
      sx = 0; sy = (vh - sh) / 2;
    }
    ctx.save();
    if (mirror) { ctx.translate(cw, 0); ctx.scale(-1, 1); }
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
    ctx.restore();
    return { sx: sx, sy: sy, sw: sw, sh: sh, vw: vw, vh: vh };
  }

  function mapPt(lm, map, cw, ch, mirror) {
    var px = lm.x * map.vw, py = lm.y * map.vh;
    var nx = (px - map.sx) / map.sw;
    var ny = (py - map.sy) / map.sh;
    return { x: (mirror ? 1 - nx : nx) * cw, y: ny * ch, z: lm.z || 0 };
  }

  function updateAmbientLight() {
    var now = performance.now();
    if (!videoEl || videoEl.readyState < 2 || now - state.lastLightAt < 260) return;
    state.lastLightAt = now;
    try {
      lightCtx.drawImage(videoEl, 0, 0, 16, 16);
      var d = lightCtx.getImageData(0, 0, 16, 16).data;
      var sum = 0;
      for (var i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      var avg = sum / (16 * 16) / 255;
      state.ambientBright = Math.max(0.68, Math.min(1.12, 0.55 + avg * 0.9));
    } catch (e) {}
  }

  function drawAvatar(ctx, w, h, male) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#102032"); g.addColorStop(1, "#090f19");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    var cx = w / 2, headY = h * 0.34;
    // torso & shoulders (matched neatly to garment overlays)
    ctx.fillStyle = male ? "#254a63" : "#5a3254";
    ctx.beginPath();
    ctx.roundRect(cx - 70, headY + 94, 140, h - headY, [36, 36, 0, 0]);
    ctx.fill();
    // arms
    ctx.fillStyle = male ? "#1c384c" : "#452440";
    ctx.beginPath(); ctx.roundRect(cx - 94, headY + 106, 28, 145, 14); ctx.fill();
    ctx.beginPath(); ctx.roundRect(cx + 66, headY + 106, 28, 145, 14); ctx.fill();
    // neck
    ctx.fillStyle = "#eac096"; ctx.fillRect(cx - 18, headY + 56, 36, 42);
    // female back hair
    if (!male) {
      ctx.fillStyle = "#2b1c14";
      ctx.beginPath(); ctx.ellipse(cx, headY - 4, 68, 82, 0, 0, Math.PI * 2); ctx.fill();
    }
    // head
    ctx.fillStyle = "#f0c79e";
    ctx.beginPath(); ctx.ellipse(cx, headY, 56, 68, 0, 0, Math.PI * 2); ctx.fill();
    // hair top
    ctx.fillStyle = male ? "#1d1715" : "#2b1c14";
    ctx.beginPath(); ctx.arc(cx, headY - 22, 56, Math.PI, 0); ctx.fill();
    // eyes & smile
    ctx.fillStyle = "#1c1c24";
    ctx.beginPath(); ctx.arc(cx - 20, headY - 2, 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 20, headY - 2, 5.2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#9b5e4c"; ctx.lineWidth = 3.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.arc(cx, headY + 16, 17, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
  }

  function drawGarment(ctx, sprite, cx, cy, dw, dh, ang, yawScale, isLive) {
    ctx.save();
    ctx.translate(cx + state.offX, cy + state.offY);
    ctx.rotate(ang);
    ctx.scale(yawScale * state.scale, state.scale);
    ctx.globalAlpha = state.opacity;
    if (isLive) {
      ctx.shadowColor = "rgba(0,0,0,0.44)";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 5;
      try { ctx.filter = "brightness(" + state.ambientBright.toFixed(2) + ")"; } catch (e) {}
    }
    ctx.drawImage(sprite, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  function runTracking(type, map, cw, ch, now) {
    if (!videoEl || videoEl.readyState < 2) return;
    if (videoEl.currentTime === state.lastVideoTime) return;
    state.lastVideoTime = videoEl.currentTime;

    var sprite = activeSprite();
    var aspect = sprite ? (sprite.height / Math.max(1, sprite.width)) : 1;

    if (type === "shirt" || type === "hoodie") {
      if (!mp.pose) { ensurePose(); return; }
      var pr;
      try { pr = mp.pose.detectForVideo(videoEl, now); } catch (e) { return; }
      var lms = pr && pr.landmarks && pr.landmarks[0];
      if (!lms || !lms[11] || !lms[12]) return;
      var lS = mapPt(lms[11], map, cw, ch, state.mirror);
      var rS = mapPt(lms[12], map, cw, ch, state.mirror);
      var sDist = Math.hypot(rS.x - lS.x, rS.y - lS.y);
      if (sDist < 24) return;
      // Ensure consistent angle regardless of mirror swap
      var dx = rS.x - lS.x, dy = rS.y - lS.y;
      if (dx < 0) { dx = -dx; dy = -dy; }
      var ang = Math.atan2(dy, dx);
      var midSX = (lS.x + rS.x) / 2, midSY = (lS.y + rS.y) / 2;

      var widthMul = type === "hoodie" ? 1.72 : 1.56;
      var dw = sDist * widthMul;
      var dh = dw * aspect;

      // Use real hip landmarks if clearly visible; else clean proportional estimate
      if (lms[23] && lms[24] && (lms[23].visibility || 0) > 0.45 && (lms[24].visibility || 0) > 0.45) {
        var lH = mapPt(lms[23], map, cw, ch, state.mirror);
        var rH = mapPt(lms[24], map, cw, ch, state.mirror);
        var midHY = (lH.y + rH.y) / 2;
        var torsoH = Math.max(sDist * 1.05, (midHY - midSY) * (type === "hoodie" ? 1.24 : 1.15));
        dh = dh * 0.55 + torsoH * 0.45;
      }

      // Subtle yaw foreshortening when turning sideways
      var zDiff = Math.abs((lS.z || 0) - (rS.z || 0));
      var yaw = Math.max(0.68, Math.min(1.0, 1 - zDiff * 0.7));
      var cyOffset = type === "hoodie" ? dh * 0.34 : dh * 0.36;
      applyEma(midSX, midSY + cyOffset, dw, dh, ang, yaw);
    } else if (type === "cap" || type === "glasses") {
      if (!mp.face) { ensureFace(); return; }
      var fr;
      try { fr = mp.face.detectForVideo(videoEl, now); } catch (e) { return; }
      var fl = fr && fr.faceLandmarks && fr.faceLandmarks[0];
      if (!fl || !fl[33] || !fl[263] || !fl[10] || !fl[234] || !fl[454]) return;

      var eL = mapPt(fl[33], map, cw, ch, state.mirror);
      var eR = mapPt(fl[263], map, cw, ch, state.mirror);
      var ex = eR.x - eL.x, ey = eR.y - eL.y;
      if (ex < 0) { ex = -ex; ey = -ey; }
      var angF = Math.atan2(ey, ex);

      if (type === "glasses") {
        var eyeDist = Math.hypot(ex, ey);
        var gW = eyeDist * 2.18;
        var gH = gW * aspect;
        var bridge = fl[168] ? mapPt(fl[168], map, cw, ch, state.mirror) : { x: (eL.x + eR.x) / 2, y: (eL.y + eR.y) / 2 };
        var yawG = Math.max(0.65, Math.min(1.0, 1 - Math.abs((fl[33].z || 0) - (fl[263].z || 0)) * 1.4));
        applyEma(bridge.x, bridge.y + gH * 0.06, gW, gH, angF, yawG);
      } else {
        var tL = mapPt(fl[234], map, cw, ch, state.mirror);
        var tR = mapPt(fl[454], map, cw, ch, state.mirror);
        var top = mapPt(fl[10], map, cw, ch, state.mirror);
        var headW = Math.hypot(tR.x - tL.x, tR.y - tL.y);
        var cW = headW * 1.38;
        var cH = cW * aspect;
        var nx = Math.sin(angF), ny = -Math.cos(angF);
        var cCx = top.x + nx * cH * 0.14;
        var cCy = top.y + ny * cH * 0.14;
        var yawC = Math.max(0.72, Math.min(1.0, 1 - Math.abs((fl[234].z || 0) - (fl[454].z || 0)) * 1.2));
        applyEma(cCx, cCy, cW, cH, angF, yawC);
      }
    }
  }

  function loop() {
    if (!canvasEl || !modal || modal.style.display === "none") return;
    var ctx = canvasEl.getContext("2d");
    var w = canvasEl.width, h = canvasEl.height;
    var now = performance.now();
    ctx.clearRect(0, 0, w, h);

    var type = activeType();
    var sprite = activeSprite();
    var isLive = state.mode === "camera" && videoEl && videoEl.readyState >= 2;

    if (isLive) {
      var map = drawCover(ctx, videoEl, w, h, state.mirror);
      updateAmbientLight();
      if (sprite && type !== "none") {
        runTracking(type, map, w, h, now);
      }
      if (now - state.lastFoundAt > 450) state.tracking = false;
    } else {
      var male = root.GRIDORA_PROFILE ? root.GRIDORA_PROFILE.isMale() : false;
      drawAvatar(ctx, w, h, male);
      state.tracking = false;
    }

    if (sprite && type !== "none") {
      var aspect = sprite.height / Math.max(1, sprite.width);
      if (isLive && state.pose.init && now - state.lastFoundAt < 1000) {
        drawGarment(ctx, sprite, state.pose.cx, state.pose.cy, state.pose.w, state.pose.h, state.pose.ang, state.pose.yaw, true);
      } else {
        // Avatar / fallback static anchor
        var dw, cx = w / 2, cy;
        if (type === "shirt") { dw = isLive ? w * 0.56 : 246; cy = isLive ? h * 0.68 : h * 0.78; }
        else if (type === "hoodie") { dw = isLive ? w * 0.62 : 254; cy = isLive ? h * 0.68 : h * 0.79; }
        else if (type === "cap") { dw = isLive ? w * 0.34 : 138; cy = isLive ? h * 0.25 : h * 0.19; }
        else { dw = isLive ? w * 0.28 : 104; cy = isLive ? h * 0.40 : h * 0.335; }
        drawGarment(ctx, sprite, cx, cy, dw, dw * aspect, 0, 1, isLive);
      }
    }

    raf = root.requestAnimationFrame(loop);
  }

  function stopCamera() {
    if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
    if (stream) {
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      stream = null;
    }
    state.pose.init = false;
    state.tracking = false;
  }

  function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      state.mode = "avatar";
      state.note = "الكاميرا غير مدعومة على الجهاز ده — بنستخدم الأفاتار.";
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
        state.pose.init = false;
        state.note = "الكاميرا شغّالة! جاري تفعيل التتبّع التلقائي…";
        var t = activeType();
        if (t === "shirt" || t === "hoodie") ensurePose();
        else if (t === "cap" || t === "glasses") ensureFace();
        renderControls();
        if (!raf) raf = root.requestAnimationFrame(loop);
      })
      .catch(function () {
        state.mode = "avatar";
        state.note = "تعذّر فتح الكاميرا — حوّلنا تلقائيًا للأفاتار.";
        renderControls();
      });
  }

  function rebuildCustomSprite() {
    if (!state.customImg) return;
    state.customSprite = processProductImage(state.customImg, state.bgTol, state.removeBg);
    state.item = "custom";
    renderControls();
  }

  function handleFile(file) {
    if (!file || !/^image\//.test(file.type)) {
      state.note = "اختار صورة منتج (PNG / JPG / WebP).";
      renderControls();
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        state.customImg = img;
        state.pose.init = false;
        rebuildCustomSprite();
        state.note = "✅ تم عزل خلفية المنتج وتجهيزه! لو محتاج دقة أكتر حرّك شريط العزل.";
        if (state.mode === "camera") {
          var t = activeType();
          if (t === "shirt" || t === "hoodie") ensurePose();
          else ensureFace();
        }
        renderControls();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function renderStatus() {
    if (!modal) return;
    var el = modal.querySelector("[data-to-note]");
    if (el) el.textContent = (state.mode === "camera" && state.trackMsg) ? state.trackMsg : (state.note || "");
  }

  function renderControls() {
    if (!modal) return;
    renderStatus();
    var camBtn = modal.querySelector("[data-to-mode='camera']");
    var avBtn = modal.querySelector("[data-to-mode='avatar']");
    if (camBtn) camBtn.className = "to-tab " + (state.mode === "camera" ? "on" : "");
    if (avBtn) avBtn.className = "to-tab " + (state.mode === "avatar" ? "on" : "");
    var mirBtn = modal.querySelector("[data-to-mirror]");
    if (mirBtn) mirBtn.textContent = state.mirror ? "🪞 عكس: شغّال" : "🪞 عكس: مقفول";
    var bgBox = modal.querySelector("[data-to-bgwrap]");
    if (bgBox) bgBox.style.display = state.customImg ? "grid" : "none";
    var typeBox = modal.querySelector("[data-to-typewrap]");
    if (typeBox) typeBox.style.display = state.customImg ? "flex" : "none";
    var bgBtn = modal.querySelector("[data-to-bgtog]");
    if (bgBtn) bgBtn.textContent = state.removeBg ? "عزل الخلفية: مفعّل" : "عزل الخلفية: مقفول";

    modal.querySelectorAll("[data-to-item]").forEach(function (b) {
      b.className = "to-item " + (b.getAttribute("data-to-item") === state.item ? "on" : "");
    });
    modal.querySelectorAll("[data-to-type]").forEach(function (b) {
      b.className = "to-type " + (b.getAttribute("data-to-type") === state.customType ? "on" : "");
    });
  }

  function ensureModal() {
    if (modal) return;
    var st = document.createElement("style");
    st.textContent =
      "#gr-tryon{position:fixed;inset:0;z-index:2147483700;display:none;align-items:center;justify-content:center;" +
      "padding:10px;background:rgba(4,8,16,.82);direction:rtl;font-family:Cairo,system-ui,sans-serif;box-sizing:border-box}" +
      "#gr-tryon .to-card{width:min(490px,100%);max-height:95dvh;overflow-y:auto;border-radius:18px;padding:12px;" +
      "background:#101824;border:1px solid rgba(127,214,196,.38);color:#edf9f6;box-shadow:0 24px 60px -18px #000}" +
      "#gr-tryon .to-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}" +
      "#gr-tryon .to-tabs{display:flex;gap:6px;margin-bottom:8px}" +
      "#gr-tryon .to-tab{flex:1;min-height:34px;border-radius:10px;border:1px solid #30424c;background:#16222c;color:#dceef0;font-family:inherit;font-weight:800;font-size:12px;cursor:pointer}" +
      "#gr-tryon .to-tab.on{background:#7fd6c4;color:#081613;border-color:#7fd6c4}" +
      "#gr-tryon .to-stage{position:relative;border-radius:14px;overflow:hidden;border:1.5px dashed rgba(127,214,196,.36);background:#090f19;height:min(272px,35dvh);margin-bottom:6px;display:flex;align-items:center;justify-content:center}" +
      "#gr-tryon canvas{width:100%;height:100%;object-fit:cover;display:block}" +
      "#gr-tryon .to-upload{display:flex;gap:6px;align-items:center;margin:6px 0}" +
      "#gr-tryon .to-upbtn{flex:1;min-height:36px;border-radius:10px;border:1.5px solid #7fd6c4;background:#133834;color:#d6fff4;font-family:inherit;font-weight:900;font-size:12px;cursor:pointer}" +
      "#gr-tryon .to-types{display:none;gap:5px;margin:5px 0}" +
      "#gr-tryon .to-type{flex:1;min-height:30px;border-radius:8px;border:1px solid #2d3f4d;background:#15202b;color:#dceef0;font-family:inherit;font-size:11px;font-weight:800;cursor:pointer}" +
      "#gr-tryon .to-type.on{border-color:#7fd6c4;background:#174741;color:#fff}" +
      "#gr-tryon .to-items{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin:6px 0}" +
      "#gr-tryon .to-item{padding:4px 2px;border-radius:9px;border:1px solid #2b3c4b;background:#15202b;color:#dceef0;font-family:inherit;font-size:10px;font-weight:800;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:1px}" +
      "#gr-tryon .to-item.on{border-color:#7fd6c4;background:#133834;color:#d6fff4}" +
      "#gr-tryon .to-sliders{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:11px;color:#b8d6d0}" +
      "#gr-tryon .to-sliders label{display:flex;align-items:center;gap:5px}" +
      "#gr-tryon .to-sliders input{flex:1;accent-color:#7fd6c4;min-width:0}" +
      "#gr-tryon .to-bg{display:none;gap:6px;margin:5px 0;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid #293846;font-size:11px}" +
      "#gr-tryon .to-foot{display:flex;gap:6px;margin-top:8px}" +
      "#gr-tryon .to-foot button{flex:1;min-height:36px;border-radius:10px;font-family:inherit;font-weight:900;font-size:12px;cursor:pointer;border:1px solid #30424c;background:#1a2634;color:#e6f7f3}" +
      "#gr-tryon .to-foot button.pri{background:#7fd6c4;color:#081613;border-color:#7fd6c4}" +
      "@media(max-width:520px){#gr-tryon .to-items{grid-template-columns:repeat(3,1fr)}#gr-tryon .to-sliders{grid-template-columns:1fr}}";
    document.head.appendChild(st);

    modal = document.createElement("div");
    modal.id = "gr-tryon";
    modal.innerHTML =
      '<div class="to-card">' +
      '<div class="to-head"><strong>🕶️ بوتيك AR · جرّب لبسك لايف</strong>' +
      '<button type="button" data-to-close style="all:unset;cursor:pointer;width:30px;height:30px;border-radius:9px;background:rgba(255,255,255,.1);display:inline-flex;align-items:center;justify-content:center;font-weight:900">×</button></div>' +
      '<div class="to-tabs">' +
      '<button type="button" class="to-tab" data-to-mode="camera" style="white-space:nowrap">📷 الكاميرا (AR)</button>' +
      '<button type="button" class="to-tab on" data-to-mode="avatar" style="white-space:nowrap">🧍 الأفاتار</button>' +
      '<button type="button" class="to-tab" style="flex:0 0 auto;padding:0 10px;white-space:nowrap" data-to-mirror>🪞 عكس: شغّال</button>' +
      "</div>" +
      '<div class="to-stage" data-to-drop><canvas width="480" height="360"></canvas></div>' +
      '<div data-to-note style="font-size:11px;color:#9ff0d8;min-height:15px;line-height:1.45"></div>' +
      '<div class="to-upload">' +
      '<input type="file" accept="image/*" data-to-file style="display:none">' +
      '<button type="button" class="to-upbtn" data-to-pick>📤 ارفع صورة منتج (تيشرت / هودي / كاب / نظارة)</button>' +
      "</div>" +
      '<div class="to-types" data-to-typewrap>' +
      TYPES.map(function (tp) {
        return '<button type="button" class="to-type" data-to-type="' + tp.id + '">' + tp.icon + " " + tp.label + "</button>";
      }).join("") +
      "</div>" +
      '<div class="to-bg" data-to-bgwrap>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
      '<button type="button" data-to-bgtog style="padding:3px 9px;border-radius:7px;border:1px solid #3c5165;background:#1a2735;color:#e6f7f3;font-family:inherit;font-size:10.5px;font-weight:800;cursor:pointer">عزل الخلفية: مفعّل</button>' +
      '<span style="opacity:.7;font-size:10px">خلفيات سادة = أدق عزل فوري</span>' +
      "</div>" +
      '<label style="display:flex;align-items:center;gap:6px">قوة العزل <input type="range" min="8" max="90" step="2" value="38" data-to-bgtol style="flex:1;accent-color:#7fd6c4"></label>' +
      "</div>" +
      '<div class="to-items">' +
      BUILTIN.map(function (it) {
        return '<button type="button" class="to-item" data-to-item="' + it.id + '"><span style="font-size:16px">' + it.icon + "</span><span>" + it.name + "</span></button>";
      }).join("") +
      "</div>" +
      '<div class="to-sliders">' +
      '<label>الحجم <input type="range" min="0.5" max="1.8" step="0.04" value="1" data-to-s="scale"></label>' +
      '<label>الشفافية <input type="range" min="0.4" max="1" step="0.02" value="0.96" data-to-s="opacity"></label>' +
      '<label>فوق/تحت <input type="range" min="-120" max="120" step="2" value="0" data-to-s="offY"></label>' +
      '<label>يمين/شمال <input type="range" min="-120" max="120" step="2" value="0" data-to-s="offX"></label>' +
      "</div>" +
      '<div class="to-foot">' +
      '<button type="button" class="pri" data-to-save>💾 حفظ الاختيار</button>' +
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
      state.trackMsg = "";
      state.note = "معاينة على الأفاتار (ارفع أي تيشرت/هودي أو شغّل الكاميرا).";
      renderControls();
      if (!raf) raf = root.requestAnimationFrame(loop);
    });
    modal.querySelector("[data-to-mirror]").addEventListener("click", function () {
      state.mirror = !state.mirror;
      state.pose.init = false;
      renderControls();
    });

    var fileInp = modal.querySelector("[data-to-file]");
    modal.querySelector("[data-to-pick]").addEventListener("click", function () { fileInp.click(); });
    fileInp.addEventListener("change", function () { if (fileInp.files && fileInp.files[0]) handleFile(fileInp.files[0]); });

    var drop = modal.querySelector("[data-to-drop]");
    drop.addEventListener("dragover", function (ev) { ev.preventDefault(); });
    drop.addEventListener("drop", function (ev) {
      ev.preventDefault();
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]) handleFile(ev.dataTransfer.files[0]);
    });

    modal.querySelector("[data-to-bgtog]").addEventListener("click", function () {
      state.removeBg = !state.removeBg;
      rebuildCustomSprite();
    });
    modal.querySelector("[data-to-bgtol]").addEventListener("input", function () {
      state.bgTol = Number(this.value) || 38;
      if (state.removeBg) rebuildCustomSprite();
    });

    modal.querySelectorAll("[data-to-type]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.customType = b.getAttribute("data-to-type");
        state.item = "custom";
        state.pose.init = false;
        if (state.mode === "camera") {
          if (state.customType === "shirt" || state.customType === "hoodie") ensurePose();
          else ensureFace();
        }
        renderControls();
      });
    });

    modal.querySelectorAll("[data-to-item]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.item = b.getAttribute("data-to-item");
        state.pose.init = false;
        if (state.mode === "camera") {
          var t = activeType();
          if (t === "shirt" || t === "hoodie") ensurePose();
          else if (t === "cap" || t === "glasses") ensureFace();
        }
        renderControls();
      });
    });

    modal.querySelectorAll("[data-to-s]").forEach(function (inp) {
      inp.addEventListener("input", function () {
        state[inp.getAttribute("data-to-s")] = Number(inp.value) || 0;
      });
    });
    modal.querySelector("[data-to-save]").addEventListener("click", function () {
      try { if (state.item !== "custom") root.localStorage.setItem(SAVE_KEY, state.item); } catch (e) {}
      state.note = "✅ تم حفظ الاختيار!";
      renderStatus();
    });
    modal.querySelector("[data-to-snap]").addEventListener("click", function () {
      try {
        var a = document.createElement("a");
        a.href = canvasEl.toDataURL("image/png");
        a.download = "gridora-ar-tryon.png";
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
      btn.textContent = "🕶️ بوتيك AR (ارفع لبسك وجرّبه بالكاميرا)";
      btn.style.cssText =
        "width:100%;margin:8px 0;min-height:42px;border-radius:12px;border:1.5px solid #7fd6c4;" +
        "background:rgba(19,56,52,.92);color:#d6fff4;font-family:inherit;font-size:13px;font-weight:900;cursor:pointer";
      btn.addEventListener("click", function (ev) { ev.stopPropagation(); open(); });
      var anchor = card.querySelector("[data-gr-sexp-row]") || card.querySelector("[data-gr-gender]");
      if (anchor && anchor.parentNode && anchor.nextSibling) anchor.parentNode.insertBefore(btn, anchor.nextSibling);
      else card.appendChild(btn);
    }
  }

  root.GRIDORA_TRYON = { open: open, close: close, items: BUILTIN, loadFile: handleFile };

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
