/**
 * `OfflineAi` in the app's own web engine (transformers.js and ONNX Runtime; WebGPU, or the processor where
 * there is no WebGPU): on the website, in the iPhone app and in the Android app. The model is downloaded
 * once from the website (`/files/ai/`, put there by scripts/model-site.mjs) into a store on the device
 * (model-store.ts); from then on it loads from the store and works without a network.
 */
import { openModelStore, type FileStore } from "./model-store";
import { OfflineAiUnavailableError, type OfflineAi, type OfflineAiStatus } from "./port";

/** Where the website serves the model and the runtime. */
export const AI_PATH = "/files/ai/";

/** transformers.js 4 runs ONNX Runtime's "asyncify" build, on WebGPU and on the processor alike. */
export const RUNTIME_FILES = {
  mjs: "ort/ort-wasm-simd-threaded.asyncify.mjs",
  wasm: "ort/ort-wasm-simd-threaded.asyncify.wasm",
} as const;

/** Written by ml/export_web.py next to the model: what to download and how big it is. */
export type WebModelManifest = {
  model: string;
  dtype: string;
  bytes: number;
  files: { path: string; bytes: number }[];
};

/** Turns one report line into the raw answer of the model. */
export type WebGenerator = (input: string) => Promise<string>;

export type WebEngineDeps = {
  /** Absolute address of `/files/ai/` for this build (the website itself, or the website from an app). */
  base: () => string;
  store: () => Promise<FileStore | null>;
  fetch: typeof fetch;
  load: (base: string, manifest: WebModelManifest, store: FileStore) => Promise<WebGenerator>;
};

const UNKNOWN = { ramMb: null, freeMb: null } as const;

export function createWebOfflineAi(deps: WebEngineDeps = browserDeps): OfflineAi {
  let store: Promise<FileStore | null> | null = null;
  let generator: Promise<WebGenerator> | null = null;
  let downloading = false;
  let failed = false;

  const openStore = () => (store ??= deps.store().catch(() => null));
  const manifestUrl = () => `${deps.base()}manifest.json`;
  const fileUrls = (manifest: WebModelManifest) => [
    ...manifest.files.map((file) => `${deps.base()}models/${manifest.model}/${file.path}`),
    ...Object.values(RUNTIME_FILES).map((path) => `${deps.base()}${path}`),
  ];

  /** The stored manifest, only when every file it lists is in the store too. */
  const stored = async (files: FileStore): Promise<WebModelManifest | null> => {
    const response = await files.match(manifestUrl()).catch(() => undefined);
    if (!response) return null;
    const manifest = parseManifest(await response.json().catch(() => null));
    if (manifest === null) return null;
    const present = await Promise.all(fileUrls(manifest).map((url) => files.match(url).then(Boolean, () => false)));
    return present.every(Boolean) ? manifest : null;
  };

  return {
    async status(): Promise<OfflineAiStatus> {
      const files = await openStore();
      if (files === null) return { state: "unsupported", ...UNKNOWN, reason: "device" };
      if (downloading) return { state: "downloading", ...UNKNOWN, delivery: "download" };
      if ((await stored(files)) === null) return { state: "absent", ...UNKNOWN, delivery: "download" };
      return { state: failed ? "failed" : "ready", ...UNKNOWN, delivery: "download" };
    },

    async download(onProgress) {
      const files = await openStore();
      if (files === null) throw new OfflineAiUnavailableError();
      downloading = true;
      try {
        const response = await deps.fetch(manifestUrl(), { cache: "no-store" });
        const manifest = response.ok ? parseManifest(await response.json()) : null;
        if (manifest === null) throw new Error("the website has no model");
        let done = 0;
        let total = manifest.bytes;
        for (const url of fileUrls(manifest)) {
          const listed = manifest.files.find((file) => url.endsWith(`/${file.path}`));
          if (await files.match(url)) {
            // Left by an earlier, interrupted download.
            done += listed?.bytes ?? 0;
            continue;
          }
          const file = await deps.fetch(url);
          if (!file.ok || !file.body) throw new Error(`${url}: HTTP ${file.status}`);
          if (!listed) total += Number(file.headers.get("content-length")) || 0;
          const chunks: Uint8Array[] = [];
          const reader = file.body.getReader();
          for (;;) {
            const { done: end, value } = await reader.read();
            if (end) break;
            chunks.push(value);
            done += value.length;
            onProgress(done, total);
          }
          await files.put(url, new Response(new Blob(chunks as BlobPart[]), { headers: { "content-type": file.headers.get("content-type") ?? "application/octet-stream" } }));
        }
        // Last: the manifest in the store says the download is complete.
        await files.put(manifestUrl(), new Response(JSON.stringify(manifest), { headers: { "content-type": "application/json" } }));
        failed = false;
      } finally {
        downloading = false;
      }
    },

    async remove() {
      const files = await openStore();
      if (files === null) return;
      const response = await files.match(manifestUrl());
      const manifest = response ? parseManifest(await response.json().catch(() => null)) : null;
      await files.delete(manifestUrl());
      if (manifest) await Promise.all(fileUrls(manifest).map((url) => files.delete(url)));
      generator = null;
    },

    async extract(text) {
      const files = await openStore();
      const manifest = files ? await stored(files) : null;
      if (files === null || manifest === null) throw new OfflineAiUnavailableError();
      generator ??= deps.load(deps.base(), manifest, files).catch((error: unknown) => {
        generator = null;
        failed = true;
        throw error;
      });
      const run = await generator;
      failed = false;
      return run(text);
    },
  };
}

function parseManifest(data: unknown): WebModelManifest | null {
  if (typeof data !== "object" || data === null) return null;
  const { model, dtype, bytes, files } = data as Record<string, unknown>;
  if (typeof model !== "string" || !/^[\w-]+$/.test(model) || typeof dtype !== "string" || typeof bytes !== "number") return null;
  if (!Array.isArray(files) || files.length === 0) return null;
  const list = files.filter(
    (file): file is { path: string; bytes: number } =>
      typeof file === "object" &&
      file !== null &&
      typeof file.path === "string" &&
      !file.path.includes("..") &&
      typeof file.bytes === "number",
  );
  return list.length === files.length ? { model, dtype, bytes, files: list } : null;
}

/** The website for this build: itself on the web, the deployed site from an app (NEXT_PUBLIC_API_URL). */
function siteBase(): string {
  // NEXT_PUBLIC_* is inlined at build time, so the name must be written out in full.
  const site = (process.env.NEXT_PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");
  const origin = site !== "" ? site : typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}${AI_PATH}`;
}

const browserDeps: WebEngineDeps = {
  base: siteBase,
  store: openModelStore,
  fetch: (...args) => fetch(...args),
  load: loadTransformers,
};

/** The answer is short: at most five lines of `type|severity|polarity|wait|price` (GEMMA_FINETUNE.md, §2). */
const MAX_NEW_TOKENS = 64;

type TransformersLib = typeof import("@huggingface/transformers");

/**
 * Tokenizer and model, and the prompt the model was trained on: the chat template around `REPORT: <text>`,
 * greedy, at most 64 new tokens (ml/eval.py, the Kotlin plugin). Shared with scripts/predict-web-model.ts,
 * which scores the compressed model on dev exactly as the app runs it.
 */
export async function buildGenerator(
  lib: TransformersLib,
  manifest: Pick<WebModelManifest, "model" | "dtype">,
  device: "webgpu" | "wasm" | "cpu",
): Promise<WebGenerator> {
  const options = { dtype: manifest.dtype as "q4", device };
  const tokenizer = await lib.AutoTokenizer.from_pretrained(manifest.model);
  const model = await lib.AutoModelForCausalLM.from_pretrained(manifest.model, options);

  return async (input) => {
    const prompt = tokenizer.apply_chat_template([{ role: "user", content: `REPORT: ${input}` }], {
      tokenize: false,
      add_generation_prompt: true,
    }) as string;
    const inputs = tokenizer(prompt, { add_special_tokens: false });
    const output = (await model.generate({ ...inputs, max_new_tokens: MAX_NEW_TOKENS, do_sample: false })) as {
      slice: (...ranges: unknown[]) => unknown;
    };
    const promptLength = (inputs.input_ids as { dims: number[] }).dims[1];
    const answer = output.slice(null, [promptLength, null]);
    const [text] = tokenizer.batch_decode(answer as Parameters<typeof tokenizer.batch_decode>[0], { skip_special_tokens: true });
    return text.trim();
  };
}

/** WebGPU where the phone or the browser gives it a graphics adapter; the processor otherwise. */
async function webGpuWorks(): Promise<boolean> {
  const gpu = typeof navigator === "undefined" ? undefined : (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

/** Everything from the store: no request leaves the device once the model is downloaded. */
async function loadTransformers(base: string, manifest: WebModelManifest, store: FileStore): Promise<WebGenerator> {
  const lib = await import("@huggingface/transformers");
  const { env } = lib;
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.remoteHost = `${base}models/`;
  env.remotePathTemplate = "{model}/";
  env.useBrowserCache = false;
  env.useCustomCache = true;
  env.customCache = store;
  env.useWasmCache = true;
  const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
  if (onnx.wasm) onnx.wasm.wasmPaths = { mjs: `${base}${RUNTIME_FILES.mjs}`, wasm: `${base}${RUNTIME_FILES.wasm}` };

  if (await webGpuWorks()) {
    try {
      return await buildGenerator(lib, manifest, "webgpu");
    } catch {
      // A WebGPU that fails to start (an old GPU, a WebView without it): the processor below.
    }
  }
  return buildGenerator(lib, manifest, "wasm");
}
