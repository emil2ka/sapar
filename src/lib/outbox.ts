/**
 * Report outbox as an explicit state machine (PLAN.md §8, INTEGRATION.md §3). Pure: no I/O, no clock.
 * Both storage implementations (memory, IndexedDB) apply these transitions inside one transaction,
 * so the rules live in exactly one place.
 *
 *   draft ──submit──▶ queued ──claim──▶ sending ──ack──────────▶ synced
 *                       ▲                  │ ├─transient error──▶ queued (backoff)
 *                       │                  │ ├─permanent error──▶ failed ──requeue──▶ queued
 *                       │                  │ └─extracted (unconfirmed report)─▶ needs_confirmation
 *                       └────────confirm───────────────────────────────────────────────┘
 *
 * - The report UUID (`payload.id`) is the outbox key and the server idempotency key.
 * - A raw report is never published without confirmed candidates: an unconfirmed queued item is only
 *   sent to extraction, and its suggestions wait in `needs_confirmation` until the user confirms.
 * - `sending` is a lease: if the app dies mid-request the item becomes due again after the lease, and
 *   the server's UUID idempotency makes the resend safe.
 */
import type { EventCandidate, ReportPayload, ReportResponse } from "@/domain/contracts";

export const OUTBOX_STATES = ["draft", "queued", "sending", "needs_confirmation", "synced", "failed"] as const;
export type OutboxState = (typeof OUTBOX_STATES)[number];

export type OutboxError = { code: string; message: string; status?: number };

export type OutboxItem = {
  /** Report UUID = payload.id. */
  id: string;
  /** Exactly what POST /api/reports receives. `payload.demo` always equals `demo`. */
  payload: ReportPayload;
  demo: boolean;
  /** True once the user confirmed `payload.candidates` (preview or manual classification). */
  confirmed: boolean;
  /** Candidates suggested by extraction, waiting for confirmation. Null when not extracted yet. */
  suggested: EventCandidate[] | null;
  state: OutboxState;
  /** Number of send/extract attempts started (claims). */
  attempts: number;
  /** ISO time the item is due again (queued) or the lease ends (sending). */
  nextAttemptAt: string;
  lastError: OutboxError | null;
  createdAt: string;
  updatedAt: string;
  syncedAt: string | null;
  /** Event ids the server returned on ack. */
  serverEventIds: string[];
};

export type NewOutboxItem = {
  payload: ReportPayload;
  /** True when payload.candidates were confirmed by the user (or manually classified). */
  confirmed: boolean;
  /** Keep as a draft (not sent until submitted). Default false → queued. */
  draft?: boolean;
};

export type OutboxAction =
  | { type: "submit" }
  | { type: "claim"; leaseMs: number }
  | { type: "retry"; error: OutboxError; nextAttemptAt: string }
  | { type: "needs_confirmation"; suggested: EventCandidate[]; error: OutboxError | null }
  | { type: "confirm"; candidates: EventCandidate[] }
  | { type: "fail"; error: OutboxError }
  | { type: "ack"; response: ReportResponse }
  | { type: "requeue" };

export class OutboxTransitionError extends Error {
  constructor(
    readonly from: OutboxState,
    readonly action: OutboxAction["type"],
  ) {
    super(`Outbox: cannot ${action} from ${from}`);
    this.name = "OutboxTransitionError";
  }
}

export function createOutboxItem(input: NewOutboxItem, now: string): OutboxItem {
  const demo = input.payload.demo === true;
  return {
    id: input.payload.id,
    payload: { ...input.payload, demo },
    demo,
    confirmed: input.confirmed,
    suggested: null,
    state: input.draft ? "draft" : "queued",
    attempts: 0,
    nextAttemptAt: now,
    lastError: null,
    createdAt: input.payload.createdAt,
    updatedAt: now,
    syncedAt: null,
    serverEventIds: [],
  };
}

/** Queued, or sending with an expired lease, and due at `now`. */
export function isDue(item: OutboxItem, now: string): boolean {
  return (item.state === "queued" || item.state === "sending") && Date.parse(item.nextAttemptAt) <= Date.parse(now);
}

export function applyOutboxAction(item: OutboxItem, action: OutboxAction, now: string): OutboxItem {
  const bad = () => new OutboxTransitionError(item.state, action.type);
  const base = { ...item, updatedAt: now };
  switch (action.type) {
    case "submit":
      if (item.state !== "draft") throw bad();
      return { ...base, state: "queued", nextAttemptAt: now };
    case "claim":
      if (!isDue(item, now)) throw bad();
      return {
        ...base,
        state: "sending",
        attempts: item.attempts + 1,
        nextAttemptAt: new Date(Date.parse(now) + action.leaseMs).toISOString(),
      };
    case "retry":
      if (item.state !== "sending") throw bad();
      return { ...base, state: "queued", lastError: action.error, nextAttemptAt: action.nextAttemptAt };
    case "needs_confirmation":
      if (item.state !== "sending" || item.confirmed) throw bad();
      return { ...base, state: "needs_confirmation", suggested: action.suggested, lastError: action.error };
    case "confirm":
      if (item.state !== "needs_confirmation" && item.state !== "draft" && item.state !== "queued") throw bad();
      return {
        ...base,
        state: item.state === "draft" ? "draft" : "queued",
        confirmed: true,
        payload: { ...item.payload, candidates: action.candidates },
        nextAttemptAt: now,
        lastError: null,
      };
    case "fail":
      if (item.state !== "sending") throw bad();
      return { ...base, state: "failed", lastError: action.error };
    case "ack":
      if (item.state !== "sending" || !item.confirmed) throw bad();
      return {
        ...base,
        state: "synced",
        lastError: null,
        syncedAt: now,
        serverEventIds: action.response.events.map((e) => e.id),
      };
    case "requeue":
      if (item.state !== "failed") throw bad();
      return { ...base, state: "queued", nextAttemptAt: now };
  }
}
