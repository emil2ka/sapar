/**
 * The day's road drawn into a prerendered scene, with the names of its stops, as in the approved mockups.
 * `public/scenes/<camera>.proj.json` (made with the scenes) tells where each point of the region lands on
 * the picture and whether a ridge hides it. The road is painted into a copy of the picture, so the glass
 * over it bends the road too. Browser-only.
 */
import type { Coordinates } from "@/domain/types";

/** Cameras of the prerendered scenes; `wide` is the landscape crop of wide screens. */
export type SceneCamera = "road" | "region" | "wide";

export type SceneStop = { at: Coordinates; name: string; current: boolean };
export type SceneRoute = { lines: readonly (readonly Coordinates[])[]; stops: readonly SceneStop[] };

type Grid = { lon0: number; lat0: number; step: number; cols: number; rows: number; x: Int16Array; y: Int16Array; visible: Uint8Array };
type Point = { u: number; v: number; seen: boolean };

const grids = new Map<SceneCamera, Promise<Grid>>();

function bytes(text: string): Uint8Array {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function loadGrid(camera: SceneCamera): Promise<Grid> {
  let grid = grids.get(camera);
  if (!grid) {
    grid = fetch(`/scenes/${camera}.proj.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`${camera}.proj.json: HTTP ${response.status}`);
        return response.json() as Promise<{ lon0: number; lat0: number; step: number; cols: number; rows: number; x: string; y: string; visible: string }>;
      })
      .then((data) => ({
        ...data,
        // numpy wrote little-endian int16, as every browser reads them.
        x: new Int16Array(bytes(data.x).buffer),
        y: new Int16Array(bytes(data.y).buffer),
        visible: bytes(data.visible),
      }));
    grid.catch(() => grids.delete(camera));
    grids.set(camera, grid);
  }
  return grid;
}

/** Position on the picture (0..1 of its width and height) and whether the place is in sight. */
function project(grid: Grid, [lon, lat]: Coordinates): Point | null {
  const fx = (lon - grid.lon0) / grid.step;
  const fy = (lat - grid.lat0) / grid.step;
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= grid.cols - 1 || j >= grid.rows - 1) return null;
  const a = fx - i;
  const b = fy - j;
  const at = (array: Int16Array, c: number, r: number) => array[r * grid.cols + c] / 10000;
  const mix = (array: Int16Array) =>
    at(array, i, j) * (1 - a) * (1 - b) + at(array, i + 1, j) * a * (1 - b) + at(array, i, j + 1) * (1 - a) * b + at(array, i + 1, j + 1) * a * b;
  const cell = Math.round(fy) * grid.cols + Math.round(fx);
  const seen = ((grid.visible[cell >> 3] >> (7 - (cell & 7))) & 1) === 1;
  return { u: mix(grid.x), v: mix(grid.y), seen };
}

/** Share of the route that is in sight and inside the picture, 0..1. */
export async function coverage(camera: SceneCamera, route: SceneRoute): Promise<number> {
  const grid = await loadGrid(camera);
  const points = route.lines.flat().filter((_, i) => i % 4 === 0);
  if (points.length === 0) return 0;
  const shown = points.filter((at) => {
    const p = project(grid, at);
    return p !== null && p.seen && p.u > 0.02 && p.u < 0.98 && p.v > 0.2 && p.v < 0.95;
  });
  return shown.length / points.length;
}

/**
 * A copy of `image` with the route and the names of its stops. `scale` is how many CSS pixels one pixel
 * of the picture takes on screen, so that lines and names keep their size. `light`: a light sky.
 */
export async function paintRoute(image: HTMLImageElement, camera: SceneCamera, route: SceneRoute, scale: number, light: boolean): Promise<Blob | null> {
  const grid = await loadGrid(camera);
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const css = (px: number) => px / scale;

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = css(2.4);
  ctx.shadowColor = "rgb(0 0 0 / 0.25)";
  ctx.shadowBlur = css(3);
  for (const line of route.lines) {
    let open = false;
    ctx.beginPath();
    for (const at of line) {
      const p = project(grid, at);
      if (!p || !p.seen) {
        open = false;
        continue;
      }
      if (open) ctx.lineTo(p.u * w, p.v * h);
      else ctx.moveTo(p.u * w, p.v * h);
      open = true;
    }
    ctx.stroke();
  }

  const family = getComputedStyle(document.body).fontFamily;
  for (const stop of route.stops) {
    const p = project(grid, stop.at);
    if (!p || !p.seen || p.u < 0 || p.u > 1 || p.v < 0 || p.v > 1) continue;
    const x = p.u * w;
    const y = p.v * h;
    if (stop.current) {
      ctx.shadowBlur = css(4);
      ctx.beginPath();
      ctx.arc(x, y, css(7), 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, css(4), 0, Math.PI * 2);
      ctx.fillStyle = "#ffb52e";
      ctx.fill();
    }
    ctx.font = `${stop.current ? 600 : 500} ${css(13)}px ${family}`;
    ctx.textBaseline = "middle";
    const width = ctx.measureText(stop.name).width;
    const gap = css(stop.current ? 12 : 6);
    const left = x + gap + width > w * 0.97 ? x - gap - width : x + gap;
    ctx.shadowColor = light ? "#ffffff" : "#0b1626";
    ctx.shadowBlur = css(4);
    ctx.fillStyle = light ? "#06223f" : "#ffffff";
    ctx.fillText(stop.name, left, y);
    ctx.fillText(stop.name, left, y);
  }
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
}
