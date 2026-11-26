import { describe, expect, it } from "vitest";
import { createOfflineAiController } from "@/components/offline-ai/controller";
import { createDeviceOfflineAi } from "@/components/offline-ai/native-offline-ai";
import { isAppleMobile } from "@/components/offline-ai/platform";
import { OfflineAiUnavailableError, type OfflineAi, type OfflineAiState } from "@/components/offline-ai/port";

function fakeAi(initial: OfflineAiState) {
  let state = initial;
  let report: (done: number, total: number) => void = () => {};
  let finish: (ok: boolean) => void = () => {};
  const ai: OfflineAi = {
    status: async () => ({ state, ramMb: 5800, freeMb: 9000 }),
    download: (onProgress) => {
      state = "downloading";
      report = onProgress;
      return new Promise((resolve, reject) => {
        finish = (ok) => {
          state = ok ? "ready" : "failed";
          if (ok) resolve();
          else reject(new Error("network"));
        };
      });
    },
    remove: async () => {
      state = "absent";
    },
    extract: async () => "none",
  };
  return { ai, report: (d: number, t: number) => report(d, t), finish: (ok: boolean) => finish(ok) };
}

describe("offline AI controller", () => {
  it("follows a download to ready", async () => {
    const fake = fakeAi("absent");
    const controller = createOfflineAiController(fake.ai);
    expect(controller.getSnapshot().status).toBeNull();
    await controller.refresh();
    const done = controller.download();
    expect(controller.getSnapshot().progress).toEqual({ done: 0, total: 0 });
    fake.report(50, 200);
    expect(controller.getSnapshot().progress).toEqual({ done: 50, total: 200 });
    await controller.remove();
    expect(controller.getSnapshot().progress).not.toBeNull();
    fake.finish(true);
    await done;
    expect(controller.getSnapshot()).toMatchObject({ status: { state: "ready" }, progress: null, error: null });
  });

  it("shows a failed download and allows another try", async () => {
    const fake = fakeAi("absent");
    const controller = createOfflineAiController(fake.ai);
    await controller.refresh();
    const done = controller.download();
    fake.finish(false);
    await done;
    expect(controller.getSnapshot()).toMatchObject({ status: { state: "failed" }, progress: null, error: "download" });
    const again = controller.download();
    expect(controller.getSnapshot().error).toBeNull();
    fake.finish(true);
    await again;
    expect(controller.getSnapshot().status?.state).toBe("ready");
  });

  it("removes a ready model", async () => {
    const controller = createOfflineAiController(fakeAi("ready").ai);
    await controller.refresh();
    await controller.remove();
    expect(controller.getSnapshot().status?.state).toBe("absent");
  });

  it("does nothing while the phone is not supported", async () => {
    let calls = 0;
    const base = createDeviceOfflineAi(async () => "web");
    const controller = createOfflineAiController({ ...base, download: async () => void (calls += 1), remove: async () => void (calls += 1) });
    await controller.refresh();
    await controller.download();
    await controller.remove();
    expect(calls).toBe(0);
  });

  it("claims nothing when the plugin does not answer", async () => {
    const controller = createOfflineAiController({ ...fakeAi("ready").ai, status: () => Promise.reject(new Error("no plugin")) });
    await controller.refresh();
    expect(controller.getSnapshot()).toMatchObject({ status: null, error: "status" });
  });

  it("tells listeners about every change", async () => {
    const controller = createOfflineAiController(fakeAi("ready").ai);
    let changes = 0;
    const stop = controller.subscribe(() => (changes += 1));
    await controller.refresh();
    expect(changes).toBeGreaterThan(0);
    stop();
    const before = changes;
    await controller.refresh();
    expect(changes).toBe(before);
  });
});

describe("offline AI without a usable plugin", () => {
  it.each([
    ["web", "website"],
    ["iphone-web", "iphone"],
    ["ios-app", "iphone"],
    ["android-app", "plugin_missing"],
  ] as const)("%s is unsupported: %s", async (platform, reason) => {
    // In the Android app: an APK built without the plugin.
    const ai = createDeviceOfflineAi(
      async () => platform,
      async () => null,
    );
    expect(await ai.status()).toEqual({ state: "unsupported", ramMb: null, freeMb: null, reason });
    await expect(ai.extract("текст")).rejects.toBeInstanceOf(OfflineAiUnavailableError);
    await expect(ai.download(() => {})).rejects.toBeInstanceOf(OfflineAiUnavailableError);
    await expect(ai.remove()).rejects.toBeInstanceOf(OfflineAiUnavailableError);
  });

  it("tells an iPad from a Mac", () => {
    expect(isAppleMobile("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", 5)).toBe(true);
    expect(isAppleMobile("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 5)).toBe(true);
    expect(isAppleMobile("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 0)).toBe(false);
    expect(isAppleMobile("Mozilla/5.0 (Linux; Android 15)", 5)).toBe(false);
  });
});
