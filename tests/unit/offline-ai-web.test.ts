import { describe, expect, it, vi } from "vitest";
import { createPlatformOfflineAi } from "@/components/offline-ai/offline-ai";
import { OfflineAiUnavailableError, type OfflineAi } from "@/components/offline-ai/port";
import { createWebOfflineAi, type WebEngineDeps, type WebModelManifest } from "@/components/offline-ai/web-offline-ai";

const MANIFEST: WebModelManifest = { model: "sapar-reports", dtype: "q4", bytes: 300_000_000 };

function engine(overrides: Partial<WebEngineDeps> = {}) {
  const load = vi.fn(async () => async (input: string) => `toilet|w|p|-|-\n${input.length}`);
  const deps: WebEngineDeps = { manifest: async () => MANIFEST, webGpu: () => true, load, ...overrides };
  return { ai: createWebOfflineAi(deps), load };
}

describe("the model inside the iPhone app", () => {
  it("is ready when the build carries it and the phone has WebGPU, and offers no download", async () => {
    const { ai } = engine();
    expect(await ai.status()).toEqual({ state: "ready", ramMb: null, freeMb: null, delivery: "bundled" });
    await expect(ai.download(() => undefined)).rejects.toBeInstanceOf(OfflineAiUnavailableError);
    await expect(ai.remove()).rejects.toBeInstanceOf(OfflineAiUnavailableError);
  });

  it("says the build has no model, and that an old iOS cannot run it", async () => {
    expect(await engine({ manifest: async () => null }).ai.status()).toMatchObject({ state: "absent", delivery: "bundled" });
    expect(await engine({ webGpu: () => false }).ai.status()).toMatchObject({ state: "unsupported", reason: "webgpu" });
  });

  it("loads the model once, on the first report, and answers with the raw text", async () => {
    const { ai, load } = engine();
    expect(load).not.toHaveBeenCalled();
    expect(await ai.extract("туалет закрыт")).toBe("toilet|w|p|-|-\n13");
    await ai.extract("парковка забита");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("shows a model that would not start as failed and tries again on the next report", async () => {
    let attempt = 0;
    const load = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("WebGPU device lost");
      return async () => "none";
    });
    const { ai } = engine({ load });
    await expect(ai.extract("туалет закрыт")).rejects.toThrow("WebGPU device lost");
    expect(await ai.status()).toMatchObject({ state: "failed" });
    expect(await ai.extract("туалет закрыт")).toBe("none");
    expect(await ai.status()).toMatchObject({ state: "ready" });
  });

  it("refuses to run without the model instead of loading nothing", async () => {
    const { ai, load } = engine({ manifest: async () => null });
    await expect(ai.extract("туалет закрыт")).rejects.toBeInstanceOf(OfflineAiUnavailableError);
    expect(load).not.toHaveBeenCalled();
  });
});

describe("which engine the app uses", () => {
  const named = (name: string): OfflineAi => ({
    status: async () => ({ state: "ready", ramMb: null, freeMb: null, reason: undefined, delivery: name === "web" ? "bundled" : "download" }),
    download: async () => undefined,
    remove: async () => undefined,
    extract: async () => name,
  });

  it("is the web engine in the iPhone app and the plugin everywhere else", async () => {
    const native = named("native");
    const web = named("web");
    expect(await createPlatformOfflineAi(async () => "ios-app", native, web).extract("x")).toBe("web");
    expect(await createPlatformOfflineAi(async () => "android-app", native, web).extract("x")).toBe("native");
    expect(await createPlatformOfflineAi(async () => "web", native, web).extract("x")).toBe("native");
  });
});
