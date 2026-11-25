import { describe, expect, it } from "vitest";
import { draftErrors, hasErrors, hasTextErrors, isSendable, parseWholeNumber } from "@/components/report/draft-errors";
import { refusalLines } from "@/components/report/report-labels";
import { newUuid } from "@/components/report/new-uuid";
import { newDraft } from "@/components/report/report-state";
import { reportMessages } from "@/i18n/report";

const candidate = { type: "toilet", severity: "warning", description: "Туалет закрыт", waitMinutes: null, priceKzt: null } as const;
const valid = { poiId: "charyn", text: "Туалет закрыт", candidates: [candidate] };
const NOW = "2026-11-26T06:00:00.000Z";

describe("draftErrors", () => {
  it("accepts what the server accepts", () => {
    expect(hasErrors(draftErrors(valid))).toBe(false);
    expect(hasErrors(draftErrors({ ...valid, candidates: [] }))).toBe(false);
  });

  it.each([
    ["no place", { poiId: "" }],
    ["blank text", { text: "  \n " }],
    ["long text", { text: "x".repeat(1001) }],
  ])("%s stops the analysis", (_, patch) => {
    expect(hasTextErrors(draftErrors({ ...valid, ...patch }))).toBe(true);
  });

  it("finds the event with a bad description", () => {
    const errors = draftErrors({ ...valid, candidates: [candidate, { ...candidate, description: " " }, { ...candidate, description: "x".repeat(301) }] });
    expect(errors.descriptions).toEqual([null, "empty", "long"]);
    expect(hasTextErrors(errors)).toBe(false);
    expect(hasErrors(errors)).toBe(true);
  });

  it("agrees with the shared schema at the limits", () => {
    for (const text of ["x", "x".repeat(1000), `  ${"x".repeat(1000)}  `, "x".repeat(1001), "", " "]) {
      const content = { ...valid, text };
      const draft = newDraft({ id: "0b8a5f7e-6f0d-4f7e-9c55-0f6f3c1a2b3c", demo: false, ...content, candidates: [...content.candidates] });
      expect(isSendable(draft, NOW)).toBe(!hasErrors(draftErrors(content)));
    }
  });
});

describe("parseWholeNumber", () => {
  it.each([
    ["", null],
    ["40", 40],
    ["2 000", 2000],
    ["-5", 5],
    ["12abc", 12],
    ["99999", 9999],
    ["1e9", 19],
  ] as const)("%j → %j", (text, expected) => {
    expect(parseWholeNumber(text, 4)).toBe(expected);
  });
});

describe("refusalLines", () => {
  it("explains a refusal and quotes the server only then", () => {
    expect(refusalLines({ issue: "invalid", message: "Invalid request body" }, reportMessages.ru)).toHaveLength(2);
    expect(refusalLines({ issue: "conflict", message: null }, reportMessages.ru)).toHaveLength(1);
    expect(refusalLines({ issue: "network", message: "x" }, reportMessages.ru)).toEqual([]);
    expect(refusalLines({ issue: null, message: null }, reportMessages.ru)).toEqual([]);
  });
});

describe("newUuid", () => {
  it("is a UUID v4 with and without crypto.randomUUID", () => {
    const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const insecure = { getRandomValues: <T extends ArrayBufferView>(array: T) => crypto.getRandomValues(array as never) as T };
    const ids = Array.from({ length: 50 }, () => newUuid(insecure as never));
    for (const id of [newUuid(), ...ids]) expect(id).toMatch(v4);
    expect(new Set(ids).size).toBe(50);
  });
});
