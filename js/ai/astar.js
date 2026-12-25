/* Gridora — offline AI · A* pathfinding.
   No dependencies, no network, no build step.
   Browser: window.GRAI.aStar(opt)   Node: module.exports.aStar(opt)

   opt = {
     nodes:      { id: {x, y} },              // node table (map units)
     neighbors:  function (id) -> [{id, cost}],
     start:      id,
     goal:       id,
     heuristic:  optional function (id) -> number   (default: straight-line distance)
     maxExpand:  optional safety cap (default 20000)
   }
   returns { path:[ids], cost, expanded, found, ms }                                */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.GRAI = root.GRAI || {};
    root.GRAI.aStar = api.aStar;
    root.GRAI.aStarHeap = api.Heap;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function Heap() {
    this.k = [];
    this.v = [];
  }
  Heap.prototype.push = function (key, val) {
    var k = this.k,
      v = this.v,
      i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      var tk = k[p],
        tv = v[p];
      k[p] = k[i];
      v[p] = v[i];
      k[i] = tk;
      v[i] = tv;
      i = p;
    }
  };
  Heap.prototype.pop = function () {
    var k = this.k,
      v = this.v;
    var topK = k[0],
      topV = v[0],
      lastK = k.pop(),
      lastV = v.pop();
    if (k.length) {
      k[0] = lastK;
      v[0] = lastV;
      var i = 0,
        n = k.length;
      for (;;) {
        var l = 2 * i + 1,
          r = l + 1,
          m = i;
        if (l < n && k[l] < k[m]) m = l;
        if (r < n && k[r] < k[m]) m = r;
        if (m === i) break;
        var tk = k[m],
          tv = v[m];
        k[m] = k[i];
        v[m] = v[i];
        k[i] = tk;
        v[i] = tv;
        i = m;
      }
    }
    return { key: topK, value: topV };
  };
  Heap.prototype.size = function () {
    return this.k.length;
  };

  function now() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function straight(a, b) {
    var dx = a.x - b.x,
      dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function aStar(opt) {
    var nodes = opt.nodes,
      neighbors = opt.neighbors,
      start = opt.start,
      goal = opt.goal,
      maxExpand = opt.maxExpand || 20000,
      goalNode = nodes[goal],
      h =
        opt.heuristic ||
        function (id) {
          var n = nodes[id];
          return n && goalNode ? straight(n, goalNode) : 0;
        },
      t0 = now();

    if (!nodes[start] || !goalNode) {
      return { path: [], cost: Infinity, expanded: 0, found: false, ms: 0 };
    }

    var open = new Heap(),
      g = Object.create(null),
      f = Object.create(null),
      came = Object.create(null),
      closed = Object.create(null),
      expanded = 0;

    g[start] = 0;
    f[start] = h(start);
    open.push(f[start], start);

    while (open.size()) {
      var cur = open.pop().value;
      if (closed[cur]) continue;
      if (cur === goal) break;
      closed[cur] = 1;
      expanded++;
      if (expanded > maxExpand) break;
      var nbrs = neighbors(cur) || [];
      for (var i = 0; i < nbrs.length; i++) {
        var id = nbrs[i].id;
        if (closed[id]) continue;
        var ng = g[cur] + nbrs[i].cost;
        if (g[id] === undefined || ng < g[id]) {
          g[id] = ng;
          came[id] = cur;
          f[id] = ng + h(id);
          open.push(f[id], id);
        }
      }
    }

    var found = start === goal || came[goal] !== undefined,
      path = [];
    if (found) {
      var c = goal,
        guard = 0;
      path.push(c);
      while (c !== start && guard++ < 100000) {
        c = came[c];
        if (c === undefined) {
          found = false;
          break;
        }
        path.push(c);
      }
      path.reverse();
    }

    return {
      path: found ? path : [],
      cost: found ? g[goal] : Infinity,
      expanded: expanded,
      found: found,
      ms: now() - t0,
    };
  }

  return { aStar: aStar, Heap: Heap };
});
