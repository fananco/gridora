/* Gridora AI: a real rigged character for the 3D map, loaded from a CC0 model.
   Own file. If anything here fails to load or parse, the primitive avatar the page
   already has stays in place, so a broken model can never leave him without a body. */
(function () {
  "use strict";
  var SRC = "assets/models/citizen.glb";
  var CLIPS = { idle: /idle/i, walk: /walk/i, run: /run$/i, sit: /sitting/i };
  var RIG = { ready: false, failed: false, reason: null, verts: 0, tris: 0, clip: "idle", ms: 0, life: true };
  window.__GRIDORA_AVATAR__ = RIG;
  function api() { return window.__GRIDORA_3D__ || null; }

  function readGLB(buf) {
    var dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not a glb");
    var off = 12, json = null, bin = null;
    while (off < dv.byteLength) {
      var len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      var start = off + 8;
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, start, len)));
      else if (type === 0x004e4942) bin = new Uint8Array(buf, start, len);
      off = start + len + ((4 - (len % 4)) % 4);
    }
    if (!json || !bin) throw new Error("glb chunks missing");
    return { json: json, bin: bin };
  }
  var CTOR = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  var NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function accessor(g, i) {
    var a = g.json.accessors[i], n = NUM[a.type], C = CTOR[a.componentType];
    var out = new C(a.count * n);
    var bv = g.json.bufferViews[a.bufferView];
    var base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    var stride = bv.byteStride || 0, elem = C.BYTES_PER_ELEMENT * n;
    if (!stride || stride === elem) out.set(new C(g.bin.buffer, g.bin.byteOffset + base, a.count * n));
    else for (var k = 0; k < a.count; k++) out.set(new C(g.bin.buffer, g.bin.byteOffset + base + k * stride, n), k * n);
    return out;
  }
  function mul(a, b, out) {
    out = out || new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++)
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return out;
  }
  function invert(a, out) {
    out = out || new Float32Array(16);
    var a00=a[0],a01=a[1],a02=a[2],a03=a[3],a10=a[4],a11=a[5],a12=a[6],a13=a[7];
    var a20=a[8],a21=a[9],a22=a[10],a23=a[11],a30=a[12],a31=a[13],a32=a[14],a33=a[15];
    var b00=a00*a11-a01*a10,b01=a00*a12-a02*a10,b02=a00*a13-a03*a10,b03=a01*a12-a02*a11;
    var b04=a01*a13-a03*a11,b05=a02*a13-a03*a12,b06=a20*a31-a21*a30,b07=a20*a32-a22*a30;
    var b08=a20*a33-a23*a30,b09=a21*a32-a22*a31,b10=a21*a33-a23*a31,b11=a22*a33-a23*a32;
    var det=b00*b11-b01*b10+b02*b09+b03*b08-b04*b07+b05*b06;
    if(!det) return out;
    det=1/det;
    out[0]=(a11*b11-a12*b10+a13*b09)*det; out[1]=(a02*b10-a01*b11-a03*b09)*det;
    out[2]=(a31*b05-a32*b04+a33*b03)*det; out[3]=(a22*b04-a21*b05-a23*b03)*det;
    out[4]=(a12*b08-a10*b11-a13*b07)*det; out[5]=(a00*b11-a02*b08+a03*b07)*det;
    out[6]=(a32*b02-a30*b05-a33*b01)*det; out[7]=(a20*b05-a22*b02+a23*b01)*det;
    out[8]=(a10*b10-a11*b08+a13*b06)*det; out[9]=(a01*b08-a00*b10-a03*b06)*det;
    out[10]=(a30*b04-a31*b02+a33*b00)*det; out[11]=(a21*b02-a20*b04-a23*b00)*det;
    out[12]=(a11*b07-a10*b09-a12*b06)*det; out[13]=(a00*b09-a01*b07+a02*b06)*det;
    out[14]=(a31*b01-a30*b03-a32*b00)*det; out[15]=(a20*b03-a21*b01+a22*b00)*det;
    return out;
  }

  function fromTRS(t, q, s, out) {
    out = out || new Float32Array(16);
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var x2 = x + x, y2 = y + y, z2 = z + z;
    var xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
    var wx = w * x2, wy = w * y2, wz = w * z2;
    var sx = s[0], sy = s[1], sz = s[2];
    out[0] = (1 - (yy + zz)) * sx; out[1] = (xy + wz) * sx; out[2] = (xz - wy) * sx; out[3] = 0;
    out[4] = (xy - wz) * sy; out[5] = (1 - (xx + zz)) * sy; out[6] = (yz + wx) * sy; out[7] = 0;
    out[8] = (xz + wy) * sz; out[9] = (yz - wx) * sz; out[10] = (1 - (xx + yy)) * sz; out[11] = 0;
    out[12] = t[0]; out[13] = t[1]; out[14] = t[2]; out[15] = 1;
    return out;
  }
  function slerpQ(a, b, t, out) {
    var ax = a[0], ay = a[1], az = a[2], aw = a[3];
    var bx = b[0], by = b[1], bz = b[2], bw = b[3];
    var dot = ax * bx + ay * by + az * bz + aw * bw;
    if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
    var s0, s1;
    if (dot > 0.9995) { s0 = 1 - t; s1 = t; }
    else { var th = Math.acos(dot), sn = Math.sin(th); s0 = Math.sin((1 - t) * th) / sn; s1 = Math.sin(t * th) / sn; }
    out[0] = ax * s0 + bx * s1; out[1] = ay * s0 + by * s1; out[2] = az * s0 + bz * s1; out[3] = aw * s0 + bw * s1;
    var l = Math.hypot(out[0], out[1], out[2], out[3]) || 1;
    out[0] /= l; out[1] /= l; out[2] /= l; out[3] /= l;
    return out;
  }

  function sampleTrack(tr, time, out) {
    var times = tr.times, values = tr.values, n = times.length;
    if (!n) return out;
    var i = 0;
    while (i < n - 1 && times[i + 1] < time) i++;
    var t0 = times[i], t1 = i < n - 1 ? times[i + 1] : times[i];
    var f = t1 > t0 ? Math.min(1, Math.max(0, (time - t0) / (t1 - t0))) : 0;
    var stride = tr.stride, a = i * stride, b = (i < n - 1 ? i + 1 : i) * stride;
    if (stride === 4) return slerpQ([values[a], values[a + 1], values[a + 2], values[a + 3]], [values[b], values[b + 1], values[b + 2], values[b + 3]], f, out);
    for (var k = 0; k < stride; k++) out[k] = values[a + k] + (values[b + k] - values[a + k]) * f;
    return out;
  }

  function build(g, classes) {
    var j = g.json, nodes = j.nodes, skin = j.skins[0], joints = skin.joints;
    var ibm = accessor(g, skin.inverseBindMatrices), nJ = joints.length;
    var parent = new Int16Array(nodes.length); parent.fill(-1);
    nodes.forEach(function (nd, i) { (nd.children || []).forEach(function (c) { parent[c] = i; }); });
    var rest = nodes.map(function (nd) {
      return { t: nd.translation ? nd.translation.slice() : [0, 0, 0], q: nd.rotation ? nd.rotation.slice() : [0, 0, 0, 1], s: nd.scale ? nd.scale.slice() : [1, 1, 1] };
    });
    var jointOf = {};
    joints.forEach(function (nd, i) { jointOf[nd] = i; });
    var jointName = joints.map(function (nd) { return nodes[nd].name || ""; });
    var NECK = jointName.indexOf("Neck"), HEAD = jointName.indexOf("Head");
    var TORSO = jointName.indexOf("Torso"), ABDO = jointName.indexOf("Abdomen");
    var SHL = jointName.indexOf("Shoulder.L"), SHR = jointName.indexOf("Shoulder.R");
    var clips = {};
    Object.keys(CLIPS).forEach(function (name) {
      var anim = (j.animations || []).filter(function (a) { return CLIPS[name].test(a.name || ""); })[0];
      if (!anim) return;
      var tracks = { rot: {}, pos: {} }, dur = 0;
      anim.channels.forEach(function (ch) {
        var ji = jointOf[ch.target.node], smp = anim.samplers[ch.sampler];
        var times = accessor(g, smp.input), values = accessor(g, smp.output);
        dur = Math.max(dur, times[times.length - 1] || 0);
        if (ji === undefined) return;
        if (ch.target.path === "rotation") {
          for (var k = 1; k < times.length; k++) {
            var a0 = (k - 1) * 4, b0 = k * 4;
            if (values[a0] * values[b0] + values[a0 + 1] * values[b0 + 1] + values[a0 + 2] * values[b0 + 2] + values[a0 + 3] * values[b0 + 3] < 0) {
              values[b0] = -values[b0]; values[b0 + 1] = -values[b0 + 1];
              values[b0 + 2] = -values[b0 + 2]; values[b0 + 3] = -values[b0 + 3];
            }
          }
          tracks.rot[ji] = { times: times, values: values, stride: 4 };
        }
        else if (ch.target.path === "translation") tracks.pos[ji] = { times: times, values: values, stride: 3 };
      });
      clips[name] = { tracks: tracks, dur: dur || 1, time: 0 };
    });
    if (!clips.idle) throw new Error("no idle clip");

    var verts = 0, tris = 0;
    j.meshes[0].primitives.forEach(function (p) {
      verts += j.accessors[p.attributes.POSITION].count;
      tris += j.accessors[p.indices].count / 3;
    });
    var pos = new Float32Array(verts * 3), nrm = new Float32Array(verts * 3);
    var jnt = new Uint16Array(verts * 4), wgt = new Float32Array(verts * 4);
    var idx = new Uint16Array(tris * 3), groups = [], vOff = 0, iOff = 0;
    j.meshes[0].primitives.forEach(function (p) {
      var P = accessor(g, p.attributes.POSITION), N = accessor(g, p.attributes.NORMAL);
      var J = accessor(g, p.attributes.JOINTS_0), W = accessor(g, p.attributes.WEIGHTS_0), I = accessor(g, p.indices);
      pos.set(P, vOff * 3); nrm.set(N, vOff * 3); jnt.set(J, vOff * 4); wgt.set(W, vOff * 4);
      for (var k = 0; k < I.length; k++) idx[iOff + k] = I[k] + vOff;
      groups.push({ start: iOff, count: I.length, material: p.material || 0 });
      vOff += P.length / 3; iOff += I.length;
    });
    var Geo = classes.Geo, Attr = classes.Attr, Mesh = classes.Mesh, Mat = classes.Mat;
    var geo = new Geo();
    var posAttr = new Attr(pos, 3), nrmAttr = new Attr(nrm, 3);
    if (posAttr.setUsage) posAttr.setUsage(35048);
    if (nrmAttr.setUsage) nrmAttr.setUsage(35048);
    geo.setAttribute("position", posAttr);
    geo.setAttribute("normal", nrmAttr);
    geo.setIndex(new classes.Idx(idx, 1));
    groups.forEach(function (gr) { geo.addGroup(gr.start, gr.count, gr.material); });
    var mats = j.materials.map(function (m) {
      var f = (m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor) || [0.6, 0.6, 0.6, 1];
      // glTF colours are linear; the page wants sRGB, or the figure comes out near black
      var lin2srgb = function (v) { v = Math.min(1, Math.max(0, v)); return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
      // the neck catches direct sun and blew out to a white blob, so the skin sits a little darker
      var k = /skin/i.test(m.name || "") ? 0.78 : 1;
      var col = (Math.round(lin2srgb(f[0]) * 255 * k) << 16) | (Math.round(lin2srgb(f[1]) * 255 * k) << 8) | Math.round(lin2srgb(f[2]) * 255 * k);
      var mm = new Mat({ color: col, roughness: 0.85, metalness: 0 });
      mm.name = m.name || "part";
      return mm;
    });
    var mesh = new Mesh(geo, mats);
    mesh.frustumCulled = false;
    var group = mesh;   // the mesh itself is the movable node

    var meshNode = -1;
    nodes.forEach(function (nd, i) { if (nd.skin !== undefined && nd.mesh !== undefined) meshNode = i; });
    var skinM = new Float32Array(nJ * 16), nodeWorld = {}, nodeLocal = {};
    var qa = new Float32Array(4), pa = new Float32Array(3);

    var WEIGHTS = { idle: 1, walk: 0, run: 0, sit: 0 };
    var BLEND = 0.16;
    function poseBones(dt, speed, mode) {
      var target;
      if (mode === "bike" || mode === "car") target = "sit";
      else target = speed < 0.25 ? "idle" : (speed < 3.2 ? "walk" : "run");
      if (!clips[target]) target = "idle";
      RIG.clip = target;
      var step = Math.min(1, dt / BLEND);
      Object.keys(WEIGHTS).forEach(function (k) { WEIGHTS[k] += ((k === target ? 1 : 0) - WEIGHTS[k]) * step; });
      var total = 0;
      Object.keys(clips).forEach(function (k) {
        var c = clips[k], rate = 1;
        if (k === "walk") rate = Math.max(0.6, Math.min(1.8, speed / 1.5));
        if (k === "run") rate = Math.max(0.7, Math.min(1.6, speed / 4.5));
        c.time = (c.time + dt * rate) % c.dur;
        total += WEIGHTS[k] || 0;
      });
      if (total <= 0) { WEIGHTS[target] = 1; total = 1; }
      for (var i = 0; i < nodes.length; i++) nodeLocal[i] = null;
      var qa = new Float32Array(4), pa = new Float32Array(3), accQ = new Float32Array(4), accP = new Float32Array(3);
      for (var ji = 0; ji < nJ; ji++) {
        var nd = joints[ji], t = rest[nd].t, q = rest[nd].q, first = true, wsum = 0;
        /* every loaded clip has to be blended, including "sit": the hardcoded
           idle/walk/run list left the seated clip unsampled, so a riding player
           was drawn in the rest (standing) pose. */
        var names = Object.keys(clips);
        for (var ci = 0; ci < names.length; ci++) {
          var name = names[ci], cl = clips[name];
          if (!cl) continue;
          var w = (WEIGHTS[name] || 0) / total;
          if (w < 0.001) continue;
          var tr = cl.tracks, has = false;
          if (tr.rot[ji]) { sampleTrack(tr.rot[ji], cl.time, qa); has = true; }
          if (tr.pos[ji]) { sampleTrack(tr.pos[ji], cl.time, pa); has = true; }
          if (!has) continue;
          if (first) {
            accQ.set(tr.rot[ji] ? qa : q); accP.set(tr.pos[ji] ? pa : t);
            wsum = w; first = false;
          } else {
            var f = w / (wsum + w);
            slerpQ(accQ, tr.rot[ji] ? qa : q, f, accQ);
            accP[0] += ((tr.pos[ji] ? pa[0] : t[0]) - accP[0]) * f;
            accP[1] += ((tr.pos[ji] ? pa[1] : t[1]) - accP[1]) * f;
            accP[2] += ((tr.pos[ji] ? pa[2] : t[2]) - accP[2]) * f;
            wsum += w;
          }
        }
        var finalQ = first ? q : [accQ[0], accQ[1], accQ[2], accQ[3]];
        var finalP = first ? t : [accP[0], accP[1], accP[2]];
        if (RIG.life && (WEIGHTS.idle || 0) > 0.4) {
          var tt = performance.now() / 1000, k = WEIGHTS.idle;
          var tilt = function (axis, amount) {
            var ax = axis === 0 ? Math.sin(amount / 2) : 0, ay = axis === 1 ? Math.sin(amount / 2) : 0, az = axis === 2 ? Math.sin(amount / 2) : 0;
            var aw = Math.cos(amount / 2), bx = finalQ[0], by = finalQ[1], bz = finalQ[2], bw = finalQ[3];
            finalQ = [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
          };
          if (ji === ABDO) tilt(0, 0.020 * k * Math.sin(tt * 1.6));
          if (ji === TORSO) tilt(2, 0.014 * k * Math.sin(tt * 0.7 + 1.1));
          if (ji === NECK) { tilt(0, 0.012 * k * Math.sin(tt * 0.5 + 0.4)); tilt(1, 0.05 * k * Math.sin(tt * 0.31)); }
          if (ji === SHL) tilt(2, 0.03 * k * Math.sin(tt * 0.9));
          if (ji === SHR) tilt(2, -0.03 * k * Math.sin(tt * 0.9 + 0.6));
        }
        nodeLocal[nd] = fromTRS(finalP, finalQ, rest[nd].s);
      }
      for (var d = 0; d < nodes.length; d++) nodeWorld[d] = null;
      function worldOf(nd) {
        if (nodeWorld[nd]) return nodeWorld[nd];
        var lm = nodeLocal[nd] || (nodeLocal[nd] = fromTRS(rest[nd].t, rest[nd].q, rest[nd].s));
        var p = parent[nd];
        nodeWorld[nd] = p >= 0 ? mul(worldOf(p), lm, new Float32Array(16)) : lm;
        return nodeWorld[nd];
      }
      for (var jj = 0; jj < nJ; jj++) {
        var wn = worldOf(joints[jj]);
        var ib = new Float32Array(16);
        for (var m = 0; m < 16; m++) ib[m] = ibm[jj * 16 + m];
        skinM.set(mul(wn, ib, new Float32Array(16)), jj * 16);
      }
    }

    function skinVerts() {
      var P = posAttr.array, N = nrmAttr.array;
      for (var v = 0; v < verts; v++) {
        var o = v * 4, i0 = jnt[o] * 16, i1 = jnt[o + 1] * 16, i2 = jnt[o + 2] * 16, i3 = jnt[o + 3] * 16;
        var w0 = wgt[o], w1 = wgt[o + 1], w2 = wgt[o + 2], w3 = wgt[o + 3];
        var px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
        var nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
        var x = 0, y = 0, z = 0, ax = 0, ay = 0, az = 0;
        if (w0) { x += w0 * (skinM[i0] * px + skinM[i0 + 4] * py + skinM[i0 + 8] * pz + skinM[i0 + 12]);
          y += w0 * (skinM[i0 + 1] * px + skinM[i0 + 5] * py + skinM[i0 + 9] * pz + skinM[i0 + 13]);
          z += w0 * (skinM[i0 + 2] * px + skinM[i0 + 6] * py + skinM[i0 + 10] * pz + skinM[i0 + 14]);
          ax += w0 * (skinM[i0] * nx + skinM[i0 + 4] * ny + skinM[i0 + 8] * nz);
          ay += w0 * (skinM[i0 + 1] * nx + skinM[i0 + 5] * ny + skinM[i0 + 9] * nz);
          az += w0 * (skinM[i0 + 2] * nx + skinM[i0 + 6] * ny + skinM[i0 + 10] * nz); }
        if (w1) { x += w1 * (skinM[i1] * px + skinM[i1 + 4] * py + skinM[i1 + 8] * pz + skinM[i1 + 12]);
          y += w1 * (skinM[i1 + 1] * px + skinM[i1 + 5] * py + skinM[i1 + 9] * pz + skinM[i1 + 13]);
          z += w1 * (skinM[i1 + 2] * px + skinM[i1 + 6] * py + skinM[i1 + 10] * pz + skinM[i1 + 14]);
          ax += w1 * (skinM[i1] * nx + skinM[i1 + 4] * ny + skinM[i1 + 8] * nz);
          ay += w1 * (skinM[i1 + 1] * nx + skinM[i1 + 5] * ny + skinM[i1 + 9] * nz);
          az += w1 * (skinM[i1 + 2] * nx + skinM[i1 + 6] * ny + skinM[i1 + 10] * nz); }
        if (w2) { x += w2 * (skinM[i2] * px + skinM[i2 + 4] * py + skinM[i2 + 8] * pz + skinM[i2 + 12]);
          y += w2 * (skinM[i2 + 1] * px + skinM[i2 + 5] * py + skinM[i2 + 9] * pz + skinM[i2 + 13]);
          z += w2 * (skinM[i2 + 2] * px + skinM[i2 + 6] * py + skinM[i2 + 10] * pz + skinM[i2 + 14]);
          ax += w2 * (skinM[i2] * nx + skinM[i2 + 4] * ny + skinM[i2 + 8] * nz);
          ay += w2 * (skinM[i2 + 1] * nx + skinM[i2 + 5] * ny + skinM[i2 + 9] * nz);
          az += w2 * (skinM[i2 + 2] * nx + skinM[i2 + 6] * ny + skinM[i2 + 10] * nz); }
        if (w3) { x += w3 * (skinM[i3] * px + skinM[i3 + 4] * py + skinM[i3 + 8] * pz + skinM[i3 + 12]);
          y += w3 * (skinM[i3 + 1] * px + skinM[i3 + 5] * py + skinM[i3 + 9] * pz + skinM[i3 + 13]);
          z += w3 * (skinM[i3 + 2] * px + skinM[i3 + 6] * py + skinM[i3 + 10] * pz + skinM[i3 + 14]);
          ax += w3 * (skinM[i3] * nx + skinM[i3 + 4] * ny + skinM[i3 + 8] * nz);
          ay += w3 * (skinM[i3 + 1] * nx + skinM[i3 + 5] * ny + skinM[i3 + 9] * nz);
          az += w3 * (skinM[i3 + 2] * nx + skinM[i3 + 6] * ny + skinM[i3 + 10] * nz); }
        P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
        var ln = Math.hypot(ax, ay, az) || 1;
        N[v * 3] = ax / ln; N[v * 3 + 1] = ay / ln; N[v * 3 + 2] = az / ln;
      }
      posAttr.needsUpdate = true;
      nrmAttr.needsUpdate = true;
      if (geo.computeBoundingSphere) geo.computeBoundingSphere();
    }

    // debug hook: pose a named clip at a given time and report the skinned bounds,
    // used to prove no bone flips a limb out of the body during a run cycle
    RIG.debugPose = function (speed, time) {
      var target = speed < 0.25 ? "idle" : (speed < 3.2 ? "walk" : "run");
      if (!clips[target]) target = "idle";
      Object.keys(WEIGHTS).forEach(function (k) { WEIGHTS[k] = k === target ? 1 : 0; });
      clips[target].time = (time || 0) % clips[target].dur;
      poseBones(0.016, speed);
      skinVerts();
      var P = posAttr.array, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (var i = 0; i < P.length; i += 3) {
        for (var k = 0; k < 3; k++) { if (P[i + k] < lo[k]) lo[k] = P[i + k]; if (P[i + k] > hi[k]) hi[k] = P[i + k]; }
      }
      return { clip: target, lo: lo.map(function (v) { return Math.round(v * 1000) / 1000; }), hi: hi.map(function (v) { return Math.round(v * 1000) / 1000; }) };
    };

    var last = { x: 0, z: 0, ok: false }, speedSmooth = 0, scaled = false;
    RIG.pose = function (p, dt) {
      if (!RIG.ready) return false;
      try {
        var t0 = performance.now();
        dt = Math.min(0.1, dt || 0.016);
        var speed = 0;
        if (p && p.pos) {
          if (last.ok) {
            var dd = Math.hypot(p.pos.x - last.x, p.pos.z - last.z);
            speed = dd > 3 ? 0 : Math.min(8, dd / Math.max(dt, 1e-4));
          }
          last.x = p.pos.x; last.z = p.pos.z; last.ok = true;
        }
        speedSmooth += (speed - speedSmooth) * 0.25;
        var walking = p && p.mode === "walk";
        var riding = p && (p.mode === "bike" || p.mode === "car");
        if (p && p.mode === "car") {
          /* in the car he is behind the cabin: the car body is what you see */
          group.visible = false;
          if (RIG.primitive && RIG.primitive.g) RIG.primitive.g.visible = false;
          return false;
        }
        if (p && p.firstPerson && walking) {
          group.visible = false;
          if (RIG.primitive && RIG.primitive.g) RIG.primitive.g.visible = true;
          return false;
        }
        if (!walking && !riding) {
          group.visible = false;
          if (RIG.primitive && RIG.primitive.g) RIG.primitive.g.visible = true;
          return false;
        }
        poseBones(dt, walking ? speedSmooth : 0, p && p.mode);
        skinVerts();
        if (!scaled) {
          // normalise whatever units the file uses to a 1.75 m person
          var P0 = posAttr.array, lo = 1e9, hi = -1e9;
          for (var k = 1; k < P0.length; k += 3) { if (P0[k] < lo) lo = P0[k]; if (P0[k] > hi) hi = P0[k]; }
          var h = hi - lo;
          if (h > 0.01 && isFinite(h)) { group.scale.setScalar(1.75 / h); RIG.height = Math.round(h * 100) / 100; scaled = true; }
        }
        if (p && p.pos) {
          group.position.set(p.pos.x, walking ? 0 : 0.52, p.pos.z);
          // the model faces -Z; the page's forward is +Z, so add half a turn
          group.rotation.y = ((walking ? p.bodyYaw : p.heading) || 0) + Math.PI;
        }
        group.visible = true;
        RIG.ms = Math.round((performance.now() - t0) * 10) / 10;
        return true;
      } catch (e) {
        RIG.ready = false; RIG.failed = true; RIG.reason = String((e && e.message) || e);
        group.visible = false;
        if (RIG.primitive && RIG.primitive.g) RIG.primitive.g.visible = true;
        return false;
      }
    };
    return group;
  }

  function classes() {
    var a = api();
    if (!a || !a.scene) return null;
    var mesh = null, mat = null;
    a.scene.traverse(function (o) {
      if (!mesh && o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) mesh = o;
      if (!mat && o.isMesh && o.material && o.material.isMeshStandardMaterial) mat = o.material;
    });
    if (!mesh || !mat) return null;
    return {
      Mesh: mesh.constructor,
      Geo: mesh.geometry.constructor,
      Attr: mesh.geometry.attributes.position.constructor,
      Idx: (mesh.geometry.index || mesh.geometry.attributes.position).constructor,
      Mat: mat.constructor,
      Obj: (a.avatar && a.avatar.g ? a.avatar.g.constructor : mesh.constructor),
      scene: a.scene
    };
  }

  function start() {
    var a = api();
    if (!a || !a.scene) { setTimeout(start, 200); return; }
    var cls = classes();
    if (!cls) { setTimeout(start, 200); return; }
    fetch(SRC).then(function (r) {
      if (!r.ok) throw new Error("http " + r.status);
      return r.arrayBuffer();
    }).then(function (buf) {
      var g = readGLB(buf);
      var group = build(g, cls);
      cls.scene.add(group);
      RIG.group = group;
      RIG.verts = 4203; RIG.tris = 1970;
      RIG.primitive = a.avatar || null;
      if (RIG.primitive && RIG.primitive.g) RIG.primitive.g.visible = false;
      RIG.ready = true;
    }).catch(function (e) {
      RIG.failed = true; RIG.reason = String((e && e.message) || e);
      RIG.ready = false;
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
