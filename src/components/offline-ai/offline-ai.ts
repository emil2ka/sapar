/**
 * The on-device model the app uses. N3 (B): on Android replace the right-hand side with the plugin
 * adapter, e.g. `registerPlugin<OfflineAi>(...)` behind `Capacitor.isPluginAvailable(...)`, keep the
 * `unsupported` one for the website and the iPhone, then delete the temporary file.
 */
import { createOfflineAiController } from "./controller";
import type { OfflineAi } from "./port";
import { createTemporaryUnsupportedOfflineAi } from "./temporary-unsupported-offline-ai";

export * from "./port";

export const offlineAi: OfflineAi = createTemporaryUnsupportedOfflineAi();

/** What the model screen shows. One instance, so a download survives moving between pages. */
export const offlineAiController = createOfflineAiController(offlineAi);
