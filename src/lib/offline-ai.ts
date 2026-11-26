/**
 * Offline AI port: the on-device review extractor (fine-tuned Gemma 3 270M, LiteRT-LM, Android arm64).
 *
 * The model only understands text: `extract()` returns the RAW answer line(s). Parsing, number checks and the
 * "human confirms before saving" rule live in the domain layer (`src/domain/offline-ai.ts`, N6), never here.
 * Web, iPhone and unsupported phones get `state: "unsupported"` and callers fall back to the keyword level (L0).
 *
 * - `createNativeOfflineAi(native)` wraps the Capacitor plugin `OfflineAi` (`android/.../OfflineAiPlugin.kt`).
 * - `createOfflineAi()` picks the native plugin inside the APK and the unsupported stub everywhere else.
 */

export type OfflineAiState = "unsupported" | "absent" | "downloading" | "ready" | "failed";

export interface OfflineAiStatus {
  state: OfflineAiState;
  ramMb: number;
  freeMb: number;
}

export interface OfflineAi {
  status(): Promise<OfflineAiStatus>;
  /** Fetches the model with a SHA-256 check. Not implemented in the plugin yet (N6): the model is pushed with adb. */
  download(onProgress: (done: number, total: number) => void): Promise<void>;
  remove(): Promise<void>;
  /** Raw model answer for one review (at most 500 characters). Slow on the first call (the model is loaded). */
  extract(text: string): Promise<string>;
}

/** What the Capacitor plugin returns. Kept separate so the wrapper below can be tested with a fake. */
export interface OfflineAiNative {
  status(): Promise<{ state: OfflineAiState; ramMb: number; freeMb: number; loaded?: boolean }>;
  extract(options: { text: string }): Promise<{ raw: string; loadMs?: number; answerMs?: number }>;
  remove(): Promise<void>;
  download(): Promise<void>;
}

export const MAX_REVIEW_CHARS = 500;

export function createUnsupportedOfflineAi(): OfflineAi {
  return {
    status: async () => ({ state: "unsupported", ramMb: 0, freeMb: 0 }),
    download: async () => {
      throw new Error("offline AI is not supported on this device");
    },
    remove: async () => {},
    extract: async () => {
      throw new Error("offline AI is not supported on this device");
    },
  };
}

export function createNativeOfflineAi(native: OfflineAiNative): OfflineAi {
  return {
    async status() {
      const { state, ramMb, freeMb } = await native.status();
      return { state, ramMb, freeMb };
    },
    async download() {
      // Progress events arrive with the real download in N6.
      await native.download();
    },
    remove: () => native.remove(),
    async extract(text) {
      const review = text.trim();
      if (review.length === 0) throw new RangeError("review text is empty");
      if (review.length > MAX_REVIEW_CHARS) throw new RangeError(`review is longer than ${MAX_REVIEW_CHARS} characters`);
      const { raw } = await native.extract({ text: review });
      return raw;
    },
  };
}

/** Inside the Android app the native plugin answers; on the web and on iPhone the stub does. */
export async function createOfflineAi(): Promise<OfflineAi> {
  if (typeof window === "undefined" || !("Capacitor" in window)) return createUnsupportedOfflineAi();
  const { Capacitor, registerPlugin } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return createUnsupportedOfflineAi();
  return createNativeOfflineAi(registerPlugin<OfflineAiNative>("OfflineAi"));
}
