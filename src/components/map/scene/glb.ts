/**
 * Reads the GLB files of `public/models` (one mesh, meshopt, quantised; written by assets/models/pack.mjs). The full GLTFLoader
 * would be six times larger than this and the scene needs none of the rest.
 */
import { BufferAttribute, BufferGeometry, type TypedArray } from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { z } from "zod";

const ViewSchema = z.object({
  byteLength: z.number().int(),
  byteStride: z.number().int().optional(),
  extensions: z.object({
    EXT_meshopt_compression: z.object({
      byteOffset: z.number().int(),
      byteLength: z.number().int(),
      byteStride: z.number().int(),
      count: z.number().int(),
      mode: z.string(),
    }),
  }),
});

const GltfSchema = z.object({
  nodes: z
    .array(
      z.object({
        scale: z.tuple([z.number(), z.number(), z.number()]),
        extras: z.object({ trees: z.number().int().optional(), treeSizeScale: z.number().positive().optional() }).optional(),
      }),
    )
    .min(1),
  meshes: z
    .array(z.object({ primitives: z.array(z.object({ attributes: z.record(z.string(), z.number().int()), indices: z.number().int() })).min(1) }))
    .min(1),
  accessors: z.array(
    z.object({ bufferView: z.number().int(), count: z.number().int(), componentType: z.number().int(), type: z.string(), normalized: z.boolean().optional() }),
  ),
  bufferViews: z.array(ViewSchema),
});

const ARRAYS: Record<number, new (buffer: ArrayBuffer) => TypedArray> = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
};
const ATTRIBUTE_NAMES: Record<string, string> = { POSITION: "position", _ANCHOR: "aAnchor", NORMAL: "normal", COLOR_0: "aTint" };

export type Glb = {
  geometry: BufferGeometry;
  scale: number;
  /** Place (x, y, z) and size of every tree, kilometres. */
  trees: Float32Array<ArrayBuffer> | null;
};

export async function readGlb(data: ArrayBuffer): Promise<Glb> {
  const view = new DataView(data);
  if (data.byteLength < 28 || view.getUint32(0, true) !== 0x46546c67) throw new Error("not a GLB file");
  const jsonLength = view.getUint32(12, true);
  const gltf = GltfSchema.parse(JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonLength))));
  const bin = new Uint8Array(data, 28 + jsonLength);
  await MeshoptDecoder.ready;

  const decode = (index: number) => {
    const accessor = gltf.accessors[index];
    const { extensions } = gltf.bufferViews[accessor.bufferView];
    const packed = extensions.EXT_meshopt_compression;
    const target = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(target, packed.count, packed.byteStride, bin.subarray(packed.byteOffset, packed.byteOffset + packed.byteLength), packed.mode);
    const array = new ARRAYS[accessor.componentType](target.buffer);
    return { array, itemSize: packed.byteStride / array.BYTES_PER_ELEMENT, normalized: accessor.normalized ?? false };
  };

  const primitive = gltf.meshes[0].primitives[0];
  const geometry = new BufferGeometry();
  for (const [name, accessor] of Object.entries(primitive.attributes)) {
    const target = ATTRIBUTE_NAMES[name];
    if (target === undefined) continue;
    const { array, itemSize, normalized } = decode(accessor);
    geometry.setAttribute(target, new BufferAttribute(array, itemSize, normalized));
  }
  geometry.setIndex(new BufferAttribute(decode(primitive.indices).array, 1));
  const node = gltf.nodes[0];
  const scale = node.scale[0];
  let trees: Float32Array<ArrayBuffer> | null = null;
  if (node.extras?.trees !== undefined) {
    const { array } = decode(node.extras.trees);
    const sizeScale = node.extras.treeSizeScale ?? 1;
    trees = Float32Array.from(array as Int16Array, (value, i) => ((value / 32767) * scale) / (i % 4 === 3 ? sizeScale : 1));
  }
  return { geometry, scale, trees };
}

export async function loadGlb(url: string): Promise<Glb> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return readGlb(await response.arrayBuffer());
}
