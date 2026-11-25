import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createMemoryDb, type SaparDb } from "@/lib/db";
import { createIndexedDb } from "@/lib/idb";
import { downloadPack, loadPack, loadPackGeometry, sha256Hex, type PackProgress } from "@/lib/pack";

const ROOT = join(process.cwd(), "public");
const MANIFEST = readFileSync(join(ROOT, "packs/almaty/pack.json"));
const MANIFEST_JSON = JSON.parse(MANIFEST.toString("utf8"));
const GEOMETRY_URL: string = MANIFEST_JSON.geometryAssetUrl;
const GEOMETRY = readFileSync(join(ROOT, GEOMETRY_URL));
const BASE = "https://sapar.test";

type Files = Record<string, Uint8Array | (() => Response)>;

function files(overrides: Files = {}): Files {
  return { "/packs/almaty/pack.json": MANIFEST, [GEOMETRY_URL]: GEOMETRY, ...overrides };
}

function fakeFetch(map: Files, log: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    log.push(url.pathname);
    if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
    const entry = map[url.pathname];
    if (!entry) return new Response("missing", { status: 404 });
    if (typeof entry === "function") return entry();
    return new Response(new Uint8Array(entry));
  }) as typeof fetch;
}

/** A body that sends half the bytes and then errors, like a dropped connection. */
function droppedBody(bytes: Uint8Array): () => Response {
  return () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.slice(0, bytes.length >> 1));
          controller.error(new TypeError("network connection lost"));
        },
      }),
    );
}

function manifestWith(patch: (m: typeof MANIFEST_JSON) => void): Uint8Array {
  const copy = structuredClone(MANIFEST_JSON);
  patch(copy);
  return new TextEncoder().encode(JSON.stringify(copy));
}

const NOW = () => new Date("2026-12-05T02:00:00Z");

async function seeded(db: SaparDb) {
  const first = await downloadPack("almaty", { db, baseUrl: BASE, fetch: fakeFetch(files()), now: NOW });
  expect(first).toMatchObject({ ok: true, updated: true });
  return first;
}

/** Old pack v1 committed; a "v2" manifest that fails must leave v1 in place. */
async function expectOldPackKept(db: SaparDb) {
  const stored = await db.getPack("almaty");
  expect(stored?.version).toBe(MANIFEST_JSON.version);
  expect(await db.getPackAsset("almaty", GEOMETRY_URL)).not.toBeNull();
}

const v2 = (extra: (m: typeof MANIFEST_JSON) => void = () => {}) =>
  manifestWith((m) => {
    m.version = "demo-2.0.0";
    extra(m);
  });

describe.each([
  ["memory", () => createMemoryDb()],
  ["indexeddb", () => createIndexedDb({ name: `pack-${Math.random()}`, indexedDB, IDBKeyRange })],
])("downloadPack (%s)", (_name, makeDb) => {
  it("downloads, verifies SHA-256, commits once and reports progress", async () => {
    const db = makeDb();
    const progress: PackProgress[] = [];
    const result = await downloadPack("almaty", {
      db,
      baseUrl: BASE,
      fetch: fakeFetch(files()),
      now: NOW,
      onProgress: (p) => progress.push(p),
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.pack).toMatchObject({ regionId: "almaty", version: MANIFEST_JSON.version, readyAt: "2026-12-05T02:00:00.000Z" });
    expect(result.pack.bytes).toBe(MANIFEST.byteLength + GEOMETRY.byteLength);
    expect(progress[0].phase).toBe("manifest");
    expect(progress.at(-1)).toMatchObject({ phase: "done", loadedBytes: result.pack.bytes, totalBytes: result.pack.bytes });
    expect(progress.map((p) => p.phase)).toContain("verifying");
    expect((await loadPack(db, "almaty"))?.pois.length).toBeGreaterThan(0);
    const geometry = await loadPackGeometry(db, "almaty");
    expect(geometry?.features.length).toBeGreaterThan(0);
    expect(await sha256Hex(GEOMETRY.buffer.slice(GEOMETRY.byteOffset, GEOMETRY.byteOffset + GEOMETRY.byteLength) as ArrayBuffer)).toBe(
      MANIFEST_JSON.assets[0].sha256,
    );
  });

  it("skips assets when the same version is ready, unless forced", async () => {
    const db = makeDb();
    await seeded(db);
    const log: string[] = [];
    const again = await downloadPack("almaty", { db, baseUrl: BASE, fetch: fakeFetch(files(), log), now: NOW });
    expect(again).toMatchObject({ ok: true, updated: false });
    expect(log).toEqual(["/packs/almaty/pack.json"]);
    const forced = await downloadPack("almaty", { db, baseUrl: BASE, fetch: fakeFetch(files(), log), now: NOW, force: true });
    expect(forced).toMatchObject({ ok: true, updated: true });
  });

  it("corrupt asset (hash mismatch) never becomes ready; old pack stays", async () => {
    const db = makeDb();
    await seeded(db);
    const corrupt = new Uint8Array(GEOMETRY);
    corrupt[100] ^= 0xff;
    const result = await downloadPack("almaty", {
      db,
      baseUrl: BASE,
      fetch: fakeFetch(files({ "/packs/almaty/pack.json": v2(), [GEOMETRY_URL]: corrupt })),
      now: NOW,
    });
    expect(result).toMatchObject({ ok: false, code: "hash_mismatch" });
    await expectOldPackKept(db);
  });

  it("dropped connection mid-asset → network failure; old pack stays", async () => {
    const db = makeDb();
    await seeded(db);
    const result = await downloadPack("almaty", {
      db,
      baseUrl: BASE,
      fetch: fakeFetch(files({ "/packs/almaty/pack.json": v2(), [GEOMETRY_URL]: droppedBody(GEOMETRY) })),
      now: NOW,
    });
    expect(result).toMatchObject({ ok: false, code: "network" });
    await expectOldPackKept(db);
  });

  it("no pack at all → interrupted first download leaves nothing ready", async () => {
    const db = makeDb();
    const result = await downloadPack("almaty", {
      db,
      baseUrl: BASE,
      fetch: fakeFetch(files({ [GEOMETRY_URL]: droppedBody(GEOMETRY) })),
      now: NOW,
    });
    expect(result.ok).toBe(false);
    expect(await db.getPack("almaty")).toBeNull();
    expect(await db.listPacks()).toEqual([]);
  });

  it("size mismatch, HTTP 404, invalid manifest, wrong region, abort", async () => {
    const db = makeDb();
    await seeded(db);
    const run = (map: Files, extra: { signal?: AbortSignal } = {}) =>
      downloadPack("almaty", { db, baseUrl: BASE, fetch: fakeFetch(map), now: NOW, ...extra });

    expect(await run(files({ "/packs/almaty/pack.json": v2((m) => (m.assets[0].bytes += 1)) }))).toMatchObject({
      code: "size_mismatch",
    });
    expect(await run({ "/packs/almaty/pack.json": v2() })).toMatchObject({ code: "http" });
    expect(await run(files({ "/packs/almaty/pack.json": new TextEncoder().encode("{oops") }))).toMatchObject({
      code: "invalid_pack",
    });
    expect(await run(files({ "/packs/almaty/pack.json": v2((m) => (m.pois = "x")) }))).toMatchObject({ code: "invalid_pack" });
    expect(await run(files({ "/packs/almaty/pack.json": v2((m) => (m.regionId = "astana")) }))).toMatchObject({
      code: "invalid_pack",
    });
    const controller = new AbortController();
    controller.abort();
    expect(await run(files({ "/packs/almaty/pack.json": v2() }), { signal: controller.signal })).toMatchObject({
      code: "aborted",
    });
    await expectOldPackKept(db);
  });

  it("geometry that does not match the edges is rejected", async () => {
    const db = makeDb();
    await seeded(db);
    const geometry = JSON.parse(GEOMETRY.toString("utf8"));
    geometry.features = geometry.features.slice(1);
    const bytes = new TextEncoder().encode(JSON.stringify(geometry));
    const hash = await sha256Hex(bytes.buffer as ArrayBuffer);
    const manifest = v2((m) => {
      m.assets[0].bytes = bytes.byteLength;
      m.assets[0].sha256 = hash;
    });
    const result = await downloadPack("almaty", {
      db,
      baseUrl: BASE,
      fetch: fakeFetch(files({ "/packs/almaty/pack.json": manifest, [GEOMETRY_URL]: bytes })),
      now: NOW,
    });
    expect(result).toMatchObject({ ok: false, code: "invalid_geometry" });
    await expectOldPackKept(db);
  });
});
