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
import { buildStyle, NETWORK_SOURCE, PLAN_SOURCE } from "./style";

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
  /** Calls back soon and after every move or resize. Returns the unsubscribe function. */
  watchView: (listener: (view: ViewSnapshot) => void) => () => void;
  /** Releases the WebGL context, the worker and the DOM. Returns the camera to restore later. */
  destroy: () => CameraView;
};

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
    style: buildStyle(roads),
    attributionControl: false, // the component shows it in both languages
    // North-up and flat until terrain arrives (E9).
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    renderWorldCopies: false,
    locale: { "Map.Title": options.label },
    ...(options.view ??
      (options.bounds === null
        ? {}
        : {
            bounds: options.bounds,
            fitBoundsOptions: fitOptions({ width: container.clientWidth, height: container.clientHeight }),
          })),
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

  // Also fires after MapLibre rebuilds the style for a restored context.
  map.on("style.load", () => {
    styleReady = true;
    applyRoads();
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

  return {
    hosts,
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
      map.remove();
      return view;
    },
  };
}
