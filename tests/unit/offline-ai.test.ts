import { describe, expect, it, vi } from "vitest";
import {
  MAX_REVIEW_CHARS,
  createNativeOfflineAi,
  createOfflineAi,
  createUnsupportedOfflineAi,
  type OfflineAiNative,
} from "@/lib/offline-ai";

function fakeNative(overrides: Partial<OfflineAiNative> = {}): OfflineAiNative {
  return {
    status: vi.fn(async () => ({ state: "ready" as const, ramMb: 6000, freeMb: 2500, loaded: false })),
    extract: vi.fn(async () => ({ raw: "parking|w|p|40|-", loadMs: 900, answerMs: 300 })),
    remove: vi.fn(async () => {}),
    download: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("offline AI port", () => {
  it("the unsupported stub reports unsupported and refuses to extract", async () => {
    const ai = createUnsupportedOfflineAi();
    expect(await ai.status()).toEqual({ state: "unsupported", ramMb: 0, freeMb: 0 });
    await expect(ai.extract("парковка забита")).rejects.toThrow("not supported");
    await expect(ai.download(() => {})).rejects.toThrow("not supported");
  });

  it("outside the APK createOfflineAi returns the stub", async () => {
    const ai = await createOfflineAi();
    expect((await ai.status()).state).toBe("unsupported");
  });

  it("passes the trimmed review to the plugin and returns the raw answer unchanged", async () => {
    const native = fakeNative();
    const ai = createNativeOfflineAi(native);
    expect(await ai.extract("  Парковка забита, ждали сорок минут  ")).toBe("parking|w|p|40|-");
    expect(native.extract).toHaveBeenCalledWith({ text: "Парковка забита, ждали сорок минут" });
  });

  it("maps the status and hides plugin-only fields", async () => {
    const ai = createNativeOfflineAi(fakeNative());
    expect(await ai.status()).toEqual({ state: "ready", ramMb: 6000, freeMb: 2500 });
  });

  it("rejects empty and too long reviews before touching the model", async () => {
    const native = fakeNative();
    const ai = createNativeOfflineAi(native);
    await expect(ai.extract("   ")).rejects.toThrow(RangeError);
    await expect(ai.extract("а".repeat(MAX_REVIEW_CHARS + 1))).rejects.toThrow(RangeError);
    await expect(ai.extract("а".repeat(MAX_REVIEW_CHARS))).resolves.toBe("parking|w|p|40|-");
    expect(native.extract).toHaveBeenCalledTimes(1);
  });

  it("propagates plugin failures (the caller falls back to manual classification)", async () => {
    const ai = createNativeOfflineAi(fakeNative({ extract: async () => Promise.reject(new Error("model is absent")) }));
    await expect(ai.extract("туалет закрыт")).rejects.toThrow("model is absent");
  });
});
