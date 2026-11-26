/**
 * Canonical domain schemas (AGENTS.md §7). Owned by Developer B.
 *
 * Units: money = integer KZT, durations = integer minutes, distance = meters,
 * timestamps = ISO 8601 UTC, coordinates = GeoJSON [longitude, latitude].
 *
 * Fields marked EXTENSION are the minimal additions proposed in
 * INTEGRATION.md §2 (Edge.id, RegionPack.overnightBaseIds, geometry lookup).
 * They are pending Developer A's review at the H3 contract checkpoint.
 */
import { z } from "zod";

const id = z.string().min(1).max(128);
const isoDateTime = z.iso.datetime({ offset: false });
const kzt = z.number().int().nonnegative();
const minutes = z.number().int().nonnegative();
const meters = z.number().int().nonnegative();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");

export const SourceKindSchema = z.enum(["official", "provider", "community", "demo"]);

export const ProvenanceSchema = z.object({
  source: SourceKindSchema,
  sourceUrl: z.url().optional(),
  observedAt: isoDateTime,
  expiresAt: isoDateTime.optional(),
});

/** [longitude, latitude], WGS84. */
export const CoordinatesSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);

export const OpeningWindowSchema = z.object({
  /** 0 = Sunday … 6 = Saturday, local Asia/Almaty time. */
  weekday: z.number().int().min(0).max(6),
  start: hhmm,
  end: hhmm,
});

export const PoiSchema = z.object({
  id,
  name: z.string().min(1),
  category: z.string().min(1),
  tags: z.array(z.string().min(1)),
  coordinates: CoordinatesSchema,
  visitMinutes: minutes,
  /** null = unknown, never "free". */
  feePerPersonKzt: kzt.nullable(),
  fixedFeeKzt: kzt.nullable(),
  access: z.enum(["car", "transfer", "walk", "unknown"]),
  infrastructure: z.object({
    parking: z.boolean().nullable(),
    toilet: z.boolean().nullable(),
    food: z.boolean().nullable(),
    mobileSignal: z.enum(["good", "weak", "none", "unknown"]),
  }),
  openingWindows: z.array(OpeningWindowSchema).optional(),
  provenance: ProvenanceSchema,
  description: z.string(),
  /**
   * EXTENSION (C0): POI reachable only by a paid transfer (e.g. jeep) from another POI.
   * priceKzt is per person, round trip from `fromPoiId`; durationMin is round-trip travel time.
   */
  transfer: z
    .object({ fromPoiId: id, priceKzt: kzt, durationMin: minutes, provenance: ProvenanceSchema })
    .optional(),
});

export const EdgeSchema = z.object({
  /** EXTENSION: stable directed edge ID, convention `${from}__${to}`. */
  id,
  from: id,
  to: id,
  distanceM: meters,
  durationMin: minutes,
  /** Feature `id` inside the pack's geometry asset (see RegionPack.geometryAssetUrl). */
  geometryId: id,
  accessible: z.boolean(),
  provenance: ProvenanceSchema,
});

export const ProfileSchema = z.enum(["economy", "balanced", "adventure"]);
export const NightDrivingSchema = z.enum(["allow", "avoid", "forbid"]);
/** Observation is still present, or the traveler reports it is already resolved (e.g. "уже открыто"). */
export const PolaritySchema = z.enum(["present", "resolved"]);

export const TripInputSchema = z
  .object({
    startId: id,
    endId: id,
    /** Local calendar date YYYY-MM-DD in Asia/Almaty. */
    startDate: z.iso.date(),
    days: z.number().int().min(1).max(3),
    people: z.number().int().min(1).max(20),
    budgetKzt: kzt.positive(),
    reserveKzt: kzt,
    interests: z.array(z.string().min(1)),
    requiredPoiIds: z.array(id),
    /** EXTENSION: POIs the traveler chose to avoid; persisted on accept so later replans keep them out. */
    avoidPoiIds: z.array(id).optional(),
    /** EXTENSION (C0): driving after sunset. Default (undefined) behaves as DEFAULT_NIGHT_DRIVING. */
    nightDriving: NightDrivingSchema.optional(),
    dailyMinutes: z.number().int().min(60).max(1440),
    fuelPriceKztPerL: kzt.positive(),
    consumptionLPer100Km: z.number().positive().max(50),
    foodPerPersonDayKzt: kzt,
    lodgingPerGroupNightKzt: kzt,
    profile: ProfileSchema,
  })
  .refine((input) => input.reserveKzt <= input.budgetKzt, {
    message: "reserveKzt must not exceed budgetKzt",
    path: ["reserveKzt"],
  });

export const StopSchema = z.object({
  poiId: id,
  day: z.number().int().min(1),
  /** Minutes since local midnight of that day. */
  arrivalMinute: minutes,
  departureMinute: minutes,
  status: z.enum(["planned", "visited", "skipped"]),
});

export const CostBreakdownSchema = z.object({
  fuel: kzt,
  food: kzt,
  lodging: kzt,
  fees: kzt,
  transfer: kzt,
  other: kzt,
  total: kzt,
});

export const PlanSchema = z.object({
  id,
  revision: z.number().int().nonnegative(),
  stops: z.array(StopSchema),
  edgeIds: z.array(id),
  cost: CostBreakdownSchema,
  driveMinutes: minutes,
  distanceM: meters,
  score: z.number(),
  warnings: z.array(z.string()),
  packVersion: z.string().min(1),
});

export const ExpenseSchema = z.object({
  id,
  tripId: id,
  category: z.string().min(1),
  amountKzt: kzt,
  createdAt: isoDateTime,
  note: z.string().max(500).optional(),
  /**
   * EXTENSION (C0, PLAN §4.1): what a prepaid expense covers, so replan never counts it twice.
   * { fromDay, toDay }: food for those trip days / lodging for the nights after those days.
   * { liters }: fuel bought (e.g. a full tank); unused liters reduce future fuel.
   * Without `covers` an expense is treated as paying for what was already consumed.
   */
  covers: z
    .union([
      z.object({ fromDay: z.number().int().min(1), toDay: z.number().int().min(1) }).refine((c) => c.fromDay <= c.toDay, {
        message: "fromDay must not exceed toDay",
      }),
      z.object({ liters: z.number().positive().max(500) }),
    ])
    .optional(),
});

export const TripSchema = z.object({
  id,
  input: TripInputSchema,
  activePlan: PlanSchema,
  previousPlans: z.array(PlanSchema),
  currentPoiId: id,
  currentDay: z.number().int().min(1),
  currentMinute: minutes,
  visitedPoiIds: z.array(id),
  expenses: z.array(ExpenseSchema),
  updatedAt: isoDateTime,
});

export const EventTypeSchema = z.enum([
  "closure",
  "crowd",
  "parking",
  "toilet",
  "price",
  "weather",
  "waste",
  "other",
]);
export const SeveritySchema = z.enum(["info", "warning", "critical"]);

export const TravelEventSchema = z
  .object({
    id,
    poiId: id.optional(),
    edgeId: id.optional(),
    type: EventTypeSchema,
    severity: SeveritySchema,
    status: z.enum(["unverified", "confirmed", "expired"]),
    confidence: z.number().min(0).max(1),
    observedAt: isoDateTime,
    expiresAt: isoDateTime,
    source: SourceKindSchema,
    description: z.string().min(1).max(500),
    waitMinutes: minutes.optional(),
    priceKzt: kzt.optional(),
    /** EXTENSION (C0): "resolved" events are evidence against an issue and never block routes. Default present. */
    polarity: PolaritySchema.optional(),
  })
  .refine((event) => event.poiId !== undefined || event.edgeId !== undefined, {
    message: "An event must reference a poiId or an edgeId",
  });

export const ReportSchema = z.object({
  id,
  poiId: id,
  text: z.string().trim().min(1).max(1000),
  createdAt: isoDateTime,
  status: z.enum(["pending", "synced", "failed"]),
  demo: z.boolean(),
});

export const PackAssetSchema = z.object({
  url: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/, "Expected lowercase hex SHA-256"),
  bytes: z.number().int().nonnegative(),
});

export const RegionPackSchema = z.object({
  regionId: id,
  version: z.string().min(1),
  generatedAt: isoDateTime,
  pois: z.array(PoiSchema),
  edges: z.array(EdgeSchema),
  events: z.array(TravelEventSchema),
  assets: z.array(PackAssetSchema),
  /** EXTENSION: POI IDs where a day may end (overnight stays). */
  overnightBaseIds: z.array(id),
  /** EXTENSION: url of the GeoJSON FeatureCollection asset holding edge geometries; null until built. */
  geometryAssetUrl: z.string().min(1).nullable(),
  /**
   * EXTENSION (C0): elevation profiles per Edge.geometryId, stored as an asset (ElevationProfilesSchema
   * in pack.ts) sampled every `sampleSpacingM` meters along the geometry. Absent until relief is built.
   */
  elevation: z.object({ assetUrl: z.string().min(1), sampleSpacingM: z.number().int().positive() }).nullable().optional(),
});
