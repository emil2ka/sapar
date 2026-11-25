/**
 * One trip's plans B over time: starts a calculation when the inputs change, drops results of older
 * inputs, remembers finished answers. Framework-free; the hook in `use-contingencies.ts` subscribes to it.
 */
import { contingencyKey, type ContingencyInput, type ContingencyProgress, type ContingencyReport, type ContingencyRunner } from "./contingency-job";

/** A finished answer together with the inputs it belongs to. */
export type FinishedReport = { key: string; input: ContingencyInput; report: ContingencyReport };

export type ContingencySnapshot = {
  /** Inputs on screen now; null before the first request. */
  key: string | null;
  status: "idle" | "running" | "ready" | "cancelled" | "failed";
  progress: ContingencyProgress | null;
  /** The latest finished answer. It is current only when its key equals `key`. */
  finished: FinishedReport | null;
};

export type ContingencySession = {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ContingencySnapshot;
  /** Cheap to call on every render: the same inputs never start a second calculation. */
  request(input: ContingencyInput): void;
  cancel(): void;
  /** Starts again after a cancel or a failure. */
  restart(): void;
  /** Stops the work when the screen goes away; a later `request` starts it again. */
  stop(): void;
};

const REMEMBERED = 4;

export function createContingencySession(run: ContingencyRunner, remembered: FinishedReport[] = []): ContingencySession {
  let snapshot: ContingencySnapshot = { key: null, status: "idle", progress: null, finished: null };
  let input: ContingencyInput | null = null;
  let controller: AbortController | null = null;
  const listeners = new Set<() => void>();

  const update = (patch: Partial<ContingencySnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
  };
  const abort = () => {
    controller?.abort();
    controller = null;
  };

  const start = (next: ContingencyInput, key: string) => {
    abort();
    input = next;
    const known = remembered.find((entry) => entry.key === key);
    if (known) {
      update({ key, status: "ready", progress: null, finished: known });
      return;
    }
    const own = new AbortController();
    controller = own;
    const isCurrent = () => controller === own;
    update({ key, status: "running", progress: null });
    run(next, {
      signal: own.signal,
      onProgress: (progress) => {
        if (isCurrent()) update({ progress });
      },
    }).then(
      (report) => {
        if (!isCurrent()) return;
        controller = null;
        const finished = { key, input: next, report };
        remembered.unshift(finished);
        remembered.length = Math.min(remembered.length, REMEMBERED);
        update({ status: "ready", progress: null, finished });
      },
      () => {
        if (!isCurrent()) return;
        controller = null;
        update({ status: "failed", progress: null });
      },
    );
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    request(next) {
      const key = contingencyKey(next);
      if (key !== snapshot.key || snapshot.status === "idle") start(next, key);
    },
    cancel() {
      if (snapshot.status !== "running") return;
      abort();
      update({ status: "cancelled", progress: null });
    },
    restart() {
      if (input && snapshot.key !== null && snapshot.status !== "running") start(input, snapshot.key);
    },
    stop() {
      abort();
      if (snapshot.status === "running") update({ status: "idle", progress: null });
    },
  };
}
