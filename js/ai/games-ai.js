/* Gridora — offline local game AI engines (zero network, zero dependencies).
   Provides Connect 4 (Negamax + alpha-beta pruning + heuristic window scoring)
   as a local backup AI alongside js/ai/xo-engine.js (Minimax + alpha-beta)
   and the built-in offline Chess & Sudoku solvers. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.GRAI = root.GRAI || {};
    root.GRAI.games = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var ROWS = 6;
  var COLS = 7;
  var ORDER = [3, 2, 4, 1, 5, 0, 6]; // center-first ordering improves alpha-beta cutoffs
  var LEVELS = {
    easy: { depth: 1, random: 0.6 },
    medium: { depth: 3, random: 0.18 },
    hard: { depth: 5, random: 0 },
    impossible: { depth: 6, random: 0 },
  };

  var WINDOWS = (function () {
    var list = [];
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        if (c + 3 < COLS) list.push([r * COLS + c, r * COLS + c + 1, r * COLS + c + 2, r * COLS + c + 3]);
        if (r + 3 < ROWS) list.push([r * COLS + c, (r + 1) * COLS + c, (r + 2) * COLS + c, (r + 3) * COLS + c]);
        if (r + 3 < ROWS && c + 3 < COLS) list.push([r * COLS + c, (r + 1) * COLS + c + 1, (r + 2) * COLS + c + 2, (r + 3) * COLS + c + 3]);
        if (r - 3 >= 0 && c + 3 < COLS) list.push([r * COLS + c, (r - 1) * COLS + c + 1, (r - 2) * COLS + c + 2, (r - 3) * COLS + c + 3]);
      }
    }
    return list;
  })();

  function now() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function createBoard() {
    return new Array(ROWS * COLS).fill(null);
  }

  function other(p) {
    return p === "R" ? "Y" : "R";
  }

  function dropRow(b, col) {
    if (col < 0 || col >= COLS) return -1;
    for (var r = ROWS - 1; r >= 0; r--) {
      if (!b[r * COLS + col]) return r;
    }
    return -1;
  }

  function validCols(b) {
    var out = [];
    for (var i = 0; i < ORDER.length; i++) {
      var c = ORDER[i];
      if (!b[c]) out.push(c);
    }
    return out;
  }

  function winner(b) {
    for (var i = 0; i < WINDOWS.length; i++) {
      var w = WINDOWS[i];
      var v = b[w[0]];
      if (v && v === b[w[1]] && v === b[w[2]] && v === b[w[3]]) {
        return { player: v, cells: w };
      }
    }
    return null;
  }

  var AXES = [[0, 1], [1, 0], [1, 1], [1, -1]];
  function winAt(b, r, c) {
    var p = b[r * COLS + c];
    if (!p) return null;
    for (var a = 0; a < 4; a++) {
      var dr = AXES[a][0], dc = AXES[a][1];
      var cells = [r * COLS + c];
      for (var s = 1; s < 4; s++) {
        var rr = r + dr * s, cc = c + dc * s;
        if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS || b[rr * COLS + cc] !== p) break;
        cells.push(rr * COLS + cc);
      }
      for (var s2 = 1; s2 < 4; s2++) {
        var rr2 = r - dr * s2, cc2 = c - dc * s2;
        if (rr2 < 0 || rr2 >= ROWS || cc2 < 0 || cc2 >= COLS || b[rr2 * COLS + cc2] !== p) break;
        cells.push(rr2 * COLS + cc2);
      }
      if (cells.length >= 4) return { player: p, cells: cells.slice(0, 4) };
    }
    return null;
  }

  function isFull(b) {
    for (var c = 0; c < COLS; c++) if (!b[c]) return false;
    return true;
  }

  function isPlayable(b, idx) {
    var r = (idx / COLS) | 0;
    return r === ROWS - 1 || !!b[(r + 1) * COLS + (idx % COLS)];
  }

  function scoreWindow(b, w, me, opp) {
    var myC = 0, opC = 0, empty = 0, emptyIdx = -1;
    for (var i = 0; i < 4; i++) {
      var v = b[w[i]];
      if (v === me) myC++;
      else if (v === opp) opC++;
      else { empty++; emptyIdx = w[i]; }
    }
    if (myC === 4) return 100000;
    if (opC === 4) return -100000;
    if (myC === 3 && empty === 1) return isPlayable(b, emptyIdx) ? 90 : 60;
    if (myC === 2 && empty === 2) return 8;
    if (opC === 3 && empty === 1) return isPlayable(b, emptyIdx) ? -98 : -65;
    if (opC === 2 && empty === 2) return -9;
    return 0;
  }

  function evaluate(b, me) {
    var opp = other(me);
    var score = 0;
    for (var r = 0; r < ROWS; r++) {
      var v = b[r * COLS + 3];
      if (v === me) score += 4;
      else if (v === opp) score -= 4;
    }
    for (var i = 0; i < WINDOWS.length; i++) {
      score += scoreWindow(b, WINDOWS[i], me, opp);
    }
    return score;
  }

  function immediateCol(b, p) {
    for (var i = 0; i < ORDER.length; i++) {
      var c = ORDER[i];
      var r = dropRow(b, c);
      if (r < 0) continue;
      b[r * COLS + c] = p;
      var w = winAt(b, r, c);
      b[r * COLS + c] = null;
      if (w && w.player === p) return c;
    }
    return -1;
  }

  function bestMove(board, me, opts) {
    opts = opts || {};
    var lvl = LEVELS[opts.level] || LEVELS.hard;
    var depth = opts.depth != null ? opts.depth : lvl.depth;
    var prune = opts.prune !== false;
    var randomize = opts.random != null ? opts.random : lvl.random;
    var t0 = now();
    var nodes = 0;
    var b = board.slice();
    var cols = validCols(b);
    if (!cols.length) return { col: -1, row: -1, score: 0, nodes: 0, ms: 0, depth: depth, pruned: prune };
    if (cols.length === 1) {
      return { col: cols[0], row: dropRow(b, cols[0]), score: 0, nodes: 1, ms: 0, depth: depth, pruned: prune };
    }

    // Take immediate win or block immediately on every level except beginner
    if (randomize < 0.6) {
      var winCol = immediateCol(b, me);
      if (winCol >= 0) {
        return { col: winCol, row: dropRow(b, winCol), score: 100000, nodes: 1, ms: Math.round((now() - t0) * 100) / 100, depth: depth, pruned: prune };
      }
      var blockCol = immediateCol(b, other(me));
      if (blockCol >= 0) {
        return { col: blockCol, row: dropRow(b, blockCol), score: 90000, nodes: 1, ms: Math.round((now() - t0) * 100) / 100, depth: depth, pruned: prune };
      }
    }

    function negamax(player, d, alpha, beta, ply, lastR, lastC) {
      nodes++;
      if (lastR >= 0 && winAt(b, lastR, lastC)) return -100000 + ply;
      var moves = validCols(b);
      if (!moves.length) return 0;
      if (d <= 0) return evaluate(b, player);
      var best = -Infinity;
      for (var i = 0; i < moves.length; i++) {
        var c = moves[i];
        var r = dropRow(b, c);
        b[r * COLS + c] = player;
        var sc = -negamax(other(player), d - 1, prune ? -beta : -Infinity, prune ? -alpha : Infinity, ply + 1, r, c);
        b[r * COLS + c] = null;
        if (sc > best) best = sc;
        if (prune) {
          if (best > alpha) alpha = best;
          if (alpha >= beta) break;
        }
      }
      return best;
    }

    var bestScore = -Infinity;
    var bestCols = [];
    for (var i = 0; i < cols.length; i++) {
      var c = cols[i];
      var r = dropRow(b, c);
      b[r * COLS + c] = me;
      var rootAlpha = prune && bestScore > -Infinity ? bestScore - 1 : -Infinity;
      var sc = -negamax(other(me), depth - 1, -Infinity, prune ? -rootAlpha : Infinity, 1, r, c);
      b[r * COLS + c] = null;
      if (sc > bestScore) {
        bestScore = sc;
        bestCols = [c];
      } else if (sc === bestScore) {
        bestCols.push(c);
      }
    }

    var col = bestCols[(Math.random() * bestCols.length) | 0];
    if (randomize > 0 && Math.random() < randomize) {
      col = cols[(Math.random() * cols.length) | 0];
    }

    return {
      col: col,
      row: dropRow(board, col),
      score: bestScore,
      nodes: nodes,
      ms: Math.round((now() - t0) * 100) / 100,
      depth: depth,
      pruned: prune,
    };
  }

  function aiStatus() {
    return {
      offlineReady: true,
      label: "ذكاء محلي • يعمل بدون نت",
      engines: ["xo-minimax", "connect4-alphabeta", "chess-negamax-qs", "sudoku-backtrack"],
    };
  }

  return {
    connect4: {
      ROWS: ROWS,
      COLS: COLS,
      LEVELS: LEVELS,
      createBoard: createBoard,
      dropRow: dropRow,
      validCols: validCols,
      winner: winner,
      isFull: isFull,
      other: other,
      bestMove: bestMove,
    },
    aiStatus: aiStatus,
  };
});
