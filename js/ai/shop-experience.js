/* Gridora — Visual Interactive Dining Floor (#2).
   Draws a cozy, theme-matched illustrated interior directly onto the shop canvas
   ONLY inside actual restaurants & cafés (lacazza, babalhara, amfahm, ova):
     · Cashier counter station (POS terminal + receipt roll -> opens menu)
     · Chef / barista pass station (themed equipment + animated steam + mini chef)
     · 4 illustrated dining tables with chairs, runners, table lamps & potted plants
     · Real animated waiter who walks along the carpet aisle to the table you click,
       carrying a tray & menu, with a clean speech bubble right above the waiter.
   Non-food shops (AI Vision, Arcade, Studio, Gym, Books, etc.) are untouched.
   Toggleable inside the "حسابي" modal (enabled by default). */
(function (root) {
  "use strict";

  var KEY = "gridora-shop-exp-v1";
  var FOOD_SHOPS = { lacazza: 1, babalhara: 1, amfahm: 1, ova: 1 };

  var THEMES = {
    lacazza: {
      name: "cafe",
      rug: "#4a2e22",
      rugTrim: "#d69e5c",
      tableTop: "#5c3b28",
      tableRim: "#3a2216",
      runner: "#e8d5b7",
      chair: "#3f271b",
      cushion: "#c88d55",
      lampGlow: "rgba(255,208,132,0.28)",
      lampCore: "#ffe4a8",
      plantPot: "#9e5e3f",
      chefApron: "#6b4226",
      accent: "#d69e5c",
      floorTint: "rgba(255,190,115,0.03)",
    },
    babalhara: {
      name: "grill",
      rug: "#5b1e1e",
      rugTrim: "#d4a259",
      tableTop: "#5a3222",
      tableRim: "#361b12",
      runner: "#c9964a",
      chair: "#3d2118",
      cushion: "#8f2c2c",
      lampGlow: "rgba(255,165,92,0.28)",
      lampCore: "#ffd49a",
      plantPot: "#854a34",
      chefApron: "#7a2323",
      accent: "#d97a4a",
      floorTint: "rgba(255,145,80,0.03)",
    },
    amfahm: {
      name: "burger",
      rug: "#2b2024",
      rugTrim: "#e06d38",
      tableTop: "#422f2a",
      tableRim: "#221817",
      runner: "#b83b2a",
      chair: "#2a2324",
      cushion: "#a83328",
      lampGlow: "rgba(255,150,70,0.28)",
      lampCore: "#ffd199",
      plantPot: "#474a54",
      chefApron: "#22242c",
      accent: "#e87842",
      floorTint: "rgba(255,120,60,0.03)",
    },
    ova: {
      name: "dessert",
      rug: "#47293c",
      rugTrim: "#f0a6c2",
      tableTop: "#efe4e8",
      tableRim: "#b596a3",
      runner: "#e89aba",
      chair: "#5e3c4f",
      cushion: "#f0a8c4",
      lampGlow: "rgba(255,190,220,0.28)",
      lampCore: "#ffe6f0",
      plantPot: "#c49ca9",
      chefApron: "#c46c92",
      accent: "#f09ebd",
      floorTint: "rgba(255,175,210,0.03)",
    },
  };

  function isEnabled() {
    try {
      var v = root.localStorage.getItem(KEY);
      return v === null ? true : v === "1";
    } catch (e) {
      return true;
    }
  }

  function setEnabled(on) {
    try {
      root.localStorage.setItem(KEY, on ? "1" : "0");
    } catch (e) {}
    updateToggleUI();
  }

  function isFoodShop(shop) {
    return !!(shop && shop.id && FOOD_SHOPS[shop.id]);
  }

  var state = {
    shopId: null,
    spot: null,        // null | "cashier" | "chef" | "table-1".."table-4"
    hover: null,       // same ids or "bubble-menu"
    seatedTable: null, // 1..4
    waiter: {
      x: 0.5, y: 0.5,  // normalized canvas coords updated every draw
      startX: 0.5, startY: 0.5,
      targetTable: null,
      progress: 1,
      walking: false,
      arrivedAt: 0,
      bubbleDismissed: false,
    },
    chefState: "ready", // "ready" | "cooking" | "done"
    chefUntil: 0,
    lastT: 0,
    hits: [],
    layout: null,
  };

  function resetForShop(id) {
    state.shopId = id;
    state.spot = null;
    state.hover = null;
    state.seatedTable = null;
    state.waiter.targetTable = null;
    state.waiter.walking = false;
    state.waiter.progress = 1;
    state.waiter.arrivedAt = 0;
    state.waiter.bubbleDismissed = false;
    state.chefState = "ready";
    state.chefUntil = 0;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawPlant(ctx, x, y, s, potColor, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // ground shadow
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath(); ctx.ellipse(0, 12, 16, 6, 0, 0, Math.PI * 2); ctx.fill();
    // leaves (gentle sway)
    var sway = Math.sin(t * 1.4 + x * 0.02) * 1.8;
    var leaves = [
      [-14 + sway, -24, -0.6, "#2c6b4d"],
      [14 + sway, -22, 0.6, "#2d7352"],
      [-8 + sway, -34, -0.25, "#3a8762"],
      [9 + sway, -32, 0.28, "#357e5b"],
      [sway * 0.6, -40, 0, "#469c72"],
    ];
    for (var i = 0; i < leaves.length; i++) {
      var lf = leaves[i];
      ctx.save();
      ctx.translate(lf[0] * 0.4, -10);
      ctx.rotate(lf[2]);
      ctx.fillStyle = lf[3];
      ctx.beginPath();
      ctx.ellipse(0, -14, 7.5, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(180,245,205,0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, -26); ctx.stroke();
      ctx.restore();
    }
    // ceramic pot
    ctx.fillStyle = potColor;
    ctx.beginPath();
    ctx.moveTo(-11, -10); ctx.lineTo(11, -10);
    ctx.lineTo(8, 12); ctx.lineTo(-8, 12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    roundRect(ctx, -12, -13, 24, 5, 2.5); ctx.fill();
    ctx.restore();
  }

  function drawChair(ctx, x, y, s, side, th, occupied, isPlayer) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // chair shadow
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.beginPath(); ctx.ellipse(0, 12, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
    // backrest
    var bx = side < 0 ? -13 : 5;
    ctx.fillStyle = th.chair;
    roundRect(ctx, bx, -18, 8, 22, 3); ctx.fill();
    // legs
    ctx.fillStyle = "#181312";
    ctx.fillRect(-9, 3, 3, 9);
    ctx.fillRect(6, 3, 3, 9);
    // seat cushion
    ctx.fillStyle = th.cushion;
    roundRect(ctx, -10, -2, 20, 8, 3.5); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(-8, -1, 16, 2);

    // seated player avatar!
    if (occupied && isPlayer) {
      var male = root.GRIDORA_PROFILE ? root.GRIDORA_PROFILE.isMale() : false;
      ctx.save();
      ctx.translate(0, -10);
      // shoulders / torso
      ctx.fillStyle = male ? "#2c7ea1" : "#c05d8e";
      roundRect(ctx, -8, -8, 16, 15, 5); ctx.fill();
      // head
      ctx.fillStyle = "#f0c79e";
      ctx.beginPath(); ctx.arc(0, -16, 8, 0, Math.PI * 2); ctx.fill();
      // hair
      ctx.fillStyle = male ? "#1c1816" : "#2f5f9e";
      ctx.beginPath(); ctx.arc(0, -19, 8.2, Math.PI, 0); ctx.fill();
      if (!male) {
        ctx.fillRect(-8.2, -19, 3.4, 9);
        ctx.fillRect(4.8, -19, 3.4, 9);
      }
      // tiny "أنت" tag
      ctx.fillStyle = "rgba(9,24,22,0.9)";
      roundRect(ctx, -15, -39, 30, 13, 6.5); ctx.fill();
      ctx.strokeStyle = "#7fd6c4";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#bff6ea";
      ctx.font = "800 8.5px Cairo, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("أنت", 0, -32.3);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawTable(ctx, tbl, th, t, isHover, isSeated, interactive) {
    var x = tbl.x, y = tbl.y, s = tbl.s;
    var num = tbl.num;

    ctx.save();
    // warm overhead light pool on floor
    var flicker = 0.94 + Math.sin(t * 3.1 + num * 1.7) * 0.06;
    var glow = ctx.createRadialGradient(x, y + 4 * s, 4, x, y + 4 * s, 68 * s);
    glow.addColorStop(0, isSeated ? "rgba(127,214,196,0.34)" : isHover ? "rgba(255,220,145,0.36)" : th.lampGlow);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = flicker;
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.ellipse(x, y + 6 * s, 68 * s, 32 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;

    // selection / hover floor ring
    if (interactive && (isHover || isSeated)) {
      var pulse = 1 + Math.sin(t * 4) * 0.04;
      ctx.strokeStyle = isSeated ? "#7fd6c4" : th.accent;
      ctx.lineWidth = isSeated ? 2.4 : 1.8;
      ctx.globalAlpha = isSeated ? 0.9 : 0.7;
      ctx.beginPath(); ctx.ellipse(x, y + 10 * s, 48 * s * pulse, 20 * s * pulse, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // chairs (left occupied when seated!)
    drawChair(ctx, x - 34 * s, y + 2 * s, s * 0.92, -1, th, isSeated, isSeated);
    drawChair(ctx, x + 34 * s, y + 2 * s, s * 0.92, 1, th, false, false);

    // table shadow
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.beginPath(); ctx.ellipse(x, y + 15 * s, 30 * s, 10 * s, 0, 0, Math.PI * 2); ctx.fill();

    // pedestal leg & base
    ctx.fillStyle = th.tableRim;
    ctx.fillRect(x - 3.5 * s, y - 4 * s, 7 * s, 18 * s);
    ctx.beginPath(); ctx.ellipse(x, y + 13 * s, 14 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill();

    // tabletop (round bistro for ova, cozy rounded wood for others)
    ctx.save();
    ctx.translate(x, y - 8 * s);
    ctx.scale(s, s);
    if (th.name === "dessert") {
      ctx.fillStyle = th.tableRim;
      ctx.beginPath(); ctx.ellipse(0, 4, 30, 14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = th.tableTop;
      ctx.beginPath(); ctx.ellipse(0, 0, 30, 14, 0, 0, Math.PI * 2); ctx.fill();
      // runner stripe
      ctx.fillStyle = th.runner;
      ctx.globalAlpha = 0.72;
      ctx.beginPath(); ctx.ellipse(0, 0, 10, 13.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = th.tableRim;
      roundRect(ctx, -31, -8, 62, 23, 8); ctx.fill();
      ctx.fillStyle = th.tableTop;
      roundRect(ctx, -31, -12, 62, 21, 8); ctx.fill();
      // table runner
      ctx.fillStyle = th.runner;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(-10, -12, 20, 21);
      ctx.globalAlpha = 1;
    }

    // menu tent card
    ctx.fillStyle = "#181d26";
    ctx.fillRect(11, -11, 8, 10);
    ctx.fillStyle = th.accent;
    ctx.fillRect(12.5, -9, 5, 1.5);
    ctx.fillRect(12.5, -6, 5, 1.5);

    // warm mini table lamp / candle
    ctx.fillStyle = "#2b2520";
    ctx.fillRect(-3, -10, 6, 4);
    ctx.fillStyle = th.lampCore;
    ctx.shadowColor = th.lampCore;
    ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(0, -12, 4, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;

    // tiny subtle seat number badge
    if (interactive) {
      ctx.fillStyle = isSeated ? "#7fd6c4" : "rgba(10,16,24,0.88)";
      ctx.strokeStyle = isSeated ? "#7fd6c4" : (isHover ? th.accent : "rgba(255,255,255,0.28)");
      ctx.lineWidth = 1.2;
      roundRect(ctx, -18, 15, 36, 14, 7);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = isSeated ? "#081613" : "#edf9f6";
      ctx.font = "800 8.5px Cairo, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isSeated ? "جالس هنا" : "ترابيزة " + num, 0, 22.3);
    }
    ctx.restore();
    ctx.restore();
  }

  function drawSteam(ctx, x, y, t, count, speed, spread, color) {
    ctx.save();
    for (var i = 0; i < count; i++) {
      var p = ((t * speed + i / count) % 1);
      var ox = Math.sin(p * Math.PI * 2 + i * 1.9) * spread;
      var py = y - p * 34;
      ctx.globalAlpha = (1 - p) * 0.42;
      ctx.fillStyle = color || "rgba(255,255,255,0.75)";
      ctx.beginPath();
      ctx.arc(x + ox, py, 3 + p * 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCashierStation(ctx, x, y, s, th, t, isHover, isActive, interactive) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // subtle glow when hovered/active
    if (interactive && (isHover || isActive)) {
      ctx.save();
      ctx.fillStyle = isActive ? "rgba(127,214,196,0.26)" : "rgba(255,215,130,0.22)";
      ctx.beginPath(); ctx.ellipse(0, -10, 44, 24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // POS stand base
    ctx.fillStyle = "#181d25";
    roundRect(ctx, -20, -4, 40, 10, 3); ctx.fill();
    ctx.fillRect(-5, -16, 10, 14);
    // tilted touchscreen monitor
    ctx.fillStyle = "#12161e";
    roundRect(ctx, -20, -34, 40, 22, 4); ctx.fill();
    ctx.strokeStyle = isHover || isActive ? "#7fd6c4" : "rgba(127,214,196,0.45)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = "#153d39";
    roundRect(ctx, -16, -30, 32, 14, 2); ctx.fill();
    ctx.fillStyle = "#7fd6c4";
    ctx.fillRect(-13, -27, 14, 3);
    ctx.fillRect(-13, -22, 22, 2);
    // receipt printer + card reader
    ctx.fillStyle = "#2b303a";
    roundRect(ctx, 22, -12, 16, 14, 3); ctx.fill();
    ctx.fillStyle = "#f4f4f0";
    ctx.fillRect(25, -20, 10, 9);
    // label pill
    if (interactive) {
      ctx.fillStyle = isActive ? "#7fd6c4" : "rgba(9,16,24,0.9)";
      ctx.strokeStyle = isActive ? "#7fd6c4" : (isHover ? "#ffd166" : "rgba(127,214,196,0.5)");
      ctx.lineWidth = 1.2;
      roundRect(ctx, -28, 10, 56, 17, 8.5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = isActive ? "#081613" : "#e8fff9";
      ctx.font = "800 9.5px Cairo, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🧾 الكاشير", 0, 18.8);
    }
    ctx.restore();
  }

  function drawChefStation(ctx, x, y, s, th, t, isHover, isActive, interactive) {
    var cooking = state.chefState === "cooking";
    var done = state.chefState === "done";
    var bob = Math.sin(t * (cooking ? 9 : 2.6)) * (cooking ? 2.6 : 1.0);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    if (interactive && (isHover || isActive || cooking)) {
      ctx.fillStyle = cooking ? "rgba(255,145,60,0.3)" : done ? "rgba(127,214,196,0.28)" : "rgba(255,215,130,0.2)";
      ctx.beginPath(); ctx.ellipse(0, -16, 46, 26, 0, 0, Math.PI * 2); ctx.fill();
    }

    // cute mini chef behind the pass
    ctx.save();
    ctx.translate(-8, -28 + bob);
    // shoulders / apron
    ctx.fillStyle = "#f4f4f2";
    roundRect(ctx, -10, -2, 20, 20, 6); ctx.fill();
    ctx.fillStyle = th.chefApron;
    ctx.fillRect(-7, 4, 14, 14);
    // head
    ctx.fillStyle = "#f0c79e";
    ctx.beginPath(); ctx.arc(0, -11, 8.5, 0, Math.PI * 2); ctx.fill();
    // eyes
    ctx.fillStyle = "#1a1816";
    ctx.beginPath(); ctx.arc(-3, -11, 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3, -11, 1.2, 0, Math.PI * 2); ctx.fill();
    // chef toque hat
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, -8, -24, 16, 8, 2); ctx.fill();
    ctx.beginPath();
    ctx.arc(-5, -25, 5.5, 0, Math.PI * 2);
    ctx.arc(0, -27, 6.2, 0, Math.PI * 2);
    ctx.arc(5, -25, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // themed kitchen equipment on the counter pass
    ctx.fillStyle = "#262830";
    roundRect(ctx, 8, -22, 28, 24, 4); ctx.fill();
    if (th.name === "grill" || th.name === "burger") {
      // glowing charcoal grill / griddle
      ctx.fillStyle = cooking ? "#ff6b2b" : "#8f3218";
      ctx.fillRect(11, -14, 22, 8);
      ctx.strokeStyle = "#d9d3cb";
      ctx.lineWidth = 1.4;
      for (var k = 0; k < 3; k++) {
        ctx.beginPath(); ctx.moveTo(11, -12 + k * 3); ctx.lineTo(33, -12 + k * 3); ctx.stroke();
      }
      drawSteam(ctx, 22, -18, t, cooking ? 5 : 3, cooking ? 1.1 : 0.45, 7, cooking ? "rgba(255,215,155,0.8)" : "rgba(255,255,255,0.55)");
    } else if (th.name === "cafe") {
      // brass espresso machine
      ctx.fillStyle = th.accent;
      roundRect(ctx, 11, -19, 22, 16, 3); ctx.fill();
      ctx.fillStyle = "#ece7de";
      ctx.fillRect(17, -6, 6, 5);
      drawSteam(ctx, 20, -20, t, cooking ? 5 : 3, cooking ? 0.95 : 0.4, 5, "rgba(255,245,230,0.65)");
    } else {
      // golden waffle iron
      ctx.fillStyle = "#d9a24c";
      roundRect(ctx, 11, -15, 22, 12, 3); ctx.fill();
      ctx.fillStyle = "#6e3e24";
      ctx.fillRect(14, -12, 16, 6);
      drawSteam(ctx, 22, -18, t, cooking ? 5 : 3, cooking ? 1.0 : 0.4, 6, "rgba(255,225,240,0.65)");
    }

    // label pill
    if (interactive) {
      var lbl = cooking ? "🔥 بيحضّر طلبك" : done ? "✅ طلبك جاهز!" : "👨‍🍳 الشيف";
      var pw = cooking || done ? 78 : 56;
      ctx.fillStyle = cooking ? "#4d230d" : done ? "#123833" : isActive ? "#7fd6c4" : "rgba(9,16,24,0.9)";
      ctx.strokeStyle = cooking ? "#ff9852" : done ? "#7fd6c4" : isHover ? "#ffd166" : "rgba(255,210,130,0.5)";
      ctx.lineWidth = 1.2;
      roundRect(ctx, -pw / 2, 10, pw, 17, 8.5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = isActive && !cooking && !done ? "#081613" : "#fff7ea";
      ctx.font = "800 9.5px Cairo, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl, 0, 18.8);
    }
    ctx.restore();
  }

  function drawWaiter(ctx, x, y, s, th, t, walking, facingRight) {
    var step = walking ? Math.sin(t * 14) : 0;
    var bob = walking ? Math.abs(Math.sin(t * 14)) * 3.5 : Math.sin(t * 2.5) * 1;
    var dir = facingRight ? 1 : -1;

    ctx.save();
    ctx.translate(x, y - bob);
    ctx.scale(s, s);
    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath(); ctx.ellipse(0, 14 + bob, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
    // legs
    ctx.strokeStyle = "#181d26";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-4, 2); ctx.lineTo(-4 + step * 5, 13); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, 2); ctx.lineTo(4 - step * 5, 13); ctx.stroke();
    // crisp white shirt + dark apron
    ctx.fillStyle = "#f2f5f8";
    roundRect(ctx, -8.5, -15, 17, 18, 5); ctx.fill();
    ctx.fillStyle = th.chefApron;
    ctx.fillRect(-7, -4, 14, 12);
    // bowtie
    ctx.fillStyle = th.accent;
    ctx.fillRect(-3.5, -13.5, 7, 2.5);
    // head
    ctx.fillStyle = "#f0c79e";
    ctx.beginPath(); ctx.arc(0, -23, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#221a16";
    ctx.beginPath(); ctx.arc(0, -25.5, 7.6, Math.PI, 0); ctx.fill();
    // arm holding silver tray + menu card!
    var tx = dir * 13, ty = -10;
    ctx.strokeStyle = "#f2f5f8";
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(dir * 6, -9); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.fillStyle = "#cfd8e3";
    roundRect(ctx, tx - 9, ty - 2, 18, 3, 1.5); ctx.fill();
    ctx.fillStyle = th.accent;
    ctx.fillRect(tx - 5, ty - 11, 10, 9);
    ctx.restore();
  }

  function drawSpeechBubble(ctx, W, H, wx, wy, th, text, btnLabel, hitId, interactive) {
    ctx.save();
    ctx.font = "700 11.5px Cairo, system-ui, sans-serif";
    var tw = Math.min(220, Math.max(138, ctx.measureText(text).width + 24));
    var bh = btnLabel ? 56 : 32;
    var bx = Math.max(10, Math.min(W - tw - 10, wx - tw / 2));
    var minY = W >= 640 ? 204 : 54;
    var by = Math.max(minY, wy - bh - 46);

    // drop shadow + sleek dark bubble
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 16;
    ctx.fillStyle = "rgba(10,16,24,0.95)";
    roundRect(ctx, bx, by, tw, bh, 12);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = th.accent;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // tail pointer
    var px = Math.max(bx + 14, Math.min(bx + tw - 14, wx));
    ctx.fillStyle = "rgba(10,16,24,0.95)";
    ctx.beginPath();
    ctx.moveTo(px - 6, by + bh);
    ctx.lineTo(px + 6, by + bh);
    ctx.lineTo(px, by + bh + 8);
    ctx.closePath();
    ctx.fill();

    // text
    ctx.fillStyle = "#f2fffc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, bx + tw / 2, by + 16, tw - 16);

    if (btnLabel && interactive) {
      var bw = 96, bxh = bx + tw / 2 - bw / 2, byh = by + 29;
      var hvr = state.hover === hitId;
      ctx.fillStyle = hvr ? "#93ebd8" : "#7fd6c4";
      roundRect(ctx, bxh, byh, bw, 21, 10.5);
      ctx.fill();
      ctx.fillStyle = "#081613";
      ctx.font = "900 10.5px Cairo, system-ui, sans-serif";
      ctx.fillText(btnLabel, bxh + bw / 2, byh + 11);
      state.hits.push({ id: hitId, x: bxh - 4, y: byh - 4, w: bw + 8, h: 29 });
    }
    ctx.restore();
  }

  function computeLayout(W, H, f, y, g) {
    var cx = W / 2;
    var floorTop = f + y;
    var floorBot = H - 34; // gt() passes D.py + 34, so H - 34 is the exact top of the dialogue box
    var floorH = Math.max(120, floorBot - floorTop);
    var isMob = W < 640;
    var s = isMob ? Math.max(0.74, Math.min(0.92, W / 420)) : Math.max(0.84, Math.min(1.06, W / 1180));

    var cashier = {
      id: "cashier",
      x: isMob ? cx - 64 : cx - g / 2 + 188,
      y: f + 2,
      s: isMob ? 0.72 : 0.94,
    };
    var chef = {
      id: "chef",
      x: isMob ? Math.min(W - 62, cx + g / 2 - 46) : cx + g / 2 - 82,
      y: f + 2,
      s: isMob ? 0.76 : 0.96,
    };

    var tables;
    if (isMob) {
      var yBack = floorTop + Math.min(92, floorH * 0.28);
      var yFront = floorTop + Math.min(208, floorH * 0.64);
      tables = [
        { id: "table-1", num: 1, x: W * 0.27, y: yBack, s: s * 0.88 },
        { id: "table-2", num: 2, x: W * 0.73, y: yBack, s: s * 0.88 },
        { id: "table-3", num: 3, x: W * 0.27, y: yFront, s: s * 0.98 },
        { id: "table-4", num: 4, x: W * 0.73, y: yFront, s: s * 0.98 },
      ];
    } else {
      // Wide spacious arc across the open desktop floor — zero table-on-table occlusion!
      var outerX = Math.max(155, Math.min(220, W * 0.155));
      var innerX = Math.max(210, Math.min(265, W * 0.205));
      var yOuter = floorTop + Math.min(14, floorH * 0.08);
      var yInner = floorBot - Math.max(58, Math.min(68, floorH * 0.4));
      tables = [
        { id: "table-1", num: 1, x: outerX, y: yOuter, s: s * 0.92 },
        { id: "table-2", num: 2, x: W - outerX, y: yOuter, s: s * 0.92 },
        { id: "table-3", num: 3, x: cx - innerX, y: yInner, s: s * 1.02 },
        { id: "table-4", num: 4, x: cx + innerX, y: yInner, s: s * 1.02 },
      ];
    }

    return {
      cx: cx, floorTop: floorTop, floorBot: floorBot, floorH: floorH, isMob: isMob, s: s,
      cashier: cashier, chef: chef, tables: tables,
      waiterHome: { x: cx, y: floorTop + Math.min(48, floorH * 0.34) },
    };
  }

  function drawShopFloor(ctx, W, H, shop, t, f, y, g) {
    if (!isEnabled() || !isFoodShop(shop)) {
      state.hits = [];
      state.layout = null;
      return;
    }
    if (state.shopId !== shop.id) resetForShop(shop.id);

    var th = THEMES[shop.id];
    var mode = document.body.dataset.grMode || "";
    var interactive = mode === "interior";
    var nowT = typeof t === "number" ? t : performance.now() / 1000;
    var dt = state.lastT ? Math.min(0.08, Math.max(0, nowT - state.lastT)) : 0.016;
    state.lastT = nowT;

    if (state.chefState === "cooking" && Date.now() > state.chefUntil) {
      state.chefState = "done";
      state.chefUntil = Date.now() + 4500;
    } else if (state.chefState === "done" && Date.now() > state.chefUntil) {
      state.chefState = "ready";
    }

    var L = computeLayout(W, H, f, y, g);
    state.layout = L;
    state.hits = [];

    // 1. subtle warm ambient tint over the dining floor
    ctx.save();
    var fg = ctx.createLinearGradient(0, L.floorTop, 0, H);
    fg.addColorStop(0, th.floorTint);
    fg.addColorStop(1, "rgba(0,0,0,0.18)");
    ctx.fillStyle = fg;
    ctx.fillRect(0, L.floorTop - 4, W, H - L.floorTop + 4);

    // 2. central perspective woven rug / aisle runner leading up to the counter
    var rugTopW = L.isMob ? 74 : 132;
    var rugBotW = L.isMob ? 128 : 240;
    var rugBotY = Math.max(L.floorTop + 60, L.floorBot - (L.isMob ? 18 : 10));
    ctx.fillStyle = th.rug;
    ctx.beginPath();
    ctx.moveTo(L.cx - rugTopW / 2, L.floorTop - 2);
    ctx.lineTo(L.cx + rugTopW / 2, L.floorTop - 2);
    ctx.lineTo(L.cx + rugBotW / 2, rugBotY);
    ctx.lineTo(L.cx - rugBotW / 2, rugBotY);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = th.rugTrim;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // subtle inner woven diamond accent
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = th.rugTrim;
    ctx.beginPath();
    var midY = (L.floorTop + rugBotY) / 2;
    ctx.moveTo(L.cx, midY - 18); ctx.lineTo(L.cx + 26, midY);
    ctx.lineTo(L.cx, midY + 18); ctx.lineTo(L.cx - 26, midY);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();

    // 3. corner potted plants (framing the dining hall)
    if (L.isMob) {
      drawPlant(ctx, 26, L.floorTop + 24, 0.72, th.plantPot, nowT);
      drawPlant(ctx, W - 26, L.floorTop + 24, 0.72, th.plantPot, nowT);
    } else {
      drawPlant(ctx, 88, L.floorBot - 22, 0.94, th.plantPot, nowT);
      drawPlant(ctx, W - 56, L.floorBot - 22, 0.94, th.plantPot, nowT);
    }

    // 4. Cashier & Chef stations right on the counter!
    drawCashierStation(ctx, L.cashier.x, L.cashier.y, L.cashier.s, th, nowT, state.hover === "cashier", state.spot === "cashier", interactive);
    drawChefStation(ctx, L.chef.x, L.chef.y, L.chef.s, th, nowT, state.hover === "chef", state.spot === "chef", interactive);

    if (interactive) {
      state.hits.push({ id: "cashier", x: L.cashier.x - 42 * L.cashier.s, y: L.cashier.y - 42 * L.cashier.s, w: 84 * L.cashier.s, h: 74 * L.cashier.s });
      state.hits.push({ id: "chef", x: L.chef.x - 46 * L.chef.s, y: L.chef.y - 58 * L.chef.s, w: 92 * L.chef.s, h: 90 * L.chef.s });
    }

    // 5. Back row tables -> Waiter (if walking behind front row) -> Front row tables
    for (var i = 0; i < L.tables.length; i++) {
      var tbl = L.tables[i];
      drawTable(ctx, tbl, th, nowT, state.hover === tbl.id, state.seatedTable === tbl.num, interactive);
      if (interactive) {
        state.hits.push({ id: tbl.id, x: tbl.x - 48 * tbl.s, y: tbl.y - 32 * tbl.s, w: 96 * tbl.s, h: 66 * tbl.s });
      }
    }

    // 6. Animate & draw the real Waiter sprite!
    if (interactive) {
      var wt = state.waiter;
      var home = L.waiterHome;
      var target = wt.targetTable ? L.tables[wt.targetTable - 1] : null;
      var destX = target ? (target.x < L.cx ? target.x + 56 * target.s : target.x - 56 * target.s) : home.x;
      var destY = target ? target.y + 4 * target.s : home.y;

      if (wt.walking) {
        wt.progress = Math.min(1, wt.progress + dt * 1.15);
        var e = 1 - Math.pow(1 - wt.progress, 2);
        wt.x = wt.startX + (destX - wt.startX) * e;
        wt.y = wt.startY + (destY - wt.startY) * e;
        if (wt.progress >= 1) {
          wt.walking = false;
          wt.arrivedAt = nowT;
        }
      } else {
        wt.x = destX;
        wt.y = destY;
      }

      var facingRight = target ? target.x > wt.x : true;
      drawWaiter(ctx, wt.x, wt.y, L.s * (L.isMob ? 0.88 : 0.96), th, nowT, wt.walking, facingRight);

      // 7. Speech bubble right above waiter / chef / cashier
      if (state.seatedTable && !wt.walking && !wt.bubbleDismissed) {
        drawSpeechBubble(
          ctx, W, H, wt.x, wt.y, th,
          "نوّرتنا على ترابيزة " + state.seatedTable + "! المنيو معاك",
          "افتح المنيو",
          "bubble-menu",
          true
        );
      } else if (state.spot === "chef" && !wt.bubbleDismissed) {
        var cMsg = state.chefState === "cooking"
          ? "الشيف بيحضّر طلبك دلوقتي 🔥"
          : state.chefState === "done"
            ? "طلبك جاهز بالهنا والشفا ✅"
            : "ركن الشيف جاهز! اطلب وهنحضّره فورًا";
        drawSpeechBubble(ctx, W, H, L.chef.x, L.chef.y - 26, th, cMsg, "افتح المنيو", "bubble-menu", true);
      } else if (!state.spot && !wt.bubbleDismissed) {
        // Subtle tiny invitation near the dining hall
        ctx.save();
        var iy = L.floorBot - (L.isMob ? 18 : 16);
        var tip = L.isMob ? "دوس على ترابيزة أو الكاشير أو الشيف" : "اختار ترابيزة يجيبلك الجارسون المنيو · أو دوس على الكاشير";
        ctx.font = "700 " + (L.isMob ? "10px" : "11px") + " Cairo, system-ui, sans-serif";
        var tw = ctx.measureText(tip).width + 20;
        ctx.fillStyle = "rgba(8,14,22,0.82)";
        ctx.strokeStyle = "rgba(127,214,196,0.34)";
        ctx.lineWidth = 1;
        roundRect(ctx, L.cx - tw / 2, iy - 11, tw, 22, 11);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#c9f7ec";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tip, L.cx, iy + 0.5);
        ctx.restore();
      }
    }
  }

  function openShopMenu() {
    var btn = document.querySelector("[data-menu]");
    var menu = document.querySelector(".sh-menu");
    if (menu && getComputedStyle(menu).display !== "none") return;
    if (btn) btn.click();
    else if (menu) menu.style.display = "block";
  }

  function backdropVisible() {
    var bs = document.querySelectorAll(".gr-backdrop");
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      if (!b.getClientRects().length) continue;
      var cs = getComputedStyle(b);
      if (cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0") return true;
    }
    return false;
  }

  function hitAt(x, y) {
    for (var i = state.hits.length - 1; i >= 0; i--) {
      var h = state.hits[i];
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    }
    return null;
  }

  function clickShopFloor(x, y, shop) {
    if (!isEnabled() || !isFoodShop(shop) || backdropVisible()) return false;
    var h = hitAt(x, y);
    if (!h) return false;

    if (h.id === "bubble-menu" || h.id === "cashier") {
      state.spot = "cashier";
      state.waiter.bubbleDismissed = true;
      openShopMenu();
      return true;
    }
    if (h.id === "chef") {
      state.spot = "chef";
      state.waiter.bubbleDismissed = false;
      return true;
    }
    if (h.id.indexOf("table-") === 0) {
      var num = Number(h.id.replace("table-", ""));
      state.spot = h.id;
      state.seatedTable = num;
      state.waiter.startX = state.waiter.x || (state.layout ? state.layout.waiterHome.x : x);
      state.waiter.startY = state.waiter.y || (state.layout ? state.layout.waiterHome.y : y);
      state.waiter.targetTable = num;
      state.waiter.progress = 0;
      state.waiter.walking = true;
      state.waiter.bubbleDismissed = false;
      return true;
    }
    return false;
  }

  function triggerOrderCooking() {
    state.chefState = "cooking";
    state.chefUntil = Date.now() + 3600;
  }

  /* ---------- Pointer hover cursor on the game canvas ---------- */
  function attachHover() {
    var cv = document.querySelector("#r canvas");
    if (!cv || cv.__grFloorHover) return;
    cv.__grFloorHover = true;
    cv.addEventListener("pointermove", function (ev) {
      if ((document.body.dataset.grMode || "") !== "interior" || !state.hits.length) {
        state.hover = null;
        return;
      }
      var r = cv.getBoundingClientRect();
      var sx = cv.clientWidth ? (r.width / (root.innerWidth || r.width)) : 1;
      void sx;
      var x = ev.clientX - r.left;
      var y = ev.clientY - r.top;
      var h = hitAt(x, y);
      state.hover = h ? h.id : null;
      cv.style.cursor = h ? "pointer" : "default";
    });
  }

  /* ---------- Settings toggle inside "حسابي" modal ---------- */

  function findAccountCard() {
    var cards = document.querySelectorAll(".gr-card");
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (!c.querySelector("[data-x]")) continue;
      var t = c.textContent || "";
      if (t.indexOf("حسابي") >= 0 && (t.indexOf("التحكم في المشي") >= 0 || t.indexOf("اسم حسابك") >= 0)) return c;
    }
    return null;
  }

  function updateToggleUI() {
    var btn = document.querySelector("[data-gr-sexp-tog]");
    if (!btn) return;
    var on = isEnabled();
    btn.textContent = on ? "مفعّلة" : "مقفولة (مباشر)";
    btn.style.background = on ? "#7fd6c4" : "#1c2734";
    btn.style.color = on ? "#081613" : "#dceef0";
    btn.style.borderColor = on ? "#7fd6c4" : "#3a4d60";
  }

  function injectToggle() {
    var card = findAccountCard();
    if (!card || card.querySelector("[data-gr-sexp-row]")) return;
    var row = document.createElement("div");
    row.setAttribute("data-gr-sexp-row", "1");
    row.dir = "rtl";
    row.style.cssText =
      "margin:10px 0;padding:10px;border-radius:12px;border:1px solid #2b3b4a;" +
      "background:rgba(20,28,38,.45);display:flex;align-items:center;justify-content:space-between;gap:10px";
    row.innerHTML =
      '<div style="min-width:0">' +
      '<div style="font-size:13px;font-weight:800;color:#eaf7f5">صالة المطاعم والكافيهات التفاعلية</div>' +
      '<div style="font-size:11px;opacity:.7;line-height:1.5">ترابيزات وجارسون وشيف وكاشير داخل المطاعم والكافيهات فقط</div>' +
      "</div>" +
      '<button type="button" data-gr-sexp-tog style="flex:0 0 auto;min-height:36px;padding:0 12px;border-radius:10px;' +
      'border:1px solid #3a4d60;font-family:inherit;font-size:12px;font-weight:900;cursor:pointer"></button>';
    row.querySelector("[data-gr-sexp-tog]").addEventListener("click", function (ev) {
      ev.stopPropagation();
      setEnabled(!isEnabled());
    });
    var gender = card.querySelector("[data-gr-gender]");
    if (gender && gender.parentNode && gender.nextSibling) {
      gender.parentNode.insertBefore(row, gender.nextSibling);
    } else {
      card.appendChild(row);
    }
    updateToggleUI();
  }

  function start() {
    injectToggle();
    attachHover();
    if (typeof MutationObserver !== "undefined" && document.body) {
      var queued = false;
      new MutationObserver(function () {
        if (queued) return;
        queued = true;
        var run = function () { queued = false; injectToggle(); attachHover(); };
        if (root.requestAnimationFrame) root.requestAnimationFrame(run);
        else root.setTimeout(run, 40);
      }).observe(document.body, { childList: true, subtree: true });
    }
    // Live chef cooking indicator when an item is added to cart
    document.addEventListener("click", function (ev) {
      var t = ev.target;
      if (t && t.closest && t.closest("[data-inc]")) triggerOrderCooking();
    });
  }

  root.__grDrawShopFloor = drawShopFloor;
  root.__grClickShopFloor = clickShopFloor;
  root.GRIDORA_SHOP_EXP = {
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    isFoodShop: isFoodShop,
    notifyOrder: triggerOrderCooking,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})(typeof window !== "undefined" ? window : this);
