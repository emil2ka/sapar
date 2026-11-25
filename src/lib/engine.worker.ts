/**
 * Web Worker entry: runs the pure planning core off the main thread. Loaded by `createWorkerEngine()`
 * via `new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" })`.
 */
import { handleEngineMessage, type EngineRequest } from "./engine-core";

type WorkerScope = {
  onmessage: ((event: MessageEvent<EngineRequest>) => void) | null;
  postMessage(message: unknown): void;
};

const scope = self as unknown as WorkerScope;
scope.onmessage = (event) => {
  scope.postMessage(handleEngineMessage(event.data));
};
