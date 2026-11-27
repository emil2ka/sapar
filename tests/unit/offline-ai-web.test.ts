import { describe, expect, it, vi } from "vitest";
import { createPlatformOfflineAi } from "@/components/offline-ai/offline-ai";
import type { FileStore } from "@/components/offline-ai/model-store";
import { OfflineAiUnavailableError, type OfflineAi } from "@/components/offline-ai/port";
import { createWebOfflineAi, RUNTIME_FILES, type WebEngineDeps, type WebModelManifest } from "@/components/offline-ai/web-offline-ai";

const BASE = "https://sapar.example/files/ai/";
const MANIFEST: WebModelManifest = {
  model: "sapar-reports",
  dtype: "q4",
  bytes: 30,
  files: [
    { path: "config.json", bytes: 10 },
    { path: "onnx/model_q4.onnx_data", bytes: 20 },
  ],
};

function memoryStore(): FileStore & { keys: () => string[] } {
  const files = new Map<string, Blob>();
  return {
    keys: () => [...files.keys()],
    match: async (url) => {
      const blob = files.get(url);
      return blob ? new Response(blob) : undefined;
    },
    put: async (url, response) => void files.set(url, await response.blob()),
    delete: async (url) => files.delete(url),
  };
}

/** The website: the manifest, the model files, the runtime. `broken` answers 500 once. */
function website(broken?: string) {
  const failedOnce = new Set<string>();
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `${BASE}manifest.json`) return Response.json(MANIFEST);
    if (url === broken && !failedOnce.has(url)) {
      failedOnce.add(url);
      return new Response("", { status: 500 });
    }
    const listed = MANIFEST.files.find((file) => url === `${BASE}models/sapar-reports/${file.path}`);
    if (listed) return new Response("x".repeat(listed.bytes));
    if (Object.values(RUNTIME_FILES).some((path) => url === `${BASE}${path}`)) return new Response("rt", { headers: { "content-length": "2" } });
    return new Response("", { status: 404 });
  });
}

function engine(overrides: Partial<WebEngineDeps> = {}) {
  const store = memoryStore();
  const load = vi.fn(async () => async (input: string) => `toilet|w|p|-|-\n${input.length}`);
  const deps: WebEngineDeps = { base: () => BASE, store: async () => store, fetch: website() as typeof fetch, load, ...overrides };
  return { ai: createWebOfflineAi(deps), store, load };
}

describe("the downloadable model", () => {
  it("offers the download, fills the store with progress and is ready after it", async () => {
    const { ai, store } = engine();
    expect(await ai.status()).toEqual({ state: "absent", ramMb: null, freeMb: null, delivery: "download" });
    const progress: [number, number][] = [];
    await ai.download((done, total) => progress.push([done, total]));
    expect(progress.at(-1)).toEqual([34, 34]);
    expect(store.keys()).toContain(`${BASE}manifest.json`);
    expect(await ai.status()).toMatchObject({ state: "ready", delivery: "download" });
  });

  it("is not ready after an interrupted download, and the next one fetches only what is missing", async () => {
    const broken = `${BASE}models/sapar-reports/onnx/model_q4.onnx_data`;
    const fetchSite = website(broken);
    const { ai } = engine({ fetch: fetchSite as typeof fetch });
    await expect(ai.download(() => undefined)).rejects.toThrow("HTTP 500");
    expect(await ai.status()).toMatchObject({ state: "absent" });
    await ai.download(() => undefined);
    expect(fetchSite.mock.calls.filter(([url]) => String(url).endsWith("config.json"))).toHaveLength(1);
    expect(await ai.status()).toMatchObject({ state: "ready" });
  });

  it("loads the model once, on the first report, from what was downloaded", async () => {
    const { ai, load } = engine();
    await expect(ai.extract("туалет закрыт")).rejects.toBeInstanceOf(OfflineAiUnavailableError);
    await ai.download(() => undefined);
    expect(await ai.extract("туалет закрыт")).toBe("toilet|w|p|-|-\n13");
    await ai.extract("парковка забита");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("shows a model that would not start as failed and tries again on the next report", async () => {
    let attempt = 0;
    const load = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("out of memory");
      return async () => "none";
    });
    const { ai } = engine({ load });
    await ai.download(() => undefined);
    await expect(ai.extract("туалет закрыт")).rejects.toThrow("out of memory");
    expect(await ai.status()).toMatchObject({ state: "failed" });
    expect(await ai.extract("туалет закрыт")).toBe("none");
  });

  it("deletes every file it downloaded", async () => {
    const { ai, store } = engine();
    await ai.download(() => undefined);
    await ai.remove();
    expect(store.keys()).toEqual([]);
    expect(await ai.status()).toMatchObject({ state: "absent" });
  });

  it("says the device cannot keep the model when it has no storage", async () => {
    expect(await engine({ store: async () => null }).ai.status()).toMatchObject({ state: "unsupported", reason: "device" });
  });
});

describe("which engine the app uses", () => {
  const named = (name: string, ready = false): OfflineAi => ({
    status: async () => ({ state: ready ? "ready" : "absent", ramMb: null, freeMb: null }),
    download: async () => undefined,
    remove: async () => undefined,
    extract: async () => name,
  });

  it("is the downloadable model everywhere, and B's plugin only on Android when it already has a model", async () => {
    const web = named("web");
    expect(await createPlatformOfflineAi(async () => "ios-app", named("native"), web).extract("x")).toBe("web");
    expect(await createPlatformOfflineAi(async () => "web", named("native"), web).extract("x")).toBe("web");
    expect(await createPlatformOfflineAi(async () => "android-app", named("native"), web).extract("x")).toBe("web");
    expect(await createPlatformOfflineAi(async () => "android-app", named("native", true), web).extract("x")).toBe("native");
  });
});
