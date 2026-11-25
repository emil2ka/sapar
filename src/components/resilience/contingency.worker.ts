/**
 * Web Worker entry. One worker serves one calculation and is terminated afterwards; terminating is also
 * how a calculation is cancelled, because a running `replan` cannot be interrupted from inside.
 */
import { runSteps, type ContingencyInput, type ContingencyProgress, type ContingencyReport } from "./contingency-job";

export type WorkerReply =
  | { type: "progress"; progress: ContingencyProgress }
  | { type: "done"; report: ContingencyReport }
  | { type: "failed"; message: string };

type WorkerScope = {
  onmessage: ((event: MessageEvent<ContingencyInput>) => void) | null;
  postMessage(message: WorkerReply): void;
};

// The project's TypeScript libs describe a window, not a worker.
const scope = self as unknown as WorkerScope;

scope.onmessage = ({ data }) => {
  const options = {
    signal: new AbortController().signal,
    onProgress: (progress: ContingencyProgress) => scope.postMessage({ type: "progress", progress }),
  };
  runSteps(data, options, () => Promise.resolve()).then(
    (report) => scope.postMessage({ type: "done", report }),
    (error: unknown) => scope.postMessage({ type: "failed", message: error instanceof Error ? error.message : "unknown error" }),
  );
};
