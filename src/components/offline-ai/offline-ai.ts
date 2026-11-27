/**
 * The on-device model the app uses: B's Kotlin plugin inside the Android app, the app's own web engine
 * (WebGPU) inside the iPhone app, `unsupported` (with the reason) on the website.
 */
import { createOfflineAiController } from "./controller";
import { createDeviceOfflineAi } from "./native-offline-ai";
import { detectPlatform, type Platform } from "./platform";
import type { OfflineAi } from "./port";
import { createWebOfflineAi } from "./web-offline-ai";

export * from "./port";

/** Picks the engine by platform on every call; the platform is detected once. */
export function createPlatformOfflineAi(
  platform: () => Promise<Platform> = detectPlatform,
  native: OfflineAi = createDeviceOfflineAi(platform),
  web: OfflineAi = createWebOfflineAi(),
): OfflineAi {
  let detected: Promise<Platform> | null = null;
  const engine = async () => ((await (detected ??= platform())) === "ios-app" ? web : native);
  return {
    status: async () => (await engine()).status(),
    download: async (onProgress) => (await engine()).download(onProgress),
    remove: async () => (await engine()).remove(),
    extract: async (text) => (await engine()).extract(text),
  };
}

export const offlineAi: OfflineAi = createPlatformOfflineAi();

/** What the model screen shows. One instance, so a download survives moving between pages. */
export const offlineAiController = createOfflineAiController(offlineAi);
