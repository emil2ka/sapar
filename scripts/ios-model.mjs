/**
 * After `cap sync ios`: puts the on-device model (ml/web-model/, made by ml/export_web.py) and the ONNX
 * Runtime files it needs into the iOS app, under /ai/. Only the iOS app gets them: the website and the APK
 * stay as they are. Without ml/web-model the app is built without the model and says so on its screen.
 */
import { cpSync, existsSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const MODEL_DIR = path.join("ml", "web-model");
const TARGET = path.join("ios", "App", "App", "public", "ai");
// transformers.js 4 runs ONNX Runtime's "asyncify" build on WebGPU (web-offline-ai.ts sets these paths).
const RUNTIME_FILES = ["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"];

rmSync(TARGET, { recursive: true, force: true });
if (!existsSync(path.join(MODEL_DIR, "manifest.json"))) {
  console.log(`No model in ${MODEL_DIR}: the iOS app is built without it (python ml/export_web.py makes it).`);
  process.exit(0);
}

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
console.log(`Model and runtime copied into the iOS app: ${(bytesIn(TARGET) / 1024 / 1024).toFixed(1)} MB in ${TARGET}`);
