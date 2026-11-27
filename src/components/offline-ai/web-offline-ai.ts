/**
 * `OfflineAi` inside the web engine of the app itself (transformers.js and ONNX Runtime on WebGPU), for
 * the iPhone app, where B's Kotlin plugin does not exist. The model comes with the app: `npm run ios:sync`
 * copies `ml/web-model/` and the runtime files into it (scripts/ios-model.mjs). Nothing is downloaded, so
 * `download` and `remove` are not offered; without the files the state is `absent` with `delivery: "bundled"`.
 */
import { OfflineAiUnavailableError, type OfflineAi, type OfflineAiStatus } from "./port";

/** Where the copied files are served inside the app. */
export const WEB_AI_BASE = "/ai/";

/** Written by ml/export_web.py next to the model. */
export type WebModelManifest = { model: string; dtype: string; bytes: number };

/** Turns one report line into the raw answer of the model. */
export type WebGenerator = (input: string) => Promise<string>;

export type WebEngineDeps = {
  /** null when the build carries no model. */
  manifest: () => Promise<WebModelManifest | null>;
  webGpu: () => boolean;
  load: (manifest: WebModelManifest) => Promise<WebGenerator>;
};

const UNKNOWN = { ramMb: null, freeMb: null } as const;

export function createWebOfflineAi(deps: WebEngineDeps = browserDeps): OfflineAi {
  let manifest: Promise<WebModelManifest | null> | null = null;
  let generator: Promise<WebGenerator> | null = null;
  let failed = false;

  const readManifest = () => {
    manifest ??= deps.manifest().catch(() => {
      manifest = null;
      return null;
    });
    return manifest;
  };

  const loaded = async (): Promise<WebGenerator> => {
    const found = await readManifest();
    if (found === null || !deps.webGpu()) throw new OfflineAiUnavailableError();
    generator ??= deps.load(found).catch((error: unknown) => {
      generator = null;
      failed = true;
      throw error;
    });
    const run = await generator;
    failed = false;
    return run;
  };

  return {
    async status(): Promise<OfflineAiStatus> {
      const found = await readManifest();
      if (found === null) return { state: "absent", ...UNKNOWN, delivery: "bundled" };
      if (!deps.webGpu()) return { state: "unsupported", ...UNKNOWN, reason: "webgpu" };
      return { state: failed ? "failed" : "ready", ...UNKNOWN, delivery: "bundled" };
    },
    download: async () => {
      throw new OfflineAiUnavailableError();
    },
    remove: async () => {
      throw new OfflineAiUnavailableError();
    },
    async extract(text) {
      const run = await loaded();
      return run(text);
    },
  };
}

const browserDeps: WebEngineDeps = {
  async manifest() {
    const response = await fetch(`${WEB_AI_BASE}manifest.json`, { cache: "no-store" });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return isManifest(data) ? data : null;
  },
  webGpu: () => typeof navigator !== "undefined" && "gpu" in navigator,
  load: loadTransformers,
};

function isManifest(data: unknown): data is WebModelManifest {
  if (typeof data !== "object" || data === null) return false;
  const { model, dtype, bytes } = data as Record<string, unknown>;
  return typeof model === "string" && /^[\w-]+$/.test(model) && typeof dtype === "string" && typeof bytes === "number";
}

/** The answer is short: at most five lines of `type|severity|polarity|wait|price` (GEMMA_FINETUNE.md, §2). */
const MAX_NEW_TOKENS = 64;

type TransformersLib = typeof import("@huggingface/transformers");

/**
 * Tokenizer and model from `env.localModelPath`, and the prompt the model was trained on: the chat template
 * around `REPORT: <text>`, greedy, at most 64 new tokens (ml/eval.py, the Kotlin plugin). Shared with
 * scripts/predict-web-model.ts, which scores the compressed model on dev exactly as the app runs it.
 */
export async function buildGenerator(lib: TransformersLib, manifest: WebModelManifest, device: "webgpu" | "cpu"): Promise<WebGenerator> {
  const options = { dtype: manifest.dtype as "q4", device, use_external_data_format: true };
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

/** Inside the app: only the files under /ai/, nothing from the network, the runtime that was copied in. */
async function loadTransformers(manifest: WebModelManifest): Promise<WebGenerator> {
  const lib = await import("@huggingface/transformers");
  const { env } = lib;
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = `${WEB_AI_BASE}models/`;
  env.useBrowserCache = false;
  env.useWasmCache = false;
  const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
  if (onnx.wasm) {
    onnx.wasm.wasmPaths = {
      mjs: `${WEB_AI_BASE}ort/ort-wasm-simd-threaded.asyncify.mjs`,
      wasm: `${WEB_AI_BASE}ort/ort-wasm-simd-threaded.asyncify.wasm`,
    };
  }
  return buildGenerator(lib, manifest, "webgpu");
}
