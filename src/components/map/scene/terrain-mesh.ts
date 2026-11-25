/** The ground: one instanced grid placed by the quadtree, coloured and lit from elevation. */
import {
  BufferAttribute,
  ClampToEdgeWrapping,
  DataTexture,
  DynamicDrawUsage,
  GLSL3,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  RGFormat,
  ShaderMaterial,
  UnsignedByteType,
  type IUniform,
  type Texture,
} from "three";
import { EXAGGERATION } from "./geo";
import { AIR, COMMON, GROUND_COLOR, LIT, MODEL_SHADOW, PADS } from "./glsl";
import { NODE_STRIDE } from "./quadtree";
import type { Terrain } from "./terrain-load";

export const MAX_NODES = 1200;

export type Uniforms = Record<string, IUniform>;

const vertexShader = /* glsl */ `
${COMMON}
${PADS}
in vec4 aNode; // x, z, size, level
uniform float uCells;
uniform float uRange0;
out vec3 vWorld;

float groundY(vec2 xz, float lod) {
  return padded(xz, toY(textureLod(uHeights, groundUv(xz), lod).r));
}

void main() {
  float cell = aNode.z / uCells;
  vec2 grid = position.xy;
  vec2 xz = aNode.xy + grid * cell;
  float lod = max(aNode.w - 2.0, 0.0);
  float range = uRange0 * exp2(aNode.w);
  float d = distance(uCamera, vec3(xz.x, groundY(xz, lod), xz.y));
  float k = clamp((d / range - 0.72) / 0.26, 0.0, 1.0);
  xz -= fract(grid * 0.5) * 2.0 * cell * k;
  vec3 world = vec3(xz.x, groundY(xz, max(aNode.w - 2.0 + k, 0.0)), xz.y);
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${COMMON}
${PADS}
${AIR}
${GROUND_COLOR}
${LIT}
${MODEL_SHADOW}
uniform float uContours;
in vec3 vWorld;
out vec4 outColor;

float contour(float metres, float stepM, float widthPx) {
  float v = metres / stepM;
  float w = fwidth(v);
  float line = abs(fract(v - 0.5) - 0.5) / max(w, 1e-5);
  // Too dense to be lines: fade out instead of turning grey.
  return (1.0 - smoothstep(widthPx - 0.5, widthPx + 0.5, line)) * (1.0 - smoothstep(0.05, 0.16, w));
}

void main() {
  float d = distance(vWorld, uCamera);
  Surface s = groundSurface(vWorld, d);
  float sunVisible = s.sun * modelShadow(vWorld);
  vec3 color = lit(s.albedo, s.normal, s.sky, sunVisible) + s.albedo * headlights(vWorld, s.normal);

  if (s.water > 0.01) {
    vec3 view = normalize(vWorld - uCamera);
    vec3 ripple = texture(uNoise, vWorld.xz * 0.5).yzw - 0.5;
    vec3 n = normalize(vec3(ripple.x * 0.05, 1.0, ripple.y * 0.05));
    vec3 mirror = reflect(view, n);
    float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(-view, n), 0.0), 5.0);
    vec3 surface = color + airColor(vec3(mirror.x, abs(mirror.y), mirror.z)) * fresnel * 0.85;
    surface += uSun * pow(max(dot(mirror, uSunTrue), 0.0), 320.0) * 0.22 * sunVisible;
    color = mix(color, surface, s.water);
  }

  if (uContours > 0.0) {
    float metres = vWorld.y * ${(1000 / EXAGGERATION).toFixed(4)};
    float lines = max(contour(metres, 100.0, 0.5) * 0.45, contour(metres, 500.0, 0.8));
    color = mix(color, color * 1.28 + uSkyLight * 0.012, lines * uContours * (1.0 - s.water) * (1.0 - smoothstep(8.0, 22.0, d)));
  }

  color = throughAir(color, vWorld);

  // The region ends in mist, not in a cliff.
  vec2 uv = groundUv(vWorld.xz);
  vec2 edge = min(uv, 1.0 - uv) / uRect.zw;
  float rim = min(edge.x, edge.y) - 12.0 * texture(uNoise, vWorld.xz * 0.0035).x;
  float inside = smoothstep(0.0, 24.0, rim);
  outColor = vec4(toScreen(mix(aroundColor(normalize(vWorld - uCamera)), color, inside)), 1.0);
}
`;

export function buildGround(shared: Uniforms, cells: number, gullies: number) {
  const geometry = new InstancedBufferGeometry();
  const side = cells + 1;
  const positions = new Float32Array(side * side * 3);
  for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) positions.set([x, y, 0], (y * side + x) * 3);
  const index = new Uint16Array(cells * cells * 6);
  let i = 0;
  for (let y = 0; y < cells; y += 1)
    for (let x = 0; x < cells; x += 1) {
      const a = y * side + x;
      // The diagonal runs both ways in turn, so ridges have no preferred direction.
      const flip = (x + y) % 2 === 1;
      index.set(
        flip ? [a, a + side, a + 1, a + 1, a + side, a + side + 1] : [a, a + side, a + side + 1, a, a + side + 1, a + 1],
        i,
      );
      i += 6;
    }
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  const nodes = new InstancedBufferAttribute(new Float32Array(MAX_NODES * NODE_STRIDE), NODE_STRIDE);
  nodes.setUsage(DynamicDrawUsage);
  geometry.setAttribute("aNode", nodes);
  geometry.instanceCount = 0;

  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    uniforms: shared,
    defines: { GULLIES: gullies },
    vertexShader,
    fragmentShader,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;

  return {
    mesh,
    nodes: nodes.array as Float32Array,
    setCount: (count: number) => {
      geometry.instanceCount = count;
      nodes.clearUpdateRanges();
      nodes.addUpdateRange(0, count * NODE_STRIDE);
      nodes.needsUpdate = true;
    },
    triangles: cells * cells * 2,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Textures of the terrain; the caller disposes them. */
export function terrainTextures(terrain: Terrain, anisotropy: number) {
  const { width, height } = terrain;
  const heights = new DataTexture(terrain.heights[0], width, height, RedFormat, HalfFloatType);
  heights.mipmaps = terrain.heights.map((data, level) => ({ data, width: width >> level, height: height >> level }) as never);
  heights.minFilter = LinearMipmapLinearFilter;
  heights.magFilter = LinearFilter;

  const normals = new DataTexture(terrain.normals, width, height, RGFormat, UnsignedByteType);
  normals.generateMipmaps = true;
  normals.minFilter = LinearMipmapLinearFilter;
  normals.magFilter = LinearFilter;
  normals.anisotropy = anisotropy;

  const masks = new DataTexture(terrain.masks, 1536, 1024, RGFormat, UnsignedByteType);
  masks.generateMipmaps = true;
  masks.minFilter = LinearMipmapLinearFilter;
  masks.magFilter = LinearFilter;
  masks.anisotropy = anisotropy;

  for (const texture of [heights, normals, masks]) {
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
  }
  return { heights, normals, masks };
}

/** Tileable noise: value, its slope in x and z, and a second finer value. */
export function noiseTexture(size = 256): Texture {
  const value = tileableNoise(size, [8, 16, 32, 64], 7);
  const second = tileableNoise(size, [32, 64, 128], 23);
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => value[((y + size) % size) * size + ((x + size) % size)];
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      data[i] = byte(at(x, y));
      data[i + 1] = byte(0.5 + (at(x - 1, y) - at(x + 1, y)) * 3.2);
      data[i + 2] = byte(0.5 + (at(x, y - 1) - at(x, y + 1)) * 3.2);
      data[i + 3] = byte(second[y * size + x]);
    }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Cells for everything that stands on the ground in numbers: crowns of a forest, scrub, pebbles. Tileable. Red and green = way from
 * the middle of the cell (in cells), blue = a random number of the cell, alpha = distance to the nearest of four times finer cells.
 */
export function grainTexture(size = 512, cells = 12): Texture {
  const points = (count: number, seed: number) => {
    const hash = (x: number, y: number, k: number) => {
      let h = Math.imul(x * 374761393 + y * 668265263 + k * 1442695040 + seed * 1274126177, 1103515245);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    };
    return Array.from({ length: count * count }, (_, i) => {
      const x = i % count;
      const y = Math.floor(i / count);
      return { dx: 0.15 + 0.7 * hash(x, y, 1), dy: 0.15 + 0.7 * hash(x, y, 2), id: hash(x, y, 3) };
    });
  };
  const nearest = (set: ReturnType<typeof points>, count: number, u: number, v: number) => {
    const cx = Math.floor(u);
    const cy = Math.floor(v);
    let best = { x: 0, y: 0, d: 9, id: 0 };
    for (let j = -1; j <= 1; j += 1)
      for (let i = -1; i <= 1; i += 1) {
        const point = set[((cy + j + count) % count) * count + ((cx + i + count) % count)];
        const x = u - (cx + i + point.dx);
        const y = v - (cy + j + point.dy);
        const d = Math.hypot(x, y);
        if (d < best.d) best = { x, y, d, id: point.id };
      }
    return best;
  };
  const coarse = points(cells, 3);
  const fineCount = cells * 4;
  const fine = points(fineCount, 17);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) {
      const a = nearest(coarse, cells, (x / size) * cells, (y / size) * cells);
      const b = nearest(fine, fineCount, (x / size) * fineCount, (y / size) * fineCount);
      data.set([(a.x * 0.5 + 0.5) * 255, (a.y * 0.5 + 0.5) * 255, a.id * 255, Math.min(1, b.d) * 255], (y * size + x) * 4);
    }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function tileableNoise(size: number, frequencies: readonly number[], seed: number): Float32Array {
  const hash = (x: number, y: number, f: number) => {
    let h = Math.imul(x * 374761393 + y * 668265263 + f * 2147483647 + seed * 1274126177, 1103515245);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const result = new Float32Array(size * size);
  let total = 0;
  frequencies.forEach((f, octave) => {
    const amplitude = 0.6 ** octave;
    total += amplitude;
    for (let y = 0; y < size; y += 1)
      for (let x = 0; x < size; x += 1) {
        const u = (x / size) * f;
        const v = (y / size) * f;
        const x0 = Math.floor(u);
        const y0 = Math.floor(v);
        const sx = u - x0;
        const sy = v - y0;
        const fx = sx * sx * sx * (sx * (sx * 6 - 15) + 10);
        const fy = sy * sy * sy * (sy * (sy * 6 - 15) + 10);
        const corner = (cx: number, cy: number) => hash(cx % f, cy % f, f);
        result[y * size + x] +=
          amplitude *
          ((corner(x0, y0) * (1 - fx) + corner(x0 + 1, y0) * fx) * (1 - fy) +
            (corner(x0, y0 + 1) * (1 - fx) + corner(x0 + 1, y0 + 1) * fx) * fy);
      }
  });
  // Noise gathers around its middle; stretched so that the whole byte is used.
  for (let i = 0; i < result.length; i += 1) result[i] = Math.min(1, Math.max(0, (result[i] / total - 0.5) * 1.7 + 0.5));
  return result;
}
