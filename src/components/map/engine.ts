/**
 * The only file that loads MapLibre. Imported on demand from the browser (`use-map.ts`), never
 * during a server render. One `startMap` call = one WebGL context, released by `destroy()`.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import { GPUInitializationError, MapLibreMap, Marker, setWorkerUrl, type GeoJSONSource } from "maplibre-gl";
import type { Coordinates } from "@/domain/types";
import {
  fitOptions,
  fitTo,
  MAX_ZOOM,
  MIN_ZOOM,
  readView,
  reveal,
  zoomBy,
  type Bounds,
  type CameraView,
  type Size,
} from "./camera";
import type { RoadLayers } from "./roads";
import { turn } from "./scene/geo";
import { sunPosition } from "./scene/sun";
import { buildStyle, HILLSHADE_LAYER, NETWORK_SOURCE, PLAN_SOURCE, reliefLight } from "./style";

// MapLibre looks for its worker next to its own module, which a bundler moves. The bundler copies the
// file and returns its address; without this the worker never starts and no road is drawn.
setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

/** No first picture by then: the map is treated as failed and the list is shown. */
const LOAD_TIMEOUT_MS = 15_000;
/** After an error before the first picture. A harmless error is followed by `load` well within this. */
const ERROR_GRACE_MS = 3_000;
/** A lost WebGL context is usually restored within a moment. */
const CONTEXT_TIMEOUT_MS = 5_000;

export type ViewSnapshot = { size: Size; project: (coordinates: Coordinates) => { x: number; y: number } };

export type MapHandle = {
  /** One empty element per place, kept in position by the map; the component fills them. */
  hosts: ReadonlyMap<string, HTMLElement>;
  setRoads: (roads: RoadLayers) => void;
  setLabel: (label: string) => void;
  /** Keeps the selected place above its neighbours. */
  raise: (placeId: string | null) => void;
  fit: (bounds: Bounds, animate: boolean) => void;
  zoom: (step: number) => void;
  reveal: (coordinates: Coordinates) => void;
  /** The place in the best view this map has. */
  visit: (placeId: string) => void;
  /** Real sun of a date and a local minute. */
  setTime: (date: string, minute: number) => void;
  setCar: (car: CarOnMap | null) => void;
  /** Camera now. */
  view: () => CameraView;
  /** Calls back soon and after every move or resize. Returns the unsubscribe function. */
  watchView: (listener: (view: ViewSnapshot) => void) => () => void;
  /** Releases the WebGL context, the worker and the DOM. Returns the camera to restore later. */
  destroy: () => CameraView;
};

export type CarOnMap = { coordinates: Coordinates; bearing: number };

/** Middle of the region: the sun of the whole picture. */
const REGION: Coordinates = [78.05, 43.6];

export type StartOptions = {
  places: readonly { id: string; coordinates: Coordinates }[];
  roads: RoadLayers;
  bounds: Bounds | null;
  /** Camera from before the page was hidden; wins over `bounds`. */
  view: CameraView | null;
  label: string;
  onLoad: () => void;
  /** Called at most once. The caller destroys the map. */
  onFail: (reason: Error) => void;
};

/** The car seen from above, nose to the north. */
const CAR_MARK = `<svg viewBox="0 0 24 40" width="17" height="28" aria-hidden="true" style="display:block;filter:drop-shadow(0 1px 2px rgb(0 0 0 / .65))"><rect x="3" y="1.5" width="18" height="37" rx="6" fill="#e8e4d9" stroke="#0a100e" stroke-width="2"/><path d="M5.6 13.2c2-2 10.8-2 12.8 0l-1.2 4.6H6.800z" fill="#1a2226"/><path d="M7 31.500h10l1 3.200c-3 1.400-9 1.400-12 0z" fill="#1a2226"/><rect x="7.200" y="19.500" width="9.600" height="10" rx="1.500" fill="#1f5c46"/></svg>`;

/** Throws when the device has no WebGL2. */
export function startMap(container: HTMLElement, options: StartOptions): MapHandle {
  let roads = options.roads;
  let applied = roads;
  let styleReady = false;
  let loaded = false;
  let failing = false;
  let stopped = false;
  let timer: number | undefined;

  const map = new MapLibreMap({
    container,
    style: buildStyle(roads, window.location.origin),
    attributionControl: false, // the component shows it in both languages
    // North-up and flat; the 3D view is another engine (scene/scene.ts).
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    renderWorldCopies: false,
    locale: { "Map.Title": options.label },
    ...(options.view !== null
      ? { center: options.view.center, zoom: options.view.zoom, bearing: 0, pitch: 0 }
      : options.bounds === null
        ? {}
        : {
            bounds: options.bounds,
            fitBoundsOptions: fitOptions({ width: container.clientWidth, height: container.clientHeight }),
          }),
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();

  const fail = (reason: Error) => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    options.onFail(reason);
  };
  const failIn = (ms: number, reason: string) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      // A background tab draws no frames, so nothing can be concluded from silence there.
      if (document.hidden) failIn(ms, reason);
      else fail(new Error(reason));
    }, ms);
  };

  const applyRoads = () => {
    if (!styleReady || roads === applied) return;
    if (roads.network !== applied.network) void map.getSource<GeoJSONSource>(NETWORK_SOURCE)?.setData(roads.network);
    if (roads.plan !== applied.plan) void map.getSource<GeoJSONSource>(PLAN_SOURCE)?.setData(roads.plan);
    applied = roads;
  };

  let light: { date: string; minute: number } | null = null;
  const applyLight = () => {
    if (!styleReady || light === null) return;
    const sun = sunPosition(light.date, light.minute, REGION);
    const relief = reliefLight(sun.azimuthDeg, sun.altitudeDeg);
    map.setPaintProperty(HILLSHADE_LAYER, "hillshade-illumination-direction", relief.direction);
    map.setPaintProperty(HILLSHADE_LAYER, "hillshade-exaggeration", relief.exaggeration);
    map.setPaintProperty(HILLSHADE_LAYER, "hillshade-highlight-color", relief.highlight);
    map.setPaintProperty(HILLSHADE_LAYER, "hillshade-shadow-color", relief.shadow);
  };

  // Also fires after MapLibre rebuilds the style for a restored context.
  map.on("style.load", () => {
    styleReady = true;
    applyRoads();
    applyLight();
  });
  map.on("load", () => {
    loaded = true;
    window.clearTimeout(timer);
    options.onLoad();
  });
  map.on("webglcontextlost", () => {
    styleReady = false;
    failIn(CONTEXT_TIMEOUT_MS, "WebGL context was not restored");
  });
  map.on("webglcontextrestored", () => {
    window.clearTimeout(timer);
    if (!loaded) failIn(LOAD_TIMEOUT_MS, "Map did not load");
  });
  map.on("error", ({ error }) => {
    console.warn("Map error", error);
    if (error instanceof GPUInitializationError) fail(error);
    else if (!loaded && !failing) {
      failing = true;
      failIn(ERROR_GRACE_MS, error.message);
    }
  });
  failIn(LOAD_TIMEOUT_MS, "Map did not load");

  const hosts = new Map<string, HTMLElement>();
  const markers = options.places.map((place) => {
    const host = document.createElement("div");
    hosts.set(place.id, host);
    return new Marker({ element: host, anchor: "center" }).setLngLat(place.coordinates).addTo(map);
  });

  let car: { marker: Marker; body: HTMLElement; bearing: number } | null = null;
  const setCar = (next: CarOnMap | null) => {
    if (next === null) {
      car?.marker.remove();
      car = null;
      return;
    }
    if (car === null) {
      const body = document.createElement("div");
      body.className = "sapar-car";
      body.innerHTML = CAR_MARK;
      const host = document.createElement("div");
      host.setAttribute("aria-hidden", "true");
      host.style.pointerEvents = "none";
      host.append(body);
      car = { marker: new Marker({ element: host, anchor: "center" }).setLngLat(next.coordinates).addTo(map), body, bearing: next.bearing };
    }
    // The shortest way round, so that the car never spins through south.
    car.bearing += turn(car.bearing, next.bearing);
    car.body.style.transform = `rotate(${car.bearing.toFixed(1)}deg)`;
    car.marker.setLngLat(next.coordinates);
  };

  return {
    hosts,
    visit: (placeId) => {
      const place = options.places.find((item) => item.id === placeId);
      if (place !== undefined) reveal(map, place.coordinates);
    },
    setTime: (date, minute) => {
      light = { date, minute };
      applyLight();
    },
    setCar,
    view: () => readView(map),
    setRoads: (next) => {
      roads = next;
      applyRoads();
    },
    setLabel: (label) => map.getCanvas().setAttribute("aria-label", label),
    raise: (placeId) => {
      for (const [id, host] of hosts) host.style.zIndex = id === placeId ? "1" : "";
    },
    fit: (bounds, animate) => fitTo(map, bounds, animate),
    zoom: (step) => zoomBy(map, step),
    reveal: (coordinates) => reveal(map, coordinates),
    watchView: (listener) => {
      const notify = () => {
        const { clientWidth, clientHeight } = container;
        listener({
          size: { width: clientWidth, height: clientHeight },
          project: (coordinates) => map.project(coordinates),
        });
      };
      const frame = window.requestAnimationFrame(notify);
      map.on("moveend", notify);
      map.on("resize", notify);
      return () => {
        window.cancelAnimationFrame(frame);
        map.off("moveend", notify);
        map.off("resize", notify);
      };
    },
    destroy: () => {
      stopped = true;
      window.clearTimeout(timer);
      const view = readView(map);
      for (const marker of markers) marker.remove();
      setCar(null);
      map.remove();
      return view;
    },
  };
}
