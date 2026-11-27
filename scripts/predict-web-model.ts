/**
 * Answers a labelled jsonl with the compressed model in ml/web-model/, through the same transformers.js
 * code the iPhone app runs (on the CPU here, WebGPU on the phone), and writes `{id, answer}` lines that
 * ml/eval.py --predictions scores. The app's input limit (500 characters) is applied as on the phone.
 *
 *   node --import tsx scripts/predict-web-model.ts --data ml/data/dev.jsonl --out ml/out/web-preds.jsonl
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import * as lib from "@huggingface/transformers";
import { modelInput } from "../src/components/offline-ai/report-output";
import { buildGenerator, type WebModelManifest } from "../src/components/offline-ai/web-offline-ai";

const { values } = parseArgs({ options: { data: { type: "string" }, out: { type: "string" }, limit: { type: "string" } } });
if (!values.data || !values.out) throw new Error("--data and --out are required");
const { data, out } = values;

const root = path.join("ml", "web-model");
const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8")) as WebModelManifest;
lib.env.allowRemoteModels = false;
lib.env.localModelPath = path.resolve(root, "models") + path.sep;

const rows = readFileSync(data, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "")
  .map((line) => JSON.parse(line) as { id: string; text: string; target: string })
  .slice(0, values.limit ? Number(values.limit) : undefined);

async function main(): Promise<void> {
  const generate = await buildGenerator(lib, manifest, "cpu");
  const started = performance.now();
  const lines: string[] = [];
  for (const [i, row] of rows.entries()) {
    const answer = await generate(modelInput(row.text));
    lines.push(JSON.stringify({ id: row.id, answer }));
    if (i < 3) console.log(`${row.id}: gold=${JSON.stringify(row.target)} answer=${JSON.stringify(answer)}`);
    if ((i + 1) % 50 === 0) console.log(`${i + 1}/${rows.length}`);
  }
  writeFileSync(out, lines.join("\n") + "\n");
  console.log(`${rows.length} answers in ${((performance.now() - started) / 1000).toFixed(0)} s (this machine's CPU) -> ${out}`);
}

void main();
