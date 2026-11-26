/** `pnpm build:static`: static export into out/ for the APK. A script, not an inline env var, so it also works on Windows. */
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";

rmSync("out", { recursive: true, force: true });
const result = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  stdio: "inherit",
  env: { ...process.env, SAPAR_TARGET: "apk" },
});
process.exit(result.status ?? 1);
