import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { terrariumMetres } from "@/components/map/scene/heights";
import { ModelsSchema, PLACE_MODELS } from "@/components/map/scene/place-models";
import { readGlb } from "@/components/map/scene/glb";
import { TerrainManifestSchema } from "@/components/map/scene/terrain-manifest";
import { EXAGGERATION } from "@/components/map/scene/geo";
import { findSpikes, findWater, skyView, type Grid } from "../../scripts/terrain/relief";
import { tileIds, tileRange } from "../../scripts/terrain/tiles";
import { buildTopology, decodeArc, distanceToLine, encodeArc, lineOf, simplify, type Point } from "../../scripts/terrain/topology";

const ROOT = path.resolve(import.meta.dirname, "../..");
const TERRAIN = path.join(ROOT, "public/packs/almaty/terrain");
const MODELS = path.join(ROOT, "public/models");
const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const manifest = TerrainManifestSchema.parse(JSON.parse(readFileSync(path.join(TERRAIN, "terrain.json"), "utf8")));

type Decoder = (file: string) => { removeAlpha: () => { raw: () => { toBuffer: () => Promise<Buffer> } } };
// Comes with Next, not a dependency of the app: the decoding test is skipped where it is not installed.
function loadSharp(): Decoder | null {
  try {
    return createRequire(createRequire(path.join(ROOT, "package.json")).resolve("next/package.json"))("sharp") as Decoder;
  } catch {
    return null;
  }
}

describe("terrain files", () => {
  it("are exactly the ones of the manifest, unchanged", () => {
    expect(manifest.tiles.map((tile) => tile.path).sort()).toEqual(tileIds().map(({ z, x, y }) => `${z}/${x}/${y}.webp`).sort());
    let bytes = 0;
    for (const file of [...manifest.tiles, ...manifest.files]) {
      const data = readFileSync(path.join(TERRAIN, file.path));
      expect(data.length, file.path).toBe(file.bytes);
      expect(sha256(data), file.path).toBe(file.sha256);
      bytes += data.length;
    }
    expect(bytes).toBe(manifest.bytes);
    expect(bytes).toBeLessThan(6 * 1024 * 1024);
    expect(tileRange(manifest.maxZoom)).toEqual(manifest.grid);
  });

  it("name their source", () => {
    expect(manifest.attribution.text).toMatch(/SRTM/);
    expect(manifest.attribution.source).toMatch(/^https:/);
  });

  const sharp = loadSharp();
  it.skipIf(sharp === null)("decode to the elevations of the source, pixel for pixel", async () => {
    const decode = async (file: string) => (sharp as Decoder)(path.join(TERRAIN, file)).removeAlpha().raw().toBuffer();
    // Every tile was compared when it was written; here a sample is, with the hash of the source pixels.
    for (const tile of manifest.tiles.filter((_, i) => i % 9 === 0)) {
      expect(sha256(await decode(tile.path)), tile.path).toBe(tile.pixelSha256);
    }
    // Almaty and the glaciers above it.
    const metres = async (file: string) => {
      const pixels = await decode(file);
      return Array.from({ length: 256 * 256 }, (_, i) => terrariumMetres(pixels[3 * i], pixels[3 * i + 1], pixels[3 * i + 2]));
    };
    const heights = await metres("10/730/375.webp");
    expect(Math.min(...heights)).toBeGreaterThan(400);
    expect(Math.max(...heights)).toBeLessThan(5000);
  });
});

describe("relief", () => {
  const grid = (height: (x: number, y: number) => number, size = 40): Grid => ({
    width: size,
    height: size,
    data: Float32Array.from({ length: size * size }, (_, i) => height(i % size, Math.floor(i / size))),
  });

  it("finds a needle on a plain and leaves a ridge alone", () => {
    const plain = grid((x, y) => (x === 20 && y === 20 ? 900 : 500));
    expect(findSpikes(plain).map((spike) => spike.index)).toEqual([20 * 40 + 20]);
    expect(findSpikes(plain)[0].metres).toBe(500);
    expect(findSpikes(grid((x) => 500 + Math.max(0, 300 - Math.abs(x - 20) * 60)))).toEqual([]);
  });

  it("finds a lake by its level and not a small flat spot", () => {
    const lake = grid((x, y) => (x > 5 && x < 30 && y > 5 && y < 30 ? 475 : 480 + ((x * 7 + y * 13) % 5)));
    const water = findWater(lake, 200);
    expect(water[18 * 40 + 18]).toBe(1);
    expect(water[2 * 40 + 2]).toBe(0);
    expect(findWater(lake, 2000).some((value) => value === 1)).toBe(false);
  });

  it("sees more sky on a plain than in a valley", () => {
    const valley = skyView(grid((x) => Math.abs(x - 20) * 120), 111, EXAGGERATION);
    expect(valley[20 * 40 + 20]).toBeLessThan(0.6);
    expect(skyView(grid(() => 500), 111, EXAGGERATION)[20 * 40 + 20]).toBe(1);
  });
});

describe("road topology", () => {
  const lines: Record<string, Point[]> = {
    ab: [[0, 0], [100, 5], [200, 0], [300, 50]],
    ba: [[300, 50], [200, 0], [100, 5], [0, 0]],
    ac: [[0, 0], [100, 5], [200, 0], [300, -80]],
  };
  const topology = buildTopology(lines, 0);

  it("keeps every road once and every line whole", () => {
    expect(topology.arcs).toHaveLength(3);
    for (const [id, line] of Object.entries(lines)) expect(lineOf(topology.lines[id], topology.arcs)).toEqual(line);
  });

  it("stores arcs as differences", () => {
    for (const arc of topology.arcs) expect(decodeArc(encodeArc(arc))).toEqual(arc);
  });

  it("keeps the ends and stays within the tolerance", () => {
    const line: Point[] = Array.from({ length: 200 }, (_, i) => [i * 10, Math.round(Math.sin(i / 9) * 60)]);
    const simple = simplify(line, 8);
    expect(simple[0]).toEqual(line[0]);
    expect(simple.at(-1)).toEqual(line.at(-1));
    expect(simple.length).toBeLessThan(line.length / 3);
    for (const point of line) expect(distanceToLine(point, simple)).toBeLessThanOrEqual(8.001);
  });
});

describe("models", () => {
  const models = ModelsSchema.parse(JSON.parse(readFileSync(path.join(MODELS, "models.json"), "utf8")));

  it("stay within their budgets", () => {
    for (const model of models.models) {
      expect(model.bytes, model.name).toBeLessThanOrEqual(120 * 1024);
      // A forest is one tree of 15 triangles drawn many times.
      expect(model.triangles + (model.trees ?? 0) * 15, model.name).toBeLessThanOrEqual(12_000);
    }
    expect(models.bytes).toBeLessThanOrEqual(900 * 1024);
    expect(models.bytes).toBe(models.models.reduce((sum, model) => sum + model.bytes, 0));
  });

  it("are exactly the files of the list, unchanged", () => {
    const files = readdirSync(MODELS).filter((file) => file.endsWith(".glb"));
    expect(files.sort()).toEqual(models.models.map((model) => `${model.name}.glb`).sort());
    for (const model of models.models) {
      const file = path.join(MODELS, `${model.name}.glb`);
      expect(statSync(file).size).toBe(model.bytes);
      expect(sha256(readFileSync(file))).toBe(model.sha256);
    }
  });

  it("exist for every place that names one", () => {
    for (const { file } of Object.values(PLACE_MODELS)) expect(existsSync(path.join(MODELS, `${file}.glb`)), file).toBe(true);
  });

  it("are read back with the triangles they were packed with", async () => {
    for (const model of models.models) {
      const data = readFileSync(path.join(MODELS, `${model.name}.glb`));
      const { geometry, scale } = await readGlb(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
      expect((geometry.getIndex()?.count ?? 0) / 3, model.name).toBe(model.triangles);
      expect(Object.keys(geometry.attributes).sort()).toEqual(["aAnchor", "aTint", "normal", "position"]);
      expect(scale).toBeGreaterThan(0);
    }
  });

  it("refuse a file that is not a model", async () => {
    await expect(readGlb(new ArrayBuffer(64))).rejects.toThrow(/GLB/);
  });
});
