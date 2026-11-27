/** `pnpm build:static`: static export into out/ for the APK and the iOS app. A script, not an inline env var, so it also works on Windows. */
import { spawnSync } from "node:child_process";
import { readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

rmSync("out", { recursive: true, force: true });
const result = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  stdio: "inherit",
  env: { ...process.env, SAPAR_TARGET: "apk" },
});
if (result.status !== 0) process.exit(result.status ?? 1);
// public/files/ holds the APK and IPA for the website's /download page; an app must not carry them inside.
rmSync(path.join("out", "files"), { recursive: true, force: true });
dropUnusedMapLibre(path.join("out", "_next", "static", "media"));
dropBundledOnnxRuntime(path.join("out", "_next", "static", "media"));

/**
 * The bundler also copies ONNX Runtime's 27 MB wasm, which the app never loads from there: the iOS app's
 * model engine reads its own copy under /ai/ort/ (web-offline-ai.ts, scripts/ios-model.mjs).
 */
function dropBundledOnnxRuntime(folder) {
  let bytes = 0;
  for (const name of readdirSync(folder).filter((file) => file.startsWith("ort-wasm"))) {
    const file = path.join(folder, name);
    bytes += statSync(file).size;
    rmSync(file);
  }
  if (bytes > 0) console.log(`ONNX Runtime: removed the bundled copy, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
}

/**
 * The bundler follows MapLibre's own `new URL(...)` and copies its whole dist folder, about 5 MB. The app asks for one of these
 * files only: the worker that `setWorkerUrl` in src/components/map/engine.ts points at.
 */
function dropUnusedMapLibre(folder) {
  const files = readdirSync(folder).filter((name) => name.startsWith("maplibre-gl"));
  const worker = files.filter((name) => /^maplibre-gl-worker\.[^.]+\.mjs$/.test(name));
  if (worker.length !== 1) {
    console.error(`Expected one MapLibre worker in ${folder}, found: ${worker.join(", ") || "none"}`);
    process.exit(1);
  }
  let bytes = 0;
  for (const name of files) {
    if (name === worker[0]) continue;
    const file = path.join(folder, name);
    bytes += statSync(file).size;
    rmSync(file);
  }
  console.log(`MapLibre: kept ${worker[0]}, removed ${files.length - 1} files, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
}
