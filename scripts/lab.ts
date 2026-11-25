/**
 * Runs the `/lab` measurements (src/domain/lab.ts) on the built pack and prints the report as JSON.
 * Exit code 1 if any returned plan breaks a hard constraint or the beam misses a plan the exact search finds.
 *
 *   pnpm lab                 # 200 trips, 30 exact-gap instances, seed 20261125
 *   pnpm lab -- --runs 50 --gap 10 --seed 1
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { runLab } from "../src/domain/lab";
import type { RegionPack } from "../src/domain/types";

const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "200" },
    gap: { type: "string", default: "30" },
    seed: { type: "string", default: "20261125" },
    dir: { type: "string", default: path.join(import.meta.dirname, "../public/packs/almaty") },
  },
});

const packPath = path.join(values.dir, "pack.json");
const pack = JSON.parse(readFileSync(packPath, "utf8")) as RegionPack;
const packBytes = [packPath, ...pack.assets.map((a) => path.join(values.dir, path.basename(a.url)))]
  .map((file) => statSync(file).size)
  .reduce((s, n) => s + n, 0);

const started = performance.now();
const report = runLab(pack, {
  now: "2026-12-05T02:00:00Z",
  clock: () => performance.now(),
  seed: Number(values.seed),
  runs: Number(values.runs),
  gapRuns: Number(values.gap),
  packBytes,
});
console.log(JSON.stringify({ ...report, wallMs: Math.round(performance.now() - started) }, null, 2));

const broken = Object.values(report.violations).reduce((s, n) => s + n, 0);
if (broken > 0 || report.gap.beamMissed > 0) process.exit(1);
