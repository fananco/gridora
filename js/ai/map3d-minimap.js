/* Gridora AI — a small collapsible minimap for the 3D page.
   Draws El-Markazia once into an offscreen canvas (roads, boundary, the venues),
   then shows a crop around the player with a heading arrow. Tap the map to
   collapse it to a small pill; tap again to bring it back. Fails quietly if the
   page is not the 3D one. */
(function () {
  if (window.__GRIDORA_MINIMAP__) return;
  window.__GRIDORA_MINIMAP__ = 1;

  var SIZE = 104;          /* css pixels of the visible square */
  var VIEW_M = 380;        /* metres across the visible square */
  var BIG = 1400;          /* offscreen canvas resolution, px */
  var api = null;
  var base = null, bctx = null;
  var box = null, cv = null, ctx = null;
  var span = null, scale = 1, ox = 0, oz = 0;
  var collapsed = false;

  function metres() { return api.city; }

  function buildBase() {
    var city = api.city;
    var b = city.boundary || [];
    var xs = [], zs = [];
    for (var i = 0; i < b.length; i++) { xs.push(b[i][0]); zs.push(b[i][1]); }
    var roads = city.roads || [];
    for (var r = 0; r < roads.length; r++) {
      var p = roads[r].pts || [];
      for (var k = 0; k + 1 < p.length; k += 2) { xs.push(p[k]); zs.push(p[k + 1]); }
    }
    if (!xs.length) return false;
    var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (var mi = 0; mi < xs.length; mi++) {
      if (xs[mi] < minx) minx = xs[mi];
      if (xs[mi] > maxx) maxx = xs[mi];
      if (zs[mi] < minz) minz = zs[mi];
      if (zs[mi] > maxz) maxz = zs[mi];
    }
    span = Math.max(maxx - minx, maxz - minz) * 1.05;
    ox = (minx + maxx) / 2; oz = (minz + maxz) / 2;
    scale = BIG / span;

    base = document.createElement("canvas");
    base.width = BIG; base.height = BIG;
    bctx = base.getContext("2d");
    bctx.fillStyle = "#0d1520";
    bctx.fillRect(0, 0, BIG, BIG);
    var px = function (x) { return (x - ox) * scale + BIG / 2; };
    var pz = function (z) { return (z - oz) * scale + BIG / 2; };

    /* boundary */
    if (b.length) {
      bctx.beginPath();
      for (var j = 0; j < b.length; j++) {
        var X = px(b[j][0]), Z = pz(b[j][1]);
        j ? bctx.lineTo(X, Z) : bctx.moveTo(X, Z);
      }
      bctx.closePath();
      bctx.fillStyle = "#16212e";
      bctx.fill();
      bctx.strokeStyle = "#2f4a63";
      bctx.lineWidth = 2;
      bctx.stroke();
    }

    /* roads: wide ones brighter */
    for (var q = 0; q < roads.length; q++) {
      var rd = roads[q], pts = rd.pts || [];
      if (pts.length < 4) continue;
      var named = !!(rd.n && String(rd.n).trim());
      bctx.beginPath();
      for (var m = 0; m + 1 < pts.length; m += 2) {
        var rx = px(pts[m]), rz = pz(pts[m + 1]);
        m ? bctx.lineTo(rx, rz) : bctx.moveTo(rx, rz);
      }
      bctx.strokeStyle = named ? "#5f7d99" : "#3a5168";
      bctx.lineWidth = named ? 1.6 : 1;
      bctx.stroke();
    }

    /* venues */
    var pins = typeof api.pins === "function" ? api.pins() : (api.pins || []);
    for (var n = 0; n < pins.length; n++) {
      var pin = pins[n];
      if (!pin || !isFinite(pin.x) || !isFinite(pin.z)) continue;
      bctx.beginPath();
      bctx.arc(px(pin.x), pz(pin.z), 4.2, 0, Math.PI * 2);
      bctx.fillStyle = pin.accent || "#b6f4da";
      bctx.fill();
      bctx.lineWidth = 1.4;
      bctx.strokeStyle = "#0b1118";
      bctx.stroke();
    }
    return true;
  }

  function makeUi() {
    box = document.createElement("div");
    box.setAttribute("data-gr-minimap", "1");
    box.style.cssText = [
      "position:fixed", "left:10px", "bottom:170px", "z-index:2147482000",
      "border-radius:14px", "overflow:hidden",
      "border:2px solid rgba(127,214,196,.85)", "background:#0d1520",
      "box-shadow:0 6px 18px rgba(0,0,0,.45)", "touch-action:none",
      "width:" + SIZE + "px", "height:" + SIZE + "px", "transition:width .18s ease,height .18s ease"
    ].join(";");
    cv = document.createElement("canvas");
    cv.width = SIZE * 2; cv.height = SIZE * 2;
    cv.style.cssText = "display:block;width:" + SIZE + "px;height:" + SIZE + "px";
    ctx = cv.getContext("2d");
    box.appendChild(cv);
    document.body.appendChild(box);

    box.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      collapsed = !collapsed;
      box.style.width = collapsed ? "34px" : SIZE + "px";
      box.style.height = collapsed ? "34px" : SIZE + "px";
      cv.style.display = collapsed ? "none" : "block";
      if (collapsed) {
        box.textContent = "🗺";
        box.style.font = "18px/30px system-ui,sans-serif";
        box.style.textAlign = "center";
        box.style.color = "#b6f4da";
      } else {
        box.textContent = "";
        box.appendChild(cv);
      }
    }, { passive: false });
  }

  function draw() {
    if (!ctx || collapsed || !base) return;
    var p = api.player;
    var x = p.pos.x, z = p.pos.z;
    var crop = VIEW_M * scale;             /* how many big-canvas px the view covers */
    var cx = (x - ox) * scale + BIG / 2;
    var cz = (z - oz) * scale + BIG / 2;
    var W = cv.width;
    ctx.clearRect(0, 0, W, W);
    ctx.fillStyle = "#0d1520";
    ctx.fillRect(0, 0, W, W);
    ctx.drawImage(base, cx - crop / 2, cz - crop / 2, crop, crop, 0, 0, W, W);

    /* heading arrow at the centre: yaw 0 looks along -z */
    var yaw = p.yaw || 0;
    ctx.save();
    ctx.translate(W / 2, W / 2);
    ctx.rotate(-yaw);
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fillStyle = "#ffd166";
    ctx.strokeStyle = "#20160a";
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function start() {
    api = window.__GRIDORA_3D__;
    if (!api || !api.player || !api.city) return false;
    if (!buildBase()) return false;
    makeUi();
    (function loop() {
      try { draw(); } catch (e) {}
      requestAnimationFrame(loop);
    })();
    return true;
  }

  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    if (start() || tries > 400) clearInterval(iv);
  }, 250);
})();
