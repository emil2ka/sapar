/**
 * The 3D map. Loaded on demand from the browser. One `startScene` = one WebGL context, released by `destroy()`. It answers to the
 * same calls as the flat map (`MapHandle`), plus the time of day and the fly-through.
 */
import type { Coordinates } from "@/domain/types";
import { prefersReducedMotion, type Bounds, type CameraView, type Size } from "../camera";
import type { MapHandle, ViewSnapshot } from "../engine";
import { DAY_STYLES, MAP_COLORS, ROUTE_LOOK } from "../palette";
import type { NetworkRoads, PlanRoads, RoadLayers } from "../roads";
import { Car, type CarPose } from "./car";
import { advance, buildFlight, eased, skip, STOP_SECONDS, TOUR_START, type Flight, type TourState, type TourStep } from "./flight";
import { toGround, type Ground } from "./geo";
import { handleKey, listenGestures } from "./gestures";
import { PlaceModels } from "./models";
import { Path, rounded } from "./path";
import { viewOf } from "./place-models";
import { firstTier, QualityGovernor, type Tier } from "./quality";
import { buildRibbon, type Ribbon, type RibbonPattern } from "./ribbons";
import {
  eyeOf,
  limited,
  MIN_DISTANCE,
  mixPose,
  panned,
  poseFor,
  poseFromView,
  viewFromPose,
  zoomedTo,
  type Pose,
} from "./rig";
import { Stage } from "./stage";
import { sunPosition } from "./sun";
import type { Terrain } from "./terrain-load";

export type TourInfo = { index: number; playing: boolean; done: boolean; day: number; minute: number };

export type SceneHandle = MapHandle & {
  rotate: (degrees: number) => void;
  tilt: (degrees: number) => void;
  tour: {
    start: (steps: readonly TourStep[], lines: ReadonlyMap<string, Coordinates[]>, dates: ReadonlyMap<number, string>) => void;
    toggle: () => void;
    skip: (direction: 1 | -1) => void;
    stop: () => void;
  };
  stats: () => SceneStats;
};

export type SceneStats = { tier: Tier; frameMs: number[]; calls: number; triangles: number; nodes: number; pixelRatio: number };

export type SceneOptions = {
  terrain: Terrain;
  places: readonly { id: string; coordinates: Coordinates }[];
  roads: RoadLayers;
  bounds: Bounds | null;
  view: CameraView | null;
  label: string;
  help: string;
  onReady: () => void;
  /** Called at most once. The caller destroys the scene. */
  onFail: (reason: Error) => void;
  onTour: (info: TourInfo | null) => void;
};

const CONTEXT_TIMEOUT_MS = 5_000;
const FLY_SECONDS = 1.6;
const BLEND_SECONDS = 2.4;
/** The eye stays this far above the ground, kilometres. */
const EYE_CLEARANCE = 0.22;
const IDLE_MS = 160;
const LABELS_EVERY_MS = 220;
const FIT_PITCH = 38;
const REGION_PITCH = 30;

/** Throws when the device has no WebGL2. */
export function startScene(container: HTMLElement, options: SceneOptions): SceneHandle {
  const { terrain } = options;
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "region");
  canvas.setAttribute("aria-label", options.label);
  canvas.setAttribute("aria-description", options.help);
  canvas.className = "absolute inset-0 h-full w-full touch-none outline-offset-[-3px]";
  const overlay = document.createElement("div");
  overlay.className = "pointer-events-none absolute inset-0 overflow-hidden";

  const governor = new QualityGovernor(
    firstTier({
      coarsePointer: window.matchMedia("(pointer: coarse)").matches,
      memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      cores: navigator.hardwareConcurrency,
    }),
  );
  const stage = new Stage(canvas, terrain, governor.tier);
  container.append(canvas, overlay);
  const limits = {
    minX: terrain.rect.minX + 18,
    maxX: terrain.rect.minX + terrain.rect.width - 18,
    minZ: terrain.rect.minZ + 18,
    maxZ: terrain.rect.minZ + terrain.rect.depth - 18,
  };
  const ground = (x: number, z: number) => stage.sampler.at(x, z);
  const sizeNow = (): Size => ({ width: Math.max(1, container.clientWidth), height: Math.max(1, container.clientHeight) });

  // ---- State ----
  let pose: Pose = limited(
    options.view !== null ? poseFromView(options.view, sizeNow()) : (poseOfBounds(options.bounds, sizeNow()) ?? { x: 0, z: 0, distance: 300, bearing: 0, pitch: REGION_PITCH }),
    limits,
  );
  let lookY = ground(pose.x, pose.z);
  let destroyed = false;
  let dirty = true;
  let frame = 0;
  let lastTime = 0;
  let moving = false;
  let lost = false;
  let contextTimer = 0;
  let idleTimer = 0;
  let labelsAt = 0;
  let held = false;
  let velocity: { x: number; y: number } | null = null;
  let flight: { from: Pose; to: Pose; seconds: number; length: number } | null = null;
  let date = "";
  let minute = 0;
  let carPose: CarPose | null = null;
  let models: PlaceModels | null = null;
  let car: Car | null = null;
  const frameTimes: number[] = [];
  const listeners = new Set<(view: ViewSnapshot) => void>();

  // ---- Places ----
  const hosts = new Map<string, HTMLElement>();
  const marks = options.places.map((place) => {
    const host = document.createElement("div");
    host.className = "pointer-events-auto absolute top-0 left-0 will-change-transform";
    overlay.append(host);
    hosts.set(place.id, host);
    const at = toGround(place.coordinates);
    return { id: place.id, host, x: at.x, z: at.z, y: ground(at.x, at.z), raised: false };
  });

  // ---- Roads ----
  let network: Ribbon | null = null;
  let casing: Ribbon | null = null;
  let plan: Ribbon | null = null;
  let others: Ribbon | null = null;
  let hidden: Ribbon | null = null;
  let roads = options.roads;

  const buildNetwork = (layer: NetworkRoads) => {
    network = replaced(network, layer.features.length === 0 ? null : buildRibbon(
      layer.features.map((feature) => ({ points: pathPoints(feature.geometry.coordinates, 0.18), pattern: "solid", color: MAP_COLORS.networkRelief })),
      ground,
      stage.shared,
      { width: 1.5, lane: 0, opacity: 0.5, lit: 1, pull: 0.012, order: 2 },
    ));
  };
  const buildPlan = (layer: PlanRoads) => {
    const active = layer.features.filter((feature) => feature.properties.active);
    const rest = layer.features.filter((feature) => !feature.properties.active);
    const points = (features: PlanRoads["features"]) => features.map((feature) => ({ feature, points: pathPoints(feature.geometry.coordinates, 0.09) }));
    const lines = points(active);
    others = replaced(others, rest.length === 0 ? null : buildRibbon(
      points(rest).map((line) => ({ points: line.points, pattern: "solid", color: MAP_COLORS.muted })),
      ground,
      stage.shared,
      { width: 2.2, lane: 2, opacity: 0.85, lit: 0, pull: 0.013, order: 3 },
    ));
    casing = replaced(casing, lines.length === 0 ? null : buildRibbon(
      lines.map((line) => ({ points: line.points, pattern: "solid", color: ROUTE_LOOK.casing })),
      ground,
      stage.shared,
      { width: ROUTE_LOOK.casingWidth, lane: 2.2, opacity: ROUTE_LOOK.casingOpacity, lit: 0, pull: 0.014, order: 4 },
    ));
    hidden = replaced(hidden, lines.length === 0 ? null : buildRibbon(
      lines.map(({ feature, points: line }) => ({
        points: line,
        pattern: "solid",
        color: feature.properties.dark === true ? ROUTE_LOOK.night.color : DAY_STYLES[feature.properties.slot].color,
      })),
      ground,
      stage.shared,
      { width: 2.4, lane: 2.2, opacity: 0.3, lit: 0, pull: 0.015, order: 3, behind: true },
    ));
    plan = replaced(plan, lines.length === 0 ? null : buildRibbon(
      lines.map(({ feature, points: line }) => ({ points: line, pattern: patternOf(feature.properties.slot, feature.properties.dark === true), color: DAY_STYLES[feature.properties.slot].color })),
      ground,
      stage.shared,
      { width: ROUTE_LOOK.width, lane: 2.2, opacity: 1, lit: 0, pull: 0.015, order: 5 },
    ));
  };
  const replaced = (before: Ribbon | null, after: Ribbon | null): Ribbon | null => {
    if (before !== null) {
      stage.scene.remove(before.mesh);
      before.dispose();
    }
    if (after !== null) stage.scene.add(after.mesh);
    return after;
  };
  buildNetwork(roads.network);
  buildPlan(roads.plan);

  // ---- Tour ----
  type Tour = { steps: readonly TourStep[]; lines: ReadonlyMap<string, Coordinates[]>; dates: ReadonlyMap<number, string>; state: TourState; from: Pose; fromLook: number; blend: number; free: boolean };
  let tour: Tour | null = null;
  let told = 0;
  const paths = new Map<string, Path>();
  const flights = new Map<string, Flight>();
  const pathOf = (geometryId: string, lines: ReadonlyMap<string, Coordinates[]>): Path | null => {
    const known = paths.get(geometryId);
    if (known) return known;
    const line = lines.get(geometryId);
    if (line === undefined) return null;
    const path = new Path(line);
    paths.set(geometryId, path);
    return path;
  };
  const flightOf = (geometryId: string, lines: ReadonlyMap<string, Coordinates[]>): Flight | null => {
    const known = flights.get(geometryId);
    if (known) return known;
    const path = pathOf(geometryId, lines);
    if (path === null || path.length < 0.05) return null;
    const built = buildFlight(path, ground);
    flights.set(geometryId, built);
    return built;
  };
  const kmOf = (lines: ReadonlyMap<string, Coordinates[]>) => (drive: { geometryId: string; distanceM: number }) =>
    pathOf(drive.geometryId, lines)?.length ?? drive.distanceM / 1000;

  const placePose = (id: string): Pose => {
    const mark = marks.find((item) => item.id === id);
    const at: Ground = mark ?? pose;
    const view = viewOf(id);
    // A narrow picture needs more distance for the same place.
    const size = sizeNow();
    const narrow = Math.max(1, Math.min(1.35, 1.1 / (size.width / size.height)));
    return limited({ x: at.x + view.focus[0], z: at.z + view.focus[1], bearing: view.bearing, pitch: view.pitch, distance: view.distance * narrow }, limits);
  };

  const tourInfo = (): TourInfo | null => {
    if (tour === null) return null;
    const step = tour.steps[tour.state.index];
    return { index: tour.state.index, playing: tour.state.playing, done: tour.state.done, day: step.day, minute };
  };
  const tell = () => {
    told = performance.now();
    options.onTour(tourInfo());
  };

  const stepTour = (seconds: number): void => {
    if (tour === null) return;
    const before = tour.state.index;
    tour.state = advance(tour.state, seconds, tour.steps, kmOf(tour.lines));
    const step = tour.steps[tour.state.index];
    if (tour.state.index !== before || tour.blend < 0) {
      tour.from = pose;
      tour.fromLook = lookY;
      tour.blend = 0;
    }
    const reduced = prefersReducedMotion();
    tour.blend = reduced ? 1 : Math.min(1, tour.blend + seconds / BLEND_SECONDS);

    let goal: Pose;
    let goalLook: number;
    const day = tour.dates.get(step.day);
    if (step.kind === "stop") {
      const t = tour.state.seconds / STOP_SECONDS;
      const base = placePose(step.poiId);
      goal = { ...base, bearing: base.bearing + (reduced ? 0 : tour.state.seconds * 1.4) };
      goalLook = ground(goal.x, goal.z);
      const end = step.stay === null || step.stay.overnight ? step.minute : step.stay.end;
      if (day !== undefined) setTime(day, step.minute + (end - step.minute) * Math.min(1, t));
      const at = marks.find((item) => item.id === step.poiId);
      const previous = tour.steps[tour.state.index - 1];
      const arrived = previous?.kind === "drive" ? pathOf(previous.drive.geometryId, tour.lines) : null;
      const leaving = tour.steps[tour.state.index + 1];
      const leave = arrived === null && leaving?.kind === "drive" ? pathOf(leaving.drive.geometryId, tour.lines) : null;
      if (arrived !== null) carPose = { ...arrived.at(arrived.length), bearing: arrived.bearing(arrived.length, 0.4) };
      else if (leave !== null) carPose = { ...leave.at(0), bearing: leave.bearing(0, 0.4) };
      else if (at !== undefined) carPose = { x: at.x, z: at.z, bearing: 0 };
    } else {
      const route = flightOf(step.drive.geometryId, tour.lines);
      const path = pathOf(step.drive.geometryId, tour.lines);
      if (route === null || path === null) {
        goal = placePose(step.drive.to);
        goalLook = ground(goal.x, goal.z);
      } else {
        const share = eased(tour.state.seconds / route.duration);
        goal = route.poseAt(share);
        goalLook = route.lookAt(share);
        carPose = { ...path.at(share * path.length), bearing: path.bearing(share * path.length, 0.5) };
        if (day !== undefined) setTime(day, step.drive.start + (step.drive.end - step.drive.start) * share);
      }
    }
    if (!tour.free) {
      const k = tour.blend * tour.blend * (3 - 2 * tour.blend);
      pose = k >= 1 ? goal : mixPose(tour.from, goal, k);
      lookY = tour.fromLook + (goalLook - tour.fromLook) * k;
    }
    if (tour.state.index !== before || tour.state.done || performance.now() - told > 120) tell();
  };

  /** A person took the camera: the tour waits. */
  const giveBack = () => {
    flight = null;
    velocity = null;
    if (tour !== null && (tour.state.playing || !tour.free)) {
      tour.free = true;
      tour.state = { ...tour.state, playing: false };
      tell();
    }
  };

  // ---- Camera ----
  const moveTo = (next: Pose) => {
    pose = limited(next, limits);
    mark();
  };
  const flyTo = (to: Pose, animate: boolean) => {
    velocity = null;
    const goal = limited(to, limits);
    if (!animate || prefersReducedMotion()) {
      flight = null;
      pose = goal;
      lookY = ground(pose.x, pose.z);
    } else flight = { from: pose, to: goal, seconds: 0, length: FLY_SECONDS };
    mark();
  };
  const follow = (seconds: number, instant: boolean) => {
    const want = ground(pose.x, pose.z);
    lookY = instant ? want : lookY + (want - lookY) * (1 - Math.exp(-seconds * 9));
    return Math.abs(want - lookY) > 0.001;
  };
  const aim = () => {
    const eye = eyeOf(pose, lookY);
    eye.y = Math.max(eye.y, ground(eye.x, eye.z) + EYE_CLEARANCE);
    stage.aim({ eye, look: { x: pose.x, y: lookY, z: pose.z }, bearing: pose.bearing, pitch: pose.pitch, distance: pose.distance });
  };

  // ---- Frames ----
  const mark = () => {
    dirty = true;
    if (frame === 0 && !destroyed && !lost) frame = window.requestAnimationFrame(draw);
  };
  const draw = (now: number) => {
    frame = 0;
    if (destroyed || lost) return;
    const gap = lastTime === 0 ? 16 : now - lastTime;
    const seconds = Math.min(0.05, gap / 1000);
    lastTime = now;
    let again = false;

    if (tour !== null && (tour.state.playing || (tour.blend < 1 && !tour.free))) {
      stepTour(seconds);
      again = tour !== null && (tour.state.playing || tour.blend < 1);
    } else if (flight !== null) {
      flight.seconds += seconds;
      const t = Math.min(1, flight.seconds / flight.length);
      const k = t * t * (3 - 2 * t);
      pose = hop(flight.from, flight.to, k);
      if (t >= 1) flight = null;
      follow(seconds, false);
      again = true;
    } else {
      if (velocity !== null && !held) {
        pose = limited(panned(pose, velocity.x * seconds * 1000, velocity.y * seconds * 1000, stage.viewport), limits);
        const fade = Math.exp(-seconds * 4.2);
        velocity = { x: velocity.x * fade, y: velocity.y * fade };
        if (Math.hypot(velocity.x, velocity.y) < 0.02) velocity = null;
        again = true;
      }
      again = follow(seconds, false) || again;
    }

    aim();
    const eye = stage.camera.position;
    again = (models?.update(eye, seconds, !prefersReducedMotion()) ?? false) || again;
    car?.set(carPose);
    car?.update();
    const dash = Math.pow(2, Math.round(Math.log2(stage.kmPerPixel(pose.distance) * 4.5)));
    plan?.setDash(dash);
    const place = models?.subject(eye) ?? null;
    const own = car?.subject() ?? null;
    const inPlace = place !== null && own !== null && own.centre.distanceTo(place.centre) < place.radius;
    const unfinished = stage.render(place !== null && (own === null || inPlace) ? place : own);
    placeMarks();

    const continuous = again || held;
    again = again || unfinished;
    if (continuous && moving) {
      frameTimes.push(gap);
      if (frameTimes.length > 600) frameTimes.shift();
      const tier = governor.push(gap);
      if (tier !== null) {
        stage.setTier(tier);
        models?.setDetail();
      }
    } else governor.pause();
    moving = continuous;
    dirty = again;
    if (again) mark();
    else lastTime = 0;

    window.clearTimeout(idleTimer);
    if (listeners.size > 0) {
      if (now - labelsAt > LABELS_EVERY_MS) notify();
      else idleTimer = window.setTimeout(notify, IDLE_MS);
    }
  };

  const placeMarks = () => {
    const eye = stage.camera.position;
    for (const item of marks) {
      const y = item.y + (models?.topOf(item.id) ?? 0);
      const at = stage.project(item.x, y, item.z);
      if (at === null) {
        item.host.style.visibility = "hidden";
        continue;
      }
      item.host.style.visibility = "";
      item.host.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
      const visible = stage.sampler.sees(eye, { x: item.x, y: y + 0.05, z: item.z }, pose.distance * 0.004);
      item.host.style.opacity = visible ? "" : "0.35";
    }
  };
  const notify = () => {
    window.clearTimeout(idleTimer);
    if (destroyed) return;
    labelsAt = performance.now();
    const byPlace = new Map(marks.map((item) => [`${item.x.toFixed(6)},${item.z.toFixed(6)}`, item]));
    const snapshot: ViewSnapshot = {
      size: stage.viewport,
      project: (coordinates) => {
        const at = toGround(coordinates);
        const item = byPlace.get(`${at.x.toFixed(6)},${at.z.toFixed(6)}`);
        const y = (item?.y ?? ground(at.x, at.z)) + (item === undefined ? 0 : (models?.topOf(item.id) ?? 0));
        return stage.project(at.x, y, at.z) ?? { x: -10_000, y: -10_000 };
      },
    };
    for (const listener of listeners) listener(snapshot);
  };

  // ---- Time ----
  const setTime = (nextDate: string, nextMinute: number) => {
    date = nextDate;
    minute = nextMinute;
    const at: Coordinates = [78.05, 43.6];
    const sun = sunPosition(date, minute, at);
    stage.setSun(sun.azimuthDeg, sun.altitudeDeg);
    mark();
  };
  stage.setSun(170, 24);

  // ---- People ----
  const target = {
    pan: (dx: number, dy: number) => moveTo(panned(pose, dx, dy, stage.viewport)),
    zoom: (factor: number, x: number, y: number) => {
      const under = stage.groundAt(x, y);
      moveTo(zoomedTo(pose, factor, under));
    },
    rotate: (degrees: number) => moveTo({ ...pose, bearing: pose.bearing - degrees }),
    tilt: (degrees: number) => moveTo({ ...pose, pitch: pose.pitch + degrees }),
    release: (vx: number, vy: number) => {
      if (!prefersReducedMotion() && Math.hypot(vx, vy) > 0.15) velocity = { x: clamp(vx, 2.5), y: clamp(vy, 2.5) };
      mark();
    },
    began: () => {
      held = true;
      giveBack();
      mark();
    },
    ended: () => {
      held = false;
      mark();
    },
  };
  const unlisten = listenGestures(canvas, target);
  const onKey = (event: KeyboardEvent) => {
    const used = handleKey(event, {
      ...target,
      began: giveBack,
      pan: (dx, dy) => flyTo(panned(pose, dx, dy, stage.viewport), true),
      step: (factor) => flyTo(zoomedTo(pose, factor, null), true),
      rotate: (degrees) => flyTo({ ...pose, bearing: pose.bearing + degrees }, true),
      tilt: (degrees) => flyTo({ ...pose, pitch: pose.pitch + degrees }, true),
    });
    if (used) event.stopPropagation();
  };
  canvas.addEventListener("keydown", onKey);

  // ---- Page ----
  const resize = new ResizeObserver(() => {
    stage.resize(sizeNow());
    mark();
  });
  resize.observe(container);
  stage.resize(sizeNow(), true);
  const onVisibility = () => {
    lastTime = 0;
    governor.pause();
    if (!document.hidden && dirty) mark();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    window.cancelAnimationFrame(frame);
    frame = 0;
    contextTimer = window.setTimeout(() => {
      if (!destroyed) options.onFail(new Error("WebGL context was not restored"));
    }, CONTEXT_TIMEOUT_MS);
  };
  const onRestored = () => {
    window.clearTimeout(contextTimer);
    lost = false;
    stage.restored();
    mark();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  // The map is usable without them: places keep their marks.
  PlaceModels.create(stage, options.places, mark).then(
    (created) => {
      if (destroyed) created.dispose();
      else models = created;
      mark();
    },
    (error: unknown) => console.warn("Models are unavailable", error),
  );
  Car.create(stage).then(
    (created) => {
      if (destroyed) created.dispose();
      else car = created;
      mark();
    },
    (error: unknown) => console.warn("Car is unavailable", error),
  );

  mark();
  // Two frames: the first compiles the shaders, the second is on the screen.
  window.requestAnimationFrame(() =>
    window.requestAnimationFrame(() => {
      if (destroyed) return;
      options.onReady();
      // From the flat map the same place, then the ground leans back.
      if (pose.pitch < 4) flyTo({ ...pose, pitch: FIT_PITCH }, true);
    }),
  );

  return {
    hosts,
    setRoads: (next) => {
      if (next.network !== roads.network) buildNetwork(next.network);
      if (next.plan !== roads.plan) buildPlan(next.plan);
      roads = next;
      mark();
    },
    setLabel: (label) => canvas.setAttribute("aria-label", label),
    raise: (placeId) => {
      for (const [id, host] of hosts) host.style.zIndex = id === placeId ? "1" : "";
    },
    fit: (bounds, animate) => {
      const next = poseOfBounds(bounds, sizeNow(), pose.bearing);
      if (next !== null) {
        giveBack();
        flyTo(next, animate);
      }
    },
    zoom: (step) => {
      giveBack();
      flyTo(zoomedTo(pose, Math.pow(2, -step), null), true);
    },
    reveal: (coordinates) => {
      const at = toGround(coordinates);
      const point = stage.project(at.x, ground(at.x, at.z), at.z);
      const { width, height } = stage.viewport;
      if (point !== null && point.x > 40 && point.y > 40 && point.x < width - 60 && point.y < height - 60) return;
      giveBack();
      flyTo({ ...pose, x: at.x, z: at.z }, true);
    },
    visit: (placeId) => {
      giveBack();
      flyTo(placePose(placeId), true);
    },
    rotate: (degrees) => {
      giveBack();
      flyTo({ ...pose, bearing: pose.bearing + degrees }, true);
    },
    tilt: (degrees) => {
      giveBack();
      flyTo({ ...pose, pitch: pose.pitch + degrees }, true);
    },
    watchView: (listener) => {
      listeners.add(listener);
      mark();
      labelsAt = 0;
      return () => listeners.delete(listener);
    },
    setTime,
    view: () => viewFromPose(pose, stage.viewport),
    setCar: (next) => {
      if (tour === null) {
        carPose = next === null ? null : { ...toGround(next.coordinates), bearing: next.bearing };
        mark();
      }
    },
    tour: {
      start: (steps, lines, dates) => {
        if (steps.length === 0) return;
        flight = null;
        velocity = null;
        const reduced = prefersReducedMotion();
        tour = { steps, lines, dates, state: { ...TOUR_START, playing: !reduced }, from: pose, fromLook: lookY, blend: -1, free: false };
        stepTour(0);
        tell();
        mark();
      },
      toggle: () => {
        if (tour === null) return;
        const playing = !tour.state.playing;
        if (playing && tour.state.done) tour.state = TOUR_START;
        tour.state = { ...tour.state, playing };
        if (playing && tour.free) {
          tour.free = false;
          tour.blend = -1;
        }
        tell();
        mark();
      },
      skip: (direction) => {
        if (tour === null) return;
        tour.state = skip(tour.state, direction, tour.steps);
        tour.free = false;
        tour.blend = -1;
        stepTour(0);
        tell();
        mark();
      },
      stop: () => {
        if (tour === null) return;
        tour = null;
        tell();
        mark();
      },
    },
    stats: () => {
      const { calls, triangles } = stage.stats();
      return { tier: governor.tier, frameMs: [...frameTimes], calls, triangles, nodes: 0, pixelRatio: stage.renderer.getPixelRatio() };
    },
    destroy: () => {
      destroyed = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(contextTimer);
      window.clearTimeout(idleTimer);
      resize.disconnect();
      unlisten();
      canvas.removeEventListener("keydown", onKey);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      document.removeEventListener("visibilitychange", onVisibility);
      const view = viewFromPose(pose, stage.viewport);
      listeners.clear();
      models?.dispose();
      car?.dispose();
      for (const ribbon of [network, casing, plan, others, hidden]) ribbon?.dispose();
      stage.dispose();
      canvas.remove();
      overlay.remove();
      return view;
    },
  };
}

function poseOfBounds(bounds: Bounds | null, size: Size, bearing = 0): Pose | null {
  if (bounds === null) return null;
  const [west, south, east, north] = bounds;
  const wide = east - west > 2.2;
  return poseFor(
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
    ],
    size,
    0.22,
    bearing,
    wide ? REGION_PITCH : FIT_PITCH,
  );
}

/** A long way goes up in the middle, so that the eye can follow where it is taken. */
function hop(from: Pose, to: Pose, t: number): Pose {
  const pose = mixPose(from, to, t);
  const way = Math.hypot(to.x - from.x, to.z - from.z);
  const lift = Math.max(0, way * 0.55 - Math.max(from.distance, to.distance));
  return { ...pose, distance: Math.max(MIN_DISTANCE, pose.distance + lift * 4 * t * (1 - t)) };
}

const PATTERNS: readonly RibbonPattern[] = ["solid", "long", "short"];
const DARK_PATTERNS: readonly RibbonPattern[] = ["dark", "longDark", "shortDark"];

function patternOf(slot: number, dark: boolean): RibbonPattern {
  return (dark ? DARK_PATTERNS : PATTERNS)[slot] ?? "solid";
}

function pathPoints(line: readonly Coordinates[], step: number) {
  const path = new Path(rounded(line, 0.04));
  return path.resampled(0, path.length, step);
}

function clamp(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}
