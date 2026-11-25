/**
 * Outbox and event synchronization (AGENTS.md §11–12, PLAN.md §8). No Background Sync assumption:
 * the controller runs on start, on `online`, on window focus / tab becoming visible, and on a timer set
 * to the next due retry.
 *
 * Per due outbox item (claimed atomically, so two tabs never send the same item at once):
 * - confirmed → POST /api/reports with the report UUID as idempotency key; `commitReportSync` only after
 *   the server acknowledged (2xx). Demo reports are always sent with `demo: true` (server isolates them).
 * - unconfirmed (raw offline report) → POST /api/reports/extract; suggestions go to `needs_confirmation`
 *   and wait for the user. Extraction unavailable (503 provider_unavailable / extraction_failed) also goes
 *   to `needs_confirmation` with no suggestions → manual classification. Nothing is auto-published.
 * - transient failure (no network, timeout, 429, 5xx, non-JSON) → back to `queued` with exponential
 *   backoff (+ jitter, honoring Retry-After); a network failure ends the pass, the rest waits.
 * - permanent failure (400, 404, 409, 413) → `failed`, shown to the user, never retried automatically.
 *
 * Events: GET /api/events?since=<cursor>, merge by id, then store the returned serverTime as the cursor.
 */
import type { SaparDb } from "./db";
import type { ApiClient } from "./api";
import { ApiError } from "./api";
import type { OutboxError, OutboxItem } from "./outbox";

export type BackoffOptions = { baseMs: number; maxMs: number; factor: number; jitter: number };
export const DEFAULT_BACKOFF: BackoffOptions = { baseMs: 5_000, maxMs: 30 * 60_000, factor: 2, jitter: 0.2 };
export const DEFAULT_LEASE_MS = 60_000;

/** Delay before attempt n+1 after `attempts` failed attempts (≥ 1): base·factor^(n−1), capped, ± jitter. */
export function backoffDelayMs(attempts: number, options: BackoffOptions = DEFAULT_BACKOFF, random: () => number = Math.random): number {
  const raw = Math.min(options.maxMs, options.baseMs * options.factor ** Math.max(0, attempts - 1));
  const jitter = 1 + options.jitter * (2 * random() - 1);
  return Math.max(0, Math.round(Math.min(options.maxMs, raw * jitter)));
}

const PERMANENT_STATUSES = new Set([400, 404, 409, 413, 422]);
const EXTRACTION_UNAVAILABLE = new Set(["provider_unavailable", "extraction_failed"]);

export function classifyError(error: unknown): "transient" | "permanent" {
  if (error instanceof ApiError) {
    if (error.kind === "http" && PERMANENT_STATUSES.has(error.status)) return "permanent";
    return error.transient ? "transient" : "permanent";
  }
  return "transient";
}

function toOutboxError(error: unknown): OutboxError {
  if (error instanceof ApiError) return { code: error.code, message: error.message, status: error.status || undefined };
  return { code: "unknown", message: error instanceof Error ? error.message : String(error) };
}

export type SyncDeps = {
  db: SaparDb;
  api: ApiClient;
  now?: () => Date;
  random?: () => number;
  backoff?: BackoffOptions;
  leaseMs?: number;
};

export type ItemOutcome = { id: string; result: "synced" | "needs_confirmation" | "retry" | "failed" | "skipped"; error?: OutboxError };

export type OutboxSyncSummary = {
  outcomes: ItemOutcome[];
  /** False when a request failed without reaching the server; null when nothing was sent. */
  reachedServer: boolean | null;
};

/** One pass over due outbox items. Never throws for API failures. */
export async function syncOutbox(deps: SyncDeps): Promise<OutboxSyncSummary> {
  const now = deps.now ?? (() => new Date());
  const iso = () => now().toISOString();
  const outcomes: ItemOutcome[] = [];
  let reachedServer: boolean | null = null;

  for (const due of await deps.db.listDueOutbox(iso())) {
    const item = await deps.db.claimOutboxItem(due.id, iso(), deps.leaseMs ?? DEFAULT_LEASE_MS);
    if (!item) {
      outcomes.push({ id: due.id, result: "skipped" });
      continue;
    }
    const outcome = await processItem(item, deps, iso);
    outcomes.push(outcome.outcome);
    if (outcome.reached !== null) reachedServer = (reachedServer ?? true) && outcome.reached;
    // Offline: every other item would fail the same way; leave them due for the next trigger.
    if (outcome.reached === false) break;
  }
  if (outcomes.some((o) => o.result !== "skipped")) await deps.db.setSetting("lastOutboxSyncAt", iso());
  return { outcomes, reachedServer };
}

async function processItem(
  item: OutboxItem,
  deps: SyncDeps,
  iso: () => string,
): Promise<{ outcome: ItemOutcome; reached: boolean | null }> {
  try {
    if (!item.confirmed) {
      const { events } = await deps.api.extractReport({ poiId: item.payload.poiId, text: item.payload.text });
      await deps.db.markNeedsConfirmation(item.id, events, null, iso());
      return { outcome: { id: item.id, result: "needs_confirmation" }, reached: true };
    }
    const response = await deps.api.submitReport({ ...item.payload, demo: item.demo });
    if (response.reportId !== item.id) {
      throw new ApiError("invalid_response", "invalid_response", "Сервер подтвердил другой отзыв");
    }
    await deps.db.commitReportSync(item.id, response, iso());
    return { outcome: { id: item.id, result: "synced" }, reached: true };
  } catch (error) {
    const outboxError = toOutboxError(error);
    const reached = error instanceof ApiError ? error.reachedServer : null;

    if (!item.confirmed && error instanceof ApiError && error.kind === "http" && EXTRACTION_UNAVAILABLE.has(error.code)) {
      await deps.db.markNeedsConfirmation(item.id, [], outboxError, iso());
      return { outcome: { id: item.id, result: "needs_confirmation", error: outboxError }, reached: true };
    }
    if (classifyError(error) === "permanent") {
      await deps.db.markFailed(item.id, outboxError, iso());
      return { outcome: { id: item.id, result: "failed", error: outboxError }, reached };
    }
    const backoff = backoffDelayMs(item.attempts, deps.backoff, deps.random);
    const retryAfterMs = error instanceof ApiError && error.retryAfterS ? error.retryAfterS * 1000 : 0;
    const next = new Date(Date.parse(iso()) + Math.max(backoff, retryAfterMs)).toISOString();
    await deps.db.markRetry(item.id, outboxError, next, iso());
    return { outcome: { id: item.id, result: "retry", error: outboxError }, reached };
  }
}

export type EventsSyncResult =
  | { ok: true; merged: number; cursor: string }
  | { ok: false; error: OutboxError; reachedServer: boolean };

/** Pulls live events since the stored cursor and merges them by id. */
export async function syncEvents(deps: SyncDeps & { region: string }): Promise<EventsSyncResult> {
  const now = deps.now ?? (() => new Date());
  const since = await deps.db.getSetting("eventsCursor");
  try {
    const response = await deps.api.getEvents({ region: deps.region, since });
    await deps.db.mergeEvents(response.events);
    await deps.db.setSetting("eventsCursor", response.serverTime);
    await deps.db.setSetting("lastEventsSyncAt", now().toISOString());
    return { ok: true, merged: response.events.length, cursor: response.serverTime };
  } catch (error) {
    return { ok: false, error: toOutboxError(error), reachedServer: error instanceof ApiError && error.reachedServer };
  }
}

// ---- Controller: triggers, single-flight, state for the UI ----

export type SyncState = {
  running: boolean;
  /** Result of the last real network attempt (navigator.onLine alone is not trusted). Null = unknown. */
  online: boolean | null;
  lastRunAt: string | null;
  lastOutbox: OutboxSyncSummary | null;
  lastEvents: EventsSyncResult | null;
  /** When the timer will run next (earliest queued retry), if scheduled. */
  nextRunAt: string | null;
};

export type SyncTarget = {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

export type SyncControllerOptions = SyncDeps & {
  region: string;
  /** Window-like target for online/focus (default: globalThis.window when present). */
  window?: SyncTarget | null;
  /** Document-like target for visibilitychange (default: globalThis.document). */
  document?: (SyncTarget & { visibilityState?: string }) | null;
  /** Fallback poll for events while the app is open. Default 5 min; 0 disables. */
  eventsIntervalMs?: number;
  /** Lower bound for timer-driven runs. Default 2 s. */
  minDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

export type SyncController = {
  start(): void;
  stop(): void;
  /** Runs one outbox + events pass now (joins a running pass instead of starting a second one). */
  syncNow(): Promise<SyncState>;
  getState(): SyncState;
  subscribe(listener: (state: SyncState) => void): () => void;
};

export function createSyncController(options: SyncControllerOptions): SyncController {
  const now = options.now ?? (() => new Date());
  const win = options.window === undefined ? (typeof window === "undefined" ? null : window) : options.window;
  const doc = options.document === undefined ? (typeof document === "undefined" ? null : document) : options.document;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const eventsIntervalMs = options.eventsIntervalMs ?? 5 * 60_000;
  const minDelayMs = options.minDelayMs ?? 2_000;

  let state: SyncState = { running: false, online: null, lastRunAt: null, lastOutbox: null, lastEvents: null, nextRunAt: null };
  const listeners = new Set<(s: SyncState) => void>();
  let inFlight: Promise<SyncState> | null = null;
  let timer: unknown = null;
  let started = false;

  const emit = (patch: Partial<SyncState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) l(state);
  };

  const schedule = async () => {
    if (!started) return;
    if (timer !== null) clearTimer(timer);
    timer = null;
    const waiting = (await options.db.listOutbox()).filter((i) => i.state === "queued" || i.state === "sending");
    const nowMs = now().getTime();
    const candidates = waiting.map((i) => Date.parse(i.nextAttemptAt));
    if (eventsIntervalMs > 0) candidates.push(nowMs + eventsIntervalMs);
    if (candidates.length === 0) return emit({ nextRunAt: null });
    const delay = Math.max(minDelayMs, Math.min(...candidates) - nowMs);
    timer = setTimer(() => {
      timer = null;
      void syncNow();
    }, delay);
    emit({ nextRunAt: new Date(nowMs + delay).toISOString() });
  };

  const run = async (): Promise<SyncState> => {
    emit({ running: true });
    try {
      const outbox = await syncOutbox(options);
      const events = await syncEvents(options);
      const online = events.ok || events.reachedServer || outbox.reachedServer === true;
      emit({ lastOutbox: outbox, lastEvents: events, online, lastRunAt: now().toISOString() });
    } catch (error) {
      // Storage failure: keep the controller alive; the next trigger tries again.
      emit({ lastRunAt: now().toISOString(), lastEvents: { ok: false, error: toOutboxError(error), reachedServer: false } });
    } finally {
      emit({ running: false });
    }
    await schedule();
    return state;
  };

  function syncNow(): Promise<SyncState> {
    inFlight ??= run().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  const trigger = () => void syncNow();
  const onVisible = () => {
    if (!doc?.visibilityState || doc.visibilityState === "visible") trigger();
  };

  return {
    start() {
      if (started) return;
      started = true;
      win?.addEventListener("online", trigger);
      win?.addEventListener("focus", trigger);
      doc?.addEventListener("visibilitychange", onVisible);
      trigger();
    },
    stop() {
      started = false;
      win?.removeEventListener("online", trigger);
      win?.removeEventListener("focus", trigger);
      doc?.removeEventListener("visibilitychange", onVisible);
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    syncNow,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
