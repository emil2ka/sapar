/**
 * The on-device model the app uses: the downloadable web engine (web-offline-ai.ts) on the website, in the
 * iPhone app and in the Android app. B's Kotlin plugin answers instead on Android when it already holds a
 * model (put there with adb); it cannot download one yet.
 */
import { createOfflineAiController } from "./controller";
import { createDeviceOfflineAi } from "./native-offline-ai";
import { detectPlatform, type Platform } from "./platform";
import type { OfflineAi } from "./port";
import { createWebOfflineAi } from "./web-offline-ai";

export * from "./port";

export function createPlatformOfflineAi(
  platform: () => Promise<Platform> = detectPlatform,
  native: OfflineAi = createDeviceOfflineAi(platform),
  web: OfflineAi = createWebOfflineAi(),
): OfflineAi {
  let detected: Promise<Platform> | null = null;
  const engine = async (): Promise<OfflineAi> => {
    if ((await (detected ??= platform())) !== "android-app") return web;
    const status = await native.status().catch(() => null);
    return status?.state === "ready" ? native : web;
  };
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
