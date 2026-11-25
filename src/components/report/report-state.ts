/**
 * Life of one report: draft → queued → sending → needs_confirmation → synced | failed (PLAN.md, section 8).
 * Pure: the clock and new ids come from outside. An illegal step returns null and changes nothing.
 *
 * The report id is the idempotency key. It stays the same through every retry, because a request whose
 * answer was lost may have been stored. It changes only when the server says the id is taken (409).
 */
import { EVENT_TTL_MINUTES } from "@/domain/events";
import { ReportPayloadSchema, type EventCandidate, type ReportPayload } from "@/domain/contracts";

export type ReportState = "draft" | "queued" | "sending" | "needs_confirmation" | "synced" | "failed";

export type ReportIssue =
  | "network"
  | "rate_limited"
  | "server"
  /** The server refused: the content, the id, the place. */
  | "invalid"
  | "conflict"
  | "unknown_place"
  /** Every event of the report would already be out of date. */
  | "expired"
  | "too_many_attempts";

export type QueuedReport = {
  id: string;
  state: ReportState;
  poiId: string;
  text: string;
  candidates: EventCandidate[];
  /** A rehearsal, not an observation. Stored apart by the server, never shown as live. */
  demo: boolean;
  /** Set on the first confirmation, ISO UTC. The moment of the observation, so retries never move it. */
  createdAt: string | null;
  attempts: number;
  /** null means the server has certainly never seen this report. */
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  issue: ReportIssue | null;
  /** Server's own words about a refusal; shown as text, never as instructions. */
  message: string | null;
  publishedCount: number | null;
};

export type ReportStep =
  | { type: "confirm"; at: string }
  | { type: "send"; at: string }
  | { type: "accepted"; publishedCount: number }
  | { type: "refused"; reason: "invalid" | "conflict" | "unknown_place"; message: string }
  | { type: "retry_later"; reason: "network" | "rate_limited" | "server"; at: string; retryAfterMs: number | null }
  /** The app closed while sending; the answer is unknown. */
  | { type: "interrupted" }
  | { type: "expire" }
  | { type: "retry_now"; at: string }
  | { type: "edit"; newId: string };

export const MAX_ATTEMPTS = 12;
const FIRST_DELAY_MS = 5_000;
const MAX_DELAY_MS = 15 * 60_000;
/** A report without events has no lifetime of its own; the longest one of any event is used. */
const LONGEST_TTL_MINUTES = Math.max(...Object.values(EVENT_TTL_MINUTES));

export function newDraft(args: { id: string; poiId: string; text: string; candidates: EventCandidate[]; demo: boolean }): QueuedReport {
  return {
    ...args,
    state: "draft",
    createdAt: null,
    attempts: 0,
    lastAttemptAt: null,
    nextAttemptAt: null,
    issue: null,
    message: null,
    publishedCount: null,
  };
}

/** 5 s, 15 s, 45 s, … up to 15 minutes. `attempt` counts from 1. */
export function retryDelayMs(attempt: number): number {
  return Math.min(FIRST_DELAY_MS * 3 ** Math.max(0, attempt - 1), MAX_DELAY_MS);
}

/** After this moment every event of the report would be out of date on arrival. null for a draft. */
export function reportExpiresAt(report: QueuedReport): string | null {
  if (report.createdAt === null) return null;
  const ttls = report.candidates.map((c) => EVENT_TTL_MINUTES[c.type]);
  const minutes = ttls.length === 0 ? LONGEST_TTL_MINUTES : Math.max(...ttls);
  return plus(report.createdAt, minutes * 60_000);
}

export function isReportExpired(report: QueuedReport, at: string): boolean {
  const expiresAt = reportExpiresAt(report);
  return expiresAt !== null && Date.parse(at) >= Date.parse(expiresAt);
}

export function isDue(report: QueuedReport, at: string): boolean {
  if (report.state !== "queued") return false;
  return report.nextAttemptAt === null || Date.parse(report.nextAttemptAt) <= Date.parse(at);
}

/** Editing is possible while the server cannot have stored this id with other content. */
export function canEdit(report: QueuedReport): boolean {
  if (report.state === "queued") return report.lastAttemptAt === null;
  return report.state === "needs_confirmation";
}

/** A sent report cannot be taken back, and one being sent must wait for its answer. */
export function canDiscard(report: QueuedReport): boolean {
  return report.state !== "sending";
}

/** null while the draft is not valid yet, or not confirmed. */
export function toPayload(report: QueuedReport, createdAt = report.createdAt): ReportPayload | null {
  const parsed = ReportPayloadSchema.safeParse({
    id: report.id,
    poiId: report.poiId,
    text: report.text,
    candidates: report.candidates,
    createdAt,
    ...(report.demo ? { demo: true } : {}),
  });
  return parsed.success ? parsed.data : null;
}

export function transition(report: QueuedReport, step: ReportStep): QueuedReport | null {
  switch (step.type) {
    case "confirm": {
      if (report.state !== "draft") return null;
      const createdAt = report.createdAt ?? step.at;
      const payload = toPayload(report, createdAt);
      if (payload === null) return null;
      return {
        ...report,
        // The schema trims; what is kept is exactly what will be sent.
        text: payload.text,
        candidates: payload.candidates,
        state: "queued",
        createdAt,
        attempts: 0,
        nextAttemptAt: null,
        issue: null,
        message: null,
      };
    }
    case "send":
      if (report.state !== "queued") return null;
      return { ...report, state: "sending", attempts: report.attempts + 1, lastAttemptAt: step.at, nextAttemptAt: null };
    case "accepted":
      if (report.state !== "sending") return null;
      return { ...report, state: "synced", issue: null, message: null, publishedCount: step.publishedCount };
    case "refused":
      if (report.state !== "sending") return null;
      return { ...report, state: "needs_confirmation", issue: step.reason, message: step.message || null };
    case "retry_later": {
      if (report.state !== "sending") return null;
      if (report.attempts >= MAX_ATTEMPTS) return { ...report, state: "failed", issue: "too_many_attempts" };
      const delay = Math.max(retryDelayMs(report.attempts), step.retryAfterMs ?? 0);
      return { ...report, state: "queued", issue: step.reason, nextAttemptAt: plus(step.at, delay) };
    }
    case "interrupted":
      return report.state === "sending" ? { ...report, state: "queued" } : null;
    case "expire":
      return report.state === "queued" ? { ...report, state: "failed", issue: "expired", nextAttemptAt: null } : null;
    case "retry_now":
      if (report.state === "queued") return { ...report, nextAttemptAt: null };
      // An expired report stays expired: its events would be dropped on arrival.
      if (report.state === "failed" && !isReportExpired(report, step.at)) {
        return { ...report, state: "queued", attempts: 0, issue: null, nextAttemptAt: null };
      }
      return null;
    case "edit": {
      if (!canEdit(report)) return null;
      return {
        ...report,
        state: "draft",
        id: report.issue === "conflict" ? step.newId : report.id,
        // The server refused this id or has never seen it, so it holds nothing under the id used from now on.
        attempts: 0,
        lastAttemptAt: null,
        nextAttemptAt: null,
      };
    }
  }
}

function plus(iso: string, ms: number): string {
  return new Date(Date.parse(iso) + ms).toISOString();
}
