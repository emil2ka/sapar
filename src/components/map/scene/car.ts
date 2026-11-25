/** The traveller's car on the road: always the same size on the screen, standing on the slope, with headlights at night. */
import { Matrix3, Mesh, Vector3, type ShaderMaterial } from "three";
import type { Ground } from "./geo";
import { loadGlb } from "./glb";
import { modelMaterials, modelUniforms, type ModelUniforms } from "./model-material";
import { MODELS_URL } from "./place-models";
import type { Stage, ShadowSubject } from "./stage";

const LENGTH_M = 4.6;
const PIXELS = 50;
const FAR_PIXELS = 34;
/** Bigger than this the car is a sign on the map, not an object on a slope. */
const TILT_LIMIT_KM = 1.2;

export type CarPose = Ground & { bearing: number };

export class Car {
  private pose: CarPose | null = null;
  private sizeKm = 0.1;
  private readonly place = new Vector3();
  private readonly forward = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly lamp = new Vector3();

  private constructor(
    private readonly stage: Stage,
    private readonly mesh: Mesh,
    private readonly caster: Mesh,
    private readonly uniforms: ModelUniforms,
    private color: ShaderMaterial,
    private depth: ShaderMaterial,
  ) {}

  static async create(stage: Stage): Promise<Car> {
    const { geometry, scale } = await loadGlb(`${MODELS_URL}/car.glb`);
    const uniforms = modelUniforms();
    uniforms.uUnit.value = scale * 0.001;
    const materials = modelMaterials(stage.shared, uniforms, "rigid", 0);
    const mesh = new Mesh(geometry, materials.color);
    const caster = new Mesh(geometry, materials.depth);
    for (const object of [mesh, caster]) {
      object.frustumCulled = false;
      object.visible = false;
    }
    // After the road lines, which write no depth: otherwise the route would run over the car.
    materials.color.transparent = true;
    mesh.renderOrder = 8;
    stage.scene.add(mesh);
    stage.casters.add(caster);
    return new Car(stage, mesh, caster, uniforms, materials.color, materials.depth);
  }

  set(pose: CarPose | null): void {
    this.pose = pose;
  }

  /** Call after the camera is aimed. */
  update(): void {
    const { pose, stage } = this;
    const visible = pose !== null;
    this.mesh.visible = visible;
    this.caster.visible = visible;
    if (pose === null) {
      stage.setLamp({ x: 0, y: 0, z: 0 }, this.forward.set(0, 0, -1), 0);
      return;
    }
    const at = (x: number, z: number) => stage.sampler.at(x, z);
    const ground = at(pose.x, pose.z);
    const eye = stage.camera.position;
    const distance = Math.hypot(eye.x - pose.x, eye.y - ground, eye.z - pose.z);
    const far = Math.min(1, Math.max(0, (Math.log(distance) - Math.log(30)) / (Math.log(200) - Math.log(30))));
    this.sizeKm = stage.kmPerPixel(distance) * (PIXELS + (FAR_PIXELS - PIXELS) * far);

    const a = (pose.bearing * Math.PI) / 180;
    const fx = Math.sin(a);
    const fz = -Math.cos(a);
    const reach = this.sizeKm * 0.35;
    const steady = Math.min(1, Math.max(0, 1 - (this.sizeKm - 0.3) / (TILT_LIMIT_KM - 0.3)));
    const rise = ((at(pose.x + fx * reach, pose.z + fz * reach) - at(pose.x - fx * reach, pose.z - fz * reach)) / (2 * reach)) * steady;
    const lean = ((at(pose.x - fz * reach, pose.z + fx * reach) - at(pose.x + fz * reach, pose.z - fx * reach)) / (2 * reach)) * steady;
    this.forward.set(fx, rise, fz).normalize();
    this.right.set(-fz, lean, fx).normalize();
    this.up.crossVectors(this.right, this.forward).normalize();
    this.right.crossVectors(this.forward, this.up).normalize();
    const { forward: f, right: r, up: u } = this;
    this.uniforms.uTilt.value.copy(new Matrix3().set(r.x, u.x, -f.x, r.y, u.y, -f.y, r.z, u.z, -f.z));
    this.uniforms.uScale.value = (this.sizeKm / LENGTH_M) * 1000;
    this.place.set(pose.x, ground + 0.004 + this.sizeKm * 0.01, pose.z);
    this.uniforms.uPlace.value.copy(this.place);

    const reachKm = stage.night > 0.05 ? this.sizeKm * 7 : 0;
    this.lamp.copy(this.place).addScaledVector(f, this.sizeKm * 0.45).addScaledVector(u, this.sizeKm * 0.2);
    stage.setLamp(this.lamp, this.forward.set(f.x, f.y - 0.04, f.z).normalize(), reachKm);
  }

  subject(): ShadowSubject | null {
    return this.pose === null ? null : { centre: this.place.clone(), radius: this.sizeKm * 0.95 };
  }

  dispose(): void {
    this.stage.scene.remove(this.mesh);
    this.stage.casters.remove(this.caster);
    this.mesh.geometry.dispose();
    this.color.dispose();
    this.depth.dispose();
  }
}
