/**
 * Shadows of the mountains, computed on the GPU from the same heights: from every point of the ground a ray
 * walks towards the sun. Redrawn only when the sun has moved.
 */
import { GLSL3, LinearFilter, RedFormat, ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget, type Vector3, type WebGLRenderer } from "three";
import { FullscreenPass } from "./fullscreen";
import { EXAGGERATION } from "./geo";
import { COMMON } from "./glsl";
import type { Uniforms } from "./terrain-mesh";

const fragmentShader = /* glsl */ `
${COMMON}
uniform vec2 uStep;     // uv per texel towards the sun
uniform float uRise;    // scene height per texel towards the sun
uniform float uPenumbra;
in vec2 vUv;
out vec4 outColor;

void main() {
  float start = toY(textureLod(uHeights, vUv, 0.0).r);
  float lit = 1.0;
  float t = 0.7;
  for (int i = 0; i < STEPS; i++) {
    vec2 p = vUv + uStep * t;
    if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) break;
    float ray = start + uRise * t + 0.004;
    float lod = max(0.0, log2(t * GROWTH));
    float ground = toY(textureLod(uHeights, p, lod).r);
    lit = min(lit, 0.5 + (ray - ground) / (uPenumbra * t));
    if (lit <= 0.0) break;
    t += max(0.55, t * GROWTH);
  }
  float s = clamp(lit, 0.0, 1.0);
  outColor = vec4(s * s * (3.0 - 2.0 * s), 0.0, 0.0, 1.0);
}
`;

const vertexShader = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Above this change the old shadows are in the wrong place. */
const JUMP_RAD = 0.06;

export class MountainShade {
  readonly target: WebGLRenderTarget;
  private readonly pass: FullscreenPass;
  private lastAzimuth = Number.NaN;
  private lastAltitude = Number.NaN;
  private readonly step = new Vector2();
  /** Strips of the picture still to be drawn for the current sun. */
  private strip: number;

  constructor(
    shared: Uniforms,
    private readonly size: { width: number; height: number; cellKm: number },
    scale: number,
    steps: number,
    /** A weak phone draws a small change of the sun in strips over several frames instead of one long frame. */
    private readonly strips: number,
  ) {
    this.strip = strips;
    this.target = new WebGLRenderTarget(Math.round(size.width * scale), Math.round(size.height * scale), {
      format: RedFormat,
      type: UnsignedByteType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    this.pass = new FullscreenPass(
      new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms: {
          uCamera: shared.uCamera,
          uRect: shared.uRect,
          uHeights: shared.uHeights,
          uDetail: shared.uDetail,
          uStep: { value: this.step },
          uRise: { value: 0 },
          uPenumbra: { value: 0 },
        },
        defines: { STEPS: steps, GROWTH: steps >= 100 ? "0.042" : steps >= 56 ? "0.08" : "0.14" },
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
      }),
    );
  }

  /**
   * `toLight` points at the light. Nothing is drawn while it has moved less than `degrees`. Returns true while strips are left for
   * the next frames.
   */
  update(renderer: WebGLRenderer, toLight: Vector3, degrees: number): boolean {
    if (this.strip < this.strips) {
      this.draw(renderer, this.strip, 1);
      this.strip += 1;
      return this.strip < this.strips;
    }
    const azimuth = Math.atan2(toLight.x, toLight.z);
    const altitude = Math.asin(toLight.y);
    const limit = (degrees * Math.PI) / 180;
    const moved = Math.max(Math.abs(azimuth - this.lastAzimuth) / 2, Math.abs(altitude - this.lastAltitude));
    // NaN before the first picture.
    if (moved < limit) return false;
    // The first picture and a jump of the slider come whole: strips of two different times would show.
    const small = moved < JUMP_RAD;
    this.lastAzimuth = azimuth;
    this.lastAltitude = altitude;
    const flat = Math.hypot(toLight.x, toLight.z);
    this.step.set(toLight.x / flat / this.size.width, toLight.z / flat / this.size.height);
    const { uniforms } = this.pass.material;
    uniforms.uRise.value = (toLight.y / flat) * this.size.cellKm;
    // The sun is half a degree wide; a little more, so that a low sun has soft edges on the plain.
    uniforms.uPenumbra.value = 0.02 * this.size.cellKm * (1 + 0.2 * EXAGGERATION);
    if (!small || this.strips === 1) {
      this.draw(renderer, 0, this.strips);
      return false;
    }
    this.draw(renderer, 0, 1);
    this.strip = 1;
    return true;
  }

  private draw(renderer: WebGLRenderer, from: number, count: number) {
    const { target, strips } = this;
    const y0 = Math.floor((target.height * from) / strips);
    const y1 = Math.floor((target.height * (from + count)) / strips);
    target.scissor.set(0, y0, target.width, y1 - y0);
    target.scissorTest = count < strips;
    this.pass.render(renderer, target);
  }

  /** After a lost context the picture is gone. */
  invalidate() {
    this.lastAzimuth = Number.NaN;
    this.strip = this.strips;
  }

  dispose() {
    this.target.dispose();
    this.pass.dispose();
  }
}
