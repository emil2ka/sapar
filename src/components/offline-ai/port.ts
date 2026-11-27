/**
 * Port of the on-device model (GEMMA_FINETUNE.md, section 5). B implements it over the Kotlin plugin on
 * Android; on the iPhone the app's own web engine does (web-offline-ai.ts).
 *
 * Additions to the agreed port, all optional for an adapter: `null` for memory that cannot be measured
 * (a website, the web engine), `reason` so the screen can say why the model is not available, and
 * `delivery` so it offers a download only where one exists.
 */
export type OfflineAiState = "unsupported" | "absent" | "downloading" | "ready" | "failed";

/**
 * `device`: the plugin looked at the phone and refused it (not arm64, too little memory). `webgpu`: the
 * iPhone's web engine has no WebGPU (iOS older than 26).
 */
export type UnsupportedReason = "website" | "iphone" | "plugin_missing" | "device" | "webgpu";

/** `bundled`: the model only comes inside the app (or by hand); there is nothing to download from the app. */
export type ModelDelivery = "download" | "bundled";

export type OfflineAiStatus = {
  state: OfflineAiState;
  ramMb: number | null;
  freeMb: number | null;
  /** Only with `unsupported`. */
  reason?: UnsupportedReason;
  /** Unset means `download`, as agreed for the plugin. */
  delivery?: ModelDelivery;
};

export interface OfflineAi {
  status(): Promise<OfflineAiStatus>;
  /** Bytes. `total` is 0 while the size is not known. */
  download(onProgress: (done: number, total: number) => void): Promise<void>;
  remove(): Promise<void>;
  /**
   * `text` is one line of at most 500 characters (see `modelInput`); the plugin adds the `REPORT: `
   * prefix. Resolves with the raw answer, which is checked by `parseModelOutput`.
   */
  extract(text: string): Promise<string>;
}

export class OfflineAiUnavailableError extends Error {
  constructor() {
    super("The on-device model is not available");
    this.name = "OfflineAiUnavailableError";
  }
}
