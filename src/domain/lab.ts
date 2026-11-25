/**
 * `/lab` measurements (PLAN.md §9, N10): random trips through the real engine, hard-constraint checks,
 * latency percentiles and the beam's gap to an exhaustive search on small instances.
 * Pure and deterministic for a given seed; the caller injects the clock (e.g. `performance.now`).
 */
import type { PlanResult } from "./contracts";
import { checkPlanInvariants, INVARIANT_IDS, type InvariantId, type InvariantViolation } from "./invariants";
import { planTrip, type SearchStats } from "./optimizer";
import type { NightDriving, Profile, RegionPack, TripInput } from "./types";

export const LAB_DEFAULT_RUNS = 200;
export const LAB_DEFAULT_GAP_RUNS = 30;
/** Expansion cap of the exact reference; above it the instance is reported as unsolved, never guessed. */
export const LAB_EXACT_MAX_EXPANSIONS = 400_000;
/** Trip lengths used for the gap; 3-day exhaustive search takes seconds per instance, so it is left out. */
export const LAB_GAP_DAYS = [1, 2] as const;

const INTERESTS = ["nature", "lake", "canyon", "mountains", "waterfall", "hiking", "photo", "desert", "history", "city"];
const DATES = ["2026-12-05", "2027-03-20", "2027-06-21"];
const PROFILES: Profile[] = ["economy", "balanced", "adventure"];
const NIGHT: NightDriving[] = ["allow", "avoid", "forbid"];

export type LabOptions = {
  now: string;
  /** Milliseconds, monotonic. */
  clock: () => number;
  seed?: number;
  runs?: number;
  gapRuns?: number;
  /** Measured pack size on disk / in cache, if the caller knows it. */
  packBytes?: number;
};

export type LabReport = {
  seed: number;
  packVersion: string;
  packBytes: number | null;
  runs: number;
  outcomes: { planned: number; infeasible: number; searchExhausted: number; invalidInput: number };
  plansChecked: number;
  /** Count per invariant; all zero means every returned plan satisfied every hard constraint. */
  violations: Record<InvariantId, number>;
  /** Up to 5 concrete violations, for debugging. */
  violationExamples: (InvariantViolation & { run: number })[];
  latencyMs: { p50: number; p95: number; max: number };
  gap: {
    /** 1- and 2-day trips compared against the exhaustive search (no beam, no dominance pruning). */
    instances: number;
    /** Exhaustive search finished under its cap, so its answer is the true optimum of the model. */
    exactSolved: number;
    /** Solved and proven infeasible by both. */
    bothInfeasible: number;
    /** Both found a plan and the beam's best score equals the optimum. */
    matchedOptimum: number;
    /** Exhaustive found a plan, beam found none. */
    beamMissed: number;
    /** Optimum score − beam score over instances where both found a plan. */
    meanScoreGap: number;
    maxScoreGap: number;
  };
};

/** mulberry32: tiny deterministic PRNG, identical in Node and every browser. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random trip from Almaty, same ranges as the CI property test. */
export function randomTripInput(rng: () => number, pack: RegionPack, days?: number): TripInput {
  const int = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)] as T;
  const bases = new Set(pack.overnightBaseIds);
  const visitable = pack.pois
    .filter((p) => !bases.has(p.id) && (p.access === "car" || p.access === "transfer"))
    .map((p) => p.id)
    .sort();
  return {
    startId: "almaty",
    endId: "almaty",
    startDate: pick(DATES),
    days: days ?? int(1, 3),
    people: int(1, 6),
    budgetKzt: int(30_000, 300_000),
    reserveKzt: int(0, 20_000),
    interests: INTERESTS.filter(() => rng() < 0.3),
    requiredPoiIds: rng() < 0.3 && visitable.length > 0 ? [pick(visitable)] : [],
    dailyMinutes: int(360, 780),
    fuelPriceKztPerL: int(250, 400),
    consumptionLPer100Km: int(6, 14),
    foodPerPersonDayKzt: int(3_000, 10_000),
    lodgingPerGroupNightKzt: int(8_000, 30_000),
    profile: pick(PROFILES),
    nightDriving: pick(NIGHT),
  };
}

export function runLab(pack: RegionPack, options: LabOptions): LabReport {
  const seed = options.seed ?? 20261125;
  const runs = options.runs ?? LAB_DEFAULT_RUNS;
  const gapRuns = options.gapRuns ?? LAB_DEFAULT_GAP_RUNS;
  const rng = createRng(seed);

  const outcomes = { planned: 0, infeasible: 0, searchExhausted: 0, invalidInput: 0 };
  const violations = Object.fromEntries(INVARIANT_IDS.map((id) => [id, 0])) as Record<InvariantId, number>;
  const violationExamples: LabReport["violationExamples"] = [];
  const latencies: number[] = [];
  let plansChecked = 0;

  for (let run = 0; run < runs; run += 1) {
    const input = randomTripInput(rng, pack);
    const started = options.clock();
    const result = planTrip(input, pack, options.now);
    latencies.push(options.clock() - started);
    countOutcome(result, outcomes);
    if (!result.ok) continue;
    for (const plan of result.plans) {
      plansChecked += 1;
      for (const v of checkPlanInvariants(plan, input, pack)) {
        violations[v.id] += 1;
        if (violationExamples.length < 5) violationExamples.push({ ...v, run });
      }
    }
  }

  return {
    seed,
    packVersion: pack.version,
    packBytes: options.packBytes ?? null,
    runs,
    outcomes,
    plansChecked,
    violations,
    violationExamples,
    latencyMs: { p50: percentile(latencies, 0.5), p95: percentile(latencies, 0.95), max: percentile(latencies, 1) },
    gap: measureGap(pack, options.now, rng, gapRuns),
  };
}

function measureGap(pack: RegionPack, now: string, rng: () => number, instances: number): LabReport["gap"] {
  let exactSolved = 0;
  let bothInfeasible = 0;
  let matchedOptimum = 0;
  let beamMissed = 0;
  const gaps: number[] = [];
  for (let i = 0; i < instances; i += 1) {
    const input = randomTripInput(rng, pack, LAB_GAP_DAYS[i % LAB_GAP_DAYS.length]);
    let stats: SearchStats | null = null;
    const exact = planTrip(input, pack, now, {
      beamWidth: Number.POSITIVE_INFINITY,
      maxExpansions: LAB_EXACT_MAX_EXPANSIONS,
      pruneDominated: false,
      onStats: (s) => {
        stats = s;
      },
    });
    // Capped (or failed before searching, e.g. a blocked required stop): no proven optimum.
    const solved = (stats as SearchStats | null)?.capped === false || (!exact.ok && exact.code === "infeasible");
    if (!solved) continue;
    exactSolved += 1;
    const beam = planTrip(input, pack, now);
    if (!exact.ok) {
      if (!beam.ok) bothInfeasible += 1;
      continue;
    }
    const best = exact.plans[0];
    const found = beam.ok ? beam.plans[0] : undefined;
    if (!best) continue;
    if (!found) {
      beamMissed += 1;
      continue;
    }
    const gap = Math.max(0, best.score - found.score);
    gaps.push(gap);
    if (gap < 1e-9) matchedOptimum += 1;
  }
  const round = (x: number) => Math.round(x * 1e6) / 1e6;
  return {
    instances,
    exactSolved,
    bothInfeasible,
    matchedOptimum,
    beamMissed,
    meanScoreGap: round(gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : 0),
    maxScoreGap: round(Math.max(0, ...gaps)),
  };
}

function countOutcome(result: PlanResult, outcomes: LabReport["outcomes"]) {
  if (result.ok) outcomes.planned += 1;
  else if (result.code === "infeasible") outcomes.infeasible += 1;
  else if (result.code === "search_exhausted") outcomes.searchExhausted += 1;
  else outcomes.invalidInput += 1;
}

/** Nearest-rank percentile, rounded to 0.1 ms. */
function percentile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return Math.round((sorted[rank] as number) * 10) / 10;
}
