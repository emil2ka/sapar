/**
 * `OfflineAi` over B's Kotlin plugin (N3, `android/.../OfflineAiPlugin.kt`). In the Android app with the
 * plugin the phone answers; everywhere else the state is `unsupported`, with the reason, and every call fails.
 */
import { detectPlatform, type Platform } from "./platform";
import { OfflineAiUnavailableError, type OfflineAi, type OfflineAiState, type UnsupportedReason } from "./port";

/** What the plugin returns. `ramMb`/`freeMb` are always measured on a phone. */
export type OfflineAiPluginApi = {
  status(): Promise<{ state: OfflineAiState; ramMb: number; freeMb: number }>;
  download(): Promise<void>;
  remove(): Promise<void>;
  extract(options: { text: string }): Promise<{ raw: string }>;
};

/**
 * Wrapped in an object on purpose: the Capacitor plugin proxy answers every property, `then` included,
 * so returning it directly from an async function would be treated as a promise.
 */
export type LoadedPlugin = { plugin: OfflineAiPluginApi };

const REASON_OUTSIDE_ANDROID: Record<Exclude<Platform, "android-app">, UnsupportedReason> = {
  "ios-app": "iphone",
  "iphone-web": "iphone",
  web: "website",
};

async function loadCapacitorPlugin(): Promise<LoadedPlugin | null> {
  const { Capacitor, registerPlugin } = await import("@capacitor/core");
  if (!Capacitor.isPluginAvailable("OfflineAi")) return null;
  return { plugin: registerPlugin<OfflineAiPluginApi>("OfflineAi") };
}

export function createDeviceOfflineAi(
  platform: () => Promise<Platform> = detectPlatform,
  load: () => Promise<LoadedPlugin | null> = loadCapacitorPlugin,
): OfflineAi {
  let loaded: Promise<LoadedPlugin | null> | null = null;

  const target = async (): Promise<LoadedPlugin | { reason: UnsupportedReason }> => {
    const where = await platform();
    if (where !== "android-app") return { reason: REASON_OUTSIDE_ANDROID[where] };
    loaded ??= load();
    return (await loaded) ?? { reason: "plugin_missing" };
  };

  const plugin = async (): Promise<OfflineAiPluginApi> => {
    const found = await target();
    if ("reason" in found) throw new OfflineAiUnavailableError();
    return found.plugin;
  };

  return {
    async status() {
      const found = await target();
      if ("reason" in found) return { state: "unsupported", ramMb: null, freeMb: null, reason: found.reason };
      const { state, ramMb, freeMb } = await found.plugin.status();
      // The plugin cannot download yet (N6: "download is not implemented yet"): the model only comes with
      // `adb push`, so the screen must not offer a button that always fails. Drop this once it can.
      return { state, ramMb, freeMb, delivery: "bundled" as const, ...(state === "unsupported" ? { reason: "device" as const } : {}) };
    },
    /** The plugin rejects until the real download (with SHA-256 and progress) lands in N6. */
    download: async () => (await plugin()).download(),
    remove: async () => (await plugin()).remove(),
    extract: async (text) => (await (await plugin()).extract({ text })).raw,
  };
}
