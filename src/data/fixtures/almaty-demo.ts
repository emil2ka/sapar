/**
 * Minimal DEMO region pack for the Almaty pilot (B01). Everything here is labeled demo.
 *
 * Real data: coordinates (OpenStreetMap via Nominatim/Overpass) and road distances/durations
 * (OSRM public demo server, free-flow car estimates), retrieved 2026-11-25.
 * Demo assumptions: fees, visit times, infrastructure, opening hours. See docs/DATA_SOURCES.md.
 * Edge geometry is not built yet (geometryAssetUrl = null) — that is B02.
 */
import type { Edge, POI, Provenance, RegionPack } from "@/domain/types";

export const DEMO_RETRIEVED_AT = "2026-11-25T11:40:00Z";

const osmProvenance = (osm: string): Provenance => ({
  source: "demo",
  sourceUrl: `https://www.openstreetmap.org/${osm}`,
  observedAt: DEMO_RETRIEVED_AT,
});

const osrmProvenance: Provenance = {
  source: "provider",
  sourceUrl: "https://router.project-osrm.org",
  observedAt: DEMO_RETRIEVED_AT,
};

const DEMO_PRICE_NOTE = "Цены, время визита и инфраструктура — демо-оценки, не проверены.";

export const DEMO_POIS: POI[] = [
  {
    id: "almaty",
    name: "Алматы",
    category: "city",
    tags: ["base"],
    coordinates: [76.9457275, 43.2363924],
    visitMinutes: 0,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    access: "car",
    infrastructure: { parking: true, toilet: true, food: true, mobileSignal: "good" },
    provenance: osmProvenance("relation/2465058"),
    description: "Старт и финиш маршрута.",
  },
  {
    id: "charyn",
    name: "Чарынский каньон (Долина замков)",
    category: "canyon",
    tags: ["nature", "hiking", "photo"],
    coordinates: [79.0701232, 43.3523719],
    visitMinutes: 150,
    feePerPersonKzt: 1500,
    fixedFeeKzt: 0,
    access: "car",
    infrastructure: { parking: true, toilet: null, food: null, mobileSignal: "unknown" },
    provenance: osmProvenance("way/597165208"),
    description: `Каньон реки Чарын. ${DEMO_PRICE_NOTE}`,
  },
  {
    id: "kolsai-1",
    name: "Кольсай №1",
    category: "lake",
    tags: ["nature", "hiking", "lake"],
    coordinates: [78.3237144, 42.9838765],
    visitMinutes: 120,
    feePerPersonKzt: 1500,
    fixedFeeKzt: 0,
    access: "car",
    infrastructure: { parking: true, toilet: null, food: null, mobileSignal: "unknown" },
    provenance: osmProvenance("way/117881869"),
    description: `Нижнее Кольсайское озеро. ${DEMO_PRICE_NOTE}`,
  },
  {
    id: "kaindy",
    name: "Озеро Каинды",
    category: "lake",
    tags: ["nature", "lake", "photo"],
    coordinates: [78.4659855, 42.9845567],
    visitMinutes: 120,
    feePerPersonKzt: null,
    fixedFeeKzt: null,
    access: "unknown",
    infrastructure: { parking: null, toilet: null, food: null, mobileSignal: "unknown" },
    provenance: osmProvenance("way/60961015"),
    description:
      "Только для показа: OSRM привязывает точку к дороге в 4,4 км от озера, автомобильный доступ не подтверждён. Рёбер нет.",
  },
  {
    id: "saty",
    name: "Саты",
    category: "village",
    tags: ["base", "lodging"],
    coordinates: [78.408775, 43.070591],
    visitMinutes: 0,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    access: "car",
    infrastructure: { parking: null, toilet: null, food: null, mobileSignal: "unknown" },
    provenance: osmProvenance("way/38804464"),
    description: "Село — база для ночёвки у Кольсая.",
  },
];

/** Routable node order used for the OSRM table request. Kaindy is excluded (display-only). */
const ROUTABLE = ["almaty", "charyn", "kolsai-1", "saty"] as const;

/** OSRM table: meters and seconds, rows = from, cols = to, in ROUTABLE order. */
const OSRM_DISTANCE_M = [
  [0, 214370, 293135, 279239],
  [214537, 0, 105348, 91452],
  [293301, 105348, 0, 14305],
  [279406, 91452, 14305, 0],
];
const OSRM_DURATION_S = [
  [0, 12961, 19487, 17879],
  [12984, 0, 13180, 11573],
  [19519, 13185, 0, 1673],
  [17916, 11582, 1671, 0],
];

export const DEMO_EDGES: Edge[] = ROUTABLE.flatMap((from, i) =>
  ROUTABLE.flatMap((to, j): Edge[] => {
    if (i === j) return [];
    const id = `${from}__${to}`;
    return [
      {
        id,
        from,
        to,
        distanceM: OSRM_DISTANCE_M[i][j],
        durationMin: Math.round(OSRM_DURATION_S[i][j] / 60),
        geometryId: id,
        accessible: true,
        provenance: osrmProvenance,
      },
    ];
  }),
);

export const DEMO_PACK: RegionPack = {
  regionId: "almaty",
  version: "demo-0.1.0",
  generatedAt: DEMO_RETRIEVED_AT,
  pois: DEMO_POIS,
  edges: DEMO_EDGES,
  events: [],
  assets: [],
  overnightBaseIds: ["saty", "almaty"],
  geometryAssetUrl: null,
};
