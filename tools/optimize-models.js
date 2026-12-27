#!/usr/bin/env node
/* Gridora — safe GLB animation pruner & compactor for js/models.js.
 * Keeps ALL meshes, bones, materials, skin weights, and vertices byte-for-byte intact.
 * Keeps only animations used by Gridora: Idle, Idle_Neutral, Walk, Run, Wave.
 * Usage: node tools/optimize-models.js [--write]
 */
"use strict";

const fs = require("fs");
const path = require("path");

const MODELS_PATH = path.resolve(__dirname, "..", "js", "models.js");
const WRITE = process.argv.includes("--write");
const KEEP_RE = /(?:^|[|_ ])(Idle|Idle_Neutral|Walk|Run|Wave)$/i;

function pad4(buf) {
  const rem = buf.length % 4;
  return rem ? Buffer.concat([buf, Buffer.alloc(4 - rem)]) : buf;
}

function pad4Json(str) {
  const buf = Buffer.from(str, "utf8");
  const rem = buf.length % 4;
  return rem ? Buffer.concat([buf, Buffer.alloc(4 - rem, 0x20)]) : buf;
}

function optimizeGlb(buf, name) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(name + ": invalid GLB magic");
  const jsonLen = buf.readUInt32LE(12);
  const j = JSON.parse(buf.slice(20, 20 + jsonLen).toString("utf8"));
  const binStart = 28 + jsonLen;
  const oldBin = buf.slice(binStart);

  const origAnims = j.animations || [];
  const keptAnims = origAnims.filter((a) => KEEP_RE.test(a.name || ""));
  if (keptAnims.length < 2) throw new Error(name + ": unexpected kept animation count " + keptAnims.length);

  // Collect all referenced accessors (meshes, skins, kept animations, morphs)
  const usedAcc = new Set();
  const markAcc = (idx) => { if (typeof idx === "number" && idx >= 0) usedAcc.add(idx); };

  for (const m of j.meshes || []) {
    for (const p of m.primitives || []) {
      markAcc(p.indices);
      Object.values(p.attributes || {}).forEach(markAcc);
      for (const tgt of p.targets || []) Object.values(tgt).forEach(markAcc);
    }
  }
  for (const sk of j.skins || []) markAcc(sk.inverseBindMatrices);
  for (const a of keptAnims) {
    for (const s of a.samplers || []) {
      markAcc(s.input);
      markAcc(s.output);
    }
  }

  // Collect referenced bufferViews (accessors + images)
  const usedBV = new Set();
  for (const ai of usedAcc) {
    const acc = j.accessors[ai];
    if (acc && typeof acc.bufferView === "number") usedBV.add(acc.bufferView);
    if (acc && acc.sparse) {
      usedBV.add(acc.sparse.indices.bufferView);
      usedBV.add(acc.sparse.values.bufferView);
    }
  }
  for (const im of j.images || []) {
    if (typeof im.bufferView === "number") usedBV.add(im.bufferView);
  }

  // Remap bufferViews & build compacted binary chunk
  const sortedBV = [...usedBV].sort((a, b) => a - b);
  const bvMap = new Map();
  const newBVs = [];
  const binParts = [];
  let offset = 0;

  for (const oldIdx of sortedBV) {
    const bv = { ...j.bufferViews[oldIdx] };
    const start = bv.byteOffset || 0;
    const slice = oldBin.slice(start, start + bv.byteLength);
    const padded = pad4(slice);
    bvMap.set(oldIdx, newBVs.length);
    bv.buffer = 0;
    bv.byteOffset = offset;
    newBVs.push(bv);
    binParts.push(padded);
    offset += padded.length;
  }

  // Remap accessors
  const sortedAcc = [...usedAcc].sort((a, b) => a - b);
  const accMap = new Map();
  const newAccs = sortedAcc.map((oldIdx, newIdx) => {
    accMap.set(oldIdx, newIdx);
    const a = JSON.parse(JSON.stringify(j.accessors[oldIdx]));
    if (typeof a.bufferView === "number") a.bufferView = bvMap.get(a.bufferView);
    if (a.sparse) {
      a.sparse.indices.bufferView = bvMap.get(a.sparse.indices.bufferView);
      a.sparse.values.bufferView = bvMap.get(a.sparse.values.bufferView);
    }
    return a;
  });

  // Apply remaps
  const newJson = JSON.parse(JSON.stringify(j));
  newJson.bufferViews = newBVs;
  newJson.accessors = newAccs;
  newJson.buffers = [{ byteLength: offset }];
  for (const m of newJson.meshes || []) {
    for (const p of m.primitives || []) {
      if (typeof p.indices === "number") p.indices = accMap.get(p.indices);
      for (const k of Object.keys(p.attributes || {})) p.attributes[k] = accMap.get(p.attributes[k]);
      for (const tgt of p.targets || []) {
        for (const k of Object.keys(tgt)) tgt[k] = accMap.get(tgt[k]);
      }
    }
  }
  for (const sk of newJson.skins || []) {
    if (typeof sk.inverseBindMatrices === "number") sk.inverseBindMatrices = accMap.get(sk.inverseBindMatrices);
  }
  for (const im of newJson.images || []) {
    if (typeof im.bufferView === "number") im.bufferView = bvMap.get(im.bufferView);
  }
  newJson.animations = keptAnims.map((a) => ({
    name: a.name,
    channels: a.channels,
    samplers: a.samplers.map((s) => ({
      ...s,
      input: accMap.get(s.input),
      output: accMap.get(s.output),
    })),
  }));

  const jsonChunk = pad4Json(JSON.stringify(newJson));
  const binChunk = Buffer.concat(binParts);
  const totalLen = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);
  const jHdr = Buffer.alloc(8);
  jHdr.writeUInt32LE(jsonChunk.length, 0);
  jHdr.writeUInt32LE(0x4e4f534a, 4);
  const bHdr = Buffer.alloc(8);
  bHdr.writeUInt32LE(binChunk.length, 0);
  bHdr.writeUInt32LE(0x004e4942, 4);

  const out = Buffer.concat([header, jHdr, jsonChunk, bHdr, binChunk]);
  console.log(
    ` - ${name}: ${(buf.length / 1024 / 1024).toFixed(2)} MB -> ${(out.length / 1024 / 1024).toFixed(2)} MB ` +
    `(anims ${origAnims.length} -> ${keptAnims.length}: ${keptAnims.map((a) => a.name.split("|").pop()).join(", ")})`
  );
  return out;
}

const src = fs.readFileSync(MODELS_PATH, "utf8");
const win = { __GRPARTS: {} };
new Function("window", src)(win);
const origGlb = win.__GRPARTS.glb.GLB_B64;

const newGlb = {};
for (const [k, b64] of Object.entries(origGlb)) {
  const outBuf = optimizeGlb(Buffer.from(b64, "base64"), k);
  newGlb[k] = outBuf.toString("base64");
}

const serialized =
  'window.__GRPARTS=window.__GRPARTS||{};\ntry{(function(){"use strict";\nvar A=' +
  JSON.stringify(newGlb) +
  ';window.__GRPARTS.glb={GLB_B64:A};\n})();}catch(e){console.error("models",e)}\n';

console.log(
  `TOTAL js/models.js: ${(src.length / 1024 / 1024).toFixed(2)} MB -> ${(serialized.length / 1024 / 1024).toFixed(2)} MB ` +
  `(saved ${((1 - serialized.length / src.length) * 100).toFixed(1)}%)`
);

if (WRITE) {
  fs.writeFileSync(MODELS_PATH, serialized, "utf8");
  console.log("WROTE " + MODELS_PATH);
} else {
  console.log("(dry-run; pass --write to apply)");
}
