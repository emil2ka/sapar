/**
 * Shader code shared by everything in the scene, so ground, roads, models and sky have the same light and the
 * same air. Heights and colours of the ground come from elevation only.
 */
import { EXAGGERATION } from "./geo";
import { MAX_PADS, PAD_DEPTH, PAD_FULL, PAD_RIM } from "./ground";
import { HEIGHT_BASE_M } from "./heights";
import { linear } from "./light";

/** A hex colour as a linear GLSL constant. */
export function glslColor(hex: string): string {
  return `vec3(${linear(hex)
    .map((value) => value.toFixed(5))
    .join(", ")})`;
}

const float = (value: number) => (Number.isInteger(value) ? `${value}.0` : String(value));

export const COMMON = /* glsl */ `
precision highp float;
precision highp sampler2D;
precision highp sampler2DShadow;

uniform vec3 uCamera;
uniform vec4 uRect; // min x, min z, 1 / width, 1 / depth
uniform sampler2D uHeights;
uniform float uDetail; // 0 = low tier, 1 = full

vec2 groundUv(vec2 xz) {
  return (xz - uRect.xy) * uRect.zw;
}

float toY(float stored) {
  return (stored + ${float(HEIGHT_BASE_M)}) * ${float(EXAGGERATION / 1000)};
}
`;

export const PADS = /* glsl */ `
uniform vec4 uPads[${MAX_PADS}]; // x, z, radius, grow
uniform int uPadCount;

// The terrain under a model sinks out of sight; the model brings its own ground up to the rim.
float padded(vec2 xz, float y) {
  for (int i = 0; i < uPadCount; i++) {
    vec4 pad = uPads[i];
    float r = distance(xz, pad.xy) / pad.z;
    if (r < ${float(PAD_RIM)}) y -= ${float(PAD_DEPTH)} * pad.z * pad.w * (1.0 - smoothstep(0.86, ${float(PAD_RIM)}, r));
  }
  return y;
}
`;

export const PAD_WEIGHT = /* glsl */ `
float padWeight(float r) {
  return 1.0 - smoothstep(${float(PAD_FULL)}, ${float(PAD_RIM)}, r);
}
`;

export const AIR = /* glsl */ `
uniform vec3 uSunDir;   // where the light comes from
uniform vec3 uSunTrue;  // where the sun really is, may be below the horizon
uniform vec3 uSun;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
uniform vec3 uHorizon;
uniform vec3 uHorizonSun;
uniform vec3 uZenith;
uniform float uNight;
uniform float uSaturation;
uniform float uAirDensity;

vec3 airColor(vec3 dir) {
  vec2 toSun = normalize(uSunTrue.xz);
  float side = 0.5 + 0.5 * dot(normalize(dir.xz + vec2(1e-5)), toSun);
  float up = max(dir.y, 0.0);
  vec3 horizon = mix(uHorizon, uHorizonSun, pow(side, 3.0) * exp(-up * 2.2));
  return mix(horizon, uZenith, 1.0 - exp(-up * 3.4));
}

// Around the region: a dark plain that goes on into the same air, so the land ends in mist and not in a cliff.
uniform vec3 uVoid;
vec3 aroundColor(vec3 dir) {
  float t = max(uCamera.y - 0.6, 0.05) / max(-dir.y, 1e-3);
  float depth = t * uAirDensity * 1.35;
  return mix(uVoid, airColor(vec3(dir.x, 0.03, dir.z)), 1.0 - exp(-depth * depth * depth * depth));
}

vec3 throughAir(vec3 color, vec3 world) {
  vec3 ray = world - uCamera;
  float d = length(ray);
  vec3 dir = ray / d;
  float depth = d * uAirDensity;
  // Air is thicker over the plain than over the ridges.
  float thick = mix(0.55, 1.0, exp(-max(world.y - 0.7, 0.0) * 0.45));
  float f = 1.0 - exp(-depth * depth * thick);
  vec3 air = airColor(vec3(dir.x, max(dir.y, 0.0) + 0.03, dir.z));
  // Looking down there is less sun in the air than along the horizon.
  air = mix(uHorizon, air, smoothstep(-0.55, 0.0, dir.y));
  return mix(color, air, f);
}

// Film curve: dark tones keep their weight, snow does not burn out.
vec3 film(vec3 c) {
  c = max(c, 0.0) * 1.12;
  return clamp((c * (c * 1.9 + 0.16)) / (c * (c * 1.78 + 0.62) + 0.16), 0.0, 1.0);
}

vec3 encode(vec3 c) {
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // Breaks the bands of a dark sky.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  return c + (grain - 0.5) / 255.0;
}

vec3 toScreen(vec3 color) {
  vec3 c = film(color);
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return encode(clamp(mix(vec3(grey), c, uSaturation), 0.0, 1.0));
}

// Sky from above, bounced light from below, and a brighter half of the sky on the side of the sun: that is what
// gives a slope its shape when the sun itself is behind a ridge.
vec3 hemisphere(vec3 n) {
  vec3 light = mix(uGroundLight, uSkyLight, 0.5 + 0.5 * n.y);
  float side = 0.5 + 0.5 * dot(n.xz, normalize(uSunTrue.xz));
  return light * mix(0.72, 1.28, side);
}
`;

/** Colour, normal and shade of the bare ground at a point. Also used where a model fades into the ground. */
export const GROUND_COLOR = /* glsl */ `
uniform sampler2D uNormals;
uniform sampler2D uMasks;   // share of the sky, water
uniform sampler2D uShade;   // shadows of the mountains
uniform sampler2D uNoise;   // value, d/dx, d/dz, fine value
uniform sampler2D uGrain;   // cells: way from the middle, random number, pebbles

struct Surface { vec3 albedo; vec3 normal; float sky; float sun; float water; };

vec3 slopeNormal(vec2 uv) {
  vec2 packed = texture(uNormals, uv).rg * 2.0 - 1.0;
  vec2 n = packed * abs(packed);
  return vec3(n.x, sqrt(max(1.0 - dot(n, n), 0.02)), n.y);
}

#if GULLIES > 0
vec2 hash2(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy) - 0.5;
}

// Runnels that follow the fall of the slope. Elevation has a point every 111 m; this is the texture of a slope
// below that, not geography. x = height, yz = its slope.
vec3 gullies(vec2 p, vec2 across) {
  vec2 cell = floor(p);
  vec2 f = p - cell;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 d = f - o - hash2(cell + o) * 0.8;
      float w = exp(-dot(d, d) * 2.2);
      float phase = dot(d, across) * 6.2831;
      sum += vec3(cos(phase), -sin(phase) * across) * w;
      total += w;
    }
  }
  return sum / total;
}
#endif

Surface groundSurface(vec3 world, float distanceKm) {
  Surface s;
  vec2 uv = groundUv(world.xz);
  vec3 n = slopeNormal(uv);
  vec2 masks = texture(uMasks, uv).rg;
  float metres = world.y * ${float(1000 / EXAGGERATION)};

  float steep = 1.0 - n.y;
  float broad = texture(uNoise, world.xz * 0.019).x - 0.5;
  vec4 patchy = texture(uNoise, world.xz * 0.16 + 0.21);
  vec4 fine = texture(uNoise, world.xz * 1.7 + 0.37);
  float near = uDetail * (1.0 - smoothstep(7.0, 22.0, distanceKm));
  float mottle = (patchy.x - 0.5) * 0.6 + broad * 0.8;

  float close = uDetail * (1.0 - smoothstep(2.5, 8.0, distanceKm));

  float carve = 0.0;
#if GULLIES > 0
  float reach = 1.0 - smoothstep(12.0, 42.0, distanceKm);
  if (reach > 0.0) {
    vec2 fall = n.xz;
    float tilt = smoothstep(0.02, 0.22, length(fall));
    vec2 across = vec2(-fall.y, fall.x) / max(length(fall), 0.02);
    vec2 warp = (patchy.yz - 0.5) * 0.35;
    vec3 g = gullies(world.xz * 3.4 + warp * 3.0, across * 1.05);
    #if GULLIES > 1
    vec2 bent = fall - g.yz * 0.05;
    vec2 across2 = vec2(-bent.y, bent.x) / max(length(bent), 0.02);
    vec3 g2 = gullies(world.xz * 8.5 + 11.0, across2 * 1.1);
    g += g2 * vec3(0.5, 0.75, 0.75) * (1.0 - smoothstep(6.0, 24.0, distanceKm));
    #endif
    n.xz -= g.yz * 0.13 * tilt * reach;
    carve = g.x * tilt * reach;
  }
#endif
  n.xz += (fine.yz - 0.5) * near * (0.035 + 0.22 * smoothstep(0.05, 0.4, steep)) + (patchy.yz - 0.5) * uDetail * 0.05;
  n = normalize(n);

  // Ridges are dry and pale, hollows hold soil and scrub: how the slope turns around the point.
  vec2 px = uRect.zw * 0.16;
  float bend = 0.0;
#if GULLIES > 0
  bend = (slopeNormal(uv + vec2(px.x, 0.0)).x - slopeNormal(uv - vec2(px.x, 0.0)).x) + (slopeNormal(uv + vec2(0.0, px.y)).z - slopeNormal(uv - vec2(0.0, px.y)).z);
  bend = clamp(bend * 3.2, -1.0, 1.0);
#endif

  float h = metres + mottle * 220.0;
  float north = -n.z; // slopes turned away from the sun keep forest and snow
  vec3 plain = mix(${glslColor("#575043")}, ${glslColor("#524c40")}, smoothstep(500.0, 1150.0, h));
  vec3 foothill = mix(${glslColor("#4f4d3d")}, ${glslColor("#3c4538")}, smoothstep(-0.05, 0.25, north));
  vec3 forest = mix(${glslColor("#454c3d")}, ${glslColor("#26362d")}, smoothstep(-0.02, 0.26, north + mottle * 0.35));
  vec3 meadow = ${glslColor("#414639")};
  vec3 rock = mix(${glslColor("#6a5142")}, mix(${glslColor("#57534a")}, ${glslColor("#4d4e50")}, smoothstep(2700.0, 3700.0, h)), smoothstep(1250.0, 1700.0, h));
  vec3 snow = ${glslColor("#cfd8dc")};

  vec3 albedo = mix(plain, foothill, smoothstep(1050.0, 1550.0, h));
  albedo = mix(albedo, forest, smoothstep(1450.0, 1850.0, h));
  albedo = mix(albedo, meadow, smoothstep(2650.0, 2950.0, h));
  albedo = mix(albedo, rock, smoothstep(3050.0, 3450.0, h));
  albedo = mix(albedo, rock * 0.9, smoothstep(mix(0.05, 0.15, smoothstep(1250.0, 1700.0, h)), 0.42, steep) * 0.75);
  float snowLine = 3640.0 - north * 420.0;
  float cover = smoothstep(snowLine - 140.0, snowLine + 240.0, metres + (fine.x - 0.5) * 240.0 * near + mottle * 240.0 - carve * 60.0);
  albedo = mix(albedo, snow, cover * (1.0 - 0.8 * smoothstep(0.32, 0.6, steep)));
  albedo *= 1.0 + bend * 0.30 + mottle * 0.34 + carve * 0.12 + (fine.w - 0.5) * 0.16 * near + (patchy.w - 0.5) * 0.14 * uDetail;

  // Spruce of the shaded slopes: crowns seen from above, lit like small domes.
  float wood = smoothstep(1500.0, 1800.0, h) * (1.0 - smoothstep(2500.0, 2800.0, h)) * smoothstep(0.02, 0.26, north + mottle * 0.35) * (1.0 - smoothstep(0.46, 0.66, steep));
  float crowns = wood * uDetail * (1.0 - smoothstep(6.0, 16.0, distanceKm));
  if (crowns > 0.01) {
    // Two sizes of crowns over each other, some missing, so that no pattern shows.
    vec4 big = texture(uGrain, world.xz * 4.3);
    vec4 small_ = texture(uGrain, world.xz * 6.7 + vec2(0.31, 0.57));
    vec2 wayA = big.xy * 2.0 - 1.0;
    vec2 wayB = small_.xy * 2.0 - 1.0;
    float a = step(0.22, big.z) * (1.0 - smoothstep(0.12, 0.46, length(wayA)));
    float b = step(0.30, small_.z) * (1.0 - smoothstep(0.10, 0.42, length(wayB)));
    float dome = max(a, b * 0.8);
    vec2 way = a > b * 0.8 ? wayA : wayB;
    vec3 crown = mix(${glslColor("#21342a")}, ${glslColor("#3b5442")}, fract(big.z * 5.3 + small_.z)) * mix(0.50, 1.15, dome);
    albedo = mix(albedo, crown, crowns * mix(0.72, 0.95, dome));
    n = normalize(n + vec3(way.x, 0.0, way.y) * crowns * 0.8 * dome);
  }

  // Dry ground up close: scrub with its small shadow, pebbles in between.
  if (close > 0.01) {
    float open_ = close * (1.0 - wood) * (1.0 - cover) * (1.0 - smoothstep(0.16, 0.40, steep)) * mix(1.0, 0.25, smoothstep(1250.0, 1650.0, h)) * (1.0 - smoothstep(2300.0, 2900.0, h));
    vec4 cell = texture(uGrain, world.xz * 7.1 + 0.37);
    vec2 way = cell.xy * 2.0 - 1.0;
    float there = step(0.52, cell.z + mottle * 0.7 + (patchy.x - 0.5) * 0.9);
    float size = mix(0.08, 0.23, fract(cell.z * 7.3));
    float tuft = there * (1.0 - smoothstep(size * 0.72, size, length(way)));
    float shade = there * (1.0 - smoothstep(size * 0.6, size * 1.25, length(way + uSunDir.xz / max(uSunDir.y, 0.25) * 0.11)));
    albedo *= 1.0 - shade * 0.34 * open_ * (1.0 - tuft);
    albedo = mix(albedo, mix(${glslColor("#38372a")}, ${glslColor("#4c4934")}, fract(cell.z * 3.7)), tuft * 0.7 * open_);
    n = normalize(n + vec3(way.x, 0.0, way.y) * tuft * open_ * 0.8);
    float pebbles = texture(uGrain, world.xz * 13.0).a;
    albedo *= 1.0 + (0.45 - pebbles) * 0.30 * close;
  }

  s.water = smoothstep(0.42, 0.58, masks.g);
  s.albedo = mix(albedo, ${glslColor("#132228")}, s.water);
  s.normal = normalize(mix(n, vec3(0.0, 1.0, 0.0), s.water));
  s.sky = mix(masks.r, 1.0, s.water);
  s.sun = texture(uShade, uv).r;
  return s;
}
`;

/** Full light on a surface. `sunVisible` includes the shadows of models. */
export const LIT = /* glsl */ `
uniform vec4 uLamp;     // headlights of the car: place, reach in kilometres (0 = off)
uniform vec3 uLampDir;

vec3 headlights(vec3 world, vec3 n) {
  if (uLamp.w <= 0.0) return vec3(0.0);
  vec3 ray = world - uLamp.xyz;
  float along = dot(ray, uLampDir) / uLamp.w;
  if (along <= 0.0 || along > 1.0) return vec3(0.0);
  float off = length(ray - uLampDir * dot(ray, uLampDir)) / uLamp.w;
  float beam = smoothstep(0.10 + along * 0.34, along * 0.12, off) * smoothstep(0.0, 0.06, along);
  return vec3(1.0, 0.86, 0.62) * beam * pow(1.0 - along, 1.6) * 2.6;
}

vec3 lit(vec3 albedo, vec3 n, float sky, float sunVisible) {
  float sunward = max(dot(n, uSunDir), 0.0);
  vec3 light = uSun * sunward * sunVisible;
  light += hemisphere(n) * mix(0.55, 1.0, sky * mix(sky, 1.0, 0.5));
  // Sunlit slopes throw a little of their light into the valley opposite.
  light += uSun * (0.025 + 0.06 * albedo) * (1.0 - sky);
  return albedo * light;
}
`;

/** Shadows of the models on everything: one small map around the place in view. */
export const MODEL_SHADOW = /* glsl */ `
uniform mat4 uShadowMatrix;
uniform sampler2DShadow uShadowMap;
uniform float uShadowOn;

float modelShadow(vec3 world) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 p = uShadowMatrix * vec4(world, 1.0);
  vec3 c = p.xyz / p.w * 0.5 + 0.5;
  vec2 edge = abs(c.xy - 0.5);
  if (max(edge.x, edge.y) > 0.498 || c.z > 1.0) return 1.0;
  float texel = 1.0 / float(textureSize(uShadowMap, 0).x);
  float sum = 0.0;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++)
      sum += texture(uShadowMap, vec3(c.xy + vec2(x, y) * texel, c.z - 0.0012));
  float fade = smoothstep(0.42, 0.498, max(edge.x, edge.y));
  return mix(sum / 9.0, 1.0, fade);
}
`;
