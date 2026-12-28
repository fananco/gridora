/* Gridora — offline AI · tic-tac-toe engine (minimax + alpha-beta pruning).
   No dependencies, no network. Used by games/xo.html and by the in-game arcade.

   GRAI.xo.bestMove(board, me, {level|depth, prune, random})
     board : array(9) of "X" | "O" | null      me : "X" | "O"
     level : "easy" | "medium" | "hard" | "impossible"
     returns { move, score, nodes, ms, depth, pruned }                              */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.GRAI = root.GRAI || {};
    root.GRAI.xo = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ];
  var THROUGH = (function () {
    var t = [];
    for (var i = 0; i < 9; i++) t.push([]);
    LINES.forEach(function (l, li) {
      l.forEach(function (c) {
        t[c].push(li);
      });
    });
    return t;
  })();

  var LEVELS = {
    easy: { depth: 1, random: 0.65 },
    medium: { depth: 3, random: 0.25 },
    hard: { depth: 5, random: 0 },
    impossible: { depth: 9, random: 0 },
  };

  var ORDER = [4, 0, 2, 6, 8, 1, 3, 5, 7]; // centre, corners, edges

  function now() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function other(p) {
    return p === "X" ? "O" : "X";
  }

  function winAt(b, i) {
    var p = b[i];
    if (!p) return null;
    for (var k = 0; k < THROUGH[i].length; k++) {
      var l = LINES[THROUGH[i][k]];
      if (b[l[0]] === p && b[l[1]] === p && b[l[2]] === p) return { player: p, line: l };
    }
    return null;
  }

  function winner(b) {
    for (var i = 0; i < LINES.length; i++) {
      var l = LINES[i];
      if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { player: b[l[0]], line: l };
    }
    return null;
  }

  function empties(b) {
    var out = [];
    for (var i = 0; i < ORDER.length; i++) if (!b[ORDER[i]]) out.push(ORDER[i]);
    return out;
  }

  function isFull(b) {
    for (var i = 0; i < 9; i++) if (!b[i]) return false;
    return true;
  }

  function search(board, me, opts) {
    opts = opts || {};
    var lvl = LEVELS[opts.level] || LEVELS.hard;
    var depth = opts.depth != null ? opts.depth : lvl.depth;
    var prune = opts.prune !== false;
    var randomize = opts.random != null ? opts.random : lvl.random;
    var t0 = now();
    var nodes = 0;

    var b = board.slice();
    var cells = empties(b);
    if (!cells.length) return { move: -1, score: 0, nodes: 0, ms: 0, depth: depth, pruned: prune };
    if (cells.length === 1) {
      b[cells[0]] = me;
      var lastW = winAt(b, cells[0]);
      b[cells[0]] = null;
      return { move: cells[0], score: lastW ? 1000 : 0, nodes: 1, ms: 0, depth: depth, pruned: prune };
    }

    // an immediate win / block is taken on every level except the beginner one
    var win = immediate(b, me);
    var forced = win != null ? win : immediate(b, other(me));
    if (forced != null && randomize < 0.65) {
      return { move: forced, score: win != null ? 1000 : 0, nodes: 1, ms: Math.round((now() - t0) * 100) / 100, depth: depth, pruned: prune };
    }

    function evalPos(bb, player) {
      var opp = other(player);
      var sc = 0;
      if (bb[4] === player) sc += 4;
      else if (bb[4] === opp) sc -= 4;
      var corners = [0, 2, 6, 8];
      for (var ci = 0; ci < 4; ci++) {
        if (bb[corners[ci]] === player) sc += 2;
        else if (bb[corners[ci]] === opp) sc -= 2;
      }
      for (var li = 0; li < LINES.length; li++) {
        var l = LINES[li];
        var my = 0, op = 0;
        for (var k = 0; k < 3; k++) {
          if (bb[l[k]] === player) my++;
          else if (bb[l[k]] === opp) op++;
        }
        if (my && op) continue;
        if (my === 2) sc += 12;
        else if (my === 1) sc += 2;
        else if (op === 2) sc -= 15;
        else if (op === 1) sc -= 2;
      }
      return sc;
    }

    function negamax(bb, player, d, alpha, beta, ply) {
      nodes++;
      if (d <= 0) return evalPos(bb, player);
      var cs = empties(bb);
      if (!cs.length) return 0;
      var best = -Infinity;
      for (var i = 0; i < cs.length; i++) {
        var m = cs[i];
        bb[m] = player;
        var w = winAt(bb, m);
        var sc;
        if (w) sc = 1000 - ply;
        else sc = -negamax(bb, other(player), d - 1, prune ? -beta : -Infinity, prune ? -alpha : Infinity, ply + 1);
        bb[m] = null;
        if (sc > best) best = sc;
        if (prune) {
          if (best > alpha) alpha = best;
          if (alpha >= beta) break;
        }
      }
      return best === -Infinity ? 0 : best;
    }

    // root: every move is scored exactly (alpha-beta prunes inside each subtree),
    // so equal-best moves can be collected and picked at random
    var bestScore = -Infinity;
    var bestMoves = [];
    for (var i = 0; i < cells.length; i++) {
      var m = cells[i];
      b[m] = me;
      var w = winAt(b, m);
      var sc = w ? 1000 : -negamax(b, other(me), depth - 1, -Infinity, Infinity, 1);
      b[m] = null;
      if (sc > bestScore) {
        bestScore = sc;
        bestMoves = [m];
      } else if (sc === bestScore) {
        bestMoves.push(m);
      }
    }

    var move = bestMoves[(Math.random() * bestMoves.length) | 0];
    if (randomize > 0 && Math.random() < randomize) move = cells[(Math.random() * cells.length) | 0];

    return {
      move: move,
      score: bestScore,
      nodes: nodes,
      ms: Math.round((now() - t0) * 100) / 100,
      depth: depth,
      pruned: prune,
    };
  }

  // return an empty cell that wins for `p` right now, else null
  function immediate(b, p) {
    for (var i = 0; i < 9; i++) {
      if (b[i]) continue;
      b[i] = p;
      var w = winAt(b, i);
      b[i] = null;
      if (w) return i;
    }
    return null;
  }

  return {
    LINES: LINES,
    LEVELS: LEVELS,
    winner: winner,
    winAt: winAt,
    empties: empties,
    isFull: isFull,
    bestMove: search,
    other: other,
  };
});
