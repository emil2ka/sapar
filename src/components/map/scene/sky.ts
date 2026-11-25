import { GLSL3, Matrix4, Mesh, ShaderMaterial, type PerspectiveCamera } from "three";
import { fullscreenTriangle } from "./fullscreen";
import { AIR, COMMON } from "./glsl";
import type { Uniforms } from "./terrain-mesh";

const vertexShader = /* glsl */ `
uniform mat4 uRays;
out vec3 vRay;
void main() {
  vec4 far = uRays * vec4(position.xy, 1.0, 1.0);
  vRay = far.xyz / far.w;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
${COMMON}
${AIR}
in vec3 vRay;
out vec4 outColor;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 dir = normalize(vRay);
  vec3 color = airColor(dir);
  float sunward = dot(dir, uSunTrue);
  float above = smoothstep(-0.03, 0.02, uSunTrue.y);
  // Wide warm air around the sun and its disc. No bloom.
  color += uSun * (0.030 * pow(max(sunward, 0.0), 12.0) + 0.07 * pow(max(sunward, 0.0), 180.0)) * above;
  color += uSun * 2.2 * smoothstep(0.99988, 0.99993, sunward) * above;

  if (uNight > 0.35 && dir.y > 0.02) {
    vec3 cell = floor(dir * 190.0);
    float star = step(0.9972, hash(cell));
    vec3 local = fract(dir * 190.0) - 0.5;
    color += vec3(0.75, 0.8, 0.9) * star * smoothstep(0.32, 0.05, length(local)) * hash(cell + 7.0) * (uNight - 0.35) * 0.5 * smoothstep(0.02, 0.3, dir.y);
  }
  outColor = vec4(toScreen(dir.y > 0.0 ? color : aroundColor(dir)), 1.0);
}
`;

export class Sky {
  readonly mesh: Mesh;
  private readonly rays = new Matrix4();
  private readonly material: ShaderMaterial;

  constructor(shared: Uniforms) {
    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms: { ...shared, uRays: { value: this.rays } },
      vertexShader,
      fragmentShader,
      depthWrite: false,
      depthTest: true,
    });
    this.mesh = new Mesh(fullscreenTriangle(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  /** Rays from the camera only: the position would cost precision far away. */
  update(camera: PerspectiveCamera) {
    const rotation = new Matrix4().extractRotation(camera.matrixWorld);
    this.rays.copy(rotation).multiply(camera.projectionMatrixInverse);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
