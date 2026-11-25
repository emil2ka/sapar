/**
 * Shared function and API contracts between A and B (INTEGRATION.md §2–3).
 * Planning is local and synchronous: no HTTP is involved in planTrip/replan/acceptProposal.
 * `now` is always passed explicitly (ISO UTC) so results are deterministic.
 */
import { z } from "zod";
import { EventTypeSchema, PolaritySchema, SeveritySchema, TravelEventSchema } from "./schemas";
import type { Plan, RegionPack, TravelEvent, Trip, TripInput } from "./types";

export type FailureCode = "invalid_input" | "infeasible" | "search_exhausted" | "stale_revision";
export type Failure = { ok: false; code: FailureCode; message: string; details?: unknown };

export type PlanResult = { ok: true; plans: Plan[] } | Failure;

export type ReplanChanges = {
  /** New TOTAL trip budget (not remaining). UI converts remaining → total using actual spent. */
  budgetKzt?: number;
  avoidPoiIds?: string[];
  releaseRequiredPoiIds?: string[];
};

export type PlanDiff = {
  addedPoiIds: string[];
  removedPoiIds: string[];
  reorderedPoiIds: string[];
  /** New estimate (actual spent + unpaid future) minus prior comparable estimate. */
  costDeltaKzt: number;
  driveDeltaMin: number;
  reasonCodes: string[];
};

export type Proposal = {
  baseRevision: number;
  plan: Plan;
  diff: PlanDiff;
  changes: ReplanChanges;
  /**
   * EXTENSION: hash of the trip state the proposal was computed from (revision, position,
   * visited, expenses, budget). acceptProposal rejects it as stale if any of these changed,
   * even when the revision did not. UI must recompute when events change.
   */
  fingerprint: string;
};
export type ReplanResult = { ok: true; proposal: Proposal } | Failure;
export type AcceptResult = { ok: true; trip: Trip } | Failure;

export interface PlannerPort {
  planTrip(input: TripInput, pack: RegionPack, now: string): PlanResult;
  replan(
    trip: Trip,
    pack: RegionPack,
    events: TravelEvent[],
    changes: ReplanChanges,
    now: string,
  ): ReplanResult;
  acceptProposal(trip: Trip, proposal: Proposal, now: string): AcceptResult;
}

// ---- HTTP boundary (AGENTS.md §10). Schemas are used by route handlers and the typed client. ----

const reportText = z.string().trim().min(1).max(1000);

/** What the extraction model may return per observation. Server assigns IDs, timestamps, status. */
export const EventCandidateSchema = z.object({
  type: EventTypeSchema,
  severity: SeveritySchema,
  description: z.string().trim().min(1).max(300),
  waitMinutes: z.number().int().nonnegative().nullable(),
  priceKzt: z.number().int().nonnegative().nullable(),
  /** EXTENSION (C0): default "present". "resolved" = the traveler says the issue is over. */
  polarity: PolaritySchema.optional(),
});
export type EventCandidate = z.infer<typeof EventCandidateSchema>;

export const ExtractRequestSchema = z.object({ poiId: z.string().min(1), text: reportText });
export type ExtractRequest = z.infer<typeof ExtractRequestSchema>;

export const ExtractResponseSchema = z.object({ events: z.array(EventCandidateSchema).max(5) });
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>;

export const ReportPayloadSchema = z.object({
  id: z.uuid(),
  poiId: z.string().min(1),
  text: reportText,
  candidates: z.array(EventCandidateSchema).max(5),
  createdAt: z.iso.datetime({ offset: false }),
  /** EXTENSION: demo reports are stored apart and their events never appear in GET /api/events. */
  demo: z.boolean().optional(),
});
export type ReportPayload = z.infer<typeof ReportPayloadSchema>;

export const ReportResponseSchema = z.object({
  reportId: z.uuid(),
  events: z.array(TravelEventSchema),
});
export type ReportResponse = z.infer<typeof ReportResponseSchema>;

export const EventsResponseSchema = z.object({
  events: z.array(TravelEventSchema),
  serverTime: z.iso.datetime({ offset: false }),
});
export type EventsResponse = z.infer<typeof EventsResponseSchema>;

export const ExplainRequestSchema = z.object({
  diff: z.object({
    addedPoiIds: z.array(z.string()),
    removedPoiIds: z.array(z.string()),
    reorderedPoiIds: z.array(z.string()),
    costDeltaKzt: z.number().int(),
    driveDeltaMin: z.number().int(),
    reasonCodes: z.array(z.string()),
  }),
  reasonCodes: z.array(z.string()),
  locale: z.enum(["ru", "kk", "en"]),
});
export type ExplainRequest = z.infer<typeof ExplainRequestSchema>;

export const ExplainResponseSchema = z.object({ text: z.string() });
export type ExplainResponse = z.infer<typeof ExplainResponseSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
