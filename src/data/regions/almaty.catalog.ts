/**
 * Source catalog for the Almaty pilot pack. Input to scripts/build-pack.ts.
 *
 * Real (resolved at build time): coordinates from the OSM object below (Nominatim lookup),
 * road distances, durations and geometry from OSRM, car reachability from OSRM snap distance.
 * DEMO assumptions (not verified): fees, visit minutes, tags, categories. See docs/DATA_SOURCES.md.
 */
import type { POI } from "@/domain/types";

export type CatalogEntry = {
  id: string;
  name: string;
  /** OSM object, e.g. "way/597165208". */
  osm: string;
  category: string;
  tags: string[];
  visitMinutes: number;
  /** DEMO estimate; null = unknown (the optimizer will not route there). */
  feePerPersonKzt: number | null;
  fixedFeeKzt: number | null;
  /** Overnight base: visitMinutes 0, no fee. */
  base?: boolean;
  /** Force non-car access regardless of road proximity (e.g. hiking-only). */
  accessOverride?: Exclude<POI["access"], "car" | "transfer">;
  /** DEMO estimate of a paid round-trip transfer (per person) from a car-reachable POI; sets access "transfer". */
  transfer?: { fromPoiId: string; priceKzt: number; durationMin: number };
  description: string;
};

export const ALMATY_PACK_VERSION = "demo-1.1.0";

/** Interest vocabulary for the planner form; every tag below comes from this list. */
export const ALMATY_INTERESTS = [
  "nature",
  "lake",
  "canyon",
  "mountains",
  "waterfall",
  "hiking",
  "photo",
  "desert",
  "history",
  "city",
] as const;

const PARK_FEE = 1500;
const base = (id: string, name: string, osm: string, category: string, description: string): CatalogEntry => ({
  id,
  name,
  osm,
  category,
  tags: ["base"],
  visitMinutes: 0,
  feePerPersonKzt: 0,
  fixedFeeKzt: 0,
  base: true,
  description,
});

export const ALMATY_CATALOG: CatalogEntry[] = [
  base("almaty", "Алматы", "relation/2465058", "city", "Старт и финиш, база для ночёвки."),
  base("saty", "Саты", "way/38804464", "village", "Село у Кольсая и Каинды, база для ночёвки."),
  base("kegen", "Кеген", "way/38804393", "village", "Райцентр у Чарына и Чёрного каньона, база для ночёвки."),
  base("esik", "Есик", "relation/2479316", "town", "Город у Иссыкского озера, база для ночёвки."),
  base("basshi", "Басши", "way/395100860", "village", "Село у Алтын-Эмеля, база для ночёвки."),
  base("qonaev", "Конаев", "way/201668779", "town", "Город у Капшагайского водохранилища, база для ночёвки."),

  {
    id: "charyn",
    name: "Чарынский каньон (Долина замков)",
    osm: "way/597165208",
    category: "canyon",
    tags: ["nature", "canyon", "hiking", "photo"],
    visitMinutes: 150,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Каньон реки Чарын, Долина замков.",
  },
  {
    id: "black-canyon",
    name: "Чёрный каньон",
    osm: "node/1328316042",
    category: "canyon",
    tags: ["nature", "canyon", "photo"],
    visitMinutes: 60,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    description: "Смотровая точка над каньоном Чарына.",
  },
  {
    id: "moon-canyon",
    name: "Лунный каньон",
    osm: "node/7296624787",
    category: "canyon",
    tags: ["nature", "canyon", "photo"],
    visitMinutes: 60,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    description: "Смотровая точка, каньон Темирлик.",
  },
  {
    id: "kolsai-1",
    name: "Кольсай №1",
    osm: "way/117881869",
    category: "lake",
    tags: ["nature", "lake", "mountains", "hiking"],
    visitMinutes: 120,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Нижнее Кольсайское озеро.",
  },
  {
    id: "kolsai-2",
    name: "Кольсай №2",
    osm: "way/237179072",
    category: "lake",
    tags: ["nature", "lake", "mountains", "hiking"],
    visitMinutes: 240,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    accessOverride: "walk",
    description: "Среднее Кольсайское озеро. Только пешком от Кольсая №1, на автомобиле не доехать.",
  },
  {
    id: "kaindy",
    name: "Озеро Каинды",
    osm: "way/60961015",
    category: "lake",
    tags: ["nature", "lake", "photo"],
    visitMinutes: 120,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    transfer: { fromPoiId: "saty", priceKzt: 5000, durationMin: 120 },
    description: "Затопленный еловый лес. Последний участок дороги — на джипе из Саты.",
  },
  {
    id: "big-almaty-lake",
    name: "Большое Алматинское озеро",
    osm: "relation/3427772",
    category: "lake",
    tags: ["nature", "lake", "mountains", "photo"],
    visitMinutes: 90,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Высокогорное озеро в Иле-Алатауском парке.",
  },
  {
    id: "issyk-lake",
    name: "Иссыкское озеро",
    osm: "relation/21793235",
    category: "lake",
    tags: ["nature", "lake", "mountains"],
    visitMinutes: 90,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Горное озеро выше Есика.",
  },
  {
    id: "bartogay",
    name: "Бартогайское водохранилище",
    osm: "relation/19802418",
    category: "lake",
    tags: ["nature", "lake", "photo"],
    visitMinutes: 60,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    description: "Водохранилище на реке Чилик.",
  },
  {
    id: "medeu",
    name: "Медеу",
    osm: "way/171504564",
    category: "landmark",
    tags: ["mountains", "city", "photo"],
    visitMinutes: 90,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    description: "Высокогорный каток.",
  },
  {
    id: "shymbulak",
    name: "Шымбулак",
    osm: "way/1254871130",
    category: "resort",
    tags: ["mountains", "photo"],
    visitMinutes: 180,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    transfer: { fromPoiId: "medeu", priceKzt: 10000, durationMin: 60 },
    description: "Горнолыжный курорт. Подъём канатной дорогой от Медеу.",
  },
  {
    id: "kok-tobe",
    name: "Кок-Тобе",
    osm: "node/1826331904",
    category: "landmark",
    tags: ["city", "photo"],
    visitMinutes: 90,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    description: "Гора и смотровая площадка над городом.",
  },
  {
    id: "butakovka-waterfall",
    name: "Бутаковский водопад",
    osm: "node/1843570839",
    category: "waterfall",
    tags: ["nature", "waterfall", "hiking"],
    visitMinutes: 150,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Водопад в ущелье Бутаковка.",
  },
  {
    id: "bear-waterfall",
    name: "Медвежий водопад (Тургень)",
    osm: "node/1843530729",
    category: "waterfall",
    tags: ["nature", "waterfall", "hiking"],
    visitMinutes: 120,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Водопад в Тургеньском ущелье.",
  },
  {
    id: "tamgaly-tas",
    name: "Тамгалы-Тас",
    osm: "node/4301218678",
    category: "heritage",
    tags: ["history", "photo"],
    visitMinutes: 90,
    feePerPersonKzt: 0,
    fixedFeeKzt: 0,
    description: "Петроглифы на берегу Или.",
  },
  {
    id: "singing-dune",
    name: "Поющий бархан",
    osm: "way/395260130",
    category: "desert",
    tags: ["nature", "desert", "photo"],
    visitMinutes: 120,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Бархан в парке Алтын-Эмель.",
  },
  {
    id: "aktau-mountains",
    name: "Горы Актау",
    osm: "node/4398750792",
    category: "desert",
    tags: ["nature", "desert", "mountains", "photo"],
    visitMinutes: 150,
    feePerPersonKzt: PARK_FEE,
    fixedFeeKzt: 0,
    description: "Меловые горы в парке Алтын-Эмель.",
  },
];
