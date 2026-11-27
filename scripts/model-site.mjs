/**
 * Puts the on-device model (ml/web-model/, made by ml/export_web.py) and the ONNX Runtime files it needs on
 * the website, under public/files/ai/ (not in git). The website, the Android app and the iPhone app download
 * them from there with «Скачать модель» (src/components/offline-ai/web-offline-ai.ts). Run before a deploy.
 */
import { cpSync, existsSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const MODEL_DIR = path.join("ml", "web-model");
const TARGET = path.join("public", "files", "ai");
// Must match RUNTIME_FILES in web-offline-ai.ts.
const RUNTIME_FILES = ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"];

if (!existsSync(path.join(MODEL_DIR, "manifest.json"))) {
  console.error(`No model in ${MODEL_DIR}: run python ml/export_web.py first.`);
  process.exit(1);
}
rmSync(TARGET, { recursive: true, force: true });
cpSync(MODEL_DIR, TARGET, { recursive: true });

// onnxruntime-web is a dependency of transformers.js and sits next to it in pnpm's store.
const require = createRequire(import.meta.url);
const transformers = realpathSync(require.resolve("@huggingface/transformers"));
const runtime = path.join(transformers, "..", "..", "..", "..", "onnxruntime-web", "dist");
for (const file of RUNTIME_FILES) cpSync(path.join(runtime, file), path.join(TARGET, "ort", file));

function bytesIn(folder) {
  return readdirSync(folder).reduce((sum, name) => {
    const full = path.join(folder, name);
    const info = statSync(full);
    return sum + (info.isDirectory() ? bytesIn(full) : info.size);
  }, 0);
}
console.log(`Model and runtime ready for the website: ${(bytesIn(TARGET) / 1024 / 1024).toFixed(1)} MB in ${TARGET}`);
