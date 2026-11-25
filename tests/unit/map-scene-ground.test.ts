import { describe, expect, it } from "vitest";
import { bearingOf, bearingVector, EXAGGERATION, tilesRect, toGround, toLngLat, turn } from "@/components/map/scene/geo";
import { GroundSampler, padWeight, PAD_RIM } from "@/components/map/scene/ground";
import { fromHalf, toHalf } from "@/components/map/scene/half";
import { blockExtremes, calm, HEIGHT_BASE_M, heightLevels, normals, packSlope, terrariumMetres } from "@/components/map/scene/heights";
import { Quadtree, NODE_STRIDE } from "@/components/map/scene/quadtree";
import {
  distanceForZoom,
  eyeOf,
  fovFor,
  limited,
  MAX_DISTANCE,
  maxPitchAt,
  mixPose,
  panned,
  poseFor,
  poseFromView,
  viewFromPose,
  zoomedTo,
  type Pose,
} from "@/components/map/scene/rig";
import type { Coordinates } from "@/domain/types";

describe("geo", () => {
  it("goes to the scene and back", () => {
    for (const point of [[76.94573, 43.23639], [79.9, 44.4], [76.2, 42.8]] as Coordinates[]) {
      const [lng, lat] = toLngLat(toGround(point));
      expect(lng).toBeCloseTo(point[0], 9);
      expect(lat).toBeCloseTo(point[1], 9);
    }
  });

  it("measures kilometres: Almaty to Charyn is about 173 km in a straight line", () => {
    const a = toGround([76.94573, 43.23639]);
    const b = toGround([79.07012, 43.35237]);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(170);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(175);
  });

  it("turns the short way", () => {
    expect(turn(350, 10)).toBe(20);
    expect(turn(10, 350)).toBe(-20);
    for (const bearing of [0, 45, 133, 270]) {
      const v = bearingVector(bearing);
      expect(bearingOf(v.x, v.z)).toBeCloseTo(bearing, 6);
    }
  });

  it("covers the same ground with the tiles of two zooms", () => {
    const fine = tilesRect(10, { minX: 728, maxX: 739, minY: 370, maxY: 377 });
    const coarse = tilesRect(9, { minX: 364, maxX: 369, minY: 185, maxY: 188 });
    expect(coarse.minX).toBeCloseTo(fine.minX, 9);
    expect(coarse.width).toBeCloseTo(fine.width, 9);
    expect(coarse.depth).toBeCloseTo(fine.depth, 9);
  });
});

describe("half floats", () => {
  it("keeps a metre of precision over the heights of the region", () => {
    for (let metres = 400; metres <= 4950; metres += 7) {
      const back = fromHalf(toHalf(metres - HEIGHT_BASE_M)) + HEIGHT_BASE_M;
      expect(Math.abs(back - metres)).toBeLessThanOrEqual(1);
    }
    expect(fromHalf(toHalf(0))).toBe(0);
    expect(fromHalf(toHalf(-1.5))).toBe(-1.5);
  });
});

describe("heights", () => {
  it("reads Terrarium", () => {
    expect(terrariumMetres(128, 0, 0)).toBe(0);
    expect(terrariumMetres(131, 232, 128)).toBe(1000.5);
  });

  it("smooths the steps of a plain and keeps a slope", () => {
    const size = 48;
    const plain = new Float32Array(size * size);
    const slope = new Float32Array(size * size);
    for (let y = 0; y < size; y += 1)
      for (let x = 0; x < size; x += 1) {
        plain[y * size + x] = Math.floor(x / 8);
        slope[y * size + x] = x * 40 + (x % 2 === 0 ? 6 : -6);
      }
    const step = (data: Float32Array) => Math.abs(data[20 * size + 24] - data[20 * size + 23]);
    expect(step(plain)).toBe(1);
    expect(step(calm(plain, size, size))).toBeLessThan(0.4);
    const kept = calm(slope, size, size);
    expect(Math.abs(kept[20 * size + 20] - slope[20 * size + 20])).toBeLessThan(0.01);
  });

  it("packs slopes so that gentle ones keep their steps", () => {
    const unpack = (byte: number) => {
      const v = (byte / 255) * 2 - 1;
      return v * Math.abs(v);
    };
    for (const value of [-0.9, -0.2, -0.01, 0.002, 0.03, 0.5]) expect(Math.abs(unpack(packSlope(value)) - value)).toBeLessThan(0.009);
    expect(packSlope(0.002)).not.toBe(packSlope(0));
  });

  it("points normals away from a rising slope", () => {
    const size = 8;
    const data = Float32Array.from({ length: size * size }, (_, i) => (i % size) * 100);
    const packed = normals(data, size, size, 0.111, EXAGGERATION);
    expect(packed[(4 * size + 4) * 2]).toBeLessThan(100); // x part: to the west
    expect(Math.abs(packed[(4 * size + 4) * 2 + 1] - 128)).toBeLessThanOrEqual(1);
  });

  it("builds levels and extremes", () => {
    const width = 64;
    const height = 32;
    const data = Float32Array.from({ length: width * height }, (_, i) => i);
    const levels = heightLevels(data, width, height);
    expect(levels[0]).toHaveLength(width * height);
    expect(levels[1]).toHaveLength((width * height) / 4);
    const { min, max } = blockExtremes(data, width, height);
    expect(min).toHaveLength(4 * 2);
    expect(min[0]).toBe(0);
    expect(max[0]).toBe(15 * width + 15);
  });
});

function hills(size = 64) {
  const metres = Float32Array.from({ length: size * size }, (_, i) => 1000 + 300 * Math.sin((i % size) / 5) * Math.cos(Math.floor(i / size) / 7));
  const rect = { minX: -10, minZ: -10, width: 20, depth: 20 };
  const { min, max } = blockExtremes(metres, size, size);
  return { width: size, height: size, heights: heightLevels(metres, size, size), rect, cellKm: 20 / size, blockMin: min, blockMax: max, metres };
}

describe("GroundSampler", () => {
  it("gives the stored height in the middle of a texel", () => {
    const terrain = hills();
    const sampler = new GroundSampler(terrain);
    const x = terrain.rect.minX + 10.5 * terrain.cellKm;
    const z = terrain.rect.minZ + 20.5 * terrain.cellKm;
    expect(sampler.at(x, z)).toBeCloseTo((terrain.metres[20 * 64 + 10] / 1000) * EXAGGERATION, 2);
  });

  it("sees over a hill from above and not through it", () => {
    const terrain = hills();
    const sampler = new GroundSampler(terrain);
    const a = { x: -8, y: sampler.at(-8, 0) + 0.02, z: 0 };
    const b = { x: 8, y: sampler.at(8, 0) + 0.02, z: 0 };
    expect(sampler.sees(a, b, 0)).toBe(false);
    expect(sampler.sees({ ...a, y: 5 }, { ...b, y: 5 }, 0)).toBe(true);
  });
});

describe("padWeight", () => {
  it("belongs to the model in the middle and to the terrain at the rim", () => {
    expect(padWeight(0, 2)).toBe(1);
    expect(padWeight(2 * PAD_RIM, 2)).toBe(0);
    expect(padWeight(1.7, 2)).toBeGreaterThan(0);
    expect(padWeight(1.7, 2)).toBeLessThan(1);
  });
});

describe("Quadtree", () => {
  const terrain = hills();
  const tree = new Quadtree({ ...terrain, toY: (metres) => (metres / 1000) * EXAGGERATION }, 0);
  const nodesAt = (camera: { x: number; y: number; z: number }) => {
    const out = new Float32Array(4000);
    const count = tree.select(camera, [], 1, out);
    return Array.from({ length: count }, (_, i) => ({ x: out[i * NODE_STRIDE], z: out[i * NODE_STRIDE + 1], size: out[i * NODE_STRIDE + 2], level: out[i * NODE_STRIDE + 3] }));
  };

  it("covers the whole ground exactly once", () => {
    for (const camera of [{ x: 0, y: 3, z: 0 }, { x: -9, y: 1.6, z: 8 }, { x: 0, y: 200, z: 0 }]) {
      const area = nodesAt(camera).reduce((sum, node) => sum + node.size * node.size, 0);
      expect(area).toBeCloseTo(400, 3);
    }
  });

  it("is finer near the camera and never jumps more than one level between neighbours", () => {
    const nodes = nodesAt({ x: -9, y: 1.6, z: -9 });
    const near = nodes.find((node) => node.x <= -9 && node.x + node.size > -9 && node.z <= -9 && node.z + node.size > -9);
    expect(near?.level).toBe(0);
    for (const a of nodes)
      for (const b of nodes) {
        const touch = a.x <= b.x + b.size && b.x <= a.x + a.size && a.z <= b.z + b.size && b.z <= a.z + a.size;
        if (touch) expect(Math.abs(a.level - b.level)).toBeLessThanOrEqual(1);
      }
  });

  it("leaves out what the picture does not show", () => {
    const out = new Float32Array(4000);
    const all = tree.select({ x: 0, y: 3, z: 0 }, [], 1, out);
    const half = tree.select({ x: 0, y: 3, z: 0 }, [{ x: 1, y: 0, z: 0, w: 0 }], 1, out);
    expect(half).toBeLessThan(all);
  });
});

describe("rig", () => {
  const size = { width: 800, height: 600 };
  const pose: Pose = { x: 10, z: -5, distance: 40, bearing: 30, pitch: 50 };
  const bounds = { minX: -100, maxX: 100, minZ: -80, maxZ: 80 };

  it("shows the same area as the flat map", () => {
    const view = { center: [77.5, 43.4] as [number, number], zoom: 9.3, bearing: 0, pitch: 0 };
    const back = viewFromPose(poseFromView(view, size), size);
    expect(back.zoom).toBeCloseTo(view.zoom, 6);
    expect(back.center[0]).toBeCloseTo(view.center[0], 6);
    expect(distanceForZoom(10, size)).toBeCloseTo(distanceForZoom(9, size) / 2, 6);
  });

  it("opens the angle of a tall picture", () => {
    expect(fovFor({ width: 1400, height: 800 })).toBe(36);
    expect(fovFor({ width: 390, height: 844 })).toBeGreaterThan(48);
    expect(fovFor({ width: 10, height: 4000 })).toBeLessThanOrEqual(56);
  });

  it("stays over the region and above the horizon", () => {
    const far = limited({ x: 900, z: -900, distance: 9000, bearing: -30, pitch: 120 }, bounds);
    expect(far).toMatchObject({ x: 100, z: -80, distance: MAX_DISTANCE, bearing: 330 });
    expect(far.pitch).toBeLessThanOrEqual(maxPitchAt(MAX_DISTANCE));
  });

  it("puts the eye behind and above the point", () => {
    const eye = eyeOf({ ...pose, bearing: 0 }, 2);
    expect(eye.z).toBeGreaterThan(pose.z); // looking north: the eye is south of the point
    expect(eye.x).toBeCloseTo(pose.x, 6);
    expect(eye.y).toBeGreaterThan(2);
    expect(Math.hypot(eye.x - pose.x, eye.y - 2, eye.z - pose.z)).toBeCloseTo(pose.distance, 6);
  });

  it("moves the ground with the finger", () => {
    const north = { ...pose, bearing: 0 };
    expect(panned(north, 50, 0, size).x).toBeLessThan(north.x);
    expect(panned(north, 0, 50, size).z).toBeLessThan(north.z);
  });

  it("zooms towards the pointer", () => {
    const under = { x: 20, z: 3 };
    const next = zoomedTo(pose, 0.5, under);
    expect(next.distance).toBe(20);
    expect(next.x).toBeCloseTo(15, 6);
    expect(next.z).toBeCloseTo(-1, 6);
  });

  it("turns the short way between two looks", () => {
    const middle = mixPose({ ...pose, bearing: 350 }, { ...pose, bearing: 10 }, 0.5);
    expect(((middle.bearing % 360) + 360) % 360).toBeCloseTo(0, 6);
  });

  it("fits points into the picture", () => {
    const points: Coordinates[] = [[76.9, 43.2], [79.2, 43.5]];
    const wide = poseFor(points, { width: 1200, height: 600 }, 0.2, 0, 30);
    const narrow = poseFor(points, { width: 360, height: 600 }, 0.2, 0, 30);
    expect(wide).not.toBeNull();
    expect((narrow as Pose).distance).toBeGreaterThan((wide as Pose).distance);
    expect(poseFor([], size, 0.2, 0, 30)).toBeNull();
  });
});
