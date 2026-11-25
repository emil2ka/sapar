/** Loads the terrain of the pack once per page; a second scene reuses the arrays. */
import { tilesRect, type GroundRect } from "./geo";
import type { TerrainArrays } from "./heights";
import { buildTerrain, type ReadPixels, type TerrainJob } from "./terrain-job";
import { TERRAIN_URL, TerrainManifestSchema, type TerrainManifest } from "./terrain-manifest";
import type { TerrainReply } from "./terrain.worker";

export type Terrain = TerrainArrays & { rect: GroundRect; cellKm: number; manifest: TerrainManifest };

/** Nothing from the worker for this long: it has not started (old WebView). Decoding itself reports progress. */
const WORKER_SILENCE_MS = 8_000;

const loads = new Map<number, Promise<Terrain>>();

/** The arrays are some thirty megabytes: kept for a moment after the last scene, for a quick way back, then let go. */
const KEEP_MS = 30_000;
let users = 0;
let keepTimer = 0;

/** Call while a scene needs the terrain; the returned function lets it go. */
export function holdTerrain(): () => void {
  users += 1;
  window.clearTimeout(keepTimer);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    users -= 1;
    if (users > 0) return;
    keepTimer = window.setTimeout(() => {
      if (users === 0) loads.clear();
    }, KEEP_MS);
  };
}

export function loadTerrain(zoom: number, onProgress: (share: number) => void): Promise<Terrain> {
  const known = loads.get(zoom);
  if (known) return known;
  const promise = load(zoom, onProgress).catch((error: unknown) => {
    loads.delete(zoom); // let a retry start over
    throw error;
  });
  // One detail level at a time: the arrays are tens of megabytes.
  loads.clear();
  loads.set(zoom, promise);
  return promise;
}

async function load(zoom: number, onProgress: (share: number) => void): Promise<Terrain> {
  const response = await fetch(`${TERRAIN_URL}/terrain.json`);
  if (!response.ok) throw new Error(`terrain.json: HTTP ${response.status}`);
  const manifest = TerrainManifestSchema.parse(await response.json());
  const shift = manifest.maxZoom - zoom;
  const grid = {
    minX: manifest.grid.minX >> shift,
    maxX: manifest.grid.maxX >> shift,
    minY: manifest.grid.minY >> shift,
    maxY: manifest.grid.maxY >> shift,
  };
  const rect = tilesRect(zoom, grid);
  const cellKm = rect.width / ((grid.maxX - grid.minX + 1) * manifest.tileSize);
  const job: TerrainJob = {
    baseUrl: new URL(TERRAIN_URL, window.location.href).href,
    zoom,
    grid,
    tileSize: manifest.tileSize,
    cellKm,
  };
  const report = (done: number, total: number) => onProgress(done / total);
  const arrays = await inWorker(job, report).catch((error: unknown) => {
    console.warn("Terrain worker is unavailable", error);
    return buildTerrain(job, readPixels, report);
  });
  return { ...arrays, rect, cellKm, manifest };
}

function inWorker(job: TerrainJob, onProgress: (done: number, total: number) => void): Promise<TerrainArrays> {
  return new Promise((resolve, reject) => {
    if (typeof OffscreenCanvas === "undefined") throw new Error("no OffscreenCanvas");
    const worker = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module" });
    let timer = 0;
    const finish = (settle: () => void) => {
      window.clearTimeout(timer);
      worker.terminate();
      settle();
    };
    const listen = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => finish(() => reject(new Error("worker is silent"))), WORKER_SILENCE_MS);
    };
    worker.onmessage = ({ data }: MessageEvent<TerrainReply>) => {
      listen();
      if (data.type === "progress") onProgress(data.done, data.total);
      else if (data.type === "done") finish(() => resolve(data.terrain));
      else finish(() => reject(new Error(data.message)));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish(() => reject(new Error(event.message)));
    };
    listen();
    worker.postMessage(job);
  });
}

const readPixels: ReadPixels = async (url, width, height) => {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("no 2d context");
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
};
