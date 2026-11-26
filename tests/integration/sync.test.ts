import { describe, expect, it } from "vitest";
import type { ReportPayload } from "@/domain/contracts";
import { ApiError, createApiClient, sessionFromDb } from "@/lib/api";
import { createMemoryDb } from "@/lib/db";
import { backoffDelayMs, classifyError, createSyncController, syncEvents, syncOutbox, DEFAULT_BACKOFF } from "@/lib/sync";
import type { ExtractionProvider } from "@/server/ai";
import {
  handleEvents,
  handleExplain,
  handleExtract,
  handlePack,
  handleSubmitReport,
  type ApiDeps,
} from "@/server/handlers";
import { createRateLimiter } from "@/server/rate-limit";
import { createMemoryStore } from "@/server/reports";

const BASE = "https://api.sapar.test";
const START = Date.parse("2026-12-05T05:31:00Z");

function clock(startMs = START) {
  let t = startMs;
  return { now: () => new Date(t), advance: (ms: number) => (t += ms) };
}

const CANDIDATE = { type: "parking" as const, severity: "warning" as const, description: "Очередь", waitMinutes: 20, priceKzt: null };
const payload = (id: string, extra: Partial<ReportPayload> = {}): ReportPayload => ({
  id,
  poiId: "charyn",
  text: "Очередь на парковку",
  candidates: [CANDIDATE],
  createdAt: "2026-12-05T05:30:00Z",
  ...extra,
});
const ID1 = "6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1b01";
const ID2 = "6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1b02";
const ID3 = "6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1b03";

type Mode = "up" | "offline" | "503" | "html";

/** Routes fetch() into the real handlers (memory store), like a deployed API on another origin. */
function server(now: () => Date, provider: ExtractionProvider | null = null) {
  let n = 0;
  const deps: ApiDeps = {
    provider,
    store: createMemoryStore(),
    now,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    limits: { extract: createRateLimiter(1000, 60_000), reports: createRateLimiter(1000, 60_000), read: createRateLimiter(1000, 60_000) },
    secureCookies: true,
  };
  const state = { mode: "up" as Mode, calls: [] as { path: string; session: string | null; body: unknown }[] };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(String(input), init);
    const url = new URL(request.url);
    state.calls.push({ path: url.pathname, session: request.headers.get("x-sapar-session"), body: init?.body ? JSON.parse(String(init.body)) : null });
    if (state.mode === "offline") throw new TypeError("Failed to fetch");
    if (state.mode === "503") return Response.json({ error: { code: "internal", message: "down" } }, { status: 503 });
    if (state.mode === "html") return new Response("<html>captive portal</html>", { status: 200 });
    if (url.pathname === "/api/reports") return handleSubmitReport(request, deps);
    if (url.pathname === "/api/reports/extract") return handleExtract(request, deps);
    if (url.pathname === "/api/events") return handleEvents(request, deps);
    if (url.pathname === "/api/explain") return handleExplain(request, deps);
    const pack = url.pathname.match(/^\/api\/packs\/(.+)$/);
    if (pack) return handlePack(request, decodeURIComponent(pack[1]), deps);
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  return { deps, state, fetch: fetchImpl };
}

function setup(provider: ExtractionProvider | null = null, startMs = START) {
  const c = clock(startMs);
  const srv = server(c.now, provider);
  const db = createMemoryDb();
  const api = createApiClient({ baseUrl: BASE, fetch: srv.fetch, session: sessionFromDb(db, () => "55555555-5555-4555-8555-555555555555") });
  return { ...c, srv, db, api, sync: { db, api, now: c.now, random: () => 0.5 } };
}

const fakeProvider = (json: string): ExtractionProvider => ({ name: "fake", complete: async () => json });

describe("api client", () => {
  it("validates responses, sends the session header and keeps the session", async () => {
    const { api, srv, db } = setup();
    const events = await api.getEvents({ region: "almaty" });
    expect(events.events).toEqual([]);
    expect(srv.state.calls[0].session).toBe("55555555-5555-4555-8555-555555555555");
    expect(await db.getSetting("apiSessionId")).toBe("55555555-5555-4555-8555-555555555555");
    const explained = await api.explain({
      diff: { addedPoiIds: [], removedPoiIds: ["charyn"], reorderedPoiIds: [], costDeltaKzt: -5000, driveDeltaMin: -60, reasonCodes: [] },
      reasonCodes: ["poi_closed:charyn"],
      locale: "ru",
    });
    expect(explained.text.length).toBeGreaterThan(0);
  });

  it("stores a session id the server issues when none was sent", async () => {
    const c = clock();
    const srv = server(c.now);
    let stored: string | undefined;
    const api = createApiClient({ baseUrl: BASE, fetch: srv.fetch, session: { get: () => stored, set: (id) => void (stored = id) } });
    await api.submitReport(payload(ID1));
    expect(stored).toMatch(/^00000000-0000-4000-8000-/);
    await api.submitReport(payload(ID2));
    expect(srv.state.calls[1].session).toBe(stored);
  });

  it("typed errors: envelope, network, invalid response, timeout", async () => {
    const { api, srv } = setup();
    const notFound = await api.getEvents({ region: "atlantis" }).catch((e) => e);
    expect(notFound).toBeInstanceOf(ApiError);
    expect(notFound).toMatchObject({ kind: "http", status: 404, code: "not_found", transient: false });

    const extract = await api.extractReport({ poiId: "charyn", text: "x" }).catch((e) => e);
    expect(extract).toMatchObject({ status: 503, code: "provider_unavailable", transient: true });

    srv.state.mode = "offline";
    expect(await api.getEvents({ region: "almaty" }).catch((e) => e)).toMatchObject({ kind: "network", transient: true, reachedServer: false });
    srv.state.mode = "html";
    expect(await api.getEvents({ region: "almaty" }).catch((e) => e)).toMatchObject({ kind: "invalid_response", transient: true });

    const slow = createApiClient({
      baseUrl: BASE,
      timeoutMs: 10,
      fetch: ((_: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch,
    });
    expect(await slow.getEvents({ region: "almaty" }).catch((e) => e)).toMatchObject({ kind: "timeout", transient: true });
  });

  it("rate limit → 429 with retryAfterS", async () => {
    const { api, srv } = setup();
    srv.deps.limits.read = createRateLimiter(1, 60_000);
    await api.getEvents({ region: "almaty" });
    expect(await api.getEvents({ region: "almaty" }).catch((e) => e)).toMatchObject({ status: 429, retryAfterS: 60, transient: true });
  });

  it("getPack: full pack, then not_modified for the same version", async () => {
    const { api } = setup();
    const first = await api.getPack("almaty");
    if (first.status !== "ok") throw new Error("expected pack");
    expect(first.pack.regionId).toBe("almaty");
    expect(await api.getPack("almaty", { version: first.pack.version })).toEqual({ status: "not_modified" });
    expect(await api.getPack("atlantis").catch((e) => e)).toMatchObject({ status: 404 });
  });
});

describe("syncOutbox", () => {
  it("sends confirmed reports, marks synced only after ack and merges returned events", async () => {
    const { db, sync, srv, now } = setup();
    await db.enqueueReport({ payload: payload(ID1), confirmed: true }, now().toISOString());
    const summary = await syncOutbox(sync);
    expect(summary.outcomes).toEqual([{ id: ID1, result: "synced" }]);
    const item = (await db.getOutboxItem(ID1))!;
    expect(item.state).toBe("synced");
    expect(item.serverEventIds).toHaveLength(1);
    expect((await db.listEvents(now().toISOString())).map((e) => e.id)).toEqual(item.serverEventIds);
    expect(srv.state.calls.filter((c) => c.path === "/api/reports")).toHaveLength(1);
    expect((await syncOutbox(sync)).outcomes).toEqual([]); // nothing due anymore
  });

  it("offline: backs off exponentially, stops the pass, then syncs on reconnect without duplicates", async () => {
    const { db, sync, srv, now, advance } = setup();
    await db.enqueueReport({ payload: payload(ID1), confirmed: true }, now().toISOString());
    await db.enqueueReport({ payload: payload(ID2, { createdAt: "2026-12-05T05:30:01Z" }), confirmed: true }, now().toISOString());
    srv.state.mode = "offline";

    const first = await syncOutbox(sync);
    expect(first).toMatchObject({ reachedServer: false, outcomes: [{ id: ID1, result: "retry" }] });
    const retried = (await db.getOutboxItem(ID1))!;
    expect(retried).toMatchObject({ state: "queued", attempts: 1, lastError: { code: "network" } });
    expect(Date.parse(retried.nextAttemptAt) - now().getTime()).toBe(DEFAULT_BACKOFF.baseMs);
    expect((await db.getOutboxItem(ID2))!.attempts).toBe(0); // untouched

    advance(DEFAULT_BACKOFF.baseMs);
    await syncOutbox(sync); // ID1 attempt 2 fails again
    const second = (await db.getOutboxItem(ID1))!;
    expect(Date.parse(second.nextAttemptAt) - now().getTime()).toBe(2 * DEFAULT_BACKOFF.baseMs);

    srv.state.mode = "up";
    advance(2 * DEFAULT_BACKOFF.baseMs);
    const before = srv.state.calls.length;
    const back = await syncOutbox(sync);
    expect(back.outcomes.map((o) => o.result)).toEqual(["synced", "synced"]);
    expect(srv.state.calls.slice(before).map((c) => c.path)).toEqual(["/api/reports", "/api/reports"]);
    expect((await syncOutbox(sync)).outcomes).toEqual([]);
  });

  it("a lost ack (app killed mid-send) is resent after the lease and the server dedupes it", async () => {
    const { db, sync, srv, now, advance, api } = setup();
    await db.enqueueReport({ payload: payload(ID1), confirmed: true }, now().toISOString());
    // Simulate: claimed and the server stored it, but the app died before commitReportSync.
    await db.claimOutboxItem(ID1, now().toISOString(), 60_000);
    const original = await api.submitReport(payload(ID1));
    advance(60_000);
    const summary = await syncOutbox(sync);
    expect(summary.outcomes).toEqual([{ id: ID1, result: "synced" }]);
    expect((await db.getOutboxItem(ID1))!.serverEventIds).toEqual(original.events.map((e) => e.id));
    expect(await srv.deps.store.listLiveEvents({ now: now().toISOString(), limit: 100 })).toHaveLength(1);
  });

  it("transient 5xx/invalid response → retry; permanent 4xx → failed (not retried)", async () => {
    const { db, sync, srv, now } = setup();
    await db.enqueueReport({ payload: payload(ID1), confirmed: true }, now().toISOString());
    srv.state.mode = "503";
    expect((await syncOutbox(sync)).outcomes[0]).toMatchObject({ result: "retry", error: { status: 503 } });
    srv.state.mode = "up";

    // 409: same UUID already used with another payload → permanent.
    await srv.fetch(`${BASE}/api/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-sapar-session": "55555555-5555-4555-8555-555555555555" },
      body: JSON.stringify(payload(ID2, { text: "другой текст" })),
    });
    await db.enqueueReport({ payload: payload(ID2), confirmed: true }, now().toISOString());
    const outcome = (await syncOutbox(sync)).outcomes.find((o) => o.id === ID2);
    expect(outcome).toMatchObject({ result: "failed", error: { status: 409, code: "conflict" } });
    expect((await db.getOutboxItem(ID2))!.state).toBe("failed");
  });

  it("unconfirmed report goes to extraction and waits for confirmation; never auto-published", async () => {
    const json = JSON.stringify({ events: [CANDIDATE] });
    const { db, sync, srv, now } = setup(fakeProvider(json));
    await db.enqueueReport({ payload: payload(ID1, { candidates: [] }), confirmed: false }, now().toISOString());
    expect((await syncOutbox(sync)).outcomes).toEqual([{ id: ID1, result: "needs_confirmation" }]);
    expect((await db.getOutboxItem(ID1))!).toMatchObject({ state: "needs_confirmation", suggested: [CANDIDATE] });
    expect(srv.state.calls.some((c) => c.path === "/api/reports")).toBe(false);
    expect((await syncOutbox(sync)).outcomes).toEqual([]);

    await db.confirmReport(ID1, [CANDIDATE], now().toISOString());
    expect((await syncOutbox(sync)).outcomes).toEqual([{ id: ID1, result: "synced" }]);
  });

  it("extraction unavailable → needs_confirmation with no suggestions (manual classification)", async () => {
    const { db, sync, now } = setup(null);
    await db.enqueueReport({ payload: payload(ID1, { candidates: [] }), confirmed: false }, now().toISOString());
    const summary = await syncOutbox(sync);
    expect(summary.outcomes[0]).toMatchObject({ result: "needs_confirmation", error: { code: "provider_unavailable" } });
    expect((await db.getOutboxItem(ID1))!.suggested).toEqual([]);
  });

  it("demo reports are always sent flagged demo and never show up in live events", async () => {
    const { db, sync, srv, now, api } = setup();
    await db.enqueueReport({ payload: payload(ID3, { demo: true }), confirmed: true }, now().toISOString());
    await syncOutbox(sync);
    expect(srv.state.calls.find((c) => c.path === "/api/reports")!.body).toMatchObject({ id: ID3, demo: true });
    expect((await api.getEvents({ region: "almaty" })).events).toEqual([]);
  });
});

describe("syncEvents", () => {
  it("uses the since cursor and merges by id", async () => {
    // The memory store stamps receivedAt with the real clock, so this test runs on real time.
    const { db, sync, srv, now, advance } = setup(null, Date.now());
    expect(await syncEvents({ ...sync, region: "almaty" })).toMatchObject({ ok: true, merged: 0 });
    const cursor = await db.getSetting("eventsCursor");
    expect(cursor).toBe(now().toISOString());

    await srv.fetch(`${BASE}/api/reports`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-sapar-session": "66666666-6666-4666-8666-666666666666" },
      body: JSON.stringify(payload(ID1)),
    });
    advance(10_000);
    const second = await syncEvents({ ...sync, region: "almaty" });
    expect(second).toMatchObject({ ok: true, merged: 1 });
    expect(srv.state.calls.at(-1)!.path).toBe("/api/events");
    // Overlap window returns the same event again; merge by id keeps one copy.
    advance(10_000);
    await syncEvents({ ...sync, region: "almaty" });
    expect(await db.listEvents(now().toISOString())).toHaveLength(1);

    srv.state.mode = "offline";
    expect(await syncEvents({ ...sync, region: "almaty" })).toMatchObject({ ok: false, reachedServer: false });
    expect(await db.getSetting("eventsCursor")).not.toBe(cursor);
  });
});

describe("sync controller", () => {
  function target() {
    const listeners = new Map<string, Set<() => void>>();
    return {
      addEventListener: (t: string, l: () => void) => void (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(l),
      removeEventListener: (t: string, l: () => void) => void listeners.get(t)?.delete(l),
      fire: (t: string) => listeners.get(t)?.forEach((l) => l()),
      count: (t: string) => listeners.get(t)?.size ?? 0,
      visibilityState: "visible",
    };
  }

  it("runs on start and on online/focus, single-flight, tracks connectivity, schedules the next retry", async () => {
    const { db, sync, srv, now } = setup();
    const win = target();
    const doc = target();
    const timers: { fn: () => void; ms: number }[] = [];
    const controller = createSyncController({
      ...sync,
      region: "almaty",
      window: win,
      document: doc,
      eventsIntervalMs: 0,
      setTimer: (fn, ms) => timers.push({ fn, ms }),
      clearTimer: () => {},
    });
    const states: boolean[] = [];
    controller.subscribe((s) => states.push(s.running));

    srv.state.mode = "offline";
    await db.enqueueReport({ payload: payload(ID1), confirmed: true }, now().toISOString());
    controller.start();
    const offline = await controller.syncNow(); // joins the pass started by start()
    expect(offline.online).toBe(false);
    expect(offline.lastOutbox?.outcomes[0].result).toBe("retry");
    expect(timers.at(-1)!.ms).toBe(DEFAULT_BACKOFF.baseMs);
    expect(srv.state.calls.filter((c) => c.path === "/api/reports")).toHaveLength(1);

    srv.state.mode = "up";
    win.fire("online"); // not due yet → nothing sent, but events refresh and connectivity flips
    await controller.syncNow();
    expect(controller.getState().online).toBe(true);
    expect((await db.getOutboxItem(ID1))!.state).toBe("queued");

    const [a, b] = [controller.syncNow(), controller.syncNow()];
    expect(a).toBe(b);
    await a;
    expect(states.filter((s) => s).length).toBeGreaterThanOrEqual(2);

    controller.stop();
    expect(win.count("online") + win.count("focus") + doc.count("visibilitychange")).toBe(0);
  });
});

describe("backoff and classification", () => {
  it("grows exponentially, caps, applies bounded jitter", () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4].map((n) => backoffDelayMs(n, DEFAULT_BACKOFF, mid))).toEqual([5_000, 10_000, 20_000, 40_000]);
    expect(backoffDelayMs(50, DEFAULT_BACKOFF, mid)).toBe(DEFAULT_BACKOFF.maxMs);
    expect(backoffDelayMs(1, DEFAULT_BACKOFF, () => 0)).toBe(4_000);
    expect(backoffDelayMs(1, DEFAULT_BACKOFF, () => 1)).toBe(6_000);
  });

  it("classifies errors", () => {
    expect(classifyError(new ApiError("network", "network", "x"))).toBe("transient");
    expect(classifyError(new ApiError("http", "rate_limited", "x", 429))).toBe("transient");
    expect(classifyError(new ApiError("http", "internal", "x", 500))).toBe("transient");
    expect(classifyError(new ApiError("http", "invalid_input", "x", 400))).toBe("permanent");
    expect(classifyError(new ApiError("http", "conflict", "x", 409))).toBe("permanent");
    expect(classifyError(new ApiError("aborted", "aborted", "x"))).toBe("permanent");
    expect(classifyError(new Error("db"))).toBe("transient");
  });
});

