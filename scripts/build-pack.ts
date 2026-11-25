/**
 * Builds the Almaty region pack from the source catalog (BACKEND.md B02).
 *
 *   pnpm pack:build
 *
 * 1. Nominatim lookup → coordinates for every catalog OSM object.
 * 2. OSRM table → snap distance per POI; a POI farther than MAX_SNAP_M from a road is not car-routable.
 * 3. OSRM route for every ordered pair of routable POIs → distance, duration, road geometry.
 * 4. Writes public/packs/almaty/pack.json and the versioned geometry asset with sha256 + size,
 *    after validating both. Nothing is written if validation fails.
 *
 * HTTP responses are cached in scripts/.cache so re-runs do not hit the public servers again.
 * Public Nominatim/OSRM are best-effort demo services: one request per ~1.1 s, generic User-Agent.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ALMATY_CATALOG, ALMATY_PACK_VERSION, type CatalogEntry } from "@/data/regions/almaty.catalog";
import { findGeometryIssues, MAX_SNAP_M, validatePack, type EdgeGeometry } from "@/domain/pack";
import type { Edge, POI, RegionPack } from "@/domain/types";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE_DIR = path.join(ROOT, "scripts/.cache");
const OUT_DIR = path.join(ROOT, "public/packs/almaty");
const USER_AGENT = "sapar-hackathon-pack-builder/0.1";
const NOMINATIM = "https://nominatim.openstreetmap.org";
const OSRM = "https://router.project-osrm.org";
const REQUEST_GAP_MS = 1100;

type Coord = [number, number];

let lastRequestAt = 0;

async function cachedJson<T>(url: string): Promise<T> {
  const key = createHash("sha1").update(url).digest("hex");
  const file = path.join(CACHE_DIR, `${key}.json`);
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    // cache miss
  }
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const wait = lastRequestAt + REQUEST_GAP_MS * attempt - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as T;
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(file, JSON.stringify(body));
      return body;
    } catch (error) {
      if (attempt === 3) throw new Error(`GET ${url} failed: ${String(error)}`);
    }
  }
  throw new Error("unreachable");
}

function osmLookupId(osm: string): string {
  const [type, id] = osm.split("/");
  return `${type[0].toUpperCase()}${id}`;
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

async function resolveCoordinates(catalog: CatalogEntry[]): Promise<Map<string, Coord>> {
  const ids = catalog.map((c) => osmLookupId(c.osm)).join(",");
  const rows = await cachedJson<{ osm_type: string; osm_id: number; lat: string; lon: string }[]>(
    `${NOMINATIM}/lookup?format=jsonv2&osm_ids=${ids}`,
  );
  const byOsm = new Map(rows.map((r) => [`${r.osm_type}/${r.osm_id}`, [round5(Number(r.lon)), round5(Number(r.lat))] as Coord]));
  const coords = new Map<string, Coord>();
  for (const entry of catalog) {
    const coord = byOsm.get(entry.osm);
    if (!coord) throw new Error(`Nominatim did not resolve ${entry.osm} (${entry.id})`);
    coords.set(entry.id, coord);
  }
  return coords;
}

async function snapDistances(ids: string[], coords: Map<string, Coord>): Promise<Map<string, number>> {
  const list = ids.map((id) => (coords.get(id) as Coord).join(",")).join(";");
  const table = await cachedJson<{ code: string; sources: { distance: number }[] }>(
    `${OSRM}/table/v1/driving/${list}?annotations=distance`,
  );
  if (table.code !== "Ok") throw new Error(`OSRM table failed: ${table.code}`);
  return new Map(ids.map((id, i) => [id, Math.round(table.sources[i].distance)]));
}

async function route(from: Coord, to: Coord) {
  const res = await cachedJson<{
    code: string;
    routes: { distance: number; duration: number; geometry: { coordinates: Coord[] } }[];
  }>(`${OSRM}/route/v1/driving/${from.join(",")};${to.join(",")}?overview=simplified&geometries=geojson&steps=false`);
  if (res.code !== "Ok" || res.routes.length === 0) return null;
  const r = res.routes[0];
  return {
    distanceM: Math.round(r.distance),
    durationMin: Math.round(r.duration / 60),
    coordinates: r.geometry.coordinates.map(([lng, lat]) => [round5(lng), round5(lat)] as Coord),
  };
}

async function main() {
  const generatedAt = process.env.PACK_GENERATED_AT ?? `${new Date().toISOString().slice(0, 19)}Z`;
  const coords = await resolveCoordinates(ALMATY_CATALOG);
  const candidates = ALMATY_CATALOG.filter((c) => c.accessOverride === undefined).map((c) => c.id);
  const snaps = await snapDistances(candidates, coords);

  const pois: POI[] = ALMATY_CATALOG.map((entry) => {
    const snap = snaps.get(entry.id);
    const access: POI["access"] = entry.transfer
      ? "transfer"
      : (entry.accessOverride ?? (snap !== undefined && snap <= MAX_SNAP_M ? "car" : "unknown"));
    const notes = [entry.description];
    if (entry.transfer) {
      notes.push(`Трансфер туда и обратно: ${entry.transfer.priceKzt} ₸ с человека, ${entry.transfer.durationMin} мин — демо-оценка.`);
    }
    if (access === "unknown") {
      notes.push(`Ближайшая дорога по OSRM в ${snap} м — доступ на автомобиле не подтверждён, точка только для показа.`);
    }
    if (!entry.base) notes.push("Цена и время визита — демо-оценки, не проверены.");
    return {
      id: entry.id,
      name: entry.name,
      category: entry.category,
      tags: entry.tags,
      coordinates: coords.get(entry.id) as Coord,
      visitMinutes: entry.visitMinutes,
      feePerPersonKzt: entry.feePerPersonKzt,
      fixedFeeKzt: entry.fixedFeeKzt,
      access,
      infrastructure: { parking: null, toilet: null, food: null, mobileSignal: "unknown" },
      provenance: { source: "demo", sourceUrl: `https://www.openstreetmap.org/${entry.osm}`, observedAt: generatedAt },
      description: notes.join(" "),
      ...(entry.transfer
        ? { transfer: { ...entry.transfer, provenance: { source: "demo" as const, observedAt: generatedAt } } }
        : {}),
    };
  });

  const routable = pois.filter((p) => p.access === "car").map((p) => p.id).sort();
  const edges: Edge[] = [];
  const geometry: EdgeGeometry = { type: "FeatureCollection", features: [] };
  let done = 0;
  for (const from of routable) {
    for (const to of routable) {
      if (from === to) continue;
      const leg = await route(coords.get(from) as Coord, coords.get(to) as Coord);
      done += 1;
      if (done % 25 === 0) console.log(`  routes ${done}/${routable.length * (routable.length - 1)}`);
      if (!leg) {
        console.warn(`  no OSRM route ${from} → ${to}, edge omitted`);
        continue;
      }
      const id = `${from}__${to}`;
      edges.push({
        id,
        from,
        to,
        distanceM: leg.distanceM,
        durationMin: leg.durationMin,
        geometryId: id,
        accessible: true,
        provenance: { source: "provider", sourceUrl: OSRM, observedAt: generatedAt },
      });
      geometry.features.push({ type: "Feature", id, properties: { edgeId: id, from, to }, geometry: { type: "LineString", coordinates: leg.coordinates } });
    }
  }

  const geometryText = JSON.stringify(geometry);
  const geometryFile = `geometry-${ALMATY_PACK_VERSION}.geojson`;
  const geometryUrl = `/packs/almaty/${geometryFile}`;
  const pack: RegionPack = {
    regionId: "almaty",
    version: ALMATY_PACK_VERSION,
    generatedAt,
    pois,
    edges,
    events: [],
    assets: [
      {
        url: geometryUrl,
        sha256: createHash("sha256").update(geometryText).digest("hex"),
        bytes: Buffer.byteLength(geometryText),
      },
    ],
    overnightBaseIds: ALMATY_CATALOG.filter((c) => c.base).map((c) => c.id),
    geometryAssetUrl: geometryUrl,
  };

  const checked = validatePack(pack);
  const issues = [...(checked.ok ? [] : checked.issues), ...findGeometryIssues(pack, geometry)];
  if (issues.length > 0) {
    console.error(issues.join("\n"));
    throw new Error(`Pack validation failed with ${issues.length} issue(s); nothing written.`);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const packText = `${JSON.stringify(pack, null, 2)}\n`;
  await writeFile(path.join(OUT_DIR, geometryFile), geometryText);
  await writeFile(path.join(OUT_DIR, "pack.json"), packText);

  console.log(`Pack ${pack.version}: ${pois.length} POIs, ${routable.length} car-routable, ${edges.length} edges`);
  for (const p of pois) {
    console.log(`  ${p.id.padEnd(20)} ${p.access.padEnd(8)} snap ${String(snaps.get(p.id) ?? "—").padStart(6)} m`);
  }
  console.log(`  pack.json ${Buffer.byteLength(packText)} B, ${geometryFile} ${Buffer.byteLength(geometryText)} B`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
