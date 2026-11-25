/** Runs the plans B in a Web Worker, or on the main thread when the worker cannot start. */
import { runOnMainThread, type ContingencyInput, type ContingencyRunner } from "./contingency-job";
import type { WorkerReply } from "./contingency.worker";

/** The part of `Worker` the runner uses; tests pass a fake. */
export type WorkerLike = {
  postMessage(message: ContingencyInput): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
};

/** A worker that says nothing for this long has not loaded (an old WebView, a missing file). */
export const WORKER_START_TIMEOUT_MS = 8_000;

export type RunnerOptions = {
  createWorker: () => WorkerLike;
  fallback: ContingencyRunner;
  startTimeoutMs?: number;
};

/** The worker could not start or died without an answer; the calculation itself has not failed. */
class WorkerUnavailable extends Error {}

export function createRunner({ createWorker, fallback, startTimeoutMs = WORKER_START_TIMEOUT_MS }: RunnerOptions): ContingencyRunner {
  let unavailable = false;
  return async (input, options) => {
    if (unavailable) return fallback(input, options);
    try {
      return await runInWorker(createWorker, startTimeoutMs, input, options);
    } catch (error: unknown) {
      if (options.signal.aborted || !(error instanceof WorkerUnavailable)) throw error;
      unavailable = true; // no point in waiting for it again on every change of the trip
      return fallback(input, options);
    }
  };
}

const runInWorker = (
  createWorker: () => WorkerLike,
  startTimeoutMs: number,
  input: ContingencyInput,
  { signal, onProgress }: Parameters<ContingencyRunner>[1],
): ReturnType<ContingencyRunner> =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let worker: WorkerLike;
    try {
      worker = createWorker();
    } catch {
      reject(new WorkerUnavailable());
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => finish(() => reject(new WorkerUnavailable())), startTimeoutMs);
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      settle();
    };
    const onAbort = () => finish(() => reject(signal.reason));
    signal.addEventListener("abort", onAbort);

    worker.onmessage = ({ data }) => {
      clearTimeout(timer);
      timer = undefined;
      if (data.type === "progress") onProgress(data.progress);
      else if (data.type === "done") finish(() => resolve(data.report));
      else finish(() => reject(new Error(data.message)));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      finish(() => reject(new WorkerUnavailable()));
    };
    worker.onmessageerror = () => finish(() => reject(new WorkerUnavailable()));
    try {
      worker.postMessage(input);
    } catch {
      finish(() => reject(new WorkerUnavailable()));
    }
  });

/** What the app uses. The bundler needs `new Worker(new URL(...))` spelled out exactly like this. */
export const runContingencies: ContingencyRunner = createRunner({
  createWorker: () => new Worker(new URL("./contingency.worker.ts", import.meta.url), { type: "module" }),
  fallback: runOnMainThread,
});
