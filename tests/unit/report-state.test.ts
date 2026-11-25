import { describe, expect, it } from "vitest";
import {
  canDiscard,
  canEdit,
  isDue,
  isReportExpired,
  MAX_ATTEMPTS,
  newDraft,
  reportExpiresAt,
  retryDelayMs,
  toPayload,
  transition,
  type QueuedReport,
  type ReportState,
  type ReportStep,
} from "@/components/report/report-state";
import { ReportPayloadSchema } from "@/domain/contracts";

const T0 = "2026-11-26T06:00:00.000Z";
const ID = "0b8a5f7e-6f0d-4f7e-9c55-0f6f3c1a2b3c";
const OTHER_ID = "1c9b6a8f-7a1e-4a8f-8d66-1a7a4d2b3c4d";

const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

const draft = (patch: Partial<QueuedReport> = {}): QueuedReport => ({
  ...newDraft({
    id: ID,
    poiId: "charyn",
    text: "Туалет закрыт",
    candidates: [{ type: "toilet", severity: "warning", description: "Туалет закрыт", waitMinutes: null, priceKzt: null }],
    demo: false,
  }),
  ...patch,
});

function go(report: QueuedReport, ...steps: ReportStep[]): QueuedReport {
  return steps.reduce((current, step) => {
    const next = transition(current, step);
    if (next === null) throw new Error(`illegal: ${current.state} + ${step.type}`);
    return next;
  }, report);
}

const CONFIRM: ReportStep = { type: "confirm", at: T0 };
const SEND: ReportStep = { type: "send", at: T0 };
const RETRY: ReportStep = { type: "retry_later", reason: "network", at: T0, retryAfterMs: null };

describe("report state machine", () => {
  it("goes draft → queued → sending → synced", () => {
    const queued = go(draft(), CONFIRM);
    expect(queued).toMatchObject({ state: "queued", createdAt: T0, attempts: 0 });
    const sending = go(queued, SEND);
    expect(sending).toMatchObject({ state: "sending", attempts: 1 });
    expect(go(sending, { type: "accepted", publishedCount: 1 })).toMatchObject({ state: "synced", publishedCount: 1 });
  });

  it("keeps the id and the observation time through every retry", () => {
    const report = go(draft(), CONFIRM, SEND, RETRY, { type: "send", at: at(1) }, { ...RETRY, at: at(1) });
    expect(report).toMatchObject({ id: ID, createdAt: T0, state: "queued", attempts: 2 });
    expect(toPayload(report)).toEqual(toPayload(go(draft(), CONFIRM)));
  });

  const STATES: ReportState[] = ["draft", "queued", "sending", "needs_confirmation", "synced", "failed"];
  const STEPS: Record<ReportStep["type"], ReportStep> = {
    confirm: CONFIRM,
    send: SEND,
    accepted: { type: "accepted", publishedCount: 0 },
    refused: { type: "refused", reason: "invalid", message: "" },
    retry_later: RETRY,
    interrupted: { type: "interrupted" },
    expire: { type: "expire" },
    retry_now: { type: "retry_now", at: T0 },
    edit: { type: "edit", newId: OTHER_ID },
  };
  const LEGAL: Record<ReportState, Partial<Record<ReportStep["type"], ReportState>>> = {
    draft: { confirm: "queued" },
    queued: { send: "sending", expire: "failed", retry_now: "queued", edit: "draft" },
    sending: { accepted: "synced", refused: "needs_confirmation", retry_later: "queued", interrupted: "queued" },
    needs_confirmation: { edit: "draft" },
    synced: {},
    failed: { retry_now: "queued" },
  };

  for (const state of STATES) {
    for (const [name, step] of Object.entries(STEPS)) {
      const expected = LEGAL[state][step.type];
      it(`${state} + ${name} → ${expected ?? "refused"}`, () => {
        const report = draft({ state, createdAt: state === "draft" ? null : T0 });
        const before = structuredClone(report);
        expect(transition(report, step)?.state ?? null).toBe(expected ?? null);
        expect(report).toEqual(before);
      });
    }
  }

  it("does not queue an invalid draft", () => {
    expect(transition(draft({ text: "   " }), CONFIRM)).toBeNull();
    expect(transition(draft({ text: "x".repeat(1001) }), CONFIRM)).toBeNull();
    expect(transition(draft({ poiId: "" }), CONFIRM)).toBeNull();
    const bad = { type: "toilet", severity: "warning", description: " ", waitMinutes: null, priceKzt: null } as const;
    expect(transition(draft({ candidates: [bad] }), CONFIRM)).toBeNull();
  });

  it("queues a report without events", () => {
    expect(go(draft({ candidates: [] }), CONFIRM).state).toBe("queued");
  });

  it("builds exactly the shared payload, with demo only when it is a rehearsal", () => {
    const real = toPayload(go(draft(), CONFIRM));
    expect(ReportPayloadSchema.safeParse(real).success).toBe(true);
    expect(real).not.toHaveProperty("demo");
    expect(toPayload(go(draft({ demo: true }), CONFIRM))).toHaveProperty("demo", true);
  });
});

describe("retries", () => {
  it("wait longer each time and never more than 15 minutes", () => {
    const delays = Array.from({ length: 10 }, (_, i) => retryDelayMs(i + 1));
    expect(delays.slice(0, 4)).toEqual([5_000, 15_000, 45_000, 135_000]);
    for (let i = 1; i < delays.length; i += 1) expect(delays[i]).toBeGreaterThanOrEqual(delays[i - 1]);
    expect(Math.max(...delays)).toBe(15 * 60_000);
  });

  it("are due only after the pause", () => {
    const report = go(draft(), CONFIRM, SEND, RETRY);
    expect(report.nextAttemptAt).toBe(new Date(Date.parse(T0) + 5_000).toISOString());
    expect(isDue(report, T0)).toBe(false);
    expect(isDue(report, at(1))).toBe(true);
  });

  it("respect the pause the server asked for", () => {
    const report = go(draft(), CONFIRM, SEND, { type: "retry_later", reason: "rate_limited", at: T0, retryAfterMs: 60_000 });
    expect(report).toMatchObject({ issue: "rate_limited", nextAttemptAt: at(1) });
  });

  it("stop after the last attempt and can be started again by hand", () => {
    const tired = draft({ state: "sending", createdAt: T0, attempts: MAX_ATTEMPTS });
    const failed = go(tired, RETRY);
    expect(failed).toMatchObject({ state: "failed", issue: "too_many_attempts" });
    expect(go(failed, { type: "retry_now", at: at(1) })).toMatchObject({ state: "queued", attempts: 0, id: ID, issue: null });
  });

  it("stop when every event of the report is out of date", () => {
    const queued = go(draft(), CONFIRM);
    expect(reportExpiresAt(queued)).toBe(at(12 * 60));
    expect(isReportExpired(queued, at(12 * 60 - 1))).toBe(false);
    expect(isReportExpired(queued, at(12 * 60))).toBe(true);
    const failed = go(queued, { type: "expire" });
    expect(failed).toMatchObject({ state: "failed", issue: "expired" });
    expect(transition(failed, { type: "retry_now", at: at(13 * 60) })).toBeNull();
  });

  it("use the longest lifetime when there are several events or none", () => {
    const [toilet] = draft().candidates;
    expect(reportExpiresAt(go(draft({ candidates: [toilet, { ...toilet, type: "crowd" }] }), CONFIRM))).toBe(at(12 * 60));
    expect(reportExpiresAt(go(draft({ candidates: [] }), CONFIRM))).toBe(at(24 * 60));
  });
});

describe("editing", () => {
  it("is free before the first attempt", () => {
    const queued = go(draft(), CONFIRM);
    expect(canEdit(queued)).toBe(true);
    expect(go(queued, { type: "edit", newId: OTHER_ID })).toMatchObject({ state: "draft", id: ID, createdAt: T0 });
  });

  it("is refused once the server may have stored the report", () => {
    const retried = go(draft(), CONFIRM, SEND, RETRY);
    expect(canEdit(retried)).toBe(false);
    const restarted = go(draft({ state: "failed", createdAt: T0, lastAttemptAt: T0 }), { type: "retry_now", at: at(1) });
    expect(canEdit(restarted)).toBe(false);
  });

  it("keeps the id after 400 and takes a new one after 409", () => {
    const refused = (reason: "invalid" | "conflict") => go(draft(), CONFIRM, SEND, { type: "refused", reason, message: "no" });
    expect(go(refused("invalid"), { type: "edit", newId: OTHER_ID }).id).toBe(ID);
    const renewed = go(refused("conflict"), { type: "edit", newId: OTHER_ID });
    expect(renewed).toMatchObject({ id: OTHER_ID, createdAt: T0 });
    const again = go(renewed, CONFIRM);
    expect(again).toMatchObject({ state: "queued", issue: null, message: null });
    expect(canEdit(again)).toBe(true);
  });

  it("a report being sent cannot be thrown away", () => {
    expect(canDiscard(go(draft(), CONFIRM, SEND))).toBe(false);
    expect(canDiscard(go(draft(), CONFIRM))).toBe(true);
  });
});
