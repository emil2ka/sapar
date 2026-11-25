/**
 * Raw meshes from Blender → compressed GLB files in public/models, and models.json with their sizes.
 *
 *   npm i --prefix scripts/.cache/meshopt meshoptimizer@0.25.0     (once; not a dependency of the app)
 *   node assets/models/pack.mjs
 *
 * 16-bit positions, 8-bit normals and colours, meshopt compression (EXT_meshopt_compression). `_ANCHOR` is the point of the
 * ground a vertex stands on; the alpha of COLOR_0 is the kind of surface, see lib.py.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const RAW = path.join(ROOT, "scripts/.cache/models");
const OUT = path.join(ROOT, "public/models");
const require = createRequire(path.join(ROOT, "scripts/.cache/meshopt/package.json"));
const { MeshoptEncoder: encoder } = await import(require.resolve("meshoptimizer"));
await encoder.ready;

const MAX_BYTES = 120 * 1024;
const MAX_TRIANGLES = 12_000;
const MAX_TOTAL = 900 * 1024;
/** Triangles of spruce.glb. */
const TREE_TRIANGLES = 15;

/** 2048 steps per half size: a millimetre on the car, a metre on a canyon. */
const STEPS = 2047;

/** Tree sizes are small next to the model: stored ten times larger. */
const TREE_SIZE_SCALE = 10;

const pad4 = (n) => (n + 3) & ~3;

function pack(name) {
  const meta = JSON.parse(readFileSync(path.join(RAW, `${name}.json`), "utf8"));
  const raw = readFileSync(path.join(RAW, `${name}.bin`));
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const count = meta.vertices;
  const full = new Float32Array(count * 3);
  const anchor = new Float32Array(count * 3);
  let reach = 0;
  for (let i = 0; i < count; i += 1)
    for (let c = 0; c < 3; c += 1) {
      anchor[i * 3 + c] = view.getFloat32(i * 32 + c * 4, true);
      full[i * 3 + c] = anchor[i * 3 + c] + view.getFloat32(i * 32 + 12 + c * 4, true);
      reach = Math.max(reach, Math.abs(full[i * 3 + c]), Math.abs(anchor[i * 3 + c]));
    }
  let indices = new Uint32Array(meta.triangles * 3);
  for (let i = 0; i < indices.length; i += 1) indices[i] = view.getUint32(count * 32 + i * 4, true);

  const [remap, unique] = encoder.reorderMesh(indices, true, false);
  const position = new Int16Array(unique * 4);
  const anchors = new Int16Array(unique * 4);
  const normal = new Int8Array(unique * 4);
  const colour = new Uint8Array(unique * 4);
  const min = [32767, 32767, 32767];
  const max = [-32767, -32767, -32767];
  const q = (v) => Math.round((v / reach) * STEPS);
  for (let i = 0; i < count; i += 1) {
    const t = remap[i];
    if (t === 0xffffffff) continue;
    for (let c = 0; c < 3; c += 1) {
      position[t * 4 + c] = q(full[i * 3 + c]);
      anchors[t * 4 + c] = q(anchor[i * 3 + c]);
      normal[t * 4 + c] = Math.max(-127, Math.min(127, Math.round(view.getInt8(i * 32 + 24 + c) / 4) * 4));
      min[c] = Math.min(min[c], position[t * 4 + c]);
      max[c] = Math.max(max[c], position[t * 4 + c]);
    }
    for (let c = 0; c < 3; c += 1) colour[t * 4 + c] = Math.min(252, Math.round(view.getUint8(i * 32 + 27 + c) / 6) * 6);
    colour[t * 4 + 3] = view.getUint8(i * 32 + 30);
  }

  const bytes = (array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  const index16 = unique <= 65535 ? Uint16Array.from(indices) : indices;
  const streams = [
    { data: bytes(position), count: unique, stride: 8, mode: "ATTRIBUTES", accessor: { componentType: 5122, type: "VEC3", normalized: true, min: min.map((v) => v / 32767), max: max.map((v) => v / 32767) } },
    { data: bytes(anchors), count: unique, stride: 8, mode: "ATTRIBUTES", accessor: { componentType: 5122, type: "VEC3", normalized: true } },
    { data: bytes(normal), count: unique, stride: 4, mode: "ATTRIBUTES", accessor: { componentType: 5120, type: "VEC3", normalized: true } },
    { data: bytes(colour), count: unique, stride: 4, mode: "ATTRIBUTES", accessor: { componentType: 5121, type: "VEC4", normalized: true } },
    { data: bytes(index16), count: indices.length, stride: index16.BYTES_PER_ELEMENT, mode: "TRIANGLES", accessor: { componentType: index16.BYTES_PER_ELEMENT === 2 ? 5123 : 5125, type: "SCALAR" } },
  ];
  // Trees: place and size as one more stream. Not a vertex attribute, so other viewers simply ignore it.
  const trees = meta.trees ?? [];
  if (trees.length > 0) {
    // In the order of a walk over the ground, so that neighbours in the file are neighbours on the slope.
    const order = [...trees].sort((a, b) => Math.round(a[2] * 12) - Math.round(b[2] * 12) || a[0] - b[0]);
    const packed = new Int16Array(order.length * 4);
    order.forEach((tree, i) => {
      for (let c = 0; c < 3; c += 1) packed[i * 4 + c] = q(tree[c]);
      packed[i * 4 + 3] = q(tree[3] * TREE_SIZE_SCALE);
    });
    streams.push({ data: bytes(packed), count: order.length, stride: 8, mode: "ATTRIBUTES", accessor: { componentType: 5122, type: "VEC4", normalized: true }, trees: true });
  }
  // min/max of a normalized accessor are stored as the raw integers.
  streams[0].accessor.min = min;
  streams[0].accessor.max = max;

  const chunks = [];
  let offset = 0;
  let plain = 0;
  const bufferViews = [];
  const accessors = [];
  for (const stream of streams) {
    const encoded = encoder.encodeGltfBuffer(stream.data, stream.count, stream.stride, stream.mode);
    const padded = new Uint8Array(pad4(encoded.length));
    padded.set(encoded);
    chunks.push(padded);
    if (process.env.VERBOSE) console.log(name, stream.mode, stream.stride, encoded.length);
    const triangles = stream.mode === "TRIANGLES";
    bufferViews.push({
      buffer: 1,
      byteOffset: plain,
      byteLength: stream.count * stream.stride,
      ...(triangles ? { target: 34963 } : stream.trees ? { byteStride: stream.stride } : { byteStride: stream.stride, target: 34962 }),
      extensions: {
        EXT_meshopt_compression: { buffer: 0, byteOffset: offset, byteLength: encoded.length, byteStride: stream.stride, count: stream.count, mode: stream.mode },
      },
    });
    accessors.push({ bufferView: bufferViews.length - 1, count: stream.count, ...stream.accessor });
    offset += padded.length;
    plain += pad4(stream.count * stream.stride);
  }

  const json = {
    asset: { version: "2.0", generator: "SAPAR assets/models" },
    extensionsUsed: ["EXT_meshopt_compression", "KHR_mesh_quantization"],
    extensionsRequired: ["EXT_meshopt_compression", "KHR_mesh_quantization"],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name, scale: new Array(3).fill((reach * 32767) / STEPS), extras: { radius: meta.radius, ...meta.extras, ...(trees.length > 0 ? { trees: 5, treeSizeScale: TREE_SIZE_SCALE } : {}) } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, _ANCHOR: 1, NORMAL: 2, COLOR_0: 3 }, indices: 4, material: 0 }] }],
    materials: [{ name: "sapar", pbrMetallicRoughness: { roughnessFactor: 0.9, metallicFactor: 0 } }],
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }, { byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } }],
  };
  const text = Buffer.from(JSON.stringify(json));
  const jsonChunk = Buffer.alloc(pad4(text.length), 0x20);
  text.copy(jsonChunk);
  const bin = Buffer.concat(chunks);
  const glb = Buffer.alloc(12 + 8 + jsonChunk.length + 8 + bin.length);
  glb.writeUInt32LE(0x46546c67, 0);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(jsonChunk.length, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  jsonChunk.copy(glb, 20);
  glb.writeUInt32LE(bin.length, 20 + jsonChunk.length);
  glb.writeUInt32LE(0x004e4942, 24 + jsonChunk.length);
  bin.copy(glb, 28 + jsonChunk.length);
  return { glb, entry: { name, bytes: glb.length, triangles: meta.triangles, vertices: unique, ...(trees.length > 0 ? { trees: trees.length } : {}), radius: meta.radius, ...meta.extras, sha256: createHash("sha256").update(glb).digest("hex") } };
}

mkdirSync(OUT, { recursive: true });
const names = readdirSync(RAW).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5)).sort();
const models = [];
for (const name of names) {
  const { glb, entry } = pack(name);
  writeFileSync(path.join(OUT, `${name}.glb`), glb);
  models.push(entry);
  const drawn = entry.triangles + (entry.trees ?? 0) * TREE_TRIANGLES;
  const over = [glb.length > MAX_BYTES ? "TOO LARGE" : "", drawn > MAX_TRIANGLES ? "TOO MANY TRIANGLES" : ""].join(" ").trim();
  console.log(`${name.padEnd(16)} ${String(entry.triangles).padStart(6)} triangles ${String(entry.vertices).padStart(6)} vertices ${String(entry.trees ?? 0).padStart(4)} trees ${(glb.length / 1024).toFixed(1).padStart(7)} KB ${over}`);
}
const bytes = models.reduce((sum, model) => sum + model.bytes, 0);
writeFileSync(path.join(OUT, "models.json"), `${JSON.stringify({ version: "1.0.0", bytes, models }, null, 1)}\n`);
console.log(`total ${(bytes / 1024).toFixed(1)} KB of ${MAX_TOTAL / 1024} KB`);
if (bytes > MAX_TOTAL) process.exitCode = 1;
