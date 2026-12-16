window.__GRPARTS=window.__GRPARTS||{};
try{(function(){"use strict";
/* Gridora real map mode - real New Damietta streets & buildings, walkable, with routing + voice guide.
   Map data: (c) OpenStreetMap contributors (ODbL). Building footprints: Microsoft Global ML Building Footprints (ODbL).
   No API keys, no external services at runtime: geometry and routing are local. */

const MODES = [
  { id: "walk", label: "مشي", icon: "🚶" },
  { id: "bike", label: "عجلة", icon: "🚲" },
  { id: "moto", label: "موتوسيكل", icon: "🏍" },
  { id: "car", label: "عربية", icon: "🚗" },
];

const KIND_W = { 0: 3.2, 1: 5, 2: 7.5, 3: 10, 4: 13, 5: 16 };
const KIND_COL = { 0: "#1c2439", 1: "#20293f", 2: "#27324e", 3: "#2e3b60", 4: "#354471", 5: "#3d4d7f" };

function edgeSpeed(mode, kind) {
  if (mode === "walk") return 1.35;
  if (mode === "bike") return kind <= 1 ? 3.2 : 4.4;
  if (mode === "moto") return kind <= 1 ? 6.5 : 8.8;
  return kind <= 1 ? 5.5 : 7.4;
}

function fmtDist(m) {
  if (!isFinite(m)) return "—";
  if (m < 950) return Math.round(m / 10) * 10 + " م";
  return (Math.round(m / 100) / 10).toFixed(1) + " كم";
}
function fmtTime(s) {
  if (!isFinite(s)) return "—";
  const min = Math.round(s / 60);
  if (min < 1) return "أقل من دقيقة";
  if (min < 60) return min + " دقيقة";
  const h = Math.floor(min / 60), r = min % 60;
  return r ? h + " ساعة و" + r + " دقيقة" : h + " ساعة";
}

function loadScriptData(url) {
  if (window.__GR_MAPDATA) return Promise.resolve(window.__GR_MAPDATA);
  return fetch(url, { cache: "force-cache" }).then((r) => {
    if (!r.ok) throw new Error("map data " + r.status);
    return r.json();
  });
}

function createRealMap(opts) {
  opts = opts || {};
  const places = (opts.places || []).filter((p) => isFinite(p.lat) && isFinite(p.lng));
  const onClose = opts.onClose || function () {};
  let closed = false;

  /* ---------- DOM ---------- */
  const root = document.createElement("div");
  root.dir = "rtl";
  root.className = "gr-map-root";
  root.innerHTML =
    '<style>' +
    '.gr-map-root{position:fixed;inset:0;z-index:2147483600;background:#070b18;color:#fff;font-family:"Cairo","Noto Sans Arabic",Tajawal,system-ui,sans-serif;display:flex;flex-direction:column;overscroll-behavior:none;touch-action:none}' +
    '.gr-map-root *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}' +
    '.gr-map-top{display:flex;align-items:center;gap:8px;padding:10px 12px 6px;flex:none}' +
    '.gr-map-title{flex:1;font-weight:800;font-size:15px;line-height:1.3}' +
    '.gr-map-title small{display:block;font-weight:600;font-size:10px;color:#8fa3c0;margin-top:2px}' +
    '.gr-map-btn{border:1px solid #2a3552;background:#131a2c;color:#fff;border-radius:12px;height:40px;min-width:40px;padding:0 12px;font-family:inherit;font-size:14px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:6px;cursor:pointer}' +
    '.gr-map-btn:active{transform:scale(.97)}' +
    '.gr-map-modes{display:flex;gap:6px;padding:2px 12px 8px;flex:none;overflow-x:auto}' +
    '.gr-map-mode{flex:1;min-width:0;border:1px solid #253252;background:#101728;color:#b9c8e2;border-radius:12px;height:44px;font-family:inherit;font-size:12px;font-weight:800;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:pointer}' +
    '.gr-map-mode span{font-size:15px;line-height:1}' +
    '.gr-map-mode.on{border-color:#7fd6c4;background:#0d2a26;color:#d9fff6;box-shadow:0 0 0 1px #7fd6c455 inset}' +
    '.gr-map-canvas-wrap{position:relative;flex:1;min-height:0;overflow:hidden;background:#070b18}' +
    '.gr-map-canvas-wrap canvas{display:block;width:100%;height:100%;touch-action:none}' +
    '.gr-map-guide{position:absolute;left:8px;right:8px;top:8px;background:rgba(9,14,26,.92);border:1px solid #24314f;border-radius:14px;padding:9px 12px;font-size:13px;font-weight:700;line-height:1.5;display:none}' +
    '.gr-map-guide b{color:#7fd6c4}' +
    '.gr-map-guide small{display:block;font-weight:600;color:#93a7c4;font-size:11px;margin-top:3px}' +
    '.gr-map-attrib{position:absolute;left:6px;bottom:6px;font-size:9px;color:#9fb0c8;background:rgba(6,10,20,.72);padding:2px 6px;border-radius:6px;direction:ltr;max-width:92%}' +
    '.gr-map-scale{position:absolute;right:8px;bottom:8px;font-size:10px;color:#b9c8e2;background:rgba(6,10,20,.7);padding:2px 6px;border-radius:6px;direction:ltr}' +
    '.gr-map-zoom{position:absolute;left:8px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px}' +
    '.gr-map-zoom button{width:38px;height:38px;border-radius:11px;border:1px solid #26334f;background:rgba(14,20,34,.92);color:#dce8fb;font-size:19px;font-weight:800;cursor:pointer}' +
    '.gr-map-bottom{flex:none;border-top:1px solid #1c2540;background:#0a0f1e;padding:9px 12px 12px}' +
    '.gr-map-row{display:flex;align-items:center;gap:8px;font-size:12px;color:#9fb0c8;margin-bottom:6px}' +
    '.gr-map-row b{color:#fff;font-size:13px}' +
    '.gr-map-pin{width:9px;height:9px;border-radius:50%;flex:none}' +
    '.gr-map-eta{display:flex;gap:6px;margin:8px 0 2px;overflow-x:auto}' +
    '.gr-map-eta div{flex:1;min-width:64px;background:#101728;border:1px solid #1f2a45;border-radius:10px;padding:5px 6px;text-align:center;font-size:10px;color:#9fb0c8;line-height:1.5}' +
    '.gr-map-eta div.on{border-color:#7fd6c4;background:#0d2a26;color:#d9fff6}' +
    '.gr-map-eta b{display:block;font-size:12px;color:#fff}' +
    '.gr-map-actions{display:flex;gap:6px;margin-top:9px}' +
    '.gr-map-actions .gr-map-btn{flex:1;height:44px;font-size:13px}' +
    '.gr-map-primary{background:#7fd6c4 !important;border-color:#7fd6c4 !important;color:#06231e !important}' +
    '.gr-map-sheet{position:absolute;inset:0;background:rgba(4,7,14,.72);display:none;flex-direction:column;justify-content:flex-end;z-index:5}' +
    '.gr-map-sheet.on{display:flex}' +
    '.gr-map-sheet-in{background:#0b1120;border-top:1px solid #223050;border-radius:18px 18px 0 0;max-height:78%;display:flex;flex-direction:column;padding:12px 12px 16px}' +
    '.gr-map-sheet-h{display:flex;align-items:center;gap:8px;margin-bottom:8px}' +
    '.gr-map-sheet-h b{flex:1;font-size:14px}' +
    '.gr-map-list{overflow:auto;display:flex;flex-direction:column;gap:6px}' +
    '.gr-map-item{display:flex;align-items:center;gap:10px;padding:10px;border-radius:12px;background:#111a2c;border:1px solid #1e2942;cursor:pointer;text-align:right;font-family:inherit;color:#fff}' +
    '.gr-map-item:active{background:#16223a}' +
    '.gr-map-item i{width:10px;height:10px;min-width:10px;border-radius:50%;flex:0 0 10px;align-self:center;display:block}' +
    '.gr-map-item span{flex:1;font-size:13px;font-weight:700;line-height:1.4}' +
    '.gr-map-item span small{display:block;font-size:10px;font-weight:600;color:#8fa3c0;margin-top:2px}' +
    '.gr-map-item b{font-size:11px;color:#9fb0c8;font-weight:700}' +
    '.gr-map-load{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#070b18;color:#7fd6c4;font-size:14px;font-weight:800;z-index:9}' +
    '.gr-map-hint{position:absolute;left:50%;transform:translateX(-50%);bottom:10px;background:rgba(9,14,26,.94);border:1px solid #2a3a5e;border-radius:12px;padding:7px 14px;font-size:12px;font-weight:700;color:#dbe7fb;display:none;max-width:88%;text-align:center}' +
    '</style>' +
    '<div class="gr-map-top"><button class="gr-map-btn" data-grm-close>✕</button>' +
    '<div class="gr-map-title">خريطة دمياط الجديدة<small>شوارع ومباني حقيقية · اختاري البداية والوجهة</small></div>' +
    '<button class="gr-map-btn" data-grm-mute title="الصوت">🔊</button></div>' +
    '<div class="gr-map-modes">' +
    MODES.map((m) => '<button class="gr-map-mode" data-grm-mode="' + m.id + '"><span>' + m.icon + "</span>" + m.label + "</button>").join("") +
    "</div>" +
    '<div class="gr-map-canvas-wrap"><canvas></canvas>' +
    '<div class="gr-map-guide"></div>' +
    '<div class="gr-map-hint"></div>' +
    '<div class="gr-map-zoom"><button data-grm-zin>+</button><button data-grm-zout>−</button></div>' +
    '<div class="gr-map-attrib">© OpenStreetMap contributors · Buildings: Microsoft ML Footprints</div>' +
    '<div class="gr-map-scale"></div>' +
    '<div class="gr-map-sheet"><div class="gr-map-sheet-in"><div class="gr-map-sheet-h"><b data-sheet-title>اختاري الوجهة</b><button class="gr-map-btn" data-grm-sheetclose>✕</button></div><div class="gr-map-list"></div></div></div>' +
    '<div class="gr-map-load">بحمّل الخريطة…</div></div>' +
    '<div class="gr-map-bottom">' +
    '<div class="gr-map-row"><i class="gr-map-pin" style="background:#7fd6c4"></i><span>من</span><b data-start-lbl>—</b></div>' +
    '<div class="gr-map-row"><i class="gr-map-pin" style="background:#ff9d5c"></i><span>إلى</span><b data-dest-lbl>—</b></div>' +
    '<div class="gr-map-eta"></div>' +
    '<div class="gr-map-actions">' +
    '<button class="gr-map-btn" data-grm-start>حددي البداية</button>' +
    '<button class="gr-map-btn" data-grm-dest>اختاري الوجهة</button>' +
    '<button class="gr-map-btn gr-map-primary" data-grm-go>امشي على المسار</button>' +
    "</div></div>";

  document.body.appendChild(root);
  const cv = root.querySelector("canvas");
  const ctx = cv.getContext("2d");
  const wrap = root.querySelector(".gr-map-canvas-wrap");
  const guideEl = root.querySelector(".gr-map-guide");
  const hintEl = root.querySelector(".gr-map-hint");
  const scaleEl = root.querySelector(".gr-map-scale");
  const etaEl = root.querySelector(".gr-map-eta");
  const sheet = root.querySelector(".gr-map-sheet");
  const sheetList = root.querySelector(".gr-map-list");
  const startLbl = root.querySelector("[data-start-lbl]");
  const destLbl = root.querySelector("[data-dest-lbl]");
  const loadEl = root.querySelector(".gr-map-load");
  const goBtn = root.querySelector("[data-grm-go]");
  const muteBtn = root.querySelector("[data-grm-mute]");

  /* ---------- state ---------- */
  let D = null; // data
  let S = null; // prepared scene
  let W = 0, H = 0, dpr = 1;
  let scale = 1.45; // px per metre
  let cam = { x: 0, y: 0 };
  const player = { x: 0, y: 0, ang: -Math.PI / 2, walk: 0 };
  let start = null, dest = null;
  let mode = "walk";
  let routes = {}; // mode -> route
  let route = null;
  let follow = false;
  let pickMode = null; // 'start' | 'dest' | null
  let walkPath = null, walkIdx = 0;
  let muted = localStorage.getItem("gr-map-muted") === "1";
  let lastSay = { key: "", t: 0 };
  let t0 = performance.now();
  let raf = 0;

  /* ---------- voice ---------- */
  let voice = null;
  function pickVoice() {
    try {
      const vs = window.speechSynthesis.getVoices() || [];
      voice =
        vs.find((v) => /^ar[-_]EG/i.test(v.lang)) ||
        vs.find((v) => /^ar([-_]|$)/i.test(v.lang)) ||
        null;
    } catch (e) {
      voice = null;
    }
  }
  pickVoice();
  try {
    window.speechSynthesis.onvoiceschanged = pickVoice;
  } catch (e) {}
  function speak(text, force) {
    if (muted || !text) return;
    try {
      const now = performance.now();
      if (!force && lastSay.key === text && now - lastSay.t < 6000) return;
      lastSay = { key: text, t: now };
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "ar-EG";
      if (voice) u.voice = voice;
      u.rate = 0.95;
      u.pitch = 1;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
  function setMute(m) {
    muted = m;
    localStorage.setItem("gr-map-muted", m ? "1" : "0");
    muteBtn.textContent = m ? "🔇" : "🔊";
    if (m) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
  }
  setMute(muted);

  /* ---------- geometry helpers ---------- */
  const toLocal = (lat, lng) => ({
    x: (lng - D.origin[0]) * D.mperdeg[0],
    y: (lat - D.origin[1]) * D.mperdeg[1],
  });

  function prepare(d) {
    const names = d.names || [];
    const streets = [];
    for (const s of d.streets) {
      const ni = s[0], kind = s[1], flags = s[2];
      const pts = [];
      let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
      for (let i = 3; i + 1 < s.length; i += 2) {
        const x = s[i], y = s[i + 1];
        pts.push({ x, y });
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (y < miny) miny = y;
        if (y > maxy) maxy = y;
      }
      if (pts.length < 2) continue;
      streets.push({ ni, kind, flags, pts, minx, miny, maxx, maxy, name: ni >= 0 ? names[ni] : "" });
    }
    const buildings = [];
    for (const b of d.buildings) {
      const pts = [];
      let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
      for (let i = 0; i + 1 < b.length; i += 2) {
        const x = b[i], y = b[i + 1];
        pts.push(x, y);
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (y < miny) miny = y;
        if (y > maxy) maxy = y;
      }
      if (pts.length < 6) continue;
      buildings.push({ pts, minx, miny, maxx, maxy });
    }
    const N = d.nodes.length / 2;
    const nodes = [];
    for (let i = 0; i < N; i++) nodes.push({ x: d.nodes[i * 2], y: d.nodes[i * 2 + 1], adj: [] });
    for (const e of d.edges) {
      const [a, b, kind, flags, ni, dist] = e;
      nodes[a].adj.push({ to: b, d: dist, kind, flags, ni, fwd: true });
      if (!(flags & 1)) nodes[b].adj.push({ to: a, d: dist, kind, flags, ni, fwd: false });
    }
    return { streets, buildings, nodes, pois: d.pois || [], names, size: d.size };
  }

  function edgeOk(m, kind, flags, fwd) {
    if (m === "walk") return true;
    if (m === "bike") {
      if (kind === 0) return !(flags & 2);
      return true;
    }
    if (kind === 0) return false;
    if (flags & 1 && !fwd) return false;
    return true;
  }

  function nodeUsable(i, m) {
    const adj = S.nodes[i].adj;
    for (let k = 0; k < adj.length; k++) if (edgeOk(m, adj[k].kind, adj[k].flags, true) || edgeOk(m, adj[k].kind, adj[k].flags, false)) return true;
    return false;
  }
  function nearestNode(x, y, m) {
    const ns = S.nodes;
    let best = -1, bd = Infinity, anyBest = -1, anyBd = Infinity;
    for (let i = 0; i < ns.length; i++) {
      const dx = ns[i].x - x, dy = ns[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < anyBd) { anyBd = d2; anyBest = i; }
      if (d2 < bd && (!m || nodeUsable(i, m))) { bd = d2; best = i; }
    }
    if (best < 0) return { idx: anyBest, dist: Math.sqrt(anyBd) };
    return { idx: best, dist: Math.sqrt(bd) };
  }

  function computeRoute(m, sx, sy, dx, dy) {
    if (!S || !S.nodes.length) return null;
    const A = nearestNode(sx, sy, m);
    const B = nearestNode(dx, dy, m);
    if (A.idx < 0 || B.idx < 0) return null;
    const ns = S.nodes;
    const n = ns.length;
    const gScore = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const open = [{ i: A.idx, f: 0 }];
    gScore[A.idx] = 0;
    const hx = ns[B.idx].x, hy = ns[B.idx].y;
    const maxSpeed = m === "walk" ? 1.35 : m === "bike" ? 4.4 : m === "moto" ? 8.8 : 7.4;
    let guard = 0;
    while (open.length && guard++ < 400000) {
      // simple binary heap pop
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
      const cur = open.splice(bi, 1)[0];
      if (cur.i === B.idx) break;
      if (cur.f - Math.hypot(ns[cur.i].x - hx, ns[cur.i].y - hy) / maxSpeed > gScore[cur.i] + 1e-6) continue;
      const adj = ns[cur.i].adj;
      for (let k = 0; k < adj.length; k++) {
        const e = adj[k];
        if (!edgeOk(m, e.kind, e.flags, e.fwd)) continue;
        const cost = e.d / edgeSpeed(m, e.kind);
        const ng = gScore[cur.i] + cost;
        if (ng < gScore[e.to] - 1e-9) {
          gScore[e.to] = ng;
          prev[e.to] = cur.i;
          open.push({ i: e.to, f: ng + Math.hypot(ns[e.to].x - hx, ns[e.to].y - hy) / maxSpeed });
        }
      }
    }
    if (prev[B.idx] < 0 && A.idx !== B.idx) return null;
    const chain = [];
    let c = B.idx;
    while (c >= 0) {
      chain.push(c);
      if (c === A.idx) break;
      c = prev[c];
    }
    if (chain[chain.length - 1] !== A.idx) return null;
    chain.reverse();
    const pts = [{ x: sx, y: sy, ni: -1 }];
    for (const i of chain) pts.push({ x: ns[i].x, y: ns[i].y, ni: -1 });
    pts.push({ x: dx, y: dy, ni: -1 });
    // attach street names per segment
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i], b = chain[i + 1];
      const e = ns[a].adj.find((q) => q.to === b);
      pts[i + 1].ni = e ? e.ni : -1;
    }
    let dist = 0;
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      dist += d;
      segs.push({ d, ni: pts[i + 1].ni });
    }
    const secs = gScore[B.idx] + (Math.hypot(sx - ns[A.idx].x, sy - ns[A.idx].y) + Math.hypot(dx - ns[B.idx].x, dy - ns[B.idx].y)) / maxSpeed;
    return { pts, dist, secs, steps: buildSteps(pts), mode: m };
  }

  function bearing(a, b) {
    return Math.atan2(b.y - a.y, b.x - a.x);
  }
  function buildSteps(pts) {
    const steps = [];
    let acc = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (i + 1 >= pts.length) break;
      const b1 = bearing(pts[i - 1], pts[i]);
      const b2 = bearing(pts[i], pts[i + 1]);
      let d = b2 - b1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) < 0.42) continue;
      const nm = pts[i + 1].ni >= 0 ? S.names[pts[i + 1].ni] : "";
      const last = steps[steps.length - 1];
      if (last && acc - last.at < 22) {
        last.at = acc;
        last.turn = d > 0 ? "left" : "right";
        last.street = nm;
        continue;
      }
      steps.push({ at: acc, turn: d > 0 ? "left" : "right", street: nm });
    }
    return steps;
  }

  function stepText(s) {
    const t = s.turn === "left" ? "لفّي شمال" : "لفّي يمين";
    return s.street ? t + " في " + s.street : t;
  }

  /* ---------- routing trigger ---------- */
  function recompute() {
    if (!start || !dest) {
      route = null;
      routes = {};
      renderEta();
      return;
    }
    routes = {};
    for (const m of MODES) routes[m.id] = computeRoute(m.id, start.x, start.y, dest.x, dest.y);
    route = routes[mode] || null;
    renderEta();
    updateLabels();
    if (route) {
      const r = routes[mode];
      const head = "المسافة " + fmtDist(r.dist) + "، حوالي " + fmtTime(r.secs) + " " + modeWord(mode);
      speak(head + ". " + (r.steps[0] ? "بعدها " + stepText(r.steps[0]) : "امشي لحد الوجهة"), true);
      showGuide("<b>" + head + "</b><small>دوسي «امشي على المسار» وأنا أقولك خطوة بخطوة</small>");
    }
  }
  function modeWord(m) {
    return m === "walk" ? "مشي" : m === "bike" ? "بالعجلة" : m === "moto" ? "بالموتوسيكل" : "بالعربية";
  }

  function renderEta() {
    etaEl.innerHTML = MODES.map((m) => {
      const r = routes[m.id];
      return (
        '<div class="' + (m.id === mode ? "on" : "") + '"><b>' + (r ? fmtTime(r.secs) : "—") + "</b>" + m.label +
        (r ? "<br>" + fmtDist(r.dist) : "") + "</div>"
      );
    }).join("");
  }
  function updateLabels() {
    startLbl.textContent = start ? (start.label || "نقطة اخترتيها") : "—";
    destLbl.textContent = dest ? dest.label : "—";
  }
  function showGuide(html) {
    guideEl.innerHTML = html;
    guideEl.style.display = "block";
  }
  function showHint(msg, ms) {
    hintEl.textContent = msg;
    hintEl.style.display = "block";
    clearTimeout(showHint._t);
    showHint._t = setTimeout(() => (hintEl.style.display = "none"), ms || 2600);
  }

  /* ---------- canvas ---------- */
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = wrap.clientWidth;
    H = wrap.clientHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  const sx = (x) => (x - cam.x) * scale + W / 2;
  const sy = (y) => -(y - cam.y) * scale + H / 2;

  function viewBounds() {
    const pad = 60 / scale;
    return {
      x0: cam.x - W / 2 / scale - pad,
      x1: cam.x + W / 2 / scale + pad,
      y0: cam.y - H / 2 / scale - pad,
      y1: cam.y + H / 2 / scale + pad,
    };
  }

  function draw() {
    if (!S) return;
    const vb = viewBounds();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#080d1c";
    ctx.fillRect(0, 0, W, H);

    // buildings
    ctx.lineWidth = 1;
    for (const b of S.buildings) {
      if (b.maxx < vb.x0 || b.minx > vb.x1 || b.maxy < vb.y0 || b.miny > vb.y1) continue;
      ctx.beginPath();
      ctx.moveTo(sx(b.pts[0]), sy(b.pts[1]));
      for (let i = 2; i < b.pts.length; i += 2) ctx.lineTo(sx(b.pts[i]), sy(b.pts[i + 1]));
      ctx.closePath();
      ctx.fillStyle = "#161f39";
      ctx.fill();
      ctx.strokeStyle = "#22304f";
      ctx.stroke();
    }

    // streets: casing then fill, small first
    const vis = [];
    for (const s of S.streets) {
      if (s.maxx < vb.x0 || s.minx > vb.x1 || s.maxy < vb.y0 || s.miny > vb.y1) continue;
      vis.push(s);
    }
    vis.sort((a, b) => a.kind - b.kind);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of vis) {
      const w = KIND_W[s.kind] * scale;
      ctx.beginPath();
      ctx.moveTo(sx(s.pts[0].x), sy(s.pts[0].y));
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(sx(s.pts[i].x), sy(s.pts[i].y));
      ctx.strokeStyle = "#0a1020";
      ctx.lineWidth = w + Math.max(2, 1.6 * scale);
      ctx.stroke();
    }
    for (const s of vis) {
      const w = KIND_W[s.kind] * scale;
      ctx.beginPath();
      ctx.moveTo(sx(s.pts[0].x), sy(s.pts[0].y));
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(sx(s.pts[i].x), sy(s.pts[i].y));
      ctx.strokeStyle = KIND_COL[s.kind] || "#232e4a";
      ctx.lineWidth = w;
      ctx.stroke();
    }

    // street names on bigger roads
    if (scale > 0.8) {
      const minKind = scale > 1.6 ? 2 : 3;
      ctx.font = '700 11px "Cairo",sans-serif';
      ctx.fillStyle = "rgba(214,228,250,.72)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const s of vis) {
        if (s.kind < minKind || !s.name) continue;
        let bi = -1, bl = 0;
        for (let i = 0; i < s.pts.length - 1; i++) {
          const a0 = s.pts[i], b0 = s.pts[i + 1];
          const mid = (a0.x + b0.x) / 2, midy = (a0.y + b0.y) / 2;
          if (mid < vb.x0 || mid > vb.x1 || midy < vb.y0 || midy > vb.y1) continue;
          const l = Math.hypot(b0.x - a0.x, b0.y - a0.y);
          if (l > bl) {
            bl = l;
            bi = i;
          }
        }
        if (bi < 0 || bl * scale < 62) continue;
        const a = s.pts[bi], b = s.pts[bi + 1];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        let ang = Math.atan2(-(b.y - a.y), b.x - a.x);
        if (ang > Math.PI / 2) ang -= Math.PI;
        if (ang < -Math.PI / 2) ang += Math.PI;
        ctx.save();
        ctx.translate(sx(mx), sy(my));
        ctx.rotate(ang);
        ctx.fillText(s.name, 0, -1);
        ctx.restore();
      }
    }

    // landmarks
    for (const p of S.pois) {
      if (p[1] < vb.x0 || p[1] > vb.x1 || p[2] < vb.y0 || p[2] > vb.y1) continue;
      ctx.beginPath();
      ctx.arc(sx(p[1]), sy(p[2]), 3.2, 0, Math.PI * 2);
      ctx.fillStyle = "#6f8bb5";
      ctx.fill();
    }

    // route
    if (route) {
      const dash = (performance.now() / 26) % 22;
      ctx.beginPath();
      ctx.moveTo(sx(route.pts[0].x), sy(route.pts[0].y));
      for (let i = 1; i < route.pts.length; i++) ctx.lineTo(sx(route.pts[i].x), sy(route.pts[i].y));
      ctx.strokeStyle = "rgba(127,214,196,.28)";
      ctx.lineWidth = Math.max(6, 9 * scale);
      ctx.stroke();
      ctx.setLineDash([11, 9]);
      ctx.lineDashOffset = -dash;
      ctx.strokeStyle = "#7fd6c4";
      ctx.lineWidth = Math.max(2.6, 3.6 * scale);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // shop pins
    for (const p of places) {
      const px2 = sx(p.x), py2 = sy(p.y);
      if (px2 < -40 || px2 > W + 40 || py2 < -40 || py2 > H + 40) continue;
      ctx.beginPath();
      ctx.arc(px2, py2, 6, 0, Math.PI * 2);
      ctx.fillStyle = p.accent || "#ffd166";
      ctx.fill();
      ctx.strokeStyle = "#08101f";
      ctx.lineWidth = 2;
      ctx.stroke();
      if (scale > 1.5) {
        ctx.font = '700 10px "Cairo",sans-serif';
        ctx.fillStyle = "rgba(233,241,255,.9)";
        ctx.textAlign = "center";
        ctx.fillText(p.name, px2, py2 - 11);
      }
    }

    // start + dest
    if (start) pin(start.x, start.y, "#7fd6c4", "البداية");
    if (dest) pin(dest.x, dest.y, "#ff9d5c", dest.label);

    // player
    drawPlayer();

    // off-screen destination arrow
    if (dest) {
      const px2 = sx(dest.x), py2 = sy(dest.y);
      if (px2 < 0 || px2 > W || py2 < 0 || py2 > H) {
        const ang = Math.atan2(py2 - H / 2, px2 - W / 2);
        const m = 26;
        const tx = Math.cos(ang) > 0 ? (W - m - W / 2) / Math.cos(ang) : Math.cos(ang) < 0 ? (m - W / 2) / Math.cos(ang) : Infinity;
        const ty = Math.sin(ang) > 0 ? (H - m - H / 2) / Math.sin(ang) : Math.sin(ang) < 0 ? (m - H / 2) / Math.sin(ang) : Infinity;
        const rr = Math.max(0, Math.min(tx, ty));
        const ax = W / 2 + Math.cos(ang) * rr, ay = H / 2 + Math.sin(ang) * rr;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(16, 0);
        ctx.lineTo(-10, 11);
        ctx.lineTo(-10, -11);
        ctx.closePath();
        ctx.fillStyle = "#ff9d5c";
        ctx.fill();
        ctx.restore();
      }
    }

    // scale bar
    const targetPx = 76;
    let m = targetPx / scale;
    const nice = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
    let pick = nice[0];
    for (const n2 of nice) if (Math.abs(n2 - m) < Math.abs(pick - m)) pick = n2;
    const barPx = pick * scale;
    scaleEl.innerHTML =
      '<span style="display:inline-block;height:5px;width:' + barPx + 'px;border:1px solid #9fb0c8;border-top:0;vertical-align:middle"></span> ' +
      (pick >= 1000 ? pick / 1000 + " km" : pick + " m");
  }

  function pin(x, y, col, label) {
    const px2 = sx(x), py2 = sy(y);
    ctx.save();
    ctx.beginPath();
    ctx.arc(px2, py2, 8, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = "#0a1020";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    if (label) {
      ctx.font = '800 11px "Cairo",sans-serif';
      const w = ctx.measureText(label).width + 14;
      ctx.fillStyle = "rgba(8,13,26,.92)";
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(px2 - w / 2, py2 - 32, w, 19, 6) : ctx.rect(px2 - w / 2, py2 - 32, w, 19);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, px2, py2 - 22);
    }
    ctx.restore();
  }

  function drawPlayer() {
    const px2 = sx(player.x), py2 = sy(player.y);
    // direction cone
    ctx.save();
    ctx.translate(px2, py2);
    ctx.rotate(player.ang + Math.PI / 2);
    const g = ctx.createLinearGradient(0, 0, 0, -46);
    g.addColorStop(0, "rgba(127,214,196,.42)");
    g.addColorStop(1, "rgba(127,214,196,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-13, 0);
    ctx.lineTo(0, -46);
    ctx.lineTo(13, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(px2, py2, 9, 0, Math.PI * 2);
    ctx.fillStyle = "#7fd6c4";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px2, py2, 15 + Math.sin(performance.now() / 380) * 2, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(127,214,196,.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  /* ---------- movement ---------- */
  function setWalkTarget(tx, ty, announce) {
    // walk toward a point, routing around buildings via the street graph when far
    let pts = null;
    const d = Math.hypot(tx - player.x, ty - player.y);
    if (d < 60) pts = [{ x: tx, y: ty }];
    else {
      const r = computeRoute(mode, player.x, player.y, tx, ty);
      if (r) pts = r.pts.slice(1);
    }
    if (!pts) pts = [{ x: tx, y: ty }];
    walkPath = pts;
    walkIdx = 0;
    follow = false;
    goBtn.textContent = "امشي على المسار";
    if (announce) showHint("ماشية…");
  }

  function startFollow() {
    if (!route) {
      showHint("اختاري الوجهة الأول");
      return;
    }
    follow = true;
    walkPath = route.pts.slice(1);
    walkIdx = 0;
    goBtn.textContent = "إيقاف";
    speak("يلا بينا. " + (route.steps[0] ? stepText(route.steps[0]) : "امشي على طول لحد الوجهة"), true);
  }
  function stopFollow() {
    follow = false;
    walkPath = null;
    goBtn.textContent = "امشي على المسار";
  }

  function nearestOnRoute() {
    if (!route) return { i: 0, dist: Infinity };
    let bi = 0, bd = Infinity;
    for (let i = 0; i < route.pts.length; i++) {
      const d = Math.hypot(route.pts[i].x - player.x, route.pts[i].y - player.y);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    return { i: bi, dist: bd };
  }

  let spokenStep = -1;
  function update(dt) {
    const speed = edgeSpeed(mode, 2) * (follow ? 4.5 : 5.5);
    if (walkPath && walkIdx < walkPath.length) {
      const tgt = walkPath[walkIdx];
      const dx = tgt.x - player.x, dy = tgt.y - player.y;
      const d = Math.hypot(dx, dy);
      const stepLen = speed * dt;
      if (d <= Math.max(1.2, stepLen)) {
        player.x = tgt.x;
        player.y = tgt.y;
        walkIdx++;
        if (walkIdx >= walkPath.length) {
          walkPath = null;
          if (follow) {
            follow = false;
            goBtn.textContent = "امشي على المسار";
            showGuide("<b>وصلتي 🎉</b><small>" + (dest ? dest.label : "") + "</small>");
            speak("وصلتي. " + (dest ? dest.label : ""), true);
          }
        }
      } else {
        player.x += (dx / d) * stepLen;
        player.y += (dy / d) * stepLen;
        player.ang = Math.atan2(dy, dx);
        player.walk = Math.min(1, player.walk + dt * 5);
      }
    } else {
      player.walk = Math.max(0, player.walk - dt * 5);
    }
    // camera follows player
    cam.x += (player.x - cam.x) * Math.min(1, dt * 7);
    cam.y += (player.y - cam.y) * Math.min(1, dt * 7);
    if (route && (follow || nearestOnRoute().dist < 26)) {
      const nr = nearestOnRoute();
      const steps = route.steps;
      const rem = [];
      let accD = 0;
      for (let i = 0; i < route.pts.length - 1; i++) {
        const seg = Math.hypot(route.pts[i + 1].x - route.pts[i].x, route.pts[i + 1].y - route.pts[i].y);
        accD += seg;
        rem.push(accD);
      }
      let nextIdx = -1, nextD = Infinity;
      for (let i = 0; i < steps.length; i++) {
        // find route point closest to step distance
        let k = 0, run = 0;
        while (k < rem.length && rem[k] < steps[i].at) k++;
        if (k > nr.i) {
          nextD = rem[k] - (rem[nr.i] || 0);
          nextIdx = i;
          break;
        }
      }
      if (nextIdx >= 0) {
        const txt = "بعد " + Math.max(10, Math.round(nextD / 10) * 10) + " متر " + stepText(steps[nextIdx]);
        showGuide("<b>" + txt + "</b><small>الباقي " + fmtDist(rem[rem.length - 1] - (rem[nr.i] || 0)) + " · " + fmtTime((rem[rem.length - 1] - (rem[nr.i] || 0)) / edgeSpeed(mode, 2)) + "</small>");
        if (nextD < 45 && spokenStep !== nextIdx) {
          spokenStep = nextIdx;
          speak(txt);
        }
      } else {
        const left = rem[rem.length - 1] - (rem[nr.i] || 0);
        showGuide("<b>كمّلي لحد الوجهة</b><small>الباقي " + fmtDist(left) + " · " + fmtTime(left / edgeSpeed(mode, 2)) + "</small>");
      }
    }
  }

  function loop(now) {
    if (closed) return;
    const dt = Math.min(0.05, (now - t0) / 1000 || 0.016);
    t0 = now;
    try {
      update(dt);
      draw();
    } catch (e) {
      try {
        console.warn("map", e && e.message);
      } catch (_) {}
    }
    raf = requestAnimationFrame(loop);
  }

  /* ---------- interaction ---------- */
  let drag = null;
  function evPoint(ev) {
    const r = cv.getBoundingClientRect();
    const cx = ev.clientX - r.left, cy = ev.clientY - r.top;
    return { x: cam.x + (cx - W / 2) / scale, y: cam.y - (cy - H / 2) / scale, cx, cy };
  }
  cv.addEventListener("pointerdown", (ev) => {
    try { cv.setPointerCapture && cv.setPointerCapture(ev.pointerId); } catch (_) {}
    const p = evPoint(ev);
    drag = { x0: p.cx, y0: p.cy, moved: false, camx: cam.x, camy: cam.y, p };
  });
  cv.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const r = cv.getBoundingClientRect();
    const cx = ev.clientX - r.left, cy = ev.clientY - r.top;
    if (Math.hypot(cx - drag.x0, cy - drag.y0) > 9) {
      drag.moved = true;
      follow = false;
      cam.x = drag.camx - (cx - drag.x0) / scale;
      cam.y = drag.camy + (cy - drag.y0) / scale;
    }
  });
  cv.addEventListener("pointerup", (ev) => {
    if (!drag) return;
    const moved = drag.moved;
    const p = drag.p;
    drag = null;
    if (moved) return;
    if (pickMode === "start") {
      start = { x: p.x, y: p.y, label: "نقطة اخترتيها" };
      player.x = start.x;
      player.y = start.y;
      cam.x = start.x;
      cam.y = start.y;
      pickMode = null;
      updateLabels();
      recompute();
      showHint("اتحددت البداية");
      return;
    }
    if (pickMode === "dest") {
      dest = { x: p.x, y: p.y, label: "نقطة على الخريطة" };
      pickMode = null;
      updateLabels();
      recompute();
      showHint("اتحددت الوجهة");
      return;
    }
    setWalkTarget(p.x, p.y, true);
  });

  let pinch = null;
  cv.addEventListener(
    "touchstart",
    (ev) => {
      if (ev.touches.length === 2) {
        const [a, b] = ev.touches;
        pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), s: scale };
      }
    },
    { passive: true }
  );
  cv.addEventListener(
    "touchmove",
    (ev) => {
      if (ev.touches.length === 2 && pinch) {
        const [a, b] = ev.touches;
        const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        scale = Math.max(0.55, Math.min(6, pinch.s * (d / pinch.d)));
      }
    },
    { passive: true }
  );
  cv.addEventListener("touchend", () => (pinch = null), { passive: true });

  root.querySelector("[data-grm-close]").onclick = () => close();
  muteBtn.onclick = () => setMute(!muted);
  root.querySelector("[data-grm-zin]").onclick = () => (scale = Math.min(6, scale * 1.35));
  root.querySelector("[data-grm-zout]").onclick = () => (scale = Math.max(0.55, scale / 1.35));
  root.querySelector("[data-grm-start]").onclick = () => {
    pickMode = "start";
    showHint("دوسي على الخريطة تحدد البداية", 3400);
  };
  root.querySelector("[data-grm-dest]").onclick = () => openSheet();
  root.querySelector("[data-grm-sheetclose]").onclick = () => sheet.classList.remove("on");
  goBtn.onclick = () => (follow ? stopFollow() : startFollow());
  root.querySelectorAll("[data-grm-mode]").forEach((b) => {
    b.onclick = () => {
      mode = b.dataset.grmMode;
      root.querySelectorAll("[data-grm-mode]").forEach((x) => x.classList.toggle("on", x.dataset.grmMode === mode));
      route = routes[mode] || null;
      spokenStep = -1;
      renderEta();
      if (route) {
        speak("بال" + (mode === "walk" ? "مشي" : mode === "bike" ? "عجلة" : mode === "moto" ? "موتوسيكل" : "عربية") + " " + fmtDist(route.dist) + "، " + fmtTime(route.secs));
        if (follow) startFollow();
      } else if (start && dest) showHint("مفيش مسار بالـ" + modeWord(mode) + " للوجهة دي");
    };
  });

  function openSheet() {
    sheetList.innerHTML = places
      .map((p) => {
        const d = Math.hypot(p.x - (start ? start.x : player.x), p.y - (start ? start.y : player.y));
        return (
          '<button class="gr-map-item" data-grm-place="' + p.id + '"><i style="background:' + (p.accent || "#ffd166") + '"></i>' +
          "<span>" + p.name + "<small>" + (p.tag || "") + "</small></span><b>" + fmtDist(d) + "</b></button>"
        );
      })
      .join("") +
      '<div style="font-size:10px;color:#7d8fae;line-height:1.7;padding:6px 2px">الأماكن اللي جوه اللعبة بس (من غير عنوان حقيقي) مش موجودة هنا. تقدري تحددي أي نقطة على الخريطة كوجهة.</div>';
    sheet.classList.add("on");
    sheetList.querySelectorAll("[data-grm-place]").forEach((el) => {
      el.onclick = () => {
        const p = places.find((q) => q.id === el.dataset.grmPlace);
        if (!p) return;
        dest = { x: p.x, y: p.y, label: p.name };
        sheet.classList.remove("on");
        updateLabels();
        recompute();
      };
    });
  }

  /* ---------- open / close ---------- */
  function open() {
    resize();
    if (!D) {
      loadScriptData(new URL("./new-damietta.json?v=2", document.baseURI).href)
        .then((d) => {
          D = d;
          S = prepare(d);
          places.forEach((p) => {
            const l = toLocal(p.lat, p.lng);
            p.x = l.x;
            p.y = l.y;
          });
          // default start: central New Damietta crossroads
          const c = toLocal(31.4402, 31.6762);
          player.x = c.x;
          player.y = c.y;
          start = { x: c.x, y: c.y, label: "المنطقة المركزية" };
          cam.x = c.x;
          cam.y = c.y;
          updateLabels();
          renderEta();
          loadEl.style.display = "none";
          showHint("دوسي على الخريطة تمشي، أو اختاري الوجهة", 4200);
          t0 = performance.now();
          raf = requestAnimationFrame(loop);
        })
        .catch((e) => {
          loadEl.textContent = "الخريطة مش راضية تحمّل. جرّبي تفتحيها تاني.";
          console.warn(e);
        });
    } else {
      t0 = performance.now();
      raf = requestAnimationFrame(loop);
    }
    root.style.display = "flex";
    pickVoice();
  }
  function close() {
    closed = true;
    cancelAnimationFrame(raf);
    try {
      window.speechSynthesis.cancel();
    } catch (e) {}
    root.parentNode && root.parentNode.removeChild(root);
    onClose();
  }
  window.addEventListener("resize", () => {
    if (!closed) resize();
  });

  try {
    window.__grmDbg = function () {
      const vb = viewBounds();
      const inView = S ? S.streets.filter((s) => s.maxx >= vb.x0 && s.minx <= vb.x1 && s.maxy >= vb.y0 && s.miny <= vb.y1) : [];
      return {
        scale: scale,
        streets: S ? S.streets.length : 0,
        named: S ? S.streets.filter((s) => s.name).length : 0,
        inView: inView.length,
        namedInView: inView.filter((s) => s.name).length,
        namedKinds: inView.filter((s) => s.name).map((s) => s.kind).slice(0, 20),
        cam: { x: Math.round(cam.x), y: Math.round(cam.y) },
      };
    };
  } catch (e) {}

  return { open, close, isOpen: () => !closed };
}

window.__GRPARTS.realmap={default:createRealMap};
})();}catch(e){console.error("realmap",e)}
