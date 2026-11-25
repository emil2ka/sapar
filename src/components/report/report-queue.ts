/**
 * Runs the report queue: one report at a time, oldest first, with the rules of `report-state.ts`.
 * The clock, the timer, the network flag and the API come from outside, so it is tested without a browser.
 */
import type { EventCandidate } from "@/domain/contracts";
import type { ReportOutbox } from "./outbox-port";
import type { ReportApi, SubmitOutcome } from "./report-api";
import { canDiscard, isDue, isReportExpired, newDraft, toPayload, transition, type QueuedReport, type ReportStep } from "./report-state";

export type QueueView = {
  reports: readonly QueuedReport[];
  /** null until checked. False: an APK without a server address; reports wait. */
  serverConfigured: boolean | null;
  persistent: boolean;
};

export type ReportQueueDeps = {
  outbox: ReportOutbox;
  api: Pick<ReportApi, "isConfigured" | "submit">;
  now: () => Date;
  newId: () => string;
  isOnline: () => boolean;
  /** Returns a function that cancels the call. */
  schedule: (run: () => void, delayMs: number) => () => void;
};

export type DraftContent = { poiId: string; text: string; candidates: EventCandidate[]; demo: boolean };

export type ReportQueue = {
  subscribe(listener: () => void): () => void;
  getSnapshot(): QueueView;
  getServerSnapshot(): QueueView;
  /** Reads stored reports and starts sending. Safe to call again. */
  start(): Promise<void>;
  createDraft(content: DraftContent): string;
  updateDraft(id: string, patch: Partial<DraftContent>): void;
  /** False when the draft is not valid. Resolves after the report is stored. */
  confirm(id: string): Promise<boolean>;
  /** Back to a draft. Returns the id of the draft, which differs after a 409. */
  edit(id: string): Promise<string | null>;
  retryNow(id: string): Promise<void>;
  discard(id: string): Promise<void>;
  /** The network came back or the app is in front again. */
  wake(): void;
};

/** Focus events can come in bursts; this keeps them from hammering the server. */
const WAKE_PAUSE_MS = 5_000;

export function createReportQueue(deps: ReportQueueDeps): ReportQueue {
  const { outbox, api } = deps;
  let reports = new Map<string, QueuedReport>();
  let serverConfigured: boolean | null = null;
  let view: QueueView = { reports: [], serverConfigured, persistent: outbox.persistent };
  const emptyView = view;
  const listeners = new Set<() => void>();
  let started: Promise<void> | null = null;
  let pumping = false;
  let pumpAgain = false;
  let cancelTimer: (() => void) | null = null;

  const nowIso = () => deps.now().toISOString();

  const publish = () => {
    view = { reports: sorted(reports), serverConfigured, persistent: outbox.persistent };
    listeners.forEach((listener) => listener());
  };

  const set = (report: QueuedReport, oldId = report.id) => {
    if (oldId !== report.id) reports.delete(oldId);
    reports.set(report.id, report);
    publish();
  };

  /** Stores first, then shows. A failed write leaves the report as it was and throws. */
  const step = async (id: string, action: ReportStep): Promise<QueuedReport | null> => {
    const before = reports.get(id);
    const after = before === undefined ? null : transition(before, action);
    if (after === null) return null;
    if (after.id === id) await outbox.put(after);
    else await outbox.replace(id, after);
    set(after, id);
    return after;
  };

  const answered = (outcome: SubmitOutcome): ReportStep => {
    switch (outcome.kind) {
      case "accepted":
        return { type: "accepted", publishedCount: outcome.publishedCount };
      case "refused":
        return { type: "refused", reason: outcome.reason, message: outcome.message };
      case "retry":
        return { type: "retry_later", reason: outcome.reason, at: nowIso(), retryAfterMs: outcome.retryAfterMs };
    }
  };

  const sendOne = async (id: string) => {
    const sending = await step(id, { type: "send", at: nowIso() });
    if (sending === null) return;
    const payload = toPayload(sending);
    const outcome: SubmitOutcome =
      payload === null
        ? { kind: "refused", reason: "invalid", message: "" }
        : await api.submit(payload).catch(() => ({ kind: "retry", reason: "network", retryAfterMs: null }) as const);
    const after = transition(sending, answered(outcome));
    if (after === null) return;
    // The answer is shown even if storage refuses it: after a restart the same id is simply sent again.
    set(after);
    await outbox.put(after);
  };

  const expireOld = async () => {
    const at = nowIso();
    for (const report of reports.values()) {
      if (report.state === "queued" && isReportExpired(report, at)) await step(report.id, { type: "expire" });
    }
  };

  const pump = async () => {
    if (pumping) {
      pumpAgain = true;
      return;
    }
    pumping = true;
    cancelTimer?.();
    cancelTimer = null;
    try {
      do {
        pumpAgain = false;
        await expireOld();
        const configured = await api.isConfigured();
        if (configured !== serverConfigured) {
          serverConfigured = configured;
          publish();
        }
        while (configured && deps.isOnline()) {
          const due = sorted(reports).findLast((report) => isDue(report, nowIso()));
          if (due === undefined) break;
          await sendOne(due.id);
        }
      } while (pumpAgain);
    } catch {
      // Storage refused a write. The reports keep their last stored state; the next wake tries again.
    } finally {
      pumping = false;
      plan();
    }
  };

  /** Sets the timer for the earliest waiting report. Nothing is planned without a network or a server. */
  const plan = () => {
    cancelTimer?.();
    cancelTimer = null;
    if (serverConfigured !== true || !deps.isOnline()) return;
    const times = [...reports.values()]
      .filter((report) => report.state === "queued")
      .map((report) => (report.nextAttemptAt === null ? deps.now().getTime() : Date.parse(report.nextAttemptAt)));
    if (times.length === 0) return;
    // The floor keeps a broken storage from turning the timer into a busy loop.
    const delay = Math.max(1_000, Math.min(...times) - deps.now().getTime());
    cancelTimer = deps.schedule(() => void pump(), delay);
  };

  const load = async () => {
    const stored = await outbox.list();
    const merged = new Map(stored.map((report) => [report.id, report]));
    // Anything written while the list was being read is newer.
    for (const [id, report] of reports) merged.set(id, report);
    reports = merged;
    publish();
    for (const report of stored) await step(report.id, { type: "interrupted" });
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => view,
    getServerSnapshot: () => emptyView,

    async start() {
      started ??= load().catch(() => {
        started = null; // the next visit tries to read again
      });
      await started;
      await pump();
    },

    createDraft(content) {
      const draft = newDraft({ id: deps.newId(), ...content });
      set(draft);
      void outbox.put(draft).catch(() => {});
      return draft.id;
    },

    updateDraft(id, patch) {
      const draft = reports.get(id);
      if (draft?.state !== "draft") return;
      const next = { ...draft, ...patch };
      // Shown at once, because typing cannot wait for storage; `confirm` is what must be durable.
      set(next);
      void outbox.put(next).catch(() => {});
    },

    async confirm(id) {
      if ((await step(id, { type: "confirm", at: nowIso() })) === null) return false;
      void pump();
      return true;
    },

    async edit(id) {
      return (await step(id, { type: "edit", newId: deps.newId() }))?.id ?? null;
    },

    async retryNow(id) {
      if ((await step(id, { type: "retry_now", at: nowIso() })) !== null) await pump();
    },

    async discard(id) {
      const report = reports.get(id);
      if (report === undefined || !canDiscard(report)) return;
      await outbox.remove(id);
      reports.delete(id);
      publish();
    },

    wake() {
      const at = deps.now();
      for (const report of reports.values()) {
        if (report.state !== "queued" || report.nextAttemptAt === null) continue;
        // The server asked to wait; coming back to the app does not change that.
        if (report.issue === "rate_limited") continue;
        const last = report.lastAttemptAt === null ? 0 : Date.parse(report.lastAttemptAt);
        if (at.getTime() - last < WAKE_PAUSE_MS) continue;
        const due = transition(report, { type: "retry_now", at: at.toISOString() });
        if (due !== null) reports.set(report.id, due);
      }
      publish();
      void pump();
    },
  };
}

/** Newest first; drafts have no creation time yet and come before everything. */
function sorted(reports: ReadonlyMap<string, QueuedReport>): QueuedReport[] {
  return [...reports.values()].sort((a, b) => {
    if (a.createdAt === b.createdAt) return a.id < b.id ? -1 : 1;
    if (a.createdAt === null) return -1;
    if (b.createdAt === null) return 1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}
