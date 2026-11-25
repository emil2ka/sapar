/**
 * Detailed road lines for the map (E9). The pack itself is not touched.
 *
 *   node_modules/.bin/tsx scripts/terrain/build-roads.ts
 *
 * The pack stores OSRM lines with `overview=simplified`: straight pieces of up to 50 km, which cut through
 * mountains in 3D. This asks the same public server for the same edges with `overview=full`, one request per
 * 1.1 s, cached in scripts/.cache/roads (not in git), and writes public/packs/almaty/terrain/roads.json.
 * Distances and times still come from the pack. An edge is kept only when the detailed line is the same road:
 * the distance agrees within 1 % and the points of the pack lie on it.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildTopology, decodeArc, distanceToLine, encodeArc, lineOf, type Point } from "./topology";

const ROOT = path.resolve(import.meta.dirname, "../..");
const CACHE_DIR = path.join(ROOT, "scripts/.cache/roads");
const PACK_DIR = path.join(ROOT, "public/packs/almaty");
const OSRM = "https://router.project-osrm.org";
const USER_AGENT = "sapar-hackathon-pack-builder/0.1";
const REQUEST_GAP_MS = 1100;
/** Below a texel of the terrain and the width of a line at the closest zoom. */
const TOLERANCE_M = 8;
/** Pack coordinates are rounded to 1 m and simplified, so they may sit a little off the detailed line. */
const MAX_OFF_M = 40;

type PackEdge = { id: string; from: string; to: string; distanceM: number; geometryId: string };
type Pack = { version: string; pois: { id: string; coordinates: [number, number] }[]; edges: PackEdge[] };
type Route = { distance: number; duration: number; geometry: { coordinates: [number, number][] } };

let lastRequestAt = 0;

async function route(from: [number, number], to: [number, number]): Promise<Route | null> {
  const url = `${OSRM}/route/v1/driving/${from.join(",")};${to.join(",")}?overview=full&geometries=geojson&steps=false`;
  const file = path.join(CACHE_DIR, `${createHash("sha1").update(url).digest("hex")}.json`);
  try {
    return JSON.parse(await readFile(file, "utf8")) as Route;
  } catch {
    // Not in the cache yet.
  }
  for (let attempt = 1; ; attempt += 1) {
    const gap = lastRequestAt + REQUEST_GAP_MS * attempt - Date.now();
    if (gap > 0) await new Promise((resolve) => setTimeout(resolve, gap));
    lastRequestAt = Date.now();
    try {
      const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as { code: string; routes: Route[] };
      if (body.code !== "Ok" || body.routes.length === 0) return null;
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(file, JSON.stringify(body.routes[0]));
      return body.routes[0];
    } catch (error) {
      if (attempt === 4) throw new Error(`GET ${url}: ${String(error)}`);
    }
  }
}

const toInt = ([lng, lat]: [number, number]): Point => [Math.round(lng * 1e5), Math.round(lat * 1e5)];

async function main() {
  const pack = JSON.parse(await readFile(path.join(PACK_DIR, "pack.json"), "utf8")) as Pack;
  const geometry = JSON.parse(await readFile(path.join(PACK_DIR, `geometry-${pack.version}.geojson`), "utf8")) as {
    features: { id: string; geometry: { coordinates: [number, number][] } }[];
  };
  const packLines = new Map(geometry.features.map((feature) => [feature.id, feature.geometry.coordinates.map(toInt)]));
  const places = new Map(pack.pois.map((poi) => [poi.id, poi.coordinates]));

  const lines: Record<string, Point[]> = {};
  const rejected: string[] = [];
  let done = 0;
  for (const edge of pack.edges) {
    const found = await route(places.get(edge.from) as [number, number], places.get(edge.to) as [number, number]);
    done += 1;
    if (done % 50 === 0) console.log(`  ${done}/${pack.edges.length}`);
    const coarse = packLines.get(edge.geometryId);
    if (found === null || coarse === undefined) {
      rejected.push(`${edge.id}: no line`);
      continue;
    }
    const line = found.geometry.coordinates.map(toInt);
    const distanceOff = Math.abs(found.distance - edge.distanceM) / edge.distanceM;
    const off = Math.max(...coarse.map((point) => distanceToLine(point, line)));
    if (distanceOff > 0.01 || off > MAX_OFF_M) {
      rejected.push(`${edge.id}: distance ${(distanceOff * 100).toFixed(2)} %, off ${Math.round(off)} m`);
      continue;
    }
    lines[edge.geometryId] = line;
  }

  const topology = buildTopology(lines, TOLERANCE_M);
  for (const [id, refs] of Object.entries(topology.lines)) {
    const line = lineOf(refs, topology.arcs.map((arc) => decodeArc(encodeArc(arc))));
    const [first, last] = [lines[id][0], lines[id][lines[id].length - 1]];
    if (String(line[0]) !== String(first) || String(line[line.length - 1]) !== String(last)) throw new Error(`Broken line ${id}`);
  }
  const file = {
    version: "1.0.0",
    packVersion: pack.version,
    source: OSRM,
    attribution: "© OpenStreetMap contributors, ODbL. Routing by OSRM.",
    toleranceM: TOLERANCE_M,
    scale: 1e5,
    arcs: topology.arcs.map(encodeArc),
    lines: topology.lines,
  };
  const text = JSON.stringify(file);
  await writeFile(path.join(PACK_DIR, "terrain/roads.json"), text);
  const points = topology.arcs.reduce((sum, arc) => sum + arc.length, 0);
  console.log({ edges: Object.keys(lines).length, arcs: topology.arcs.length, points, bytes: Buffer.byteLength(text), rejected });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
