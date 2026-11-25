/** Models of the places: loaded when the camera comes near, raised from the ground, put away when it leaves. */
import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector3, type BufferGeometry, type ShaderMaterial } from "three";
import type { Coordinates } from "@/domain/types";
import { toGround } from "./geo";
import { loadGlb, type Glb } from "./glb";
import { MAX_PADS, type Pad } from "./ground";
import { modelMaterials, modelUniforms, type ModelUniforms, type ModelVariant } from "./model-material";
import { DEFAULT_MODEL, DEFAULT_VIEW, MODELS_URL, ModelsSchema, PLACE_MODELS, type ModelInfo, type PlaceModel } from "./place-models";
import type { ShadowSubject, Stage } from "./stage";

/** Seen from this many radii a model is a few dozen pixels wide: closer it is shown. */
const SHOW_RADII = 26;
const HIDE_RADII = 30;
const MAX_SHOWN = MAX_PADS;
const GROW_SECONDS = 0.7;
const TREE_FILE = "spruce";

type Placement = {
  id: string;
  model: PlaceModel;
  info: ModelInfo;
  x: number;
  z: number;
  y: number;
  radius: number;
  grow: number;
  wanted: boolean;
  loading: boolean;
  failed: boolean;
  shown: Shown | null;
};

/** One mesh of a place with its shadow: the model itself, or its trees. */
type Layer = { variant: ModelVariant; mesh: Mesh; caster: Mesh; uniforms: ModelUniforms; color: ShaderMaterial; depth: ShaderMaterial };
type Shown = { layers: Layer[] };

export class PlaceModels {
  private placements: Placement[] = [];
  private readonly files = new Map<string, Promise<Glb>>();
  private readonly geometries: BufferGeometry[] = [];
  private stopped = false;

  private constructor(
    private readonly stage: Stage,
    private readonly onChange: () => void,
  ) {}

  static async create(stage: Stage, places: readonly { id: string; coordinates: Coordinates }[], onChange: () => void): Promise<PlaceModels> {
    const models = new PlaceModels(stage, onChange);
    const response = await fetch(`${MODELS_URL}/models.json`);
    if (!response.ok) throw new Error(`models.json: HTTP ${response.status}`);
    const infos = new Map(ModelsSchema.parse(await response.json()).models.map((info) => [info.name, info]));
    for (const place of places) {
      const model = PLACE_MODELS[place.id] ?? { file: DEFAULT_MODEL, view: DEFAULT_VIEW };
      const info = infos.get(model.file);
      if (info === undefined) continue;
      const at = toGround(place.coordinates);
      const [dx, dz] = info.offset ?? [0, 0];
      const [ax, az] = model.at ?? [0, 0];
      const scale = model.scale ?? 1;
      models.placements.push({
        id: place.id,
        model,
        info,
        x: at.x + ax + dx * scale,
        z: at.z + az + dz * scale,
        // Heights in the file are relative to the place, not to the middle of the model.
        y: stage.sampler.at(at.x + ax, at.z + az),
        radius: info.radius * scale,
        grow: 0,
        wanted: false,
        loading: false,
        failed: false,
        shown: null,
      });
    }
    return models;
  }

  /** Call every frame. Returns true while something still moves. */
  update(eye: { x: number; y: number; z: number }, seconds: number, animate: boolean): boolean {
    const near = this.placements
      .map((placement) => ({ placement, distance: Math.hypot(placement.x - eye.x, placement.y - eye.y, placement.z - eye.z) }))
      .filter(({ placement, distance }) => distance < placement.radius * (placement.wanted ? HIDE_RADII : SHOW_RADII))
      .sort((a, b) => a.distance / a.placement.radius - b.distance / b.placement.radius)
      .slice(0, MAX_SHOWN);
    const wanted = new Set(near.map(({ placement }) => placement));
    let moving = false;
    for (const placement of this.placements) {
      placement.wanted = wanted.has(placement);
      if (placement.wanted && placement.shown === null) this.load(placement);
      const goal = placement.wanted && placement.shown !== null ? 1 : 0;
      if (placement.grow !== goal) {
        const step = animate ? seconds / GROW_SECONDS : 1;
        placement.grow = goal > placement.grow ? Math.min(goal, placement.grow + step) : Math.max(goal, placement.grow - step);
        moving = moving || placement.grow !== goal;
      }
      if (placement.shown === null) continue;
      const visible = placement.grow > 0.001;
      for (const layer of placement.shown.layers) {
        layer.mesh.visible = visible;
        layer.caster.visible = visible;
        layer.uniforms.uGrow.value = smooth(placement.grow);
      }
    }
    const pads = this.placements
      .filter((placement) => placement.info.ground === true && placement.shown !== null && placement.grow > 0.001)
      .map((placement): Pad => ({ x: placement.x, z: placement.z, y: placement.y, radius: placement.radius, grow: smooth(placement.grow) }));
    this.stage.setPads(pads);
    return moving;
  }

  /** The nearest standing model, for the shadow map. */
  subject(eye: { x: number; y: number; z: number }): ShadowSubject | null {
    let best: Placement | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const placement of this.placements) {
      if (placement.shown === null || placement.grow <= 0.001) continue;
      const distance = Math.hypot(placement.x - eye.x, placement.y - eye.y, placement.z - eye.z);
      if (distance < placement.radius * 12 && distance < bestDistance) {
        best = placement;
        bestDistance = distance;
      }
    }
    if (best === null) return null;
    return { centre: new Vector3(best.x, best.y - best.radius * 0.04, best.z), radius: best.radius * 1.08 };
  }

  /** How high the mark of a place has to float so that it does not stand in the model. */
  topOf(id: string): number {
    const placement = this.placements.find((item) => item.id === id);
    if (placement === undefined || placement.shown === null || placement.model.at !== undefined) return 0;
    return (placement.info.height ?? 0) * (placement.model.scale ?? 1) * smooth(placement.grow);
  }

  /** Rebuilds the shaders for another level of detail. */
  setDetail(): void {
    for (const placement of this.placements) {
      for (const layer of placement.shown?.layers ?? []) {
        layer.color.dispose();
        layer.depth.dispose();
        const materials = modelMaterials(this.stage.shared, layer.uniforms, layer.variant, this.stage.quality.gullies);
        layer.mesh.material = layer.color = materials.color;
        layer.caster.material = layer.depth = materials.depth;
      }
    }
  }

  private layer(geometry: BufferGeometry, unit: number, placement: Placement, variant: ModelVariant): Layer {
    const { info, model } = placement;
    const uniforms = modelUniforms();
    uniforms.uUnit.value = unit;
    uniforms.uScale.value = model.scale ?? 1;
    uniforms.uYaw.value = ((model.yaw ?? 0) * Math.PI) / 180;
    uniforms.uRadius.value = info.radius;
    uniforms.uGrow.value = 0;
    uniforms.uOwnGround.value = info.ground === true ? 1 : 0;
    uniforms.uOwnShade.value = info.digs === true ? 1 : 0;
    uniforms.uLevel.value = info.level ?? 0;
    uniforms.uRock.value = info.rock ?? 0;
    uniforms.uPlace.value.set(placement.x, placement.y, placement.z);
    const materials = modelMaterials(this.stage.shared, uniforms, variant, this.stage.quality.gullies);
    const mesh = new Mesh(geometry, materials.color);
    const caster = new Mesh(geometry, materials.depth);
    for (const object of [mesh, caster]) {
      object.frustumCulled = false;
      object.visible = false;
    }
    this.stage.scene.add(mesh);
    this.stage.casters.add(caster);
    return { variant, mesh, caster, uniforms, color: materials.color, depth: materials.depth };
  }

  private file(name: string): Promise<Glb> {
    const known = this.files.get(name);
    if (known) return known;
    const glb = loadGlb(`${MODELS_URL}/${name}.glb`).then((loaded) => {
      this.geometries.push(loaded.geometry);
      return loaded;
    });
    this.files.set(name, glb);
    return glb;
  }

  private load(placement: Placement): void {
    if (placement.loading || placement.failed || this.stopped) return;
    placement.loading = true;
    const { file } = placement.model;
    Promise.all([this.file(file), (placement.info.trees ?? 0) > 0 ? this.file(TREE_FILE) : null]).then(
      ([glb, tree]) => {
        placement.loading = false;
        if (this.stopped) return;
        const layers = [this.layer(glb.geometry, glb.scale, placement, "place")];
        if (tree !== null && glb.trees !== null) {
          const forest = treesOf(tree.geometry, glb.trees);
          this.geometries.push(forest);
          layers.push(this.layer(forest, tree.scale, placement, "forest"));
        }
        placement.shown = { layers };
        this.onChange();
      },
      (error: unknown) => {
        // The place keeps its mark; the map works without the model.
        console.warn(`Model ${file}`, error);
        placement.loading = false;
        placement.failed = true;
      },
    );
  }

  dispose(): void {
    this.stopped = true;
    for (const { shown } of this.placements) {
      if (shown === null) continue;
      for (const layer of shown.layers) {
        this.stage.scene.remove(layer.mesh);
        this.stage.casters.remove(layer.caster);
        layer.color.dispose();
        layer.depth.dispose();
      }
    }
    for (const geometry of this.geometries) geometry.dispose();
    this.placements = [];
  }
}

/** One tree drawn for every place of a forest. */
function treesOf(tree: BufferGeometry, trees: Float32Array<ArrayBuffer>): InstancedBufferGeometry {
  const forest = new InstancedBufferGeometry();
  for (const name of ["position", "normal", "aTint"]) forest.setAttribute(name, tree.getAttribute(name));
  forest.setIndex(tree.getIndex());
  forest.setAttribute("aTree", new InstancedBufferAttribute(trees, 4));
  forest.instanceCount = trees.length / 4;
  return forest;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
