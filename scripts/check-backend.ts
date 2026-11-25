/**
 * Live check of the shared backend (N5) with the values in .env.local. Run after filling it in:
 *
 *   pnpm backend:check
 *
 * Supabase: inserts one demo report (+1 event) through the same store the API uses, reads it back,
 * re-inserts it (must be "conflict" = idempotent), checks that live reads never include demo events,
 * then deletes the test row. AI: one extraction on a fixed sample text.
 * Prints only statuses, never keys. Exit code 1 if a configured service fails.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { communityEvent } from "../src/domain/events";
import { extractCandidates, providerFromEnv } from "../src/server/ai";
import { createSupabaseStore, type StoredReport } from "../src/server/reports";

const envFile = path.join(import.meta.dirname, "../.env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const PLACEHOLDER = /your-|example|^$/;
const configured = (value: string | undefined): value is string => value !== undefined && !PLACEHOLDER.test(value);
let failed = false;
const ok = (msg: string) => console.log(`  ✓ ${msg}`);
const bad = (msg: string) => {
  failed = true;
  console.log(`  ✗ ${msg}`);
};

async function checkSupabase() {
  console.log("Supabase");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!configured(url) || !configured(key)) {
    console.log("  – not configured: the API keeps reports in server memory (local/demo only)");
    return;
  }
  const store = createSupabaseStore(url, key);
  const now = new Date();
  const id = crypto.randomUUID();
  const event = communityEvent({
    id: crypto.randomUUID(),
    poiId: "charyn",
    candidate: { type: "parking", severity: "warning", description: "Проверка backend:check (демо)", waitMinutes: null, priceKzt: null },
    reportedAt: now.toISOString(),
    now: now.toISOString(),
  });
  const report: StoredReport = {
    id,
    sessionId: crypto.randomUUID(),
    poiId: "charyn",
    body: "backend:check demo row, deleted after the check",
    createdAt: now.toISOString(),
    demo: true,
    payloadHash: "0".repeat(64),
    events: [event],
  };
  try {
    const first = await store.insertReport(report);
    if (first === "inserted") ok("submit_report RPC inserted a demo report + event");
    else return bad(`first insert returned ${first}`);

    const again = await store.insertReport(report);
    if (again === "conflict") ok("same id again → conflict (idempotent)");
    else bad(`duplicate insert returned ${again}`);

    const found = await store.findReport(id);
    if (found?.events.length === 1 && found.events[0]?.id === event.id) ok("report and its event read back");
    else bad("report read-back mismatch");

    const live = await store.listLiveEvents({ now: now.toISOString(), limit: 500 });
    if (live.every((e) => e.id !== event.id)) ok(`live events exclude demo (${live.length} live events)`);
    else bad("demo event leaked into live events");
  } catch (error) {
    bad(`${error instanceof Error ? error.message : String(error)} — is the migration applied? (README: Backend)`);
  } finally {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/reports?id=eq.${id}`, {
      method: "DELETE",
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    }).catch(() => null);
    if (res?.ok) ok("test row deleted");
    else console.log(`  ! could not delete test report ${id} (demo=true, never shown as live)`);
  }
}

async function checkAi() {
  console.log("AI extraction");
  const provider = providerFromEnv();
  if (!provider || !configured(process.env.AI_API_KEY)) {
    console.log("  – not configured: /api/reports/extract answers 503, the UI offers manual classification");
    return;
  }
  const started = performance.now();
  const result = await extractCandidates(provider, {
    poiName: "Чарынский каньон",
    text: "Парковка переполнена, ждали минут 40. Туалет закрыт.",
  });
  const ms = Math.round(performance.now() - started);
  if (!result.ok) return bad(`${provider.name}: ${result.code} — ${result.message}`);
  const types = result.events.map((e) => e.type).sort();
  ok(`${provider.name} (${process.env.AI_MODEL}) answered in ${ms} ms: [${types.join(", ")}]`);
  if (!types.includes("parking") || !types.includes("toilet")) bad("expected parking and toilet events in the sample");
}

checkSupabase()
  .then(checkAi)
  .then(() => process.exit(failed ? 1 : 0))
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
