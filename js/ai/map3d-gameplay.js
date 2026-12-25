/* Gridora AI: gameplay pass.
   Movement, wall sliding and driving feel, plus a visible car and bike.
   Everything here is additive: it wraps the page's player object from the
   outside and never edits the original game files. If anything throws, the
   page keeps its own behaviour. */
(function () {
  var G = { version: 1, ready: false, mode: "walk" };
  window.__GRIDORA_GAME__ = G;

  function api() { return window.__GRIDORA_3D__ || null; }

  /* ---- the page's own collision test, over the same building tiles ----
     Returns null when free, else the nearest point on the blocked polygon
     and how far away it is. Same geometry as the page's, so behaviour
     matches what the game already blocks. */
  function hit(city, x, z, r) {
    var tile = city.tiles.get(Math.floor(x / 150) + "," + Math.floor(z / 150));
    if (!tile) return null;
    var list = tile.b;
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (x < b.minx - r || x > b.maxx + r || z < b.minz - r || z > b.maxz + r) continue;
      var best = 1e9, bx = 0, bz = 0, inside = false;
      var poly = b.poly, n = b.n;
      for (var f = 0; f < n; f++) {
        var m = (f + 1) % n;
        var gx = poly[2 * f], gz = poly[2 * f + 1], px = poly[2 * m], pz = poly[2 * m + 1];
        if ((gz > z) !== (pz > z) && x < gx + (px - gx) * (z - gz) / (pz - gz)) inside = !inside;
        var vx = px - gx, vz = pz - gz;
        var len = vx * vx + vz * vz || 1e-6;
        var t = ((x - gx) * vx + (z - gz) * vz) / len;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        var qx = gx + vx * t, qz = gz + vz * t;
        var d = Math.hypot(x - qx, z - qz);
        if (d < best) { best = d; bx = qx; bz = qz; }
      }
      if (inside || best < r) return { nx: bx, nz: bz, d: best, inside: inside };
    }
    return null;
  }
  G.hit = hit;

  /* ---- movement ------------------------------------------------------
     One rule for both: never stop dead on a wall. Take the part of the
     step that runs along the wall, keep the rest of the momentum. */
  function slide(city, x, z, dx, dz, r, bounds) {
    var res = { x: x, z: z, blocked: false, nx: 0, nz: 0, want: 0, got: 0 };
    var dist = Math.hypot(dx, dz);
    res.want = dist;
    if (dist < 1e-6) return res;
    var steps = Math.max(1, Math.ceil(dist / 0.24));
    var sx = dx / steps, sz = dz / steps;
    for (var i = 0; i < steps; i++) {
      var nx = res.x + sx, nz = res.z + sz;
      if (nx < bounds.minx || nx > bounds.maxx || nz < bounds.minz || nz > bounds.maxz) { res.blocked = true; continue; }
      var h = hit(city, nx, nz, r);
      if (!h) { res.x = nx; res.z = nz; continue; }
      res.blocked = true;
      res.nx = h.nx; res.nz = h.nz;
      /* the wall normal points from the wall towards us */
      var ax = res.x - h.nx, az = res.z - h.nz;
      var al = Math.hypot(ax, az);
      if (al < 1e-4) { ax = -sx; az = -sz; al = Math.hypot(ax, az) || 1; }
      ax /= al; az /= al;
      res.ax = ax; res.az = az;
      var dot = sx * ax + sz * az;
      if (dot < 0) { sx -= ax * dot; sz -= az * dot; }
      /* a hair of separation so the next step starts free */
      var px = res.x + sx + ax * 0.015, pz = res.z + sz + az * 0.015;
      if (!hit(city, px, pz, r)) { res.x = px; res.z = pz; continue; }
      /* corner: nudge sideways along the wall and try again, so a door
         frame or a corner post does not grab him */
      var tanx = -az, tanz = ax, moved = false;
      for (var s = 1; s >= -1 && !moved; s -= 2) {
        for (var o = 0.04; o <= 0.22; o += 0.09) {
          var tx = res.x + sx + tanx * o * s, tz = res.z + sz + tanz * o * s;
          if (!hit(city, tx, tz, r)) { res.x = tx; res.z = tz; moved = true; break; }
        }
      }
      if (!moved) { sx = 0; sz = 0; }
    }
    res.got = Math.hypot(res.x - x, res.z - z);
    return res;
  }
  G.slide = slide;

  /* If he is already inside a wall (spawned there, or a corner closed on
     him), step him out instead of grinding to a halt against it. */
  function unstick(p, r) {
    var h = hit(p.city, p.pos.x, p.pos.z, r);
    if (!h) return false;
    var dx = p.pos.x - h.nx, dz = p.pos.z - h.nz, d = Math.hypot(dx, dz);
    if (h.inside || d < 1e-4) {
      /* inside: head for the nearest edge and a bit past it */
      var ax = h.nx - p.pos.x, az = h.nz - p.pos.z, al = Math.hypot(ax, az) || 1;
      p.pos.x = h.nx + (ax / al) * (r + 0.06);
      p.pos.z = h.nz + (az / al) * (r + 0.06);
      return true;
    }
    var push = (r - d) + 0.03;
    if (push > 0) {
      p.pos.x += (dx / d) * push;
      p.pos.z += (dz / d) * push;
      return true;
    }
    return false;
  }
  G.unstick = unstick;

  var WALK = { accel: 17, decel: 19 };
  var CAR = { max: 22, rev: 4.6, accel: 8.5, brake: 13, coast: 2.2, steer: 1.45, radius: 0.92, trail: 8.6, camH: 3.0, fov: 13 };
  /* Gridora AI: the bike pulls away from walking pace within a second */
  var BIKE = { max: 16.5, rev: 2.8, accel: 12.5, brake: 12, coast: 1.6, steer: 2.25, radius: 0.62, trail: 6.3, camH: 2.65, fov: 12 };

  /* any id that is not walking is a vehicle: the page names them "car" and "bike"
     today, and a new id must never fall back to walking speed. */
  function specFor(mode) {
    if (!mode || mode === "walk" || mode === "foot" || mode === "run") return null;
    if (mode === "car" || mode === "truck" || mode === "van") return CAR;
    return BIKE;
  }

  var baseFov = 0;

  function install(player) {
    var proto = Object.getPrototypeOf(player);
    if (!proto || proto.__gridoraGameplay) return false;
    proto.__gridoraGameplay = true;
    baseFov = player.cam && player.cam.fov ? player.cam.fov : 70;

    var origTeleport = proto.teleport;
    var origSetMode = proto.setMode;
    var lastJump = null;

    proto.teleport = function (x, z, yaw) {
      lastJump = { x: this.pos.x, z: this.pos.z, at: performance.now() };
      return origTeleport.call(this, x, z, yaw);
    };

    proto.setMode = function (m) {
      var was = this.mode;
      var out = origSetMode.call(this, m);
      if (m !== "walk" && lastJump && performance.now() - lastJump.at < 400) {
        /* He pressed "car" while standing beside the road. Keep him where he
           stands and put the vehicle under him, instead of jumping him down
           the street to a road node. Only give ground if the vehicle would
           start inside a building. */
        var sp = specFor(m);
        var city = this.city;
        if (sp && city && !hit(city, lastJump.x, lastJump.z, sp.radius)) {
          this.pos.x = lastJump.x;
          this.pos.z = lastJump.z;
        }
        this.heading = this.yaw;
        this.speed = 0;
      }
      lastJump = null;
      if (was !== m) { G.mode = m; vehicleSync(this, true); }
      return out;
    };

    proto.__origUpdate = proto.update;
    proto.update = update;
    return true;
  }

  function update(dt) {
    var p = this;
    dt = Math.min(0.05, Math.max(0.001, dt || 0.016));

    /* input, exactly the sources the page already reads */
    var fwd = 0, str = 0;
    if (p.keys.has("KeyW") || p.keys.has("ArrowUp")) fwd += 1;
    if (p.keys.has("KeyS") || p.keys.has("ArrowDown")) fwd -= 1;
    if (p.keys.has("KeyD") || p.keys.has("ArrowRight")) str += 1;
    if (p.keys.has("KeyA") || p.keys.has("ArrowLeft")) str -= 1;
    fwd -= p.move.y; str += p.move.x;
    var db = p.driveButtons;
    str += (db.has("right") ? 1 : 0) - (db.has("left") ? 1 : 0);
    fwd += (db.has("gas") ? 1 : 0) - ((p.mode === "walk" && db.has("brake")) ? 1 : 0);
    var run = p.keys.has("ShiftLeft") || p.keys.has("ShiftRight") || p.runBtn;
    var mag = Math.hypot(fwd, str);
    if (mag > 1) { fwd /= mag; str /= mag; mag = 1; }

    var city = p.city, bounds = city.walkBounds;
    var sp = specFor(p.mode);
    if (sp) unstick(p, sp.radius);
    var sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    var blocked = false;

    if (!sp) {
      /* ---------- on foot ---------- */
      var max = (run ? p.speedRun : p.speedWalk) * (p.mobile ? 1.35 : 1);
      var tx = (-sy * fwd + cy * str) * max;
      var tz = (-cy * fwd - sy * str) * max;
      var vx = p.vel.x, vz = p.vel.z;
      var dvx = tx - vx, dvz = tz - vz, dv = Math.hypot(dvx, dvz);
      var rate = (mag > 0.06 ? WALK.accel : WALK.decel) * dt;
      if (dv > rate) { dvx *= rate / dv; dvz *= rate / dv; }
      vx += dvx; vz += dvz;
      var before = { x: p.pos.x, z: p.pos.z };
      var r = slide(city, p.pos.x, p.pos.z, vx * dt, vz * dt, 0.38, bounds);
      p.pos.x = r.x; p.pos.z = r.z;
      /* keep the momentum that actually made it through the wall */
      var realDt = Math.max(1e-4, dt);
      p.vel.x = (r.x - before.x) / realDt;
      p.vel.z = (r.z - before.z) / realDt;
      if (r.blocked) {
        /* killed component only: the slide already removed it */
        var keep = 1;
        p.vel.x *= keep; p.vel.z *= keep;
        blocked = true;
      }
      var moved = Math.hypot(r.x - before.x, r.z - before.z);
      if (moved > 1e-4) p.bob += dt * (run ? 13 : 9);
      if (moved > 1e-4) {
        var want = Math.atan2(-(r.x - before.x), -(r.z - before.z));
        p.bodyYaw += Math.atan2(Math.sin(want - p.bodyYaw), Math.cos(want - p.bodyYaw)) * (1 - Math.exp(-9 * dt));
      }
    } else {
      /* ---------- driving ---------- */
      var gas = db.has("gas") ? 1 : 0;
      var brake = db.has("brake") ? 1 : 0;
      if (fwd > 0.15) gas = Math.max(gas, fwd);
      else if (fwd < -0.15) brake = Math.max(brake, -fwd);
      var speed = p.speed;
      var target = 0;
      if (gas > 0.05 && brake < 0.05) target = sp.max * gas;
      else if (brake > 0.05 && gas < 0.05) target = speed > 0.15 ? 0 : -sp.rev * brake;
      var delta = target - speed;
      var lim;
      if (target === 0) lim = (brake > 0.05 ? sp.brake : sp.coast) * dt;
      else if (Math.abs(target) > Math.abs(speed) && (speed === 0 || Math.sign(target) === Math.sign(speed))) lim = sp.accel * dt;
      else lim = sp.brake * dt;
      if (Math.abs(delta) > lim) delta = Math.sign(delta) * lim;
      speed += delta;
      if (Math.abs(speed) < 0.08 && target === 0) speed = 0;

      /* steering: nothing at a standstill, tight at walking pace,
         calmer the faster he goes */
      var asp = Math.abs(speed);
      var grip = Math.min(1, asp / 1.6);
      var calm = 1 - 0.55 * Math.min(1, asp / sp.max);
      var turn = str * sp.steer * grip * calm * dt * (speed < 0 ? -1 : 1);
      p.heading -= turn;
      p.yaw -= turn;

      var hs = Math.sin(p.heading), hc = Math.cos(p.heading);
      var dx = -hs * speed * dt, dz = -hc * speed * dt;
      var b2 = { x: p.pos.x, z: p.pos.z };
      var rr = slide(city, p.pos.x, p.pos.z, dx, dz, sp.radius, bounds);
      p.pos.x = rr.x; p.pos.z = rr.z;
      if (rr.blocked && rr.ax !== undefined) {
        /* the wall only takes the part of the speed that runs into it, and
           the vehicle settles along the wall instead of grinding to a stop */
        var fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
        var dot = fx * rr.ax + fz * rr.az;
        if (dot < 0) {
          var tang = Math.sqrt(Math.max(0, 1 - dot * dot));
          p.speed = speed * Math.max(0.3, tang);
          var wx = -rr.az, wz = rr.ax;
          if (wx * fx + wz * fz < 0) { wx = -wx; wz = -wz; }
          var want = Math.atan2(-wx, -wz);
          var k = 1 - Math.exp(-5 * dt);
          p.heading += Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading)) * k;
          p.yaw = p.heading;
        } else p.speed = speed;
        blocked = true;
      } else p.speed = speed;
      G.speed = p.speed;
    }

    /* ---------- camera ---------- */
    var cam = p.cam;
    if (cam) {
      var trail, camH;
      if (sp) { trail = sp.trail; camH = sp.camH; }
      else if (p.firstPerson) { trail = 0; camH = p.eye; }
      else { trail = 4.15; camH = 2.45; }
      if (trail) {
        /* pull in when a building is behind him, same idea as before */
        var use = trail;
        for (var L = 0.5; L < trail; L += 0.34) {
          if (hit(city, p.pos.x + sy * L, p.pos.z + cy * L, 0.22)) { use = Math.max(0.55, L - 0.28); break; }
        }
        var side = p.mode === "bike" ? 0.41 : 0;
        var gx = p.pos.x + sy * use + cy * side;
        var gz = p.pos.z + cy * use - sy * side;
        var k = 1 - Math.exp(-(sp ? 7.5 : 6) * dt);
        if (p._cx === void 0 || Math.hypot(gx - p._cx, gz - p._cz) > 45) { p._cx = gx; p._cz = gz; }
        p._cx += (gx - p._cx) * k;
        p._cz += (gz - p._cz) * k;
        cam.position.set(p._cx, camH, p._cz);
      } else {
        var bobA = Math.sin(p.bob) * (run ? 0.055 : 0.032);
        var bobR = Math.cos(p.bob * 0.5) * 0.02;
        cam.position.set(p.pos.x + bobR, p.eye + bobA, p.pos.z);
      }
      cam.rotation.set(0, 0, 0);
      cam.rotateY(p.yaw);
      cam.rotateX(p.pitch - (trail ? 0.22 : 0) + (sp ? 0.05 : 0));
      if (sp && p.mode === "bike") cam.rotateZ(Math.max(-0.09, Math.min(0.09, str * Math.min(1, Math.abs(p.speed) / 8) * 0.09)));
      var wantFov = baseFov + (sp ? sp.fov * Math.min(1, Math.abs(p.speed) / sp.max) : 0);
      if (Math.abs(cam.fov - wantFov) > 0.08) { cam.fov = wantFov; cam.updateProjectionMatrix(); }
    }

    vehicleSync(p, false, dt);
    try { hideGhostBodies(p); } catch (e) {}
    /* The page poses its own avatar inside player.update, and we replace that
       update, so the character was never posed for the current mode: he stood
       on the moto instead of sitting. Pose him here, every frame. */
    /* Our own rigged model (assets/models/citizen.glb, js/ai/avatar-rig.js) is the
       character in this build. The page's box avatar is the old body: keep it out
       of the frame entirely, and pose ours - it has the seated bike/car clips. */
    try {
      var _app = api();
      if (_app && _app.avatar && _app.avatar.g) _app.avatar.g.visible = false;
      var _rig = window.__GRIDORA_AVATAR__;
      if (_rig && _rig.ready && typeof _rig.pose === "function") _rig.pose(p, dt);
    } catch (e) {}
    G.blocked = blocked;
    G.speed = p.speed;
  }

  /* ---- the vehicle he actually sits on -------------------------------- */
  var veh = { group: null, mode: null, wheels: [], front: [], cls: null };

  function classes() {
    if (veh.cls) return veh.cls;
    var app = api(); if (!app || !app.scene) return null;
    var box = null, cyl = null, mesh = null, mat = null, inst = null;
    app.scene.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      var t = o.geometry.type;
      if (!box && t === "BoxGeometry") box = o.geometry.constructor;
      if (!cyl && t === "CylinderGeometry") cyl = o.geometry.constructor;
      if (!mesh) { mesh = o.constructor; inst = o; }
      if (!mat && o.material && o.material.type === "MeshStandardMaterial") mat = o.material.constructor;
    });
    if (!box || !mesh || !mat) return null;
    /* Mesh.prototype's parent is Object3D: a plain container with add(),
       position and rotation, which is all the vehicle needs */
    var o3d = inst ? Object.getPrototypeOf(Object.getPrototypeOf(inst)).constructor : null;
    if (!o3d) return null;
    veh.cls = { Box: box, Cyl: cyl || box, Mesh: mesh, Mat: mat, O3D: o3d };
    return veh.cls;
  }

  function CtorProto(inst) { return Object.getPrototypeOf(inst); }

  function mkMesh(C, geo, color, rough, metal) {
    var m = new C.Mat({ color: color, roughness: rough === void 0 ? 0.55 : rough, metalness: metal === void 0 ? 0.12 : metal });
    var o = new C.Mesh(geo, m);
    o.castShadow = true; o.receiveShadow = false;
    return o;
  }

  function buildVehicle(mode) {
    var C = classes(); if (!C) return null;
    var app = api();
    var root = new C.O3D();

    function add(geo, color, rough, metal, x, y, z) {
      var o = mkMesh(C, geo, color, rough, metal);
      o.position.set(x, y, z);
      root.add(o);
      return o;
    }
    veh.wheels = []; veh.front = [];

    function wheel(x, y, z, rad, wide, steer) {
      var pivot = new C.O3D();
      pivot.position.set(x, y, z);
      var c = new C.Cyl(rad, rad, wide, 12);
      var w = mkMesh(C, c, 0x15171b, 0.85, 0.05);
      w.rotation.z = Math.PI / 2;
      pivot.add(w);
      root.add(pivot);
      veh.wheels.push(pivot);
      if (steer) veh.front.push(pivot);
      return pivot;
    }

    if (mode === "car") {
      add(new C.Box(1.74, 0.6, 3.85), 0x2f7f96, 0.42, 0.25, 0, 0.66, 0);
      add(new C.Box(1.56, 0.52, 1.95), 0x123039, 0.35, 0.3, 0, 1.12, -0.18);
      add(new C.Box(1.6, 0.16, 3.2), 0x0e1a1f, 0.8, 0.1, 0, 0.36, 0);
      wheel(-0.83, 0.34, 1.24, 0.34, 0.24, true);
      wheel(0.83, 0.34, 1.24, 0.34, 0.24, true);
      wheel(-0.83, 0.34, -1.24, 0.34, 0.24, false);
      wheel(0.83, 0.34, -1.24, 0.34, 0.24, false);
      add(new C.Box(1.5, 0.12, 0.1), 0xffe9a8, 0.4, 0, 0, 0.72, 1.9);
      add(new C.Box(1.5, 0.12, 0.1), 0x9b2c22, 0.4, 0, 0, 0.72, -1.9);
    } else {
      /* a motorbike: two wheels, a fork, a low frame, a tank, a saddle, bars and a pipe */
      wheel(0, 0.36, 0.92, 0.36, 0.13, true);
      wheel(0, 0.36, -0.62, 0.36, 0.15, false);
      add(new C.Box(0.11, 0.11, 0.9), 0x9aa2ad, 0.35, 0.55, 0, 0.52, 0.36);   /* fork spine */
      add(new C.Box(0.1, 0.62, 0.1), 0xb9c0c9, 0.3, 0.6, 0.13, 0.6, 0.78);    /* front fork leg */
      add(new C.Box(0.1, 0.62, 0.1), 0xb9c0c9, 0.3, 0.6, -0.13, 0.6, 0.78);
      add(new C.Box(0.3, 0.34, 0.62), 0xc33a26, 0.4, 0.3, 0, 0.62, 0.16);     /* tank */
      add(new C.Box(0.3, 0.3, 0.4), 0x1d2026, 0.7, 0.1, 0, 0.44, -0.28);      /* engine block */
      add(new C.Box(0.34, 0.12, 0.5), 0x14161a, 0.85, 0.05, 0, 0.84, -0.32);  /* saddle */
      add(new C.Box(0.5, 0.1, 0.1), 0x2a2d33, 0.5, 0.4, 0, 0.92, 0.68);       /* bars */
      add(new C.Box(0.06, 0.14, 0.06), 0x8d949e, 0.4, 0.5, 0.24, 1.0, 0.7);   /* mirror stalk */
      add(new C.Box(0.16, 0.09, 0.05), 0x30343b, 0.5, 0.3, 0.24, 1.06, 0.7);  /* mirror */
      add(new C.Box(0.06, 0.14, 0.06), 0x8d949e, 0.4, 0.5, -0.24, 1.0, 0.7);
      add(new C.Box(0.16, 0.09, 0.05), 0x30343b, 0.5, 0.3, -0.24, 1.06, 0.7);
      add(new C.Box(0.36, 0.08, 0.34), 0xb8352a, 0.45, 0.3, 0, 0.74, 0.98);   /* front mudguard */
      add(new C.Box(0.1, 0.1, 0.7), 0x8d949e, 0.35, 0.6, 0.19, 0.34, -0.2);   /* exhaust */
      add(new C.Box(0.16, 0.06, 0.08), 0xffe9a8, 0.4, 0, 0, 0.72, 1.06);      /* headlight */
      add(new C.Box(0.14, 0.08, 0.06), 0xff5a4a, 0.4, 0, 0, 0.7, -0.72);      /* tail light */
    }
    root.visible = false;
    app.scene.add(root);
    return root;
  }

  /* The page builds its character from Vu(); mounting leaves a second copy of
     that body in the scene at the vehicle's spot. Hide any body that is not the
     player's own and that sits at him or at the vehicle he just left. */
  var bodyKids = 0;
  function hideGhostBodies(p) {
    var app = api();
    if (!app || !app.scene || !app.avatar || !app.avatar.g) return;
    var av = app.avatar.g;
    if (!bodyKids) {
      for (var i = 0; i < av.children.length; i++) {
        var c = av.children[i];
        if (c.children && c.children.length > 8) { bodyKids = c.children.length; break; }
      }
    }
    if (!bodyKids) return;
    var spots = [{ x: p.pos.x, z: p.pos.z }];
    if (veh.last) spots.push(veh.last);
    var mine = [];
    av.traverse(function (o) { mine.push(o); });
    app.scene.traverse(function (o) {
      if (mine.indexOf(o) >= 0 || !o.visible || !o.children || o.children.length !== bodyKids) return;
      var w = o.getWorldPosition(new o.position.constructor());
      for (var k = 0; k < spots.length; k++) {
        var dx = w.x - spots[k].x, dz = w.z - spots[k].z;
        if (dx * dx + dz * dz < 36) { o.visible = false; return; }
      }
    });
  }

  function vehicleSync(p, force, dt) {
    if (!api() || !api().scene) return;
    if (p.mode === "walk") {
      if (veh.group) veh.group.visible = false;
      veh.mode = null;
      return;
    }
    if (force || !veh.group || veh.mode !== p.mode) {
      if (veh.group) { api().scene.remove(veh.group); veh.group = null; }
      veh.group = buildVehicle(p.mode);
      veh.mode = p.mode;
      if (!veh.group) return;
    }
    var g = veh.group;
    g.visible = true;
    g.position.set(p.pos.x, 0, p.pos.z);
    veh.last = { x: p.pos.x, z: p.pos.z };
    g.rotation.y = (p.heading || 0) + Math.PI;
    var spin = (p.speed || 0) * (dt || 0.016) / 0.34;
    for (var i = 0; i < veh.wheels.length; i++) veh.wheels[i].rotation.x += spin;
    var steer = 0;
    if (p.mode === "bike") steer = 0;
    for (var j = 0; j < veh.front.length; j++) veh.front[j].rotation.y = steer;
    if (p.mode === "bike") g.rotation.z = Math.max(-0.32, Math.min(0.32, -(p.speed || 0) * 0.006));
  }

  /* ---- boot ---------------------------------------------------------- */
  var tries = 0;
  function boot() {
    var app = api();
    if (app && app.player && app.scene) {
      if (install(app.player)) {
        G.ready = true;
        G.baseFov = baseFov;
        try { vehicleSync(app.player, true); } catch (e) {}
        return;
      }
    }
    if (++tries < 600) setTimeout(boot, 120);
  }
  boot();
})();
