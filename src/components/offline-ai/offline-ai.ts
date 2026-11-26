/**
 * The on-device model the app uses: the Kotlin plugin inside the Android app, `unsupported` (with the
 * reason) on the website and the iPhone.
 */
import { createOfflineAiController } from "./controller";
import { createDeviceOfflineAi } from "./native-offline-ai";
import type { OfflineAi } from "./port";

export * from "./port";

export const offlineAi: OfflineAi = createDeviceOfflineAi();

/** What the model screen shows. One instance, so a download survives moving between pages. */
export const offlineAiController = createOfflineAiController(offlineAi);
