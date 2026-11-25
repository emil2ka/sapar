/** Renderer, ground, sky and light. Knows nothing about plans or people. */
import { Frustum, Matrix4, PerspectiveCamera, Scene, Vector2, Vector3, Vector4, WebGLRenderer } from "three";
import { MAP_COLORS } from "../palette";
import type { Size } from "../camera";
import { EXAGGERATION, toSceneY } from "./geo";
import { GroundSampler, MAX_PADS, type Pad } from "./ground";
import { lightAt, lightDirection, linear, type Rgb } from "./light";
import { ModelShadow } from "./model-shadow";
import { MountainShade } from "./mountain-shade";
import { Quadtree, type Plane } from "./quadtree";
import { QUALITY, type Quality, type Tier } from "./quality";
import { fovFor, kmPerPixel, type Eye } from "./rig";
import { Sky } from "./sky";
import { buildGround, grainTexture, noiseTexture, terrainTextures, type Uniforms } from "./terrain-mesh";
import type { Terrain } from "./terrain-load";

export type ShadowSubject = { centre: Vector3; radius: number };
export type View = { eye: Eye; look: Eye; bearing: number; pitch: number; distance: number };

/** Below the horizon less than this the models still have a direction of light to cast a shadow from. */
const SHADOW_ALTITUDE = -4;

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly shared: Uniforms;
  readonly scene = new Scene();
  readonly casters = new Scene();
  readonly sampler: GroundSampler;
  readonly camera = new PerspectiveCamera(36, 1, 0.1, 1000);
  quality: Quality;

  private readonly textures: ReturnType<typeof terrainTextures>;
  private readonly noise = noiseTexture();
  private readonly grain = grainTexture();
  private readonly quadtree: Quadtree;
  private readonly sky: Sky;
  private ground: ReturnType<typeof buildGround>;
  private shade: MountainShade;
  private shadow: ModelShadow;
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly planes: Plane[] = [];
  private readonly corner = new Vector3();
  private size: Size = { width: 1, height: 1 };
  private altitude = 20;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly terrain: Terrain,
    tier: Tier,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    this.quality = QUALITY[tier];
    this.sampler = new GroundSampler(terrain);
    this.quadtree = new Quadtree({ ...terrain, toY: toSceneY });
    this.textures = terrainTextures(terrain, Math.min(this.quality.anisotropy, this.renderer.capabilities.getMaxAnisotropy()));
    const { rect } = terrain;
    const vector = () => ({ value: new Vector3() });
    this.shared = {
      uCamera: vector(),
      uRect: { value: new Vector4(rect.minX, rect.minZ, 1 / rect.width, 1 / rect.depth) },
      uHeights: { value: this.textures.heights },
      uNormals: { value: this.textures.normals },
      uMasks: { value: this.textures.masks },
      uNoise: { value: this.noise },
      uGrain: { value: this.grain },
      uShade: { value: null },
      uDetail: { value: this.quality.detail },
      uPads: { value: Array.from({ length: MAX_PADS }, () => new Vector4()) },
      uPadCount: { value: 0 },
      uSunDir: vector(),
      uSunTrue: vector(),
      uSun: vector(),
      uSkyLight: vector(),
      uGroundLight: vector(),
      uHorizon: vector(),
      uHorizonSun: vector(),
      uZenith: vector(),
      uNight: { value: 0 },
      uSaturation: { value: 1 },
      uAirDensity: { value: 0 },
      uContours: { value: 0 },
      uVoid: { value: new Vector3(...linear(MAP_COLORS.ground)) },
      uShadowMatrix: { value: new Matrix4() },
      uShadowMap: { value: null },
      uShadowOn: { value: 0 },
      uLamp: { value: new Vector4() },
      uLampDir: { value: new Vector3(0, 0, -1) },
      uViewport: { value: new Vector2(1, 1) },
      uFocus: { value: 10 },
      uCells: { value: this.quality.cells },
      uRange0: { value: 0 },
    };
    this.ground = buildGround(this.shared, this.quality.cells, this.quality.gullies);
    this.shade = this.newShade();
    this.shadow = new ModelShadow(this.shared, Math.max(1, this.quality.modelShadow));
    this.sky = new Sky(this.shared);
    this.scene.add(this.ground.mesh, this.sky.mesh);
  }

  private newShade(): MountainShade {
    const { shadeScale, shadeSteps, shadeStrips } = this.quality;
    const shade = new MountainShade(this.shared, this.terrain, shadeScale, shadeSteps, shadeStrips);
    this.shared.uShade.value = shade.target.texture;
    return shade;
  }

  setTier(tier: Tier): void {
    const before = this.quality;
    this.quality = QUALITY[tier];
    this.shared.uDetail.value = this.quality.detail;
    this.shared.uCells.value = this.quality.cells;
    if (before.cells !== this.quality.cells || before.gullies !== this.quality.gullies) {
      this.scene.remove(this.ground.mesh);
      this.ground.dispose();
      this.ground = buildGround(this.shared, this.quality.cells, this.quality.gullies);
      this.scene.add(this.ground.mesh);
    }
    this.shade.dispose();
    this.shade = this.newShade();
    this.shadow.dispose();
    this.shared.uShadowOn.value = 0;
    this.shadow = new ModelShadow(this.shared, Math.max(1, this.quality.modelShadow));
    this.resize(this.size, true);
  }

  resize(size: Size, force = false): void {
    if (!force && size.width === this.size.width && size.height === this.size.height) return;
    this.size = { width: Math.max(1, size.width), height: Math.max(1, size.height) };
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.setSize(this.size.width, this.size.height, false);
    this.camera.aspect = this.size.width / this.size.height;
    this.camera.fov = fovFor(this.size);
    (this.shared.uViewport.value as Vector2).set(this.size.width, this.size.height);
  }

  setSun(azimuthDeg: number, altitudeDeg: number): void {
    const light = lightAt(altitudeDeg);
    const set = (name: string, rgb: Rgb) => (this.shared[name].value as Vector3).set(...rgb);
    set("uSun", light.sun);
    set("uSkyLight", light.skyLight);
    set("uGroundLight", light.groundLight);
    set("uHorizon", light.horizon);
    set("uHorizonSun", light.horizonSun);
    set("uZenith", light.zenith);
    this.shared.uNight.value = light.night;
    this.shared.uSaturation.value = light.saturation;
    const from = lightDirection(azimuthDeg, altitudeDeg);
    (this.shared.uSunDir.value as Vector3).set(from.x, from.y, from.z);
    const azimuth = (azimuthDeg * Math.PI) / 180;
    const altitude = (altitudeDeg * Math.PI) / 180;
    (this.shared.uSunTrue.value as Vector3).set(Math.sin(azimuth) * Math.cos(altitude), Math.sin(altitude), -Math.cos(azimuth) * Math.cos(altitude));
    this.altitude = altitudeDeg;
  }

  get night(): number {
    return this.shared.uNight.value as number;
  }

  setPads(pads: readonly Pad[]): void {
    const values = this.shared.uPads.value as Vector4[];
    const count = Math.min(MAX_PADS, pads.length);
    for (let i = 0; i < count; i += 1) values[i].set(pads[i].x, pads[i].z, pads[i].radius, pads[i].grow);
    this.shared.uPadCount.value = count;
  }

  /** Headlights; `reach` 0 = off. */
  setLamp(place: Eye, direction: Vector3, reach: number): void {
    (this.shared.uLamp.value as Vector4).set(place.x, place.y, place.z, reach);
    (this.shared.uLampDir.value as Vector3).copy(direction);
  }

  aim(view: View): void {
    const { camera } = this;
    camera.position.set(view.eye.x, view.eye.y, view.eye.z);
    const bearing = (view.bearing * Math.PI) / 180;
    // Straight down "up" would point along the view; north of the picture is up then.
    if (view.pitch < 1) camera.up.set(Math.sin(bearing), 0, -Math.cos(bearing));
    else camera.up.set(0, 1, 0);
    camera.lookAt(view.look.x, view.look.y, view.look.z);
    camera.near = Math.max(0.03, view.distance * 0.03);
    camera.far = Math.max(260, view.distance * 6);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    (this.shared.uCamera.value as Vector3).copy(camera.position);
    this.shared.uFocus.value = view.distance;
    this.shared.uRange0.value = this.quadtree.rangeOf(0, this.quality.range);
    this.shared.uAirDensity.value = 1 / Math.max(120, view.distance * 5);
    // Contour lines help at the height where a valley is read as a map; close by they would be scratches on the ground.
    const near = Math.min(1, Math.max(0, (view.distance - 8) / 6));
    this.shared.uContours.value = near * (1 - Math.min(1, Math.max(0, (view.distance - 20) / 28)));
  }

  /** Returns true when something is left to draw in the next frame. */
  render(subject: ShadowSubject | null): boolean {
    const { renderer, camera } = this;
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.frustum.planes.forEach((plane, i) => {
      this.planes[i] = { x: plane.normal.x, y: plane.normal.y, z: plane.normal.z, w: plane.constant };
    });
    this.ground.setCount(this.quadtree.select(camera.position, this.planes, this.quality.range, this.ground.nodes));
    this.sky.update(camera);
    const toLight = this.shared.uSunDir.value as Vector3;
    const unfinished = this.shade.update(renderer, toLight, this.quality.shadeDegrees);
    if (subject !== null && this.quality.modelShadow > 0 && this.altitude > SHADOW_ALTITUDE) {
      this.shadow.render(renderer, this.casters, subject.centre, subject.radius, toLight);
    } else this.shadow.off();
    renderer.render(this.scene, camera);
    return unfinished;
  }

  /** CSS pixels, or null behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const point = this.corner.set(x, y, z).project(this.camera);
    if (point.z > 1 || point.z < -1) return null;
    return { x: ((point.x + 1) / 2) * this.size.width, y: ((1 - point.y) / 2) * this.size.height };
  }

  /** The ground under a point of the picture, or null for the sky. */
  groundAt(px: number, py: number): { x: number; z: number } | null {
    const far = this.corner.set((px / this.size.width) * 2 - 1, 1 - (py / this.size.height) * 2, 0.5).unproject(this.camera);
    const eye = this.camera.position;
    const d = { x: far.x - eye.x, y: far.y - eye.y, z: far.z - eye.z };
    const length = Math.hypot(d.x, d.y, d.z);
    let step = Math.max(0.05, eye.y * 0.02);
    let last = 0;
    for (let t = step; t < 900; t += step) {
      const x = eye.x + (d.x / length) * t;
      const y = eye.y + (d.y / length) * t;
      const z = eye.z + (d.z / length) * t;
      if (y < this.sampler.at(x, z)) {
        let low = last;
        let high = t;
        for (let k = 0; k < 8; k += 1) {
          const middle = (low + high) / 2;
          const inside = eye.y + (d.y / length) * middle < this.sampler.at(eye.x + (d.x / length) * middle, eye.z + (d.z / length) * middle);
          if (inside) high = middle;
          else low = middle;
        }
        return { x: eye.x + (d.x / length) * high, z: eye.z + (d.z / length) * high };
      }
      if (d.y >= 0 && y > 8 * EXAGGERATION) return null;
      last = t;
      step *= 1.03;
    }
    return null;
  }

  /** Kilometres per CSS pixel at a distance from the eye. */
  kmPerPixel(distance: number): number {
    return kmPerPixel(distance, this.size);
  }

  get viewport(): Size {
    return this.size;
  }

  /** Textures of the renderer are uploaded again by three; what was drawn into targets is not. */
  restored(): void {
    this.shade.invalidate();
  }

  stats(): { calls: number; triangles: number; geometries: number; textures: number } {
    const { render, memory } = this.renderer.info;
    return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures };
  }

  dispose(): void {
    this.ground.dispose();
    this.sky.dispose();
    this.shade.dispose();
    this.shadow.dispose();
    this.noise.dispose();
    this.grain.dispose();
    for (const texture of Object.values(this.textures)) texture.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
