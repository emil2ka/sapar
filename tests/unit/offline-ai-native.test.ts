import { describe, expect, it, vi } from "vitest";
import { createDeviceOfflineAi, type OfflineAiPluginApi } from "@/components/offline-ai/native-offline-ai";
import { OfflineAiUnavailableError } from "@/components/offline-ai/port";

function fakePlugin(overrides: Partial<OfflineAiPluginApi> = {}): OfflineAiPluginApi {
  return {
    status: vi.fn(async () => ({ state: "ready" as const, ramMb: 6000, freeMb: 2500 })),
    download: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    extract: vi.fn(async () => ({ raw: "parking|w|p|40|-" })),
    ...overrides,
  };
}

const onAndroid = (plugin: OfflineAiPluginApi) =>
  createDeviceOfflineAi(
    async () => "android-app",
    async () => ({ plugin }),
  );

describe("offline AI over the Android plugin", () => {
  it("passes the text to the plugin and returns the raw answer", async () => {
    const plugin = fakePlugin();
    expect(await onAndroid(plugin).extract("Парковка забита")).toBe("parking|w|p|40|-");
    expect(plugin.extract).toHaveBeenCalledWith({ text: "Парковка забита" });
  });

  it("reports the plugin status and says the device is the reason when the phone is refused", async () => {
    // The plugin cannot download yet, so the model only comes with the build: no download button.
    expect(await onAndroid(fakePlugin()).status()).toEqual({ state: "ready", ramMb: 6000, freeMb: 2500, delivery: "bundled" });
    const refused = fakePlugin({ status: async () => ({ state: "unsupported", ramMb: 3000, freeMb: 900 }) });
    expect(await onAndroid(refused).status()).toEqual({ state: "unsupported", ramMb: 3000, freeMb: 900, delivery: "bundled", reason: "device" });
  });

  it("loads the plugin once", async () => {
    const load = vi.fn(async () => ({ plugin: fakePlugin() }));
    const ai = createDeviceOfflineAi(async () => "android-app", load);
    await ai.status();
    await ai.extract("туалет закрыт");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("never touches the plugin outside the Android app", async () => {
    const load = vi.fn(async () => ({ plugin: fakePlugin() }));
    const ai = createDeviceOfflineAi(async () => "web", load);
    expect(await ai.status()).toEqual({ state: "unsupported", ramMb: null, freeMb: null, reason: "website" });
    await expect(ai.extract("x")).rejects.toThrow(OfflineAiUnavailableError);
    expect(load).not.toHaveBeenCalled();
  });

  it("propagates plugin failures so that the caller falls back to manual classification", async () => {
    const ai = onAndroid(fakePlugin({ extract: async () => Promise.reject(new Error("model is absent")) }));
    await expect(ai.extract("туалет закрыт")).rejects.toThrow("model is absent");
  });
});
