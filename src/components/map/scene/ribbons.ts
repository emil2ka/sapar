/** Roads as ribbons: constant width on the screen, laid on the ground, seen through the same air. */
import { BufferAttribute, BufferGeometry, GLSL3, GreaterDepth, LessEqualDepth, Mesh, NormalBlending, ShaderMaterial } from "three";
import { linear } from "./light";
import type { Ground } from "./geo";
import { ROUTE_LOOK } from "../palette";
import { AIR, COMMON, glslColor } from "./glsl";
import type { Uniforms } from "./terrain-mesh";

/** Above the ground; with the pull towards the eye it keeps the line out of the terrain at every detail level. */
const LIFT_KM = 0.028;

export type RibbonLine = {
  points: readonly (Ground & { along: number })[];
  /** 0 = solid; otherwise the pattern of the line, see the shader. */
  pattern: RibbonPattern;
  color: string;
};

export type RibbonPattern = "solid" | "long" | "short" | "dark" | "longDark" | "shortDark";

const PATTERN_ID: Record<RibbonPattern, number> = { solid: 0, long: 1, short: 2, dark: 3, longDark: 4, shortDark: 5 };

const vertexShader = /* glsl */ `
${COMMON}
const float NIGHT_WIDTH = ${ROUTE_LOOK.night.width.toFixed(2)};
in vec3 aTangent;
in vec4 aColor; // rgb, pattern
in vec2 aLine;  // side, distance along
uniform vec2 uViewport;
uniform float uWidth;
uniform float uLane;
uniform float uPull;
uniform float uFocus; // distance to the middle of the picture
out vec3 vWorld;
out vec2 vLine;
flat out vec4 vColor;
out float vFull;
out float vNarrow;

void main() {
  vec3 toEye = uCamera - position;
  float d = length(toEye);
  // Coarser ground far away may stand a little higher than the line was laid: the line rises with the distance.
  vec3 world = position + toEye * uPull + vec3(0.0, 0.006 * d * uPull / 0.015, 0.0);
  vWorld = position;
  vColor = aColor;
  vec4 a = projectionMatrix * viewMatrix * vec4(world, 1.0);
  vec4 b = projectionMatrix * viewMatrix * vec4(world + aTangent * d * 0.01, 1.0);
  vec2 dir = (b.xy / max(b.w, 1e-4) - a.xy / max(a.w, 1e-4)) * uViewport;
  dir = length(dir) > 1e-5 ? normalize(dir) : vec2(1.0, 0.0);
  vec2 normal = vec2(dir.y, -dir.x);
  // Far behind the middle of the picture the line gets thinner, as a real road would.
  float narrow = clamp(pow(uFocus * 1.7 / d, 0.65), 0.30, 1.0);
  vNarrow = narrow;
  vFull = (aColor.a > 2.5 ? max(uWidth, NIGHT_WIDTH) : uWidth) * narrow;
  float half_ = vFull * 0.5 + 1.0;
  vLine = vec2(aLine.x * half_, aLine.y);
  a.xy += normal * (aLine.x * half_ + uLane * narrow) * 2.0 / uViewport * a.w;
  gl_Position = a;
}
`;

const { night } = ROUTE_LOOK;
const LOOK = /* glsl */ `
const float GAP = ${ROUTE_LOOK.gap.toFixed(3)};
const float NIGHT_WIDTH = ${night.width.toFixed(2)};
const float NIGHT_EDGE = ${night.edge.toFixed(2)};
const float NIGHT_OPACITY = ${night.insideOpacity.toFixed(3)};
const vec3 NIGHT_INSIDE = ${glslColor(night.inside)};
const vec3 NIGHT_COLOR = ${glslColor(night.color)};
`;

const fragmentShader = /* glsl */ `
${COMMON}
${AIR}
${LOOK}
uniform float uDash;     // kilometres per unit of the pattern
uniform float uOpacity;
uniform float uLit;      // 0 = keeps its colour at night, 1 = lit like the ground
in vec3 vWorld;
in vec2 vLine;
flat in vec4 vColor;
in float vFull;
in float vNarrow;
out vec4 outColor;

void main() {
  float px = abs(vLine.x);
  int pattern = int(vColor.a + 0.5);
  bool night = pattern >= 3;
  float edge = vFull * 0.5;
  float alpha = 1.0 - smoothstep(edge - 0.6, edge + 0.6, px);
  float u = vLine.y / uDash;
  float aa = fwidth(u);
  int dash = pattern % 3;
  // Between the dashes the line gets weaker but stays a line.
  float ink = 1.0;
  if (dash == 1) ink = mix(GAP, 1.0, smoothstep(0.0, aa, abs(fract(u / 5.5) - 0.5) * 5.5 - 0.75));
  if (dash == 2) ink = mix(GAP, 1.0, smoothstep(0.0, aa, abs(fract(u / 3.0) - 0.5) * 3.0 - 0.75));
  // Far away the dashes are closer than pixels: a plain line instead of a comb.
  ink = mix(0.8, ink, smoothstep(0.80, 0.42, aa));
  vec3 color = vColor.rgb;
  if (night) {
    // Driven in the dark: two thin edges around a dark middle.
    float inner = 1.0 - smoothstep(edge - NIGHT_EDGE * vNarrow - 0.4, edge - NIGHT_EDGE * vNarrow + 0.4, px);
    color = mix(NIGHT_COLOR, NIGHT_INSIDE, inner);
    alpha *= mix(1.0, NIGHT_OPACITY, inner);
  } else {
    alpha *= ink;
  }
  if (alpha < 0.01) discard;
  vec3 light = clamp(uSun * max(uSunDir.y, 0.12) + uSkyLight, 0.12, 1.5);
  // The route keeps the colour of its day, as in the legend; the network is part of the landscape.
  vec3 screen = mix(encode(color), toScreen(throughAir(color * light, vWorld)), uLit);
  outColor = vec4(screen, alpha * uOpacity);
}
`;

export type Ribbon = {
  mesh: Mesh;
  setWidth: (px: number) => void;
  setDash: (km: number) => void;
  dispose: () => void;
};

export function buildRibbon(
  lines: readonly RibbonLine[],
  heightAt: (x: number, z: number) => number,
  shared: Uniforms,
  options: { width: number; lane: number; opacity: number; lit: number; pull: number; order: number; behind?: boolean },
): Ribbon {
  const count = lines.reduce((sum, line) => sum + line.points.length, 0);
  const segments = lines.reduce((sum, line) => sum + Math.max(0, line.points.length - 1), 0);
  const positions = new Float32Array(count * 6);
  const tangents = new Float32Array(count * 6);
  const colors = new Float32Array(count * 8);
  const along = new Float32Array(count * 4);
  const index = new Uint32Array(segments * 6);
  let v = 0;
  let i = 0;
  for (const line of lines) {
    const [r, g, b] = linear(line.color);
    const world = line.points.map((point) => ({ ...point, y: heightAt(point.x, point.z) + LIFT_KM }));
    world.forEach((point, k) => {
      const before = world[Math.max(0, k - 1)];
      const after = world[Math.min(world.length - 1, k + 1)];
      const length = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) || 1;
      for (const side of [-1, 1]) {
        positions.set([point.x, point.y, point.z], v * 3);
        tangents.set([(after.x - before.x) / length, (after.y - before.y) / length, (after.z - before.z) / length], v * 3);
        colors.set([r, g, b, PATTERN_ID[line.pattern]], v * 4);
        along.set([side, point.along], v * 2);
        v += 1;
      }
      if (k === 0) return;
      index.set([v - 4, v - 3, v - 2, v - 2, v - 3, v - 1], i);
      i += 6;
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aTangent", new BufferAttribute(tangents, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 4));
  geometry.setAttribute("aLine", new BufferAttribute(along, 2));
  geometry.setIndex(new BufferAttribute(index, 1));
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    uniforms: {
      ...shared,
      uWidth: { value: options.width },
      uLane: { value: options.lane },
      uPull: { value: options.pull },
      uDash: { value: 1 },
      uOpacity: { value: options.opacity },
      uLit: { value: options.lit },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    // The part of a route behind a ridge, so that it does not look broken.
    depthFunc: options.behind === true ? GreaterDepth : LessEqualDepth,
    blending: NormalBlending,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = options.order;
  return {
    mesh,
    setWidth: (px) => {
      material.uniforms.uWidth.value = px;
    },
    setDash: (km) => {
      material.uniforms.uDash.value = km;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
