/* Gridora AI: navigation and the minimap.
   The page already routes along the road graph (api.setRoute draws the ribbon
   and the destination beam); this file gives it a face: a bigger, clearer
   minimap with the places on it, the route drawn on it, the distance and time
   to the destination, and a full map with a place list you can tap to route.
   It owns only its own DOM. Fails quietly if this is not the 3D page. */
(function () {
  if (window.__GRIDORA_MINIMAP__) return;
  window.__GRIDORA_MINIMAP__ = 1;

  var SIZE = 104;        /* css px of the small map (a circle, under the thumbstick) */
  var VIEW_M = 330;      /* metres across the small map */
  var BIG = 1400;        /* offscreen base resolution */
  var PILL = 36;

  var api = null;
  var base = null, bctx = null;
  var box = null, cv = null, ctx = null;
  var strip = null, sheet = null, sheetCv = null, sheetCtx = null, listEl = null;
  var span = 1, scale = 1, ox = 0, oz = 0;
  var collapsed = false, sheetOpen = false;
  var places = [], dest = null;
  var lastNames = 0;

  var SPEED = { walk: 4.6, bike: 14.5, car: 19.5 };

  function appObj() { return window.__app || window.__GRIDORA_3D__ || null; }

  function px(x) { return (x - ox) * scale + BIG / 2; }
  function pz(z) { return (z - oz) * scale + BIG / 2; }

  /* ---- the places the page already knows about ---- */
  function collectPlaces() {
    var out = [], seen = {};
    var add = function (o, kind, big) {
      if (!o || !isFinite(o.x) || !isFinite(o.z)) return;
      var p = o.p || o;
      var name = (p && (p.name || p.title || p.label)) || "";
      if (!name) return;
      var key = name + "|" + Math.round(o.x) + "|" + Math.round(o.z);
      if (seen[key]) return;
      seen[key] = 1;
      out.push({
        name: name,
        other: (p && (p.other || p.alias || p.category)) || "",
        x: o.x, z: o.z,
        accent: (p && p.accent) || (big ? "#7fd6c4" : "#8fb6d6"),
        kind: kind
      });
    };
    var pins = api.pins || [];
    for (var i = 0; i < pins.length; i++) add(pins[i], "poi", true);
    var poi = api.poiSprites || [];
    for (var k = 0; k < poi.length; k++) add(poi[k], "poi", true);
    var lm = api.landmarkSprites || [];
    for (var j = 0; j < lm.length; j++) add(lm[j], "landmark", false);
    return out;
  }

  /* ---- base map: roads and the city edge, drawn once ---- */
  function buildBase() {
    var city = api.city;
    var b = city.boundary || [];
    var xs = [], zs = [], i;
    for (i = 0; i < b.length; i++) { xs.push(b[i][0]); zs.push(b[i][1]); }
    var roads = city.roads || [];
    for (i = 0; i < roads.length; i++) {
      var p = roads[i].pts || [];
      for (var k = 0; k + 1 < p.length; k += 2) { xs.push(p[k]); zs.push(p[k + 1]); }
    }
    if (!xs.length) return false;
    var minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (i = 0; i < xs.length; i++) {
      if (xs[i] < minx) minx = xs[i];
      if (xs[i] > maxx) maxx = xs[i];
      if (zs[i] < minz) minz = zs[i];
      if (zs[i] > maxz) maxz = zs[i];
    }
    span = Math.max(maxx - minx, maxz - minz) * 1.04;
    ox = (minx + maxx) / 2; oz = (minz + maxz) / 2;
    scale = BIG / span;

    base = document.createElement("canvas");
    base.width = BIG; base.height = BIG;
    bctx = base.getContext("2d");
    bctx.fillStyle = "#0a1017";
    bctx.fillRect(0, 0, BIG, BIG);

    if (b.length) {
      bctx.beginPath();
      for (i = 0; i < b.length; i++) {
        var X = px(b[i][0]), Z = pz(b[i][1]);
        i ? bctx.lineTo(X, Z) : bctx.moveTo(X, Z);
      }
      bctx.closePath();
      bctx.fillStyle = "#131e29";
      bctx.fill();
      bctx.strokeStyle = "#3d6079";
      bctx.lineWidth = 2.6;
      bctx.stroke();
    }

    for (i = 0; i < roads.length; i++) {
      var rd = roads[i], pts = rd.pts || [];
      if (pts.length < 4) continue;
      var named = !!(rd.n && String(rd.n).trim());
      bctx.beginPath();
      for (var m = 0; m + 1 < pts.length; m += 2) {
        var rx = px(pts[m]), rz = pz(pts[m + 1]);
        m ? bctx.lineTo(rx, rz) : bctx.moveTo(rx, rz);
      }
      bctx.strokeStyle = named ? "#8fb0c9" : "#567792";
      bctx.lineWidth = named ? 2.6 : 1.5;
      bctx.stroke();
    }
    return true;
  }

  /* ---- routing over the road graph the page already carries ----
     The full app object (with its own setRoute) only exists with ?qa, so the
     route is found here over the same drive graph the street agents use. */
  var routePts = null, routeGroup = null, routeMeta = null;

  function graph() {
    var c = api && api.city;
    var g = c && (c.driveGraph || c.graph);
    if (!g || !g.adj || !g.nx || !g.nz) return null;
    return g;
  }

  function nearestNode(g, x, z) {
    var best = -1, bd = 1e18, nx = g.nx, nz = g.nz;
    for (var i = 0; i < nx.length; i++) {
      var dx = nx[i] - x, dz = nz[i] - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    return best < 0 ? null : { node: best, d: Math.sqrt(bd) };
  }

  /* a small binary heap, so a 18k-node graph stays quick */
  function Heap() { this.a = []; }
  Heap.prototype.push = function (k, v) {
    var a = this.a; a.push([k, v]);
    var i = a.length - 1;
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      var t = a[p]; a[p] = a[i]; a[i] = t; i = p;
    }
  };
  Heap.prototype.pop = function () {
    var a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      var i = 0;
      for (;;) {
        var l = i * 2 + 1, r = l + 1, m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        var t = a[m]; a[m] = a[i]; a[i] = t; i = m;
      }
    }
    return top;
  };
  Heap.prototype.size = function () { return this.a.length; };

  function findPath(g, fromNode, toNode) {
    var n = g.nx.length;
    var dist = new Float64Array(n).fill(Infinity);
    var prev = new Int32Array(n).fill(-1);
    var done = new Uint8Array(n);
    var hx = g.nx[toNode], hz = g.nz[toNode];
    var open = new Heap();
    dist[fromNode] = 0;
    open.push(0, fromNode);
    var guard = 0;
    while (open.size() && guard++ < 400000) {
      var top = open.pop(), u = top[1];
      if (done[u]) continue;
      done[u] = 1;
      if (u === toNode) break;
      var edges = g.adj[u] || [];
      for (var i = 0; i < edges.length; i++) {
        var e = edges[i], v = e[0], w = e[1];
        var nd = dist[u] + w;
        if (nd < dist[v]) {
          dist[v] = nd; prev[v] = u;
          var h = Math.hypot(g.nx[v] - hx, g.nz[v] - hz);
          open.push(nd + h, v);
        }
      }
    }
    if (!isFinite(dist[toNode])) return null;
    var path = [], cur = toNode;
    while (cur !== -1 && path.length < 20000) { path.push(cur); cur = prev[cur]; }
    path.reverse();
    return path;
  }

  function clearRoute() {
    dest = null;
    routePts = null;
    if (routeGroup && api && api.scene) {
      api.scene.remove(routeGroup);
      routeGroup.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    }
    routeGroup = null;
    updateStrip();
  }

  function routeTo(place) {
    var g = graph();
    if (!place || !g || !api) return false;
    var p = api.player;
    var a = nearestNode(g, p.pos.x, p.pos.z);
    var b = nearestNode(g, place.x, place.z);
    if (!a || !b) return false;
    if (a.d > 140 || b.d > 160) return false;
    var path = findPath(g, a.node, b.node);
    if (!path || path.length < 2) return false;
    var pts = [p.pos.x, p.pos.z];
    for (var i = 0; i < path.length; i++) pts.push(g.nx[path[i]], g.nz[path[i]]);
    pts.push(place.x, place.z);
    routePts = pts;
    dest = { name: place.name, x: place.x, z: place.z, accent: place.accent };
    drawRouteWorld(pts, place);
    updateStrip();
    if (sheetOpen) closeSheet();
    return true;
  }
  window.__GRIDORA_NAV__ = {
    routeTo: routeTo,
    places: function () { return places.slice(); },
    route: function () { return routePts; },
    metres: function () { return routeMetres(); },
    state: function () {
      return {
        tick: window.__GRIDORA_NAV__.tick || 0,
        places: places.length,
        pins: api && api.pins ? api.pins.length : -1,
        nodes: (graph() || {}).nx ? graph().nx.length : -1,
        route: routePts ? routePts.length / 2 : 0,
        base: !!base
      };
    },
    tick: 0
  };

  /* the route in the world: a pale strip of quads just above the road, and a
     marker column at the door */
  function drawRouteWorld(pts, place) {
    var scene = api.scene;
    if (!scene) return;
    if (routeGroup) clearRouteGroupOnly();
    var C = classes();
    if (!C) return;
    var group = new C.O3D();
    for (var i = 0; i + 3 < pts.length; i += 2) {
      var x1 = pts[i], z1 = pts[i + 1], x2 = pts[i + 2], z2 = pts[i + 3];
      var dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      if (len < 0.4) continue;
      var box = new C.Mesh(new C.Box(0.85, 0.05, len + 0.35), new C.Mat({
        color: 0x63c8ff, emissive: 0x1b6f96, emissiveIntensity: 0.55,
        roughness: 0.5, metalness: 0.1, transparent: true, opacity: 0.92
      }));
      box.position.set((x1 + x2) / 2, 0.1, (z1 + z2) / 2);
      box.rotation.y = Math.atan2(dx, dz);
      group.add(box);
    }
    var marker = new C.Mesh(new C.Box(0.9, 9, 0.9), new C.Mat({
      color: 0xffd166, emissive: 0xb07d12, emissiveIntensity: 0.7, transparent: true, opacity: 0.55, roughness: 0.6
    }));
    marker.position.set(place.x, 4.5, place.z);
    group.add(marker);
    var ring = new C.Mesh(new C.Cyl(2.6, 2.6, 0.12, 20), new C.Mat({
      color: 0xffd166, emissive: 0x8a5f0c, emissiveIntensity: 0.6, transparent: true, opacity: 0.85
    }));
    ring.position.set(place.x, 0.14, place.z);
    group.add(ring);
    scene.add(group);
    routeGroup = group;
  }

  function clearRouteGroupOnly() {
    if (!routeGroup) return;
    api.scene.remove(routeGroup);
    routeGroup.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    routeGroup = null;
  }

  /* three classes, taken from meshes the page already has */
  var CLS = null;
  function classes() {
    if (CLS) return CLS;
    var scene = api && api.scene;
    if (!scene) return null;
    var box = null, cyl = null, mesh = null, mat = null, inst = null;
    scene.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      if (!box && o.geometry.type === "BoxGeometry") box = o.geometry.constructor;
      if (!cyl && o.geometry.type === "CylinderGeometry") cyl = o.geometry.constructor;
      if (!mesh) { mesh = o.constructor; inst = o; }
      if (!mat && o.material && o.material.type === "MeshStandardMaterial") mat = o.material.constructor;
    });
    if (!box || !mesh || !mat) return null;
    var o3d = inst ? Object.getPrototypeOf(Object.getPrototypeOf(inst)).constructor : null;
    if (!o3d) return null;
    CLS = { Box: box, Cyl: cyl || box, Mesh: mesh, Mat: mat, O3D: o3d };
    return CLS;
  }

  function routePoints() { return routePts && routePts.length >= 4 ? routePts : null; }

  function routeMetres() {
    var pts = routePts;
    if (!pts) return 0;
    var total = 0;
    for (var i = 2; i + 1 < pts.length; i += 2) {
      total += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    }
    return total;
  }
  function fmtDist(m) {
    if (m < 950) return Math.round(m / 10) * 10 + " م";
    return (Math.round(m / 100) / 10) + " كم";
  }
  function fmtTime(sec) {
    var min = Math.max(1, Math.round(sec / 60));
    if (min < 60) return min + " د";
    return Math.floor(min / 60) + " س " + (min % 60) + " د";
  }
  function etaFor(m) {
    var mode = api.player && api.player.mode;
    return m / (SPEED[mode] || SPEED.walk);
  }

  /* ---- the destination strip ---- */
  function makeStrip() {
    strip = document.createElement("div");
    strip.setAttribute("data-gr-route", "1");
    strip.dir = "rtl";
    strip.style.cssText = [
      "position:fixed", "left:50%", "top:74px", "transform:translateX(-50%)", "z-index:2147482100",
      "max-width:calc(100vw - 84px)", "display:none", "align-items:center", "gap:8px", "white-space:nowrap",
      "padding:6px 9px", "border-radius:12px", "background:rgba(8,20,26,.94)",
      "border:1.5px solid rgba(127,214,196,.75)", "color:#dcfff6",
      "font:700 12px/1.35 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif",
      "box-shadow:0 8px 20px -10px #000"
    ].join(";");
    strip.innerHTML =
      '<span data-gr-dest style="max-width:118px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>' +
      '<span data-gr-meta style="color:#9ff0d8;font-weight:800"></span>' +
      '<button data-gr-x type="button" aria-label="إلغاء المسار" style="all:unset;cursor:pointer;padding:2px 6px;border-radius:8px;background:rgba(255,255,255,.1);color:#ffd7cf;font-weight:900">×</button>';
    strip.querySelector("[data-gr-x]").addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation(); clearRoute();
    });
    document.body.appendChild(strip);
  }

  function updateStrip() {
    if (!strip) return;
    var m = dest ? routeMetres() : 0;
    if (!dest || !m) { strip.style.display = "none"; return; }
    strip.style.display = "flex";
    strip.querySelector("[data-gr-dest]").textContent = dest.name;
    strip.querySelector("[data-gr-meta]").textContent = fmtDist(m) + " · " + fmtTime(etaFor(m));
  }

  /* ---- the small map ---- */
  function makeUi() {
    box = document.createElement("div");
    box.setAttribute("data-gr-minimap", "1");
    box.style.cssText = [
      "position:fixed", "left:12px", "bottom:12px", "z-index:2147482000",
      "border-radius:50%", "overflow:hidden",
      "border:2px solid rgba(127,214,196,.9)", "background:#0a1017",
      "box-shadow:0 10px 26px rgba(0,0,0,.55),0 0 0 3px rgba(10,20,26,.75)",
      "touch-action:manipulation",
      "width:" + SIZE + "px", "height:" + SIZE + "px",
      "transition:width .16s ease,height .16s ease"
    ].join(";");
    cv = document.createElement("canvas");
    cv.width = SIZE * 2; cv.height = SIZE * 2;
    cv.style.cssText = "display:block;width:" + SIZE + "px;height:" + SIZE + "px";
    ctx = cv.getContext("2d");
    box.appendChild(cv);
    document.body.appendChild(box);

    /* the map owns the bottom-left corner now, so the thumbstick rides above it */
    var st = document.getElementById("gr-mm-style");
    if (!st) {
      st = document.createElement("style");
      st.id = "gr-mm-style";
      st.textContent = "#joy{transform:translateY(-" + (SIZE + 22) + "px)}";
      document.head.appendChild(st);
    }

    box.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation();
      if (collapsed) { setCollapsed(false); return; }
      openSheet();
    }, { passive: false });
  }

  function setCollapsed(on) {
    collapsed = on;
    if (!box) return;
    box.style.width = on ? PILL + "px" : SIZE + "px";
    box.style.height = on ? PILL + "px" : SIZE + "px";
    cv.style.display = on ? "none" : "block";
    box.textContent = on ? "🗺" : "";
    box.style.font = "19px/32px system-ui,sans-serif";
    box.style.textAlign = "center";
    box.style.color = "#b6f4da";
    if (!on) box.appendChild(cv);
    if (strip) strip.style.display = (on || !dest) ? "none" : "flex";
  }

  /* ---- the full map ---- */
  var searchEl = null, filterText = "";
  function makeSheet() {
    var st = document.getElementById("gr-mm-sheet-style");
    if (!st) {
      st = document.createElement("style");
      st.id = "gr-mm-sheet-style";
      st.textContent =
        "[data-gr-map] .gr-map-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px}" +
        "[data-gr-map] .gr-map-cv{display:block;width:100%;height:46dvh;border-radius:14px;border:1.5px solid rgba(127,214,196,.45);background:#0a1017;touch-action:manipulation}" +
        "[data-gr-map] .gr-map-side{flex:1;min-height:0;display:flex;flex-direction:column;gap:8px}" +
        "[data-gr-map] .gr-map-list{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column;gap:6px;padding:0 2px 8px}" +
        "[data-gr-map] .gr-map-list::-webkit-scrollbar{width:6px}" +
        "[data-gr-map] .gr-map-list::-webkit-scrollbar-thumb{background:rgba(127,214,196,.35);border-radius:99px}" +
        "[data-gr-map] .gr-map-list::-webkit-scrollbar-track{background:transparent}" +
        "@media(min-width:820px){" +
        "[data-gr-map] .gr-map-body{flex-direction:row-reverse}" +
        "[data-gr-map] .gr-map-cv{flex:1;width:auto;height:100%}" +
        "[data-gr-map] .gr-map-side{flex:0 0 340px;width:340px}" +
        "}";
      document.head.appendChild(st);
    }

    sheet = document.createElement("div");
    sheet.setAttribute("data-gr-map", "1");
    sheet.dir = "rtl";
    sheet.style.cssText = [
      "position:fixed", "inset:0", "z-index:2147483650", "display:none",
      "background:rgba(6,12,17,.97)", "color:#e7fff8",
      "font:600 13px/1.4 Cairo,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif",
      "padding:calc(env(safe-area-inset-top,0px) + 12px) 12px 12px",
      "box-sizing:border-box", "flex-direction:column", "gap:10px"
    ].join(";");

    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px";
    head.innerHTML =
      '<span style="font-weight:900;font-size:16px">🗺️ خريطة دمياط الجديدة والمعالم</span>' +
      '<span style="display:flex;gap:6px">' +
      '<button data-gr-min type="button" style="all:unset;cursor:pointer;padding:6px 12px;border-radius:10px;background:rgba(255,255,255,.09);font-weight:800">تصغير</button>' +
      '<button data-gr-close type="button" style="all:unset;cursor:pointer;padding:6px 14px;border-radius:10px;background:rgba(127,214,196,.2);border:1.5px solid rgba(127,214,196,.7);font-weight:900">إغلاق</button>' +
      '</span>';
    sheet.appendChild(head);

    var body = document.createElement("div");
    body.className = "gr-map-body";

    sheetCv = document.createElement("canvas");
    sheetCv.className = "gr-map-cv";
    body.appendChild(sheetCv);

    var side = document.createElement("div");
    side.className = "gr-map-side";

    searchEl = document.createElement("input");
    searchEl.type = "search";
    searchEl.placeholder = "ابحث عن معلم، مدرسة، مستشفى، أو محل…";
    searchEl.style.cssText =
      "width:100%;box-sizing:border-box;padding:9px 12px;border-radius:11px;" +
      "border:1.5px solid rgba(127,214,196,.3);background:#0c151d;color:#eefbf8;" +
      "font:700 13px/1.3 inherit;outline:none";
    searchEl.addEventListener("input", function () {
      filterText = String(searchEl.value || "").trim().toLowerCase();
      fillList();
    });
    side.appendChild(searchEl);

    listEl = document.createElement("div");
    listEl.className = "gr-map-list";
    side.appendChild(listEl);

    body.appendChild(side);
    sheet.appendChild(body);
    document.body.appendChild(sheet);

    head.querySelector("[data-gr-close]").addEventListener("click", function (e) { e.preventDefault(); closeSheet(); });
    head.querySelector("[data-gr-min]").addEventListener("click", function (e) {
      e.preventDefault(); closeSheet(); setCollapsed(true);
    });
    window.addEventListener("resize", function () { if (sheetOpen) drawSheet(); });
    sheetCv.addEventListener("click", function (e) {
      /* tap on the big map: pick the nearest place to the tap (1:1 aspect-preserving) */
      var r = sheetCv.getBoundingClientRect();
      var tx = (e.clientX - r.left) / r.width, tz = (e.clientY - r.top) / r.height;
      var best = null, bd = 1e9;
      for (var i = 0; i < places.length; i++) {
        var q = places[i];
        var sx = (px(q.x) - sheetView.x0) / sheetView.sizeW;
        var sz = (pz(q.z) - sheetView.z0) / sheetView.sizeH;
        if (sx < -0.05 || sx > 1.05 || sz < -0.05 || sz > 1.05) continue;
        var d = Math.hypot((sx - tx) * r.width, (sz - tz) * r.height);
        if (d < bd) { bd = d; best = q; }
      }
      if (best && bd < 34) routeTo(best);
    });
  }

  var sheetView = { x0: 0, z0: 0, sizeW: 1, sizeH: 1 };

  function fillList() {
    if (!listEl) return;
    var p = api.player;
    listEl.innerHTML = "";
    if (dest) {
      var head = document.createElement("button");
      head.type = "button";
      head.style.cssText = "all:unset;cursor:pointer;padding:9px 11px;border-radius:11px;background:rgba(255,120,90,.16);border:1.5px solid rgba(255,140,110,.6);font-weight:900;text-align:right";
      head.textContent = "إلغاء المسار إلى " + dest.name;
      head.addEventListener("click", function (e) { e.preventDefault(); clearRoute(); fillList(); });
      listEl.appendChild(head);
    }
    for (var i = 0; i < places.length; i++) {
      (function (q) {
        if (filterText) {
          var hay = (q.name + " " + (q.other || "")).toLowerCase();
          if (hay.indexOf(filterText) < 0) return;
        }
        var d = Math.hypot(q.x - p.pos.x, q.z - p.pos.z);
        var row = document.createElement("button");
        row.type = "button";
        row.style.cssText = "all:unset;cursor:pointer;display:flex;align-items:center;gap:9px;padding:9px 11px;border-radius:11px;background:rgba(255,255,255,.055);border:1.5px solid rgba(255,255,255,.09);text-align:right";
        var dot = document.createElement("span");
        dot.style.cssText = "width:10px;height:10px;border-radius:50%;flex:0 0 auto;background:" + q.accent;
        var nameWrap = document.createElement("span");
        nameWrap.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:1px";
        var name = document.createElement("span");
        name.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800";
        name.textContent = q.name;
        nameWrap.appendChild(name);
        if (q.other) {
          var sub = document.createElement("span");
          sub.style.cssText = "font-size:11px;color:#8fb6b0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
          sub.textContent = q.other;
          nameWrap.appendChild(sub);
        }
        var meta = document.createElement("span");
        meta.style.cssText = "color:#9ff0d8;font-weight:800;font-size:12px;flex:0 0 auto";
        meta.textContent = fmtDist(d);
        row.appendChild(dot); row.appendChild(nameWrap); row.appendChild(meta);
        row.addEventListener("click", function (e) {
          e.preventDefault();
          if (!routeTo(q)) {
            meta.textContent = "مفيش طريق";
            meta.style.color = "#ffb4a6";
          }
        });
        listEl.appendChild(row);
      })(places[i]);
    }
  }

  function drawSheet() {
    if (!sheetCv || !sheetOpen) return;
    var r = sheetCv.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var W = Math.round(r.width * 2), H = Math.round(r.height * 2);
    if (sheetCv.width !== W || sheetCv.height !== H) { sheetCv.width = W; sheetCv.height = H; }
    var c = sheetCtx;
    var p = api.player;
    /* 1:1 isotropic viewport matched to canvas aspect ratio (NEVER stretched!) */
    var aspect = W / H;
    var sizeH = BIG * 0.46;
    var sizeW = sizeH * aspect;
    if (sizeW > BIG * 0.96) { sizeW = BIG * 0.96; sizeH = sizeW / aspect; }
    var cx = Math.max(sizeW / 2, Math.min(BIG - sizeW / 2, px(p.pos.x)));
    var cz = Math.max(sizeH / 2, Math.min(BIG - sizeH / 2, pz(p.pos.z)));
    sheetView.x0 = cx - sizeW / 2; sheetView.z0 = cz - sizeH / 2;
    sheetView.sizeW = sizeW; sheetView.sizeH = sizeH;
    c.clearRect(0, 0, W, H);
    c.fillStyle = "#0a1017"; c.fillRect(0, 0, W, H);
    c.drawImage(base, sheetView.x0, sheetView.z0, sizeW, sizeH, 0, 0, W, H);
    drawOverlays(c, W, H, sheetView.x0, sheetView.z0, sizeW, true);
  }

  /* route, places and the player arrow, in any canvas window */
  function drawOverlays(c, W, H, x0, z0, size, big) {
    var k = W / size;
    var sx = function (v) { return (px(v) - x0) * k; };
    var sz = function (v) { return (pz(v) - z0) * k; };
    var pts = routePoints();
    if (pts) {
      c.beginPath();
      for (var i = 0; i + 1 < pts.length; i += 2) {
        var X = sx(pts[i]), Z = sz(pts[i + 1]);
        i ? c.lineTo(X, Z) : c.moveTo(X, Z);
      }
      c.strokeStyle = "rgba(90,200,255,.95)";
      c.lineWidth = big ? 5 : 3;
      c.lineJoin = "round";
      c.stroke();
      c.strokeStyle = "rgba(255,255,255,.55)";
      c.lineWidth = big ? 1.6 : 1;
      c.stroke();
    }
    for (var j = 0; j < places.length; j++) {
      var q = places[j];
      var qx = sx(q.x), qz = sz(q.z);
      if (qx < -20 || qz < -20 || qx > W + 20 || qz > H + 20) continue;
      var rad = q.kind === "poi" ? (big ? 6 : 3.6) : (big ? 4 : 2.4);
      c.beginPath();
      c.arc(qx, qz, rad, 0, Math.PI * 2);
      c.fillStyle = q.accent;
      c.fill();
      c.lineWidth = 1.2;
      c.strokeStyle = "#0a1017";
      c.stroke();
      if (big && q.kind === "poi") {
        c.font = "700 11px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
        c.fillStyle = "#e7fff8";
        c.textAlign = "right";
        c.direction = "rtl";
        c.fillText(q.name, qx - 9, qz + 4);
      }
    }
    if (dest) {
      var dx = sx(dest.x), dz = sz(dest.z);
      c.beginPath();
      c.arc(dx, dz, big ? 11 : 7, 0, Math.PI * 2);
      c.strokeStyle = "#ffd166"; c.lineWidth = big ? 3 : 2; c.stroke();
      c.beginPath();
      c.arc(dx, dz, big ? 5 : 3.2, 0, Math.PI * 2);
      c.fillStyle = "#ffd166"; c.fill();
    }
    /* the player: a wedge pointing where he looks (yaw 0 looks along -z) */
    var p = api.player;
    c.save();
    c.translate(sx(p.pos.x), sz(p.pos.z));
    c.rotate(-(p.yaw || 0));
    var s = big ? 1.9 : 1;
    c.beginPath();
    c.moveTo(0, -9 * s);
    c.lineTo(6 * s, 7 * s);
    c.lineTo(0, 4 * s);
    c.lineTo(-6 * s, 7 * s);
    c.closePath();
    c.fillStyle = "#ffe9a8";
    c.strokeStyle = "#20160a";
    c.lineWidth = 1.5;
    c.fill();
    c.stroke();
    c.restore();
  }

  function openSheet() {
    if (!sheet) return;
    if (!places.length) places = collectPlaces();
    sheetOpen = true;
    sheet.style.display = "flex";
    var backBtn = document.getElementById("back-to-gridora");
    if (backBtn) backBtn.style.visibility = "hidden";
    fillList();
    drawSheet();
  }
  function closeSheet() {
    sheetOpen = false;
    if (sheet) sheet.style.display = "none";
    var backBtn = document.getElementById("back-to-gridora");
    if (backBtn) backBtn.style.visibility = "";
  }

  /* the small map draws its own streets instead of magnifying the base bitmap:
     the base covers the whole city, so a 330 m window of it is only a few dozen
     pixels wide and turns to mush. Vectors stay sharp at this zoom. */
  function drawLocal(c, W, x0, z0, size) {
    var k = W / size;
    var sx = function (v) { return (px(v) - x0) * k; };
    var sz = function (v) { return (pz(v) - z0) * k; };
    var city = api.city, i, m;
    var b = city.boundary || [];
    if (b.length) {
      c.beginPath();
      for (i = 0; i < b.length; i++) {
        var X = sx(b[i][0]), Z = sz(b[i][1]);
        i ? c.lineTo(X, Z) : c.moveTo(X, Z);
      }
      c.closePath();
      c.fillStyle = "#131e29";
      c.fill();
      c.strokeStyle = "#3d6079";
      c.lineWidth = 2;
      c.stroke();
    }
    var roads = city.roads || [];
    for (i = 0; i < roads.length; i++) {
      var rd = roads[i], pts = rd.pts || [];
      if (pts.length < 4) continue;
      var named = !!(rd.n && String(rd.n).trim());
      c.beginPath();
      for (m = 0; m + 1 < pts.length; m += 2) {
        var rx = sx(pts[m]), rz = sz(pts[m + 1]);
        m ? c.lineTo(rx, rz) : c.moveTo(rx, rz);
      }
      c.strokeStyle = named ? "#9dbdd6" : "#5a7b97";
      c.lineWidth = named ? 2.4 : 1.5;
      c.lineJoin = "round";
      c.stroke();
    }
  }

  function draw() {
    if (!ctx || collapsed || !base) return;
    var p = api.player;
    var crop = VIEW_M * scale;
    var cx = px(p.pos.x), cz = pz(p.pos.z);
    var W = cv.width;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#0a1017";
    ctx.fillRect(0, 0, W, W);
    drawLocal(ctx, W, cx - crop / 2, cz - crop / 2, crop);
    drawOverlays(ctx, W, W, cx - crop / 2, cz - crop / 2, crop, false);
    var rim = ctx.createRadialGradient(W / 2, W / 2, W * 0.34, W / 2, W / 2, W / 2);
    rim.addColorStop(0, "rgba(0,0,0,0)");
    rim.addColorStop(1, "rgba(0,0,0,.5)");
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, W, W);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(W / 2, W / 2, W / 2 - 4, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3);
    ctx.strokeStyle = "rgba(127,214,196,.95)";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.font = "700 " + Math.round(W * 0.135) + "px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
    ctx.fillStyle = "#bff6e6";
    ctx.textAlign = "center";
    ctx.fillText("N", W / 2, W * 0.17);
  }

  function start() {
    api = appObj();
    if (!api || !api.player || !api.city) return false;
    if (!api.scene && window.__GRIDORA_3D__) api = window.__GRIDORA_3D__;
    if (!buildBase()) return false;
    places = collectPlaces();
    makeUi();
    makeStrip();
    makeSheet();
    sheetCtx = sheetCv.getContext("2d");
    var tick = 0;
    (function loop() {
      tick++;
      window.__GRIDORA_NAV__.tick = tick;
      try {
        if (!places.length) places = collectPlaces();
        if (dest && !routePoints()) { dest = null; updateStrip(); }
        draw();
        if (sheetOpen) {
          drawSheet();
          if (tick % 45 === 0) fillList();
        }
        if (tick % 20 === 0) updateStrip();
      } catch (e) {}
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
