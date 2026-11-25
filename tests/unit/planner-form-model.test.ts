import { describe, expect, it } from "vitest";
import {
  DAILY_MINUTE_OPTIONS,
  DAY_OPTIONS,
  DEFAULT_DRAFT,
  draftFromInput,
  fixedCostPreview,
  groupDigits,
  parseDraft,
  readNumber,
  selectedRequired,
  STEP_FIELDS,
  validateDraft,
  type PlannerDraft,
} from "@/components/planner/form-model";
import { placeOptions } from "@/components/planner/places";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const places = placeOptions(DEMO_PACK);
const draft = (patch: Partial<PlannerDraft>): PlannerDraft => ({ ...DEFAULT_DRAFT, ...patch });

describe("defaults", () => {
  it("parse back to exactly the demo trip input", () => {
    expect(parseDraft(DEFAULT_DRAFT, places)).toEqual({ ok: true, input: DEMO_TRIP_INPUT });
  });

  it("keep a decimal consumption readable with a comma", () => {
    const input = { ...DEMO_TRIP_INPUT, consumptionLPer100Km: 8.5 };
    expect(draftFromInput(input).consumptionLPer100Km).toBe("8,5");
    expect(parseDraft(draftFromInput(input), places)).toEqual({ ok: true, input });
  });

  it("put every draft field on exactly one step", () => {
    const onSteps = STEP_FIELDS.flatMap((fields) => [...fields]).sort();
    expect(onSteps).toEqual(Object.keys(DEFAULT_DRAFT).sort());
  });

  it("offer only days and daily minutes the schema accepts", () => {
    expect(DAY_OPTIONS).toEqual(["1", "2", "3"]);
    expect(DAILY_MINUTE_OPTIONS[0]).toBe("60");
    expect(DAILY_MINUTE_OPTIONS.at(-1)).toBe("1440");
    expect(DAILY_MINUTE_OPTIONS).toContain(DEFAULT_DRAFT.dailyMinutes);
  });
});

describe("readNumber", () => {
  it.each([
    ["100 000", 100000],
    ["100\u00a0000", 100000],
    ["100\u202f000", 100000],
    [" 7 ", 7],
    ["-5", -5],
  ])("reads %j", (text, value) => {
    expect(readNumber(text, "integer")).toEqual({ ok: true, value });
  });

  it("reads a decimal with a comma or a point", () => {
    expect(readNumber("8,5", "decimal")).toEqual({ ok: true, value: 8.5 });
    expect(readNumber("8.5", "decimal")).toEqual({ ok: true, value: 8.5 });
  });

  it("does not guess what 100.000 means in a tenge field", () => {
    expect(readNumber("100.000", "integer")).toEqual({ ok: false, error: { code: "integer" } });
  });

  it("separates an empty value from one that is not a number", () => {
    expect(readNumber("  ", "integer")).toEqual({ ok: false, error: { code: "required" } });
    for (const text of ["сто", "12 тг", "1e5", "1,2,3", "-"]) {
      expect(readNumber(text, "decimal")).toEqual({ ok: false, error: { code: "number" } });
    }
  });
});

describe("groupDigits", () => {
  it("groups plain digits and leaves anything else as typed", () => {
    expect(groupDigits("1000000")).toBe("1 000 000");
    expect(groupDigits("999")).toBe("999");
    expect(groupDigits("100 0000")).toBe("1 000 000");
    expect(groupDigits("8,5")).toBe("8,5");
    expect(groupDigits("")).toBe("");
  });
});

describe("validateDraft", () => {
  it("accepts the defaults with and without a loaded pack", () => {
    expect(validateDraft(DEFAULT_DRAFT, places)).toEqual({});
    expect(validateDraft(DEFAULT_DRAFT, null)).toEqual({});
  });

  it("takes every limit from the schema", () => {
    expect(validateDraft(draft({ people: "0" }), places).people).toEqual({ code: "min", limit: 1 });
    expect(validateDraft(draft({ people: "21" }), places).people).toEqual({ code: "max", limit: 20 });
    expect(validateDraft(draft({ days: "4" }), places).days).toEqual({ code: "max", limit: 3 });
    expect(validateDraft(draft({ dailyMinutes: "30" }), places).dailyMinutes).toEqual({ code: "min", limit: 60 });
    expect(validateDraft(draft({ consumptionLPer100Km: "51" }), places).consumptionLPer100Km).toEqual({ code: "max", limit: 50 });
    expect(validateDraft(draft({ foodPerPersonDayKzt: "-1" }), places).foodPerPersonDayKzt).toEqual({ code: "min", limit: 0 });
  });

  it("wants a budget, fuel price and consumption above zero, and allows free food and lodging", () => {
    const errors = validateDraft(
      draft({
        budgetKzt: "0",
        reserveKzt: "0",
        fuelPriceKztPerL: "0",
        consumptionLPer100Km: "0",
        foodPerPersonDayKzt: "0",
        lodgingPerGroupNightKzt: "0",
      }),
      places,
    );
    expect(errors).toEqual({
      budgetKzt: { code: "above", limit: 0 },
      fuelPriceKztPerL: { code: "above", limit: 0 },
      consumptionLPer100Km: { code: "above", limit: 0 },
    });
    // A negative budget names the strict limit, not "at least 0".
    expect(validateDraft(draft({ budgetKzt: "-1" }), places).budgetKzt).toEqual({ code: "above", limit: 0 });
  });

  it("refuses fractions of a tenge", () => {
    expect(validateDraft(draft({ budgetKzt: "1000,5" }), places).budgetKzt).toEqual({ code: "integer" });
  });

  it("compares the reserve with the budget even while other fields are invalid", () => {
    const errors = validateDraft(draft({ budgetKzt: "10 000", reserveKzt: "10 001", people: "" }), places);
    expect(errors).toEqual({ reserveKzt: { code: "reserve_above_budget" }, people: { code: "required" } });
    expect(validateDraft(draft({ budgetKzt: "10 000", reserveKzt: "10 000" }), places)).toEqual({});
  });

  it("checks the date", () => {
    expect(validateDraft(draft({ startDate: "" }), places).startDate).toEqual({ code: "required" });
    expect(validateDraft(draft({ startDate: "2026-02-30" }), places).startDate).toEqual({ code: "date" });
  });

  it("accepts only bases of the pack as start and end, once the pack is here", () => {
    const wrong = draft({ startId: "charyn", endId: "nowhere" });
    expect(validateDraft(wrong, places)).toEqual({ startId: { code: "place" }, endId: { code: "place" } });
    expect(validateDraft(wrong, null)).toEqual({});
    expect(validateDraft(draft({ startId: "" }), places).startId).toEqual({ code: "required" });
  });
});

describe("parseDraft", () => {
  it("returns the errors instead of an input", () => {
    expect(parseDraft(draft({ people: "two" }), places)).toEqual({ ok: false, errors: { people: { code: "number" } } });
  });

  it("sends only required places the form can show as checked", () => {
    const required = draft({ requiredPoiIds: ["charyn", "kaindy", "gone"] });
    expect(selectedRequired(required, places)).toEqual(["charyn"]);
    expect(parseDraft(required, places)).toEqual({ ok: true, input: { ...DEMO_TRIP_INPUT, requiredPoiIds: ["charyn"] } });
  });

  it("keeps an empty interest list", () => {
    expect(parseDraft(draft({ interests: [] }), places)).toEqual({ ok: true, input: { ...DEMO_TRIP_INPUT, interests: [] } });
  });
});

describe("fixedCostPreview", () => {
  it("uses the domain cost model for food and lodging", () => {
    // 2 people × 3 days × 6000 = 36 000; 2 nights × 15 000 = 30 000; 100 000 − 10 000 − 66 000 = 24 000.
    expect(fixedCostPreview(DEFAULT_DRAFT, {})).toEqual({ foodKzt: 36_000, lodgingKzt: 30_000, leftKzt: 24_000 });
  });

  it("goes negative when the budget cannot cover them", () => {
    const tight = draft({ budgetKzt: "50 000" });
    expect(fixedCostPreview(tight, validateDraft(tight, places))?.leftKzt).toBe(-26_000);
  });

  it("is absent while one of its values is invalid", () => {
    const broken = draft({ people: "" });
    expect(fixedCostPreview(broken, validateDraft(broken, places))).toBeNull();
  });
});
