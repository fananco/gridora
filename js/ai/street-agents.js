/* Gridora — offline AI · street NPC agents.
   A* over a walkable graph built from the real shop fronts of the street scene.
   Every pedestrian in the street is driven by a goal/state machine:

     wander -> walk(A*) -> queue -> buy -> leave -> wander

   The bundle calls GRAI.street.stepPeds(state, dt) from its own pedestrian loop, so these
   are the game's real peds, drawn by the game's own renderer. This file adds the paths,
   the state bubbles and the on-screen counter that prove the AI is running locally.     */
(function (root) {
  "use strict";
  var GRAI = (root.GRAI = root.GRAI || {});
  var aStar = GRAI.aStar;

  var LANE_A = 772; // sidewalk in front of the shops
  var LANE_B = 994; // sidewalk on the other side of the road
  var ROAD_MID = 880;
  var WORLD = { w: 9400, h: 1700 };
  var STEP = 40;
  var CROSSINGS = [1240, 1360]; // the cross street (ot.x0..ot.x1), snapped to lane nodes
  var MAX_AGENTS = 12;
  var SPEED = 105; // px/s walking speed for AI peds (~1.6 m/s at this street scale)

  var g = {
    graph: null,
    adj: null,
    shops: null,
    agents: [],
    state: null,
    lastSearch: { expanded: 0, ms: 0, pathLen: 0, from: "", to: "" },
    searches: 0,
    overlay: null,
    hud: null,
    showPaths: (function () { try { return localStorage.getItem("gr-ai-paths") === "1"; } catch (e) { return false; } })(),
    enabled: true,
    attached: false,
  };

  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }
  function pick(arr) {
    return arr[(Math.random() * arr.length) | 0];
  }
  function dist(a, b) {
    var dx = a.x - b.x,
      dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /* ---------------- walkable graph ---------------- */

  function buildGraph(shops) {
    var nodes = {},
      adj = {};
    function add(id, x, y) {
      nodes[id] = { x: x, y: y };
      adj[id] = [];
    }
    function link(a, b, cost) {
      if (!nodes[a] || !nodes[b]) {
        if (typeof console !== "undefined") console.warn("GRAI.street: missing graph node", a, b);
        return;
      }
      adj[a].push({ id: b, cost: cost == null ? dist(nodes[a], nodes[b]) : cost });
      adj[b].push({ id: a, cost: cost == null ? dist(nodes[a], nodes[b]) : cost });
    }

    var xs = [];
    for (var x = STEP; x < WORLD.w - STEP; x += STEP) xs.push(x);

    xs.forEach(function (x) {
      add("A" + x, x, LANE_A);
      add("B" + x, x, LANE_B);
    });
    for (var i = 1; i < xs.length; i++) {
      link("A" + xs[i - 1], "A" + xs[i], STEP);
      link("B" + xs[i - 1], "B" + xs[i], STEP);
    }
    CROSSINGS.forEach(function (cx) {
      add("C" + cx, cx, ROAD_MID);
      link("A" + cx, "C" + cx);
      link("C" + cx, "B" + cx);
    });

    (shops || []).forEach(function (s) {
      var cx = s.bx + s.bw / 2;
      var doorY = s.by + s.bh + 6;
      add("D_" + s.id, cx, doorY);
      add("S_" + s.id, cx, LANE_A);
      link("D_" + s.id, "S_" + s.id);
      var lo = Math.max(STEP, Math.floor(cx / STEP) * STEP);
      var hi = Math.min(WORLD.w - STEP, Math.ceil(cx / STEP) * STEP);
      link("S_" + s.id, "A" + lo);
      if (hi !== lo) link("S_" + s.id, "A" + hi);
      if (lo >= STEP) link("S_" + s.id, "A" + Math.max(STEP, lo - STEP));
      if (hi + STEP < WORLD.w) link("S_" + s.id, "A" + (hi + STEP));
    });

    var edgeCount = 0;
    Object.keys(adj).forEach(function (k) {
      edgeCount += adj[k].length;
    });
    g.graph = nodes;
    g.adj = adj;
    g.shops = shops || [];
    return { nodes: Object.keys(nodes).length, edges: edgeCount / 2 };
  }

  function nearestNode(x, y) {
    var best = null,
      bd = Infinity;
    for (var id in g.graph) {
      var n = g.graph[id];
      if (n.y === ROAD_MID) continue;
      var d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y) * 4;
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    return best;
  }

  function findPath(fromId, toId) {
    if (!g.graph || !fromId || !toId) return null;
    var r = aStar({ nodes: g.graph, neighbors: function (id) { return g.adj[id]; }, start: fromId, goal: toId });
    g.searches++;
    g.lastSearch = {
      expanded: r.expanded,
      ms: Math.round(r.ms * 100) / 100,
      pathLen: r.path.length,
      from: fromId,
      to: toId,
    };
    return r.found ? r : null;
  }

  /* ---------------- agents ---------------- */

  var EXTRA_PALETTES = [
    { body: "#8a4b2f", skin: "#eec49b", hair: "#1a1410" },
    { body: "#2f5d7a", skin: "#d9a97c", hair: "#241a14" },
    { body: "#6b3f6b", skin: "#e8b98d", hair: "#120e0b" },
    { body: "#3f6b52", skin: "#e0a982", hair: "#2b1d16" },
    { body: "#7a3d3d", skin: "#e5b58a", hair: "#1e1712" },
    { body: "#3d5a7a", skin: "#d8a877", hair: "#2b1d16" },
    { body: "#5a5a3d", skin: "#edc19a", hair: "#120e0b" },
  ];

  function makeAgent(ped) {
    return {
      ped: ped,
      state: "wander",
      goalNode: null,
      goalShop: null,
      path: [],
      idx: 0,
      timer: rnd(0.3, 2.5),
      queueSlot: -1,
      bubble: "",
      trips: 0,
    };
  }

  function shopById(id) {
    for (var i = 0; i < g.shops.length; i++) if (g.shops[i].id === id) return g.shops[i];
    return null;
  }

  function chooseGoal(agent) {
    var ped = agent.ped;
    var startId = nearestNode(ped.x, ped.y);
    var target = null,
      shop = null;
    if (Math.random() < 0.75 && g.shops.length) {
      // prefer the shops nearest to the agent, so the street stays busy around the player
      var near = g.shops
        .map(function (s) {
          return { s: s, d: Math.abs(s.bx + s.bw / 2 - ped.x) };
        })
        .sort(function (a, b) {
          return a.d - b.d;
        })
        .slice(0, 3);
      shop = pick(near).s;
      target = "D_" + shop.id;
    } else {
      target = "A" + pick([400, 900, 1700, 2600, 3400, 4200, 5100, 6000, 6900, 7800, 8700]);
      if (!g.graph[target]) target = "A" + pick(Object.keys(g.graph).filter(function (k) { return k[0] === "A"; }));
    }
    var r = findPath(startId, target);
    if (!r || r.path.length < 2) {
      agent.state = "wander";
      agent.timer = rnd(1, 2.5);
      return;
    }
    agent.path = r.path;
    agent.idx = 1;
    agent.goalNode = target;
    agent.goalShop = shop;
    agent.state = "walk";
    agent.bubble = shop ? "→ " + shortName(shop) : "→ تمشية";
  }

  function shortName(shop) {
    var n = String(shop.name || shop.id || "");
    return n.length > 12 ? n.slice(0, 12) : n;
  }

  function queueCount(shopId, except) {
    var n = 0;
    g.agents.forEach(function (a) {
      if (a !== except && a.goalShop && a.goalShop.id === shopId && (a.state === "queue" || a.state === "buy")) n++;
    });
    return n;
  }

  function arrive(agent) {
    if (agent.goalShop) {
      agent.state = "queue";
      agent.queueSlot = queueCount(agent.goalShop.id, agent);
      agent.timer = rnd(0.6, 1.8) + agent.queueSlot * 0.9;
      agent.bubble = "⏳ طابور";
    } else {
      agent.state = "wander";
      agent.timer = rnd(0.8, 2.4);
      agent.bubble = "🚶";
      agent.goalShop = null;
    }
  }

  function leave(agent) {
    agent.trips++;
    var far = "A" + pick([400, 1200, 2200, 3300, 4400, 5600, 6800, 8000, 8900]);
    if (!g.graph[far]) far = nearestNode(agent.ped.x, agent.ped.y);
    var startId = nearestNode(agent.ped.x, agent.ped.y);
    var r = findPath(startId, far);
    agent.goalShop = null;
    agent.queueSlot = -1;
    if (r && r.path.length > 1) {
      agent.path = r.path;
      agent.idx = 1;
      agent.state = "walk";
      agent.bubble = "🚶 خرج";
    } else {
      agent.state = "wander";
      agent.timer = rnd(0.5, 1.5);
    }
  }

  function moveAlong(agent, dt) {
    var ped = agent.ped;
    var node = g.graph[agent.path[agent.idx]];
    if (!node) {
      arrive(agent);
      return;
    }
    var dx = node.x - ped.x,
      dy = node.y - ped.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    var stepLen = SPEED * dt;
    if (d <= stepLen || d < 1) {
      ped.x = node.x;
      ped.y = node.y;
      agent.idx++;
      if (agent.idx >= agent.path.length) arrive(agent);
      return;
    }
    ped.x += (dx / d) * stepLen;
    ped.y += (dy / d) * stepLen;
    if (Math.abs(dx) > Math.abs(dy)) ped.ang = dx > 0 ? -Math.PI / 2 : Math.PI / 2;
    else ped.ang = dy > 0 ? 0 : -Math.PI;
    ped.walk = 1;
  }

  function stepAgent(agent, dt) {
    var ped = agent.ped;
    if (agent.state === "walk") {
      ped.walk = 1;
      moveAlong(agent, dt);
      return;
    }
    ped.walk = 0;
    if (agent.state === "queue") {
      agent.bubble = "⏳ طابور";
      // shuffle into the queue line in front of the door
      if (agent.goalShop) {
        var doorX = agent.goalShop.bx + agent.goalShop.bw / 2 - 22 * agent.queueSlot;
        var ty = LANE_A + 8;
        var dx = doorX - ped.x,
          dy = ty - ped.y;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d > 3) {
          var s = Math.min(d, 60 * dt);
          ped.x += (dx / d) * s;
          ped.y += (dy / d) * s;
          ped.walk = 1;
        }
      }
      agent.timer -= dt;
      if (agent.timer <= 0) {
        agent.state = "buy";
        agent.timer = rnd(1.2, 2.2);
        agent.bubble = "🛒 بيشتري";
      }
      return;
    }
    if (agent.state === "buy") {
      agent.bubble = "🛒 بيشتري";
      agent.timer -= dt;
      if (agent.timer <= 0) leave(agent);
      return;
    }
    // wander: idle a moment, then pick a new goal
    agent.bubble = "🚶";
    agent.timer -= dt;
    if (agent.timer <= 0) chooseGoal(agent);
  }

  /* ---------------- overlay + HUD ---------------- */

  function project(x, y) {
    var api = root.__city;
    if (!api || !api.multiplayer || !api.multiplayer.project) return null;
    var p = api.multiplayer.project(x, y);
    var canvas = document.querySelector("#r canvas");
    if (!canvas) return null;
    var r = canvas.getBoundingClientRect();
    return { x: p.x - r.left, y: p.y - r.top, w: r.width, h: r.height, left: r.left, top: r.top };
  }

  function ensureOverlay() {
    if (g.overlay && g.overlay.parentNode) return g.overlay;
    var host = document.getElementById("r") || document.body;
    var c = document.createElement("canvas");
    c.setAttribute("data-ai-overlay", "1");
    c.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0";
    host.insertBefore(c, host.firstChild);
    g.overlay = c;
    return c;
  }

  function drawOverlay() {
    var c = ensureOverlay();
    if (cityMode() !== "city") {
      var cc = c.getContext("2d");
      cc.setTransform(1, 0, 0, 1, 0, 0);
      cc.clearRect(0, 0, c.width, c.height);
      return;
    }
    var probe = project(0, 0);
    if (!probe) return;
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var w = Math.round(probe.w),
      h = Math.round(probe.h);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    var ctx = c.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!g.showPaths) return;

    var i, a, p0, pn;
    // A* paths still to walk
    for (i = 0; i < g.agents.length; i++) {
      a = g.agents[i];
      if (a.state !== "walk" || !a.path.length) continue;
      ctx.beginPath();
      p0 = project(a.ped.x, a.ped.y);
      if (!p0) continue;
      ctx.moveTo(p0.x, p0.y);
      for (var k = a.idx; k < a.path.length; k++) {
        var nd = g.graph[a.path[k]];
        pn = project(nd.x, nd.y);
        if (pn) ctx.lineTo(pn.x, pn.y);
      }
      ctx.strokeStyle = "rgba(127,214,196,0.8)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      // goal marker
      var last = g.graph[a.path[a.path.length - 1]];
      var pg = project(last.x, last.y);
      if (pg) {
        ctx.beginPath();
        ctx.arc(pg.x, pg.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,209,102,0.85)";
        ctx.fill();
      }
    }

    // state bubbles
    ctx.font = '600 11px "Cairo", system-ui, Tahoma, sans-serif';
    ctx.textAlign = "center";
    for (i = 0; i < g.agents.length; i++) {
      a = g.agents[i];
      if (!a.bubble) continue;
      p0 = project(a.ped.x, a.ped.y - 92);
      if (!p0) continue;
      var label = a.bubble;
      var tw = ctx.measureText(label).width;
      var bx = p0.x - tw / 2 - 6,
        by = p0.y - 13;
      ctx.beginPath();
      var rr = 8;
      var bw = tw + 12,
        bh = 18;
      ctx.moveTo(bx + rr, by);
      ctx.arcTo(bx + bw, by, bx + bw, by + bh, rr);
      ctx.arcTo(bx + bw, by + bh, bx, by + bh, rr);
      ctx.arcTo(bx, by + bh, bx, by, rr);
      ctx.arcTo(bx, by, bx + bw, by, rr);
      ctx.closePath();
      ctx.fillStyle =
        a.state === "buy" ? "rgba(255,159,67,0.9)" : a.state === "queue" ? "rgba(255,209,102,0.9)" : "rgba(10,16,40,0.78)";
      ctx.fill();
      ctx.strokeStyle = "rgba(127,214,196,0.45)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = a.state === "walk" ? "#dff9f2" : "#161208";
      ctx.fillText(label, p0.x, by + 13);
    }
  }

  function ensureHud() {
    if (g.hud && g.hud.parentNode) return g.hud;
    var host = document.getElementById("r") || document.body;
    var d = document.createElement("div");
    d.setAttribute("data-ai-hud", "1");
    d.dir = "rtl";
    d.style.cssText =
      "position:absolute;left:10px;bottom:10px;z-index:6;font-family:'Cairo',system-ui,Tahoma,sans-serif;" +
      "background:rgba(8,12,22,0.82);border:1px solid rgba(127,214,196,0.35);border-radius:12px;" +
      "padding:7px 10px;color:#dff9f2;font-size:11px;line-height:1.7;max-width:230px;" +
      "backdrop-filter:blur(6px);pointer-events:auto;user-select:none";
    host.appendChild(d);
    g.hud = d;
    return d;
  }

  function statesSummary() {
    var s = { walk: 0, queue: 0, buy: 0, wander: 0 };
    g.agents.forEach(function (a) {
      s[a.state] = (s[a.state] || 0) + 1;
    });
    return s;
  }

  function cityMode() {
    try {
      return root.__city && root.__city.mode ? root.__city.mode() : "city";
    } catch (e) {
      return "city";
    }
  }

  function updateHud() {
    var d = ensureHud();
    if (cityMode() !== "city") {
      d.style.display = "none";
      return;
    }
    d.style.display = "block";
    var narrow = (root.innerWidth || 900) < 560;
    d.style.maxWidth = narrow ? "168px" : "240px";
    d.style.fontSize = narrow ? "9.5px" : "11px";
    d.style.bottom = narrow ? "92px" : "10px";
    var s = statesSummary();
    var ls = g.lastSearch;
    var html =
      '<div style="display:flex;align-items:center;gap:6px;font-weight:900;color:#7fd6c4">' +
      "🧠 AI محلي · A*" +
      '<span style="flex:1"></span>' +
      '<span data-toggle style="cursor:pointer;opacity:.8;padding:0 2px">' +
      (g.showPaths ? "👁️" : "🚫") +
      "</span></div>" +
      '<div style="opacity:.9">وكلاء: ' +
      g.agents.length +
      " · بيمشوا: " +
      s.walk +
      " · طابور: " +
      s.queue +
      " · بيشتروا: " +
      s.buy +
      "</div>" +
      '<div style="opacity:.75">عقد A*: ' +
      ls.expanded +
      " · " +
      ls.ms +
      "ms · مسار " +
      ls.pathLen +
      " خطوة</div>" +
      (narrow ? "" : '<div style="opacity:.55;font-size:10px">على الجهاز — بدون سيرفر</div>');
    /* Gridora AI: only touch the DOM when something actually changed. Rebuilding
       the panel on every tick made the eye / no-entry icon blink. */
    if (html === g.__hudHtml) return;
    g.__hudHtml = html;
    d.innerHTML = html;
    var t = d.querySelector("[data-toggle]");
    if (t)
      t.onclick = function (e) {
        e.stopPropagation();
        g.showPaths = !g.showPaths;
        g.__hudHtml = null;
        try { localStorage.setItem("gr-ai-paths", g.showPaths ? "1" : "0"); } catch (e) {}
        updateHud();
      };
  }

  /* ---------------- public API ---------------- */

  function attach(state) {
    if (g.attached && g.state === state) return true;
    var shops = root.__GR_SHOPDATA || [];
    if (!shops.length || !state || !state.peds) return false;
    if (!g.graph) buildGraph(shops);
    g.state = state;
    g.agents = [];

    // the street ships with 5 pedestrians; top it up so the AI is actually visible
    var palettes = EXTRA_PALETTES.slice();
    var local = [160, 250, 340, 430, 520, 610, 700, 800];
    while (state.peds.length < MAX_AGENTS && palettes.length) {
      var pal = palettes.shift();
      // most agents spawn on the stretch the player sees first, the rest live up the street
      var x = local.length ? local.shift() : rnd(2200, 6000);
      state.peds.push({
        x: x,
        y: Math.random() < 0.5 ? LANE_A : LANE_B,
        dir: Math.random() < 0.5 ? -1 : 1,
        sp: 40,
        palette: pal,
      });
    }
    state.peds.forEach(function (ped) {
      if (ped.axis) ped.axis = null;
      if (ped.y !== LANE_A && ped.y !== LANE_B) ped.y = LANE_A;
      g.agents.push(makeAgent(ped));
    });
    g.attached = true;
    updateHud();
    return true;
  }

  function stepPeds(state, dt) {
    if (!g.enabled) return false;
    try {
      if (!attach(state)) return false;
      var d = Math.min(0.05, dt || 0.016);
      for (var i = 0; i < g.agents.length; i++) stepAgent(g.agents[i], d);
      drawOverlay();
      g.frame = (g.frame || 0) + 1;
      if (g.frame % 30 === 0) updateHud();
      return true;
    } catch (e) {
      try {
        console.warn("GRAI.street", e && e.message);
      } catch (_) {}
      return false;
    }
  }

  function stats() {
    return {
      agents: g.agents.length,
      states: statesSummary(),
      graph: g.graph ? { nodes: Object.keys(g.graph).length } : null,
      lastSearch: g.lastSearch,
      searches: g.searches,
      mode: "local",
      enabled: g.enabled,
    };
  }

  // keep the counter honest even when the street tick is paused (shop interiors, welcome)
  if (root.setInterval) root.setInterval(updateHud, 900);

  GRAI.street = {
    stepPeds: stepPeds,
    stats: stats,
    graph: function () {
      return { nodes: g.graph, adj: g.adj };
    },
    shops: function () {
      return g.shops;
    },
    setEnabled: function (v) {
      g.enabled = !!v;
    },
    togglePaths: function (v) {
      g.showPaths = v == null ? !g.showPaths : !!v;
      try { localStorage.setItem("gr-ai-paths", g.showPaths ? "1" : "0"); } catch (e) {}
      updateHud();
    },
    pathsOn: function () {
      return !!g.showPaths;
    },
    agents: function () {
      return g.agents;
    },
  };
})(typeof window !== "undefined" ? window : this);
