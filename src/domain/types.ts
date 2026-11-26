/** Canonical domain types (AGENTS.md §7), inferred from the Zod schemas so they never drift. */
import type { z } from "zod";
import type {
  CoordinatesSchema,
  CostBreakdownSchema,
  EdgeSchema,
  EventTypeSchema,
  NightDrivingSchema,
  ExpenseSchema,
  OpeningWindowSchema,
  PackAssetSchema,
  PlanSchema,
  PoiSchema,
  PolaritySchema,
  ProfileSchema,
  ProvenanceSchema,
  RegionPackSchema,
  ReportSchema,
  SeveritySchema,
  SourceKindSchema,
  StopSchema,
  TravelEventSchema,
  TripInputSchema,
  TripSchema,
} from "./schemas";

export type SourceKind = z.infer<typeof SourceKindSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type Coordinates = z.infer<typeof CoordinatesSchema>;
export type OpeningWindow = z.infer<typeof OpeningWindowSchema>;
export type POI = z.infer<typeof PoiSchema>;
export type Edge = z.infer<typeof EdgeSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type NightDriving = z.infer<typeof NightDrivingSchema>;
export type Polarity = z.infer<typeof PolaritySchema>;
export type TripInput = z.infer<typeof TripInputSchema>;
export type Stop = z.infer<typeof StopSchema>;
export type CostBreakdown = z.infer<typeof CostBreakdownSchema>;
export type Plan = z.infer<typeof PlanSchema>;
export type Expense = z.infer<typeof ExpenseSchema>;
export type Trip = z.infer<typeof TripSchema>;
export type EventType = z.infer<typeof EventTypeSchema>;
export type Severity = z.infer<typeof SeveritySchema>;
export type TravelEvent = z.infer<typeof TravelEventSchema>;
export type Report = z.infer<typeof ReportSchema>;
export type PackAsset = z.infer<typeof PackAssetSchema>;
export type RegionPack = z.infer<typeof RegionPackSchema>;
