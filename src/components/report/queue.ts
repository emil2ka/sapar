/**
 * The report queue the app uses. N5 (B): replace the outbox with the IndexedDB one and the API with
 * `src/lib/api.ts`; then the shell should call `startReportQueue()` so stored reports go out from any page.
 */
import { newUuid } from "./new-uuid";
import { createReportApi } from "./report-api";
import { createReportQueue } from "./report-queue";
import { serverTarget } from "./server-target";
import { createTemporaryMemoryOutbox } from "./temporary-memory-outbox";

export const reportApi = createReportApi(serverTarget);

export const reportQueue = createReportQueue({
  outbox: createTemporaryMemoryOutbox(),
  api: reportApi,
  now: () => new Date(),
  newId: () => newUuid(),
  isOnline: isBrowserOnline,
  schedule: (run, delayMs) => {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  },
});

/** `navigator.onLine === true` proves nothing; only `false` is trusted. */
export function isBrowserOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine;
}

let listening = false;

/** Called by the screens that show the queue. It keeps sending while the person is on other pages. */
export function startReportQueue(): void {
  if (!listening) {
    listening = true;
    const wake = () => reportQueue.wake();
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") wake();
    });
  }
  void reportQueue.start();
}
