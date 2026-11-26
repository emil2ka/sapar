/**
 * Pure model of the trip form. The draft keeps every value exactly as typed; limits come from
 * TripInputSchema, so the form never holds its own copy of a rule.
 */
import { z } from "zod";
import { DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { fixedTripCostsKzt } from "@/domain/costs";
import { DEFAULT_NIGHT_DRIVING } from "@/domain/daylight";
import { NightDrivingSchema, TripInputSchema } from "@/domain/schemas";
import type { TripInput } from "@/domain/types";
import type { PlaceOptions } from "./places";

export const PlannerDraftSchema = z.object({
  startId: z.string(),
  endId: z.string(),
  startDate: z.string(),
  days: z.string(),
  people: z.string(),
  dailyMinutes: z.string(),
  nightDriving: NightDrivingSchema,
  budgetKzt: z.string(),
  reserveKzt: z.string(),
  fuelPriceKztPerL: z.string(),
  consumptionLPer100Km: z.string(),
  foodPerPersonDayKzt: z.string(),
  lodgingPerGroupNightKzt: z.string(),
  interests: z.array(z.string()),
  requiredPoiIds: z.array(z.string()),
});
export type PlannerDraft = z.infer<typeof PlannerDraftSchema>;
export type DraftField = keyof PlannerDraft;

export const STEP_FIELDS = [
  ["startId", "endId", "startDate", "days", "people", "dailyMinutes", "nightDriving"],
  [
    "budgetKzt",
    "reserveKzt",
    "fuelPriceKztPerL",
    "consumptionLPer100Km",
    "foodPerPersonDayKzt",
    "lodgingPerGroupNightKzt",
  ],
  ["interests", "requiredPoiIds"],
] as const satisfies readonly (readonly DraftField[])[];
export const STEP_COUNT = STEP_FIELDS.length;

const NUMBER_KIND = {
  days: "integer",
  people: "integer",
  dailyMinutes: "integer",
  budgetKzt: "integer",
  reserveKzt: "integer",
  fuelPriceKztPerL: "integer",
  consumptionLPer100Km: "decimal",
  foodPerPersonDayKzt: "integer",
  lodgingPerGroupNightKzt: "integer",
} as const satisfies Partial<Record<DraftField, "integer" | "decimal">>;
export type NumberField = keyof typeof NUMBER_KIND;
const NUMBER_FIELDS = Object.keys(NUMBER_KIND) as NumberField[];

export type FieldError =
  | { code: "required" | "number" | "integer" | "date" | "place" | "reserve_above_budget" | "invalid" }
  | { code: "min" | "above" | "max"; limit: number };
export type DraftErrors = Partial<Record<DraftField, FieldError>>;

// ---- text → number -------------------------------------------------------------------------------

type NumberRead = { ok: true; value: number } | { ok: false; error: FieldError };

/** Accepts grouped digits ("100 000") and a decimal comma. Never rounds; only spaces are ignored. */
export function readNumber(text: string, kind: "integer" | "decimal"): NumberRead {
  const compact = text.replace(/\s/g, "");
  if (compact === "") return { ok: false, error: { code: "required" } };
  if (/^[+-]?\d+$/.test(compact)) return { ok: true, value: Number(compact) };
  if (!/^[+-]?\d+[.,]\d+$/.test(compact)) return { ok: false, error: { code: "number" } };
  // "100.000" in a tenge field is ambiguous (100 or 100 000?), so it is an error, not a guess.
  if (kind === "integer") return { ok: false, error: { code: "integer" } };
  return { ok: true, value: Number(compact.replace(",", ".")) };
}

/** "100000" → "100 000"; anything that is not plain digits stays as typed. */
export function groupDigits(text: string): string {
  const compact = text.replace(/\s/g, "");
  return /^\d+$/.test(compact) ? compact.replace(/\B(?=(\d{3})+$)/g, " ") : text;
}

function readNumbers(draft: PlannerDraft): Record<NumberField, NumberRead> {
  const entries = NUMBER_FIELDS.map((field) => [field, readNumber(draft[field], NUMBER_KIND[field])] as const);
  return Object.fromEntries(entries) as Record<NumberField, NumberRead>;
}

// ---- validation ----------------------------------------------------------------------------------

/** `places` is null while the region pack is loading; place checks are skipped until it is here. */
export function validateDraft(draft: PlannerDraft, places: PlaceOptions | null): DraftErrors {
  const errors: DraftErrors = {};

  for (const field of ["startId", "endId"] as const) {
    const error = schemaError(field, draft[field]);
    if (error) errors[field] = error;
    else if (places && !places.bases.some((base) => base.id === draft[field])) errors[field] = { code: "place" };
  }

  const dateError = draft.startDate === "" ? ({ code: "required" } as const) : schemaError("startDate", draft.startDate);
  if (dateError) errors.startDate = dateError;

  const numbers = readNumbers(draft);
  for (const field of NUMBER_FIELDS) {
    const read = numbers[field];
    const error = read.ok ? schemaError(field, read.value) : read.error;
    if (error) errors[field] = error;
  }

  // Zod runs the reserve rule only when every field is valid; known-good values for the other
  // fields let it run as soon as these two are.
  const { budgetKzt, reserveKzt } = numbers;
  if (budgetKzt.ok && reserveKzt.ok && !errors.budgetKzt && !errors.reserveKzt) {
    const cross = TripInputSchema.safeParse({
      ...DEMO_TRIP_INPUT,
      budgetKzt: budgetKzt.value,
      reserveKzt: reserveKzt.value,
    });
    if (!cross.success) errors.reserveKzt = { code: "reserve_above_budget" };
  }
  return errors;
}

export function hasErrors(errors: DraftErrors, fields: readonly DraftField[]): boolean {
  return fields.some((field) => errors[field] !== undefined);
}

export type ParsedDraft = { ok: true; input: TripInput } | { ok: false; errors: DraftErrors };

export function parseDraft(draft: PlannerDraft, places: PlaceOptions | null): ParsedDraft {
  const errors = validateDraft(draft, places);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const numbers = readNumbers(draft);
  const value = (field: NumberField) => {
    const read = numbers[field];
    return read.ok ? read.value : undefined;
  };
  const parsed = TripInputSchema.safeParse({
    startId: draft.startId,
    endId: draft.endId,
    startDate: draft.startDate,
    days: value("days"),
    people: value("people"),
    budgetKzt: value("budgetKzt"),
    reserveKzt: value("reserveKzt"),
    interests: draft.interests,
    requiredPoiIds: selectedRequired(draft, places),
    dailyMinutes: value("dailyMinutes"),
    nightDriving: draft.nightDriving,
    fuelPriceKztPerL: value("fuelPriceKztPerL"),
    consumptionLPer100Km: value("consumptionLPer100Km"),
    foodPerPersonDayKzt: value("foodPerPersonDayKzt"),
    lodgingPerGroupNightKzt: value("lodgingPerGroupNightKzt"),
    // The results page plans all three profiles; the chosen one is written into the trip.
    profile: DEMO_TRIP_INPUT.profile,
  });
  if (parsed.success) return { ok: true, input: parsed.data };

  for (const issue of parsed.error.issues) {
    const field = PlannerDraftSchema.keyof().safeParse(issue.path[0]);
    if (field.success) errors[field.data] ??= toFieldError(issue);
  }
  return { ok: false, errors };
}

/** Only what the form can show as checked: a place that left the pack must not travel along unseen. */
export function selectedRequired(draft: PlannerDraft, places: PlaceOptions | null): string[] {
  if (places === null) return draft.requiredPoiIds;
  return draft.requiredPoiIds.filter((id) => places.selectable.some((poi) => poi.id === id));
}

function schemaError(field: NumberField | "startId" | "endId" | "startDate", value: unknown): FieldError | null {
  const result = TripInputSchema.shape[field].safeParse(value);
  if (result.success) return null;
  // Checks run from the widest to the strictest; the last issue states the limit that matters.
  return toFieldError(result.error.issues[result.error.issues.length - 1]);
}

function toFieldError(issue: z.core.$ZodIssue): FieldError {
  switch (issue.code) {
    case "too_small":
      if (issue.origin === "string") return { code: "required" };
      return { code: issue.inclusive === false ? "above" : "min", limit: Number(issue.minimum) };
    case "too_big":
      return issue.origin === "string" ? { code: "invalid" } : { code: "max", limit: Number(issue.maximum) };
    case "invalid_type":
      return { code: issue.expected === "int" ? "integer" : "number" };
    case "invalid_format":
      return { code: "date" };
    default:
      return { code: "invalid" };
  }
}

// ---- options, defaults and the fixed-cost preview ------------------------------------------------

export const DAY_OPTIONS: readonly string[] = [1, 2, 3, 4, 5, 6, 7]
  .filter((days) => TripInputSchema.shape.days.safeParse(days).success)
  .map(String);

/** Every half hour the schema allows, in minutes. */
export const NIGHT_DRIVING_OPTIONS = NightDrivingSchema.options;

export const DAILY_MINUTE_OPTIONS: readonly string[] = Array.from({ length: 48 }, (_, i) => (i + 1) * 30)
  .filter((minutes) => TripInputSchema.shape.dailyMinutes.safeParse(minutes).success)
  .map(String);

export function draftFromInput(input: TripInput): PlannerDraft {
  return {
    startId: input.startId,
    endId: input.endId,
    startDate: input.startDate,
    days: String(input.days),
    people: String(input.people),
    dailyMinutes: String(input.dailyMinutes),
    nightDriving: input.nightDriving ?? DEFAULT_NIGHT_DRIVING,
    budgetKzt: groupDigits(String(input.budgetKzt)),
    reserveKzt: groupDigits(String(input.reserveKzt)),
    fuelPriceKztPerL: groupDigits(String(input.fuelPriceKztPerL)),
    consumptionLPer100Km: String(input.consumptionLPer100Km).replace(".", ","),
    foodPerPersonDayKzt: groupDigits(String(input.foodPerPersonDayKzt)),
    lodgingPerGroupNightKzt: groupDigits(String(input.lodgingPerGroupNightKzt)),
    interests: [...input.interests],
    requiredPoiIds: [...input.requiredPoiIds],
  };
}

export const DEFAULT_DRAFT: PlannerDraft = draftFromInput(DEMO_TRIP_INPUT);

export type FixedCostPreview = { foodKzt: number; lodgingKzt: number; leftKzt: number };

/** Food and lodging do not depend on the route; null while any needed value is invalid. */
export function fixedCostPreview(draft: PlannerDraft, errors: DraftErrors): FixedCostPreview | null {
  const numbers = readNumbers(draft);
  const needed = ["days", "people", "budgetKzt", "reserveKzt", "foodPerPersonDayKzt", "lodgingPerGroupNightKzt"] as const;
  if (hasErrors(errors, needed)) return null;
  const value = (field: NumberField) => {
    const read = numbers[field];
    return read.ok ? read.value : 0;
  };
  const { food, lodging } = fixedTripCostsKzt({
    people: value("people"),
    days: value("days"),
    foodPerPersonDayKzt: value("foodPerPersonDayKzt"),
    lodgingPerGroupNightKzt: value("lodgingPerGroupNightKzt"),
  });
  return { foodKzt: food, lodgingKzt: lodging, leftKzt: value("budgetKzt") - value("reserveKzt") - food - lodging };
}
