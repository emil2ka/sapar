/**
 * State of the model screen over the `OfflineAi` port: reads the status, follows one download,
 * removes the model. No React and no DOM, so it is tested with a fake port.
 */
import type { OfflineAi, OfflineAiStatus } from "./port";

export type DownloadProgress = { done: number; total: number };

export type OfflineAiView = {
  /** null until the first answer. */
  status: OfflineAiStatus | null;
  /** null when no download runs or when it was started outside this screen. */
  progress: DownloadProgress | null;
  busy: "removing" | null;
  /** The last action that failed; the status is read again after it. */
  error: "status" | "download" | "remove" | null;
};

const INITIAL: OfflineAiView = { status: null, progress: null, busy: null, error: null };

export type OfflineAiController = {
  subscribe(listener: () => void): () => void;
  getSnapshot(): OfflineAiView;
  getServerSnapshot(): OfflineAiView;
  refresh(): Promise<void>;
  download(): Promise<void>;
  remove(): Promise<void>;
};

export function createOfflineAiController(ai: OfflineAi): OfflineAiController {
  let view = INITIAL;
  let downloading = false;
  const listeners = new Set<() => void>();

  const set = (patch: Partial<OfflineAiView>) => {
    view = { ...view, ...patch };
    listeners.forEach((listener) => listener());
  };

  const readStatus = async () => {
    try {
      const status = await ai.status();
      set({ status });
    } catch {
      // Nothing is claimed about the model when the plugin does not answer.
      set({ status: null, error: view.error ?? "status" });
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => view,
    getServerSnapshot: () => INITIAL,

    async refresh() {
      if (view.error === "status") set({ error: null });
      await readStatus();
    },

    async download() {
      const state = view.status?.state;
      if (downloading || (state !== "absent" && state !== "failed")) return;
      downloading = true;
      set({ progress: { done: 0, total: 0 }, error: null });
      try {
        await ai.download((done, total) => {
          if (downloading) set({ progress: { done, total } });
        });
      } catch {
        set({ error: "download" });
      } finally {
        downloading = false;
        set({ progress: null });
      }
      await readStatus();
    },

    async remove() {
      const state = view.status?.state;
      if (downloading || view.busy !== null || (state !== "ready" && state !== "failed")) return;
      set({ busy: "removing", error: null });
      try {
        await ai.remove();
      } catch {
        set({ error: "remove" });
      } finally {
        set({ busy: null });
      }
      await readStatus();
    },
  };
}
