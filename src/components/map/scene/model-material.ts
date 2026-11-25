/** One shader for every model: the kinds of surface of assets/models/lib.py, in the light of the scene. */
import { GLSL3, Matrix3, ShaderMaterial, Vector3, type IUniform } from "three";
import { AIR, COMMON, GROUND_COLOR, glslColor, LIT, MODEL_SHADOW, PAD_WEIGHT } from "./glsl";
import type { Uniforms } from "./terrain-mesh";

export type ModelUniforms = {
  /** Kilometres per unit of the file. */
  uUnit: IUniform<number>;
  uScale: IUniform<number>;
  uPlace: IUniform<Vector3>;
  /** Orientation of a rigid model; turn around the vertical of a place. */
  uTilt: IUniform<Matrix3>;
  uYaw: IUniform<number>;
  uRadius: IUniform<number>;
  uGrow: IUniform<number>;
  /** 1 = the model has its own ground, 0 = it stands on the terrain. */
  uOwnGround: IUniform<number>;
  /** 1 = the model digs into the ground, so the shadows and the sky share of the terrain do not hold inside it. */
  uOwnShade: IUniform<number>;
  /** Height of the water of a lake above the place, kilometres. */
  uLevel: IUniform<number>;
  /** Which rock the layers are made of, see ROCKS. */
  uRock: IUniform<number>;
};

export function modelUniforms(): ModelUniforms {
  return {
    uUnit: { value: 1 },
    uScale: { value: 1 },
    uPlace: { value: new Vector3() },
    uTilt: { value: new Matrix3() },
    uYaw: { value: 0 },
    uRadius: { value: 1 },
    uGrow: { value: 1 },
    uOwnGround: { value: 1 },
    uOwnShade: { value: 0 },
    uLevel: { value: 0 },
    uRock: { value: 0 },
  };
}

const TRANSFORM = /* glsl */ `
#ifdef FOREST
in vec4 aTree; // place in the model and size, kilometres
#else
in vec4 aAnchor;
#endif
in vec4 aTint;
uniform float uUnit;
uniform float uScale;
uniform vec3 uPlace;
uniform mat3 uTilt;
uniform float uYaw;
uniform float uRadius;
uniform float uGrow;
uniform float uOwnGround;
${PAD_WEIGHT}

vec2 turned(vec2 v) {
  float c = cos(uYaw);
  float s = sin(uYaw);
  return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}

// Point of the model in the scene; local = kilometres from its middle.
vec3 placed(out vec3 local) {
#ifdef FOREST
  vec3 anchor = aTree.xyz;
  float spin = fract(sin(dot(aTree.xz, vec2(127.1, 311.7))) * 43758.5453) * 6.2831;
  // No two trees are alike: some are slim, some are broad.
  float slim = 0.82 + 0.36 * fract(spin * 5.7);
  vec3 offset = vec3(cos(spin) * position.x - sin(spin) * position.z, position.y, sin(spin) * position.x + cos(spin) * position.z) * uUnit * aTree.w;
  offset.xz *= slim;
#else
  vec3 anchor = aAnchor.xyz * uUnit;
  vec3 offset = position * uUnit - anchor;
#endif
  local = anchor + offset;
#ifdef RIGID
  return uPlace + uTilt * (local * uScale);
#else
  vec2 xz = uPlace.xz + turned(anchor.xz) * uScale;
  float natural = toY(textureLod(uHeights, groundUv(xz), 0.0).r) + 0.004 + anchor.y * uScale * (1.0 - uOwnGround);
  float y = mix(natural, uPlace.y + anchor.y * uScale, padWeight(length(anchor.xz) / uRadius) * uGrow * uOwnGround);
  vec2 side = turned(offset.xz) * uScale;
  return vec3(xz.x + side.x, y + offset.y * uScale * uGrow, xz.y + side.y);
#endif
}
`;

const vertexShader = /* glsl */ `
${COMMON}
${TRANSFORM}
out vec3 vWorld;
out vec3 vLocal;
out vec3 vNormal;
out vec3 vTint;
out vec2 vBlend;
flat out int vKind;

void main() {
  vec3 local;
  vec3 world = placed(local);
  vBlend = aTint.gb;
  vWorld = world;
  vLocal = local;
#ifdef RIGID
  vNormal = uTilt * normal;
#else
  vec2 n = turned(normal.xz);
  vNormal = vec3(n.x, normal.y, n.y);
#endif
  vTint = aTint.rgb * aTint.rgb * (aTint.rgb * 0.305306 + 0.682171) + aTint.rgb * 0.012523;
  vKind = int(aTint.a * 255.0 + 0.5);
#ifdef FOREST
  float tone = fract(sin(dot(aTree.xz, vec2(269.5, 183.3))) * 43758.5453);
  vec3 leaf = mix(${glslColor("#1f3529")}, ${glslColor("#324a35")}, tone * tone);
  leaf = mix(leaf, ${glslColor("#2c4240")}, step(0.75, fract(tone * 7.1)) * 0.7);
  vTint *= leaf * 2.8;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${COMMON}
${AIR}
${GROUND_COLOR}
${LIT}
${MODEL_SHADOW}
uniform float uRadius;
uniform float uOwnShade;
uniform float uLevel;
uniform int uRock;
in vec3 vWorld;
in vec3 vLocal;
in vec3 vNormal;
in vec3 vTint;
in vec2 vBlend;
flat in int vKind;
out vec4 outColor;

// Layers of the rock, bottom to top: beds of different hardness and colour, a little bent, with thin pale seams.
// The noise texture is read along a line, so far away the beds melt together instead of flickering.
vec3 strata(float y, vec2 xz, out float seam) {
  float bend = (texture(uNoise, xz * 0.22).x - 0.5) * 0.030;
  float v = y + bend;
  float thin = texture(uNoise, vec2(0.61 + xz.y * 0.02, v * 4.1)).w;
  float hair = texture(uNoise, vec2(0.29, v * 11.0)).w;
  seam = smoothstep(0.40, 0.28, thin);
  vec3 rock;
  if (uRock == 1) {
    // Aktau: wide beds of chalk, brick, ochre and grey-green clay.
    float beds = texture(uNoise, vec2(0.37 + xz.x * 0.006, v * 0.95)).x;
    rock = mix(${glslColor("#69433a")}, ${glslColor("#94734f")}, smoothstep(0.26, 0.42, beds));
    rock = mix(rock, ${glslColor("#b3a891")}, smoothstep(0.44, 0.56, beds));
    rock = mix(rock, ${glslColor("#8a8a78")}, smoothstep(0.64, 0.74, beds));
    rock = mix(rock, ${glslColor("#7c4f43")}, smoothstep(0.66, 0.76, thin) * 0.45);
  } else if (uRock == 2) {
    // Moon canyon: pale clay, cream to mauve grey.
    float beds = texture(uNoise, vec2(0.71 + xz.x * 0.008, v * 1.2)).x;
    rock = mix(${glslColor("#6b625e")}, ${glslColor("#8f8474")}, smoothstep(0.28, 0.55, beds));
    rock = mix(rock, ${glslColor("#a89b86")}, smoothstep(0.58, 0.76, beds));
    rock = mix(rock, ${glslColor("#85706b")}, smoothstep(0.66, 0.78, thin) * 0.4);
  } else if (uRock == 3) {
    // Black canyon: dark volcanic rock with rusty seams.
    float beds = texture(uNoise, vec2(0.49 + xz.x * 0.01, v * 1.5)).x;
    rock = mix(${glslColor("#2f2b29")}, ${glslColor("#4a4039")}, smoothstep(0.25, 0.65, beds));
    rock = mix(rock, ${glslColor("#6a4c38")}, smoothstep(0.66, 0.80, thin) * 0.5);
  } else {
    // Charyn: red sandstone.
    float beds = texture(uNoise, vec2(0.13 + xz.x * 0.01, v * 1.35)).x;
    rock = mix(${glslColor("#673425")}, ${glslColor("#884c36")}, smoothstep(0.25, 0.60, beds));
    rock = mix(rock, ${glslColor("#a06d4c")}, smoothstep(0.58, 0.78, beds) * 0.75);
    rock = mix(rock, ${glslColor("#c9a480")}, smoothstep(0.64, 0.78, thin) * 0.24);
  }
  rock *= 0.86 + 0.28 * hair;
  return rock * (1.0 - 0.24 * seam);
}

// What a lake mirrors: the slopes around it, found on the same heights, and the sky above them.
vec3 mirrored(vec3 from, vec3 dir) {
  vec3 sky = airColor(vec3(dir.x, max(dir.y, 0.02), dir.z));
#if GULLIES > 0
  // Past the lake itself: its level in the elevation data is a metre off here and there.
  float t = 0.10;
  from.y += 0.012;
  for (int i = 0; i < 22; i++) {
    vec3 p = from + dir * t;
    float ground = toY(textureLod(uHeights, groundUv(p.xz), 0.0).r);
    if (p.y < ground) {
      Surface g = groundSurface(vec3(p.x, ground, p.z), 40.0);
      return lit(g.albedo, g.normal, g.sky, g.sun);
    }
    t *= 1.2;
  }
#endif
  return sky * 0.75;
}

void main() {
  float d = distance(vWorld, uCamera);
  vec3 n = normalize(vNormal);
  float plateauBias = vKind == 2 ? vBlend.x : 0.0;
  float sunVisible = modelShadow(vWorld + n * uRadius * (0.003 + 0.011 * plateauBias));
  // Nothing stands above the plateau, so the only shadow on it would be its own facets.
  sunVisible = mix(sunVisible, 1.0, smoothstep(0.8, 0.98, plateauBias));
  vec3 tint = vTint;
  vec3 color;

#ifdef RIGID
  sunVisible *= texture(uShade, groundUv(vWorld.xz)).r;
  color = lit(tint, n, 1.0, sunVisible);
#else
  float r = length(vLocal.xz) / uRadius;
  Surface s = groundSurface(vWorld, d);
  // The shadow of the mountains and the share of the sky are known for the terrain, not for a canyon of the model.
  float inside = uOwnShade * (1.0 - smoothstep(0.74, 0.97, r));
  sunVisible *= mix(s.sun, 1.0, inside);
  float sky = mix(s.sky, 1.0, inside);
  if (vKind == 1) {
    // Stone, plaster, wood and tin are never one flat colour.
    vec2 side_ = abs(n.y) > 0.6 ? vLocal.xz : vec2(vLocal.x + vLocal.z, vLocal.y * 1.4);
    float wear = texture(uNoise, side_ * 15.0).x * 0.6 + texture(uNoise, side_ * 47.0 + 0.3).w * 0.4;
    tint *= 1.0 + (wear - 0.5) * 0.34 * uDetail;
  }
  if (vKind == 8) {
    tint = s.albedo;
    n = normalize(mix(n, s.normal, smoothstep(0.60, 0.90, r)));
  } else if (vKind == 9) {
    // Shore of a lake: gravel where the ground comes down to the water, darker where it is wet.
    vec4 grain = texture(uNoise, vLocal.xz * 5.3);
    float above = vLocal.y - uLevel;
    vec3 gravel = mix(${glslColor("#45453f")}, ${glslColor("#63625a")}, grain.x) * (0.78 + 0.44 * texture(uGrain, vLocal.xz * 14.0).a);
    float shore = smoothstep(0.020, 0.007, above + (grain.x - 0.5) * 0.012) * smoothstep(0.05, 0.5, vBlend.x);
    gravel *= mix(0.55, 1.0, smoothstep(0.0, 0.006, above));
    tint = mix(s.albedo, gravel, shore) * mix(1.0, vTint.r, 0.75);
    n = normalize(mix(n, s.normal, smoothstep(0.60, 0.90, r) * (1.0 - shore)));
  } else if (vKind == 10) {
    // Dune: fine wind ripples across the slope, the crest a little paler.
    vec4 grain = texture(uNoise, vLocal.xz * 2.3);
    float wave = vLocal.x * 330.0 + vLocal.z * 150.0 + (grain.x - 0.5) * 9.0;
    float close = uDetail * (1.0 - smoothstep(2.0, 7.0, d));
    vec3 sand = mix(${glslColor("#76644a")}, ${glslColor("#917c5b")}, smoothstep(0.2, 0.9, n.y) * 0.6 + grain.x * 0.4);
    float share = smoothstep(0.12, 0.88, vBlend.x + (grain.x - 0.5) * 0.12);
    n = normalize(n + vec3(cos(wave), 0.0, cos(wave) * 0.46) * 0.055 * close);
    tint = mix(s.albedo, sand * (0.98 + 0.04 * sin(wave) * close), share) * mix(1.0, vTint.r, 0.6);
    n = normalize(mix(n, s.normal, (1.0 - share) * smoothstep(0.5, 0.9, r)));
  } else if (vKind == 0 || vKind == 2) {
    vec4 grain = texture(uNoise, vLocal.xz * 3.1 + vLocal.y * 2.3);
    float fade = smoothstep(0.66, 0.86, r + (grain.x - 0.5) * 0.04);
    if (vKind == 2) {
      float seam;
      // Clay hills show their layers on every slope, cliffs only where they are steep.
      float flat_ = uRock == 1 || uRock == 2 ? smoothstep(0.90, 0.99, n.y) * 0.6 : smoothstep(0.50, 0.86, n.y);
      vec3 rock = strata(vLocal.y, vLocal.xz, seam);
      // Water and wind draw lines down the rock.
      vec2 face = vec2(vLocal.x - vLocal.z, vLocal.x + vLocal.z);
      float streak = texture(uNoise, vec2(dot(face, n.zx) * 3.4 + face.y, vLocal.y * 0.7)).x;
      vec2 rough = texture(uNoise, vec2(face.x * 3.2, vLocal.y * 2.4)).yz - 0.5;
      rock *= 0.80 + 0.40 * streak;
      n = normalize(n + vec3(rough.x, rough.y * 0.5 - seam * 0.35, -rough.x) * 0.55 * uDetail * (1.0 - flat_));
#if GULLIES > 0
      if (uRock == 1 || uRock == 2) {
        // Rain cuts small rills straight down the clay.
        vec2 fall = n.xz;
        vec2 across = vec2(-fall.y, fall.x) / max(length(fall), 0.05);
        vec3 rill = gullies(vLocal.xz * 9.0, across * 1.2);
        n = normalize(n - vec3(rill.y, 0.0, rill.z) * 0.22 * smoothstep(0.08, 0.35, length(fall)));
        rock *= 1.0 + rill.x * 0.10;
      }
#endif
      // Where the rock lies flat there is rubble and dust instead of layers.
      vec3 dust = mix(${glslColor("#5f4636")}, ${glslColor("#7c6049")}, grain.x);
      rock = mix(rock, mix(dust, s.albedo, 0.7), flat_ * 0.92);
      vec3 sand = mix(${glslColor("#6f5a43")}, ${glslColor("#8f7657")}, texture(uNoise, vLocal.xz * 1.3).x);
      float plateau = smoothstep(0.40, 0.60, vBlend.x + (grain.x - 0.5) * 0.7 + (streak - 0.5) * 0.3);
      float floor_ = smoothstep(0.2, 0.8, vBlend.y + (grain.x - 0.5) * 0.4);
      rock = mix(rock, sand, floor_);
      tint = mix(rock, s.albedo, plateau) * vTint.r;
    }
    tint *= 1.0 + (grain.w - 0.5) * 0.24;
    tint = mix(tint, s.albedo, fade);
    n = normalize(mix(n, s.normal, fade));
  }
  color = lit(tint, n, sky, sunVisible) + tint * headlights(vWorld, n);
#endif

  vec3 view = normalize(vWorld - uCamera);
  if (vKind == 4) {
    vec3 ripple = texture(uNoise, vLocal.xz * 6.0).yzw - 0.5;
    vec3 fineRipple = texture(uNoise, vLocal.xz * 21.0 + 0.4).yzw - 0.5;
    vec3 nn = normalize(vec3(ripple.x * 0.035 + fineRipple.x * 0.03, 1.0, ripple.y * 0.035 + fineRipple.y * 0.03));
    vec3 mirror = reflect(view, nn);
    float facing = max(dot(-view, nn), 0.0);
    float fresnel = 0.05 + 0.75 * pow(1.0 - facing, 4.0);
    // The light that comes back out of the water is the colour of the lake; its surface mirrors the valley.
    color = mix(color * 0.5, mirrored(vWorld, mirror), fresnel);
    color += uSun * pow(max(dot(mirror, uSunTrue), 0.0), 320.0) * 0.12 * sunVisible;
  }
  if (vKind == 3) {
    vec3 mirror = reflect(view, n);
    float fresnel = 0.035 + 0.75 * pow(1.0 - max(dot(-view, n), 0.0), 5.0);
    vec3 seen = mix(uGroundLight * 0.25, airColor(vec3(mirror.x, abs(mirror.y) + 0.02, mirror.z)), smoothstep(-0.15, 0.1, mirror.y));
    color = mix(color, seen, fresnel);
    color += uSun * pow(max(dot(mirror, uSunTrue), 0.0), 70.0) * 0.35 * sunVisible;
  }
  if (vKind == 5) color += vTint * mix(0.25, 3.2, uNight);
  if (vKind == 11) {
    vec3 mirror = reflect(view, n);
    vec3 glass = mix(vec3(0.012, 0.016, 0.02) + color * 0.06, airColor(vec3(mirror.x, abs(mirror.y) + 0.1, mirror.z)), 0.12);
    color = mix(glass, vTint * vec3(1.0, 0.86, 0.66) * 0.85, smoothstep(0.1, 0.6, uNight));
  }
  if (vKind == 6) color += vTint * uSun * 0.10 * pow(max(dot(view, uSunDir), 0.0), 2.0) * sunVisible;

  outColor = vec4(toScreen(throughAir(color, vWorld)), 1.0);
}
`;

const depthVertex = /* glsl */ `
${COMMON}
${TRANSFORM}
void main() {
  vec3 local;
  vec3 world = placed(local);
#ifndef RIGID
  #ifdef FOREST
  float out_ = length(aTree.xz) / uRadius;
  #else
  float out_ = length(aAnchor.xz) * uUnit / uRadius;
  #endif
  // The rim lies on the terrain: as a caster it would only speckle it.
  #ifndef FOREST
  world.y -= 0.08 * uRadius * smoothstep(0.70, 0.86, out_);
  #endif
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export type ModelVariant = "place" | "rigid" | "forest";

export function modelMaterials(shared: Uniforms, own: ModelUniforms, variant: ModelVariant, gullies: number) {
  const uniforms = { ...shared, ...own };
  const defines: Record<string, number> = { GULLIES: gullies, ...(variant === "rigid" ? { RIGID: 1 } : variant === "forest" ? { FOREST: 1 } : {}) };
  const color = new ShaderMaterial({ glslVersion: GLSL3, uniforms, defines, vertexShader, fragmentShader });
  const depth = new ShaderMaterial({
    glslVersion: GLSL3,
    uniforms,
    defines,
    vertexShader: depthVertex,
    fragmentShader: "precision highp float; out vec4 c; void main() { c = vec4(1.0); }",
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  return { color, depth };
}
