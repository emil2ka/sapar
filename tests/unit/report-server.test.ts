/** The report queue against the real request handlers and the in-memory store, without a network. */
import { describe, expect, it } from "vitest";
import { createReportApi } from "@/components/report/report-api";
import { createReportQueue, type DraftContent } from "@/components/report/report-queue";
import { createTemporaryMemoryOutbox } from "@/components/report/temporary-memory-outbox";
import { handleExtract, handleSubmitReport, type ApiDeps } from "@/server/handlers";
import { createRateLimiter } from "@/server/rate-limit";
import { createMemoryStore } from "@/server/reports";

const CONTENT: DraftContent = {
  poiId: "charyn",
  text: "Парковка забита, ждали 40 минут, туалет закрыт",
  candidates: [
    { type: "parking", severity: "warning", description: "Парковка забита, ждали 40 минут", waitMinutes: 40, priceKzt: null },
    { type: "toilet", severity: "warning", description: "туалет закрыт", waitMinutes: null, priceKzt: null },
  ],
  demo: false,
};

function setup(options: { keepsCookie?: boolean; perMinute?: number } = {}) {
  const store = createMemoryStore();
  const deps: ApiDeps = {
    provider: null,
    store,
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    limits: {
      extract: createRateLimiter(100, 60_000),
      reports: createRateLimiter(options.perMinute ?? 100, 60_000),
      read: createRateLimiter(100, 60_000),
    },
    secureCookies: false,
  };
  const world = { loseAnswers: 0, statuses: [] as number[], cookie: "" };

  const browserFetch: typeof fetch = async (input, init) => {
    const request = new Request(new URL(String(input), "http://localhost"), init);
    if (world.cookie !== "" && options.keepsCookie !== false) request.headers.set("cookie", world.cookie);
    const response = request.url.endsWith("/extract") ? await handleExtract(request, deps) : await handleSubmitReport(request, deps);
    world.cookie = response.headers.get("set-cookie")?.split(";")[0] ?? world.cookie;
    world.statuses.push(response.status);
    if (world.loseAnswers > 0) {
      world.loseAnswers -= 1;
      throw new TypeError("Failed to fetch");
    }
    return response;
  };

  const api = createReportApi(async () => ({ configured: true, base: "" }), browserFetch);
  const queue = createReportQueue({
    outbox: createTemporaryMemoryOutbox(),
    api,
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    isOnline: () => true,
    schedule: () => () => {},
  });
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
  const send = async (content: Partial<DraftContent> = {}) => {
    const id = queue.createDraft({ ...CONTENT, ...content });
    expect(await queue.confirm(id)).toBe(true);
    await settle();
    return id;
  };
  const report = (id: string) => queue.getSnapshot().reports.find((r) => r.id === id);
  const live = () => store.listLiveEvents({ now: new Date().toISOString(), limit: 100 });
  return { world, queue, api, send, report, live, settle };
}

describe("reports and the real server code", () => {
  it("publishes unverified community events", async () => {
    const { queue, send, report, live, world } = setup();
    await queue.start();
    const id = await send();
    expect(world.statuses).toEqual([201]);
    expect(report(id)).toMatchObject({ state: "synced", publishedCount: 2 });
    const events = await live();
    expect(events.map((e) => [e.type, e.status, e.source])).toEqual([
      ["parking", "unverified", "community"],
      ["toilet", "unverified", "community"],
    ]);
  });

  it("a lost answer does not make a second report", async () => {
    const { queue, send, report, live, world, settle } = setup();
    await queue.start();
    world.loseAnswers = 1;
    const id = await send();
    expect(report(id)).toMatchObject({ state: "queued", issue: "network", attempts: 1 });
    await queue.retryNow(id);
    await settle();
    expect(world.statuses).toEqual([201, 200]);
    expect(report(id)).toMatchObject({ state: "synced", publishedCount: 2 });
    expect(await live()).toHaveLength(2);
  });

  it("asks the person about a place the server does not know", async () => {
    const { queue, send, report, world } = setup();
    await queue.start();
    const id = await send({ poiId: "atlantis" });
    expect(world.statuses).toEqual([404]);
    expect(report(id)).toMatchObject({ state: "needs_confirmation", issue: "unknown_place" });
    expect(await queue.edit(id)).toBe(id);
    queue.updateDraft(id, { poiId: "charyn" });
    expect(await queue.confirm(id)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(report(id)?.state).toBe("synced");
  });

  it("waits when the server asks to", async () => {
    const { queue, send, report } = setup({ perMinute: 1 });
    await queue.start();
    await send();
    const second = await send({ text: "Ещё один" });
    expect(report(second)).toMatchObject({ state: "queued", issue: "rate_limited" });
  });

  it("KNOWN until N1: without the cookie a repeated send is a conflict, and the person decides", async () => {
    const { queue, send, report, live, world, settle } = setup({ keepsCookie: false });
    await queue.start();
    world.loseAnswers = 1;
    const id = await send();
    await queue.retryNow(id);
    await settle();
    expect(world.statuses).toEqual([201, 409]);
    expect(report(id)).toMatchObject({ state: "needs_confirmation", issue: "conflict" });
    expect(await live()).toHaveLength(2);
  });

  it("a rehearsal never becomes a live event", async () => {
    const { queue, send, report, live } = setup();
    await queue.start();
    const id = await send({ demo: true });
    expect(report(id)?.state).toBe("synced");
    expect(await live()).toEqual([]);
  });

  it("says plainly that the server has no model", async () => {
    const { api, world } = setup();
    expect(await api.extract({ poiId: "charyn", text: "Туалет закрыт" })).toEqual({ kind: "failed", reason: "unavailable" });
    expect(world.statuses).toEqual([503]);
  });
});
