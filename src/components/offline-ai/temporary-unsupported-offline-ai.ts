/**
 * TEMPORARY: the only `OfflineAi` until B's Kotlin plugin (N3) exists. It never pretends to have a
 * model: the state is always `unsupported`, with the reason, and every other call fails.
 */
import { detectPlatform, type Platform } from "./platform";
import { OfflineAiUnavailableError, type OfflineAi, type UnsupportedReason } from "./port";

const REASON: Record<Platform, UnsupportedReason> = {
  "android-app": "plugin_missing",
  "ios-app": "iphone",
  "iphone-web": "iphone",
  web: "website",
};

export function createTemporaryUnsupportedOfflineAi(platform: () => Promise<Platform> = detectPlatform): OfflineAi {
  const refuse = () => Promise.reject(new OfflineAiUnavailableError());
  return {
    status: async () => ({ state: "unsupported", ramMb: null, freeMb: null, reason: REASON[await platform()] }),
    download: refuse,
    remove: refuse,
    extract: refuse,
  };
}
