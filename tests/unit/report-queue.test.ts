import { describe, expect, it } from "vitest";
import type { ReportOutbox } from "@/components/report/outbox-port";
import type { SubmitOutcome } from "@/components/report/report-api";
import { createReportQueue, type DraftContent } from "@/components/report/report-queue";
import { newDraft, transition, type QueuedReport } from "@/components/report/report-state";
import { createTemporaryMemoryOutbox } from "@/components/report/temporary-memory-outbox";
import type { ReportPayload } from "@/domain/contracts";

const START = Date.parse("2026-11-26T06:00:00.000Z");
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const CONTENT: DraftContent = {
  poiId: "charyn",
  text: "Туалет закрыт",
  candidates: [{ type: "toilet", severity: "warning", description: "Туалет закрыт", waitMinutes: null, priceKzt: null }],
  demo: false,
};

function setup(options: { outbox?: ReportOutbox; online?: boolean; configured?: boolean } = {}) {
  const world = {
    clock: START,
    online: options.online ?? true,
    configured: options.configured ?? true,
    ids: 0,
    sent: [] as ReportPayload[],
    answers: [] as (SubmitOutcome | Error | Promise<SubmitOutcome>)[],
    timers: [] as { run: () => void; at: number; cancelled: boolean }[],
  };
  const outbox = options.outbox ?? createTemporaryMemoryOutbox();
  const queue = createReportQueue({
    outbox,
    api: {
      isConfigured: async () => world.configured,
      submit: async (payload) => {
        world.sent.push(payload);
        const answer = world.answers.shift() ?? { kind: "accepted", publishedCount: payload.candidates.length };
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    now: () => new Date(world.clock),
    newId: () => uuid((world.ids += 1)),
    isOnline: () => world.online,
    schedule: (run, delayMs) => {
      const timer = { run, at: world.clock + delayMs, cancelled: false };
      world.timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  /** Lets every pending promise finish. */
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const advance = async (ms: number) => {
    world.clock += ms;
    const due = world.timers.filter((t) => !t.cancelled && t.at <= world.clock);
    world.timers = world.timers.filter((t) => !due.includes(t));
    due.forEach((t) => t.run());
    await settle();
  };
  const liveTimers = () => world.timers.filter((t) => !t.cancelled);
  const only = () => {
    const { reports } = queue.getSnapshot();
    expect(reports).toHaveLength(1);
    return reports[0];
  };
  const submitNew = async (content: Partial<DraftContent> = {}) => {
    const id = queue.createDraft({ ...CONTENT, ...content });
    expect(await queue.confirm(id)).toBe(true);
    await settle();
    return id;
  };
  return { world, queue, outbox, settle, advance, only, submitNew, liveTimers };
}

const network: SubmitOutcome = { kind: "retry", reason: "network", retryAfterMs: null };

describe("report queue", () => {
  it("sends nothing before the person confirms", async () => {
    const { queue, world, settle } = setup();
    await queue.start();
    const id = queue.createDraft(CONTENT);
    queue.updateDraft(id, { text: "Туалет закрыт, проверил" });
    queue.wake();
    await settle();
    expect(world.sent).toEqual([]);
    expect(queue.getSnapshot().reports[0]).toMatchObject({ state: "draft", text: "Туалет закрыт, проверил" });
  });

  it("sends a confirmed report once", async () => {
    const { queue, world, submitNew, only, settle } = setup();
    await queue.start();
    const id = await submitNew();
    expect(only()).toMatchObject({ id, state: "synced", publishedCount: 1 });
    queue.wake();
    await settle();
    expect(world.sent).toHaveLength(1);
    expect(world.sent[0]).toMatchObject({ id, poiId: "charyn", createdAt: new Date(START).toISOString() });
  });

  it("repeats a lost answer with the same id and the same content", async () => {
    const { queue, world, submitNew, only, advance } = setup();
    await queue.start();
    world.answers = [new Error("socket closed"), network];
    await submitNew();
    expect(only()).toMatchObject({ state: "queued", attempts: 1, issue: "network" });
    await advance(5_000);
    expect(only()).toMatchObject({ state: "queued", attempts: 2 });
    await advance(5_000);
    expect(world.sent).toHaveLength(2);
    await advance(10_000);
    expect(only().state).toBe("synced");
    expect(world.sent).toHaveLength(3);
    expect(new Set(world.sent.map((payload) => JSON.stringify(payload))).size).toBe(1);
  });

  it("waits without a network and sends when it comes back", async () => {
    const { queue, world, submitNew, only, liveTimers, settle } = setup({ online: false });
    await queue.start();
    await submitNew();
    expect(only()).toMatchObject({ state: "queued", attempts: 0 });
    expect(world.sent).toEqual([]);
    expect(liveTimers()).toEqual([]);
    world.online = true;
    queue.wake();
    await settle();
    expect(only().state).toBe("synced");
  });

  it("does not wait out the pause when the app is in front again", async () => {
    const { queue, world, submitNew, only, settle, advance } = setup();
    await queue.start();
    world.answers = [network, network];
    await submitNew();
    await advance(5_000);
    expect(only().attempts).toBe(2);
    await advance(6_000); // the second pause is 15 s
    expect(world.sent).toHaveLength(2);
    queue.wake();
    await settle();
    expect(only().state).toBe("synced");
  });

  it("does not hammer the server on a burst of focus events", async () => {
    const { queue, world, submitNew, settle } = setup();
    await queue.start();
    world.answers = [network];
    await submitNew();
    for (let i = 0; i < 5; i += 1) queue.wake();
    await settle();
    expect(world.sent).toHaveLength(1);
  });

  it("keeps the pause the server asked for even after focus", async () => {
    const { queue, world, submitNew, only, settle, advance } = setup();
    await queue.start();
    world.answers = [{ kind: "retry", reason: "rate_limited", retryAfterMs: 60_000 }];
    await submitNew();
    await advance(30_000);
    queue.wake();
    await settle();
    expect(world.sent).toHaveLength(1);
    await advance(30_000);
    expect(only().state).toBe("synced");
  });

  it("asks the person after 400 and sends the corrected report with the same id", async () => {
    const { queue, world, submitNew, only, settle } = setup();
    await queue.start();
    world.answers = [{ kind: "refused", reason: "invalid", message: "Invalid request body" }];
    const id = await submitNew();
    expect(only()).toMatchObject({ state: "needs_confirmation", issue: "invalid", message: "Invalid request body" });
    queue.wake();
    await settle();
    expect(world.sent).toHaveLength(1);
    expect(await queue.edit(id)).toBe(id);
    queue.updateDraft(id, { text: "Туалет закрыт на ремонт" });
    expect(await queue.confirm(id)).toBe(true);
    await settle();
    expect(only().state).toBe("synced");
    expect(world.sent[1]).toMatchObject({ id, text: "Туалет закрыт на ремонт" });
  });

  it("takes a new id after 409 and forgets the old one", async () => {
    const { queue, world, submitNew, only, outbox, settle } = setup();
    await queue.start();
    world.answers = [{ kind: "refused", reason: "conflict", message: "" }];
    const id = await submitNew();
    const renewed = await queue.edit(id);
    expect(renewed).not.toBe(id);
    expect(only()).toMatchObject({ id: renewed, state: "draft" });
    expect((await outbox.list()).map((r) => r.id)).toEqual([renewed]);
    expect(await queue.confirm(renewed ?? "")).toBe(true);
    await settle();
    expect(only().state).toBe("synced");
  });

  it("keeps reports when no server is configured and uses no attempts", async () => {
    const { queue, world, submitNew, only, liveTimers, settle } = setup({ configured: false });
    await queue.start();
    await submitNew();
    queue.wake();
    await settle();
    expect(queue.getSnapshot().serverConfigured).toBe(false);
    expect(only()).toMatchObject({ state: "queued", attempts: 0 });
    expect(world.sent).toEqual([]);
    expect(liveTimers()).toEqual([]);
  });

  it("sends several reports oldest first, one at a time", async () => {
    const { queue, world, submitNew, advance } = setup({ online: false });
    await queue.start();
    const first = await submitNew({ text: "первый" });
    await advance(1_000);
    const second = await submitNew({ text: "второй" });
    world.online = true;
    queue.wake();
    await advance(0);
    expect(world.sent.map((p) => p.id)).toEqual([first, second]);
  });

  it("one report that must wait does not block the next", async () => {
    const { queue, world, submitNew, advance } = setup();
    await queue.start();
    world.answers = [network];
    const first = await submitNew({ text: "первый" });
    await advance(1_000);
    const second = await submitNew({ text: "второй" });
    expect(world.sent.map((p) => p.id)).toEqual([first, second]);
  });

  it("continues a report that was being sent when the app closed", async () => {
    const { queue: before, outbox, world } = setup();
    await before.start();
    let answer: (outcome: SubmitOutcome) => void = () => {};
    world.answers = [new Promise<SubmitOutcome>((resolve) => (answer = resolve))];
    const id = before.createDraft(CONTENT);
    await before.confirm(id);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await outbox.list())[0].state).toBe("sending");

    const after = setup({ outbox });
    await after.queue.start();
    await after.settle();
    expect(after.world.sent).toEqual([world.sent[0]]);
    expect(after.only()).toMatchObject({ id, state: "synced" });
    answer({ kind: "accepted", publishedCount: 1 });
  });

  it("gives up on a report whose events are out of date instead of sending it", async () => {
    const { queue, world, submitNew, only, advance, settle } = setup({ online: false });
    await queue.start();
    await submitNew();
    await advance(13 * 60 * 60_000);
    world.online = true;
    queue.wake();
    await settle();
    expect(only()).toMatchObject({ state: "failed", issue: "expired" });
    expect(world.sent).toEqual([]);
  });

  it("does not send a report that could not be stored", async () => {
    const memory = createTemporaryMemoryOutbox();
    let full = false;
    const outbox: ReportOutbox = { ...memory, put: (r) => (full ? Promise.reject(new Error("quota")) : memory.put(r)) };
    const { queue, world, only } = setup({ outbox });
    await queue.start();
    const id = queue.createDraft(CONTENT);
    full = true;
    await expect(queue.confirm(id)).rejects.toThrow("quota");
    expect(only().state).toBe("draft");
    expect(world.sent).toEqual([]);
  });

  it("shows the answer even when it could not be stored", async () => {
    const memory = createTemporaryMemoryOutbox();
    let full = false;
    const outbox: ReportOutbox = { ...memory, put: (r) => (full ? Promise.reject(new Error("quota")) : memory.put(r)) };
    const { queue, world, only, settle } = setup({ outbox });
    await queue.start();
    let answer: (outcome: SubmitOutcome) => void = () => {};
    world.answers = [new Promise<SubmitOutcome>((resolve) => (answer = resolve))];
    const id = queue.createDraft(CONTENT);
    await queue.confirm(id);
    await settle();
    full = true;
    answer({ kind: "accepted", publishedCount: 1 });
    await settle();
    expect(only().state).toBe("synced");
  });

  it("removes a report for good", async () => {
    const { queue, submitNew, outbox } = setup({ online: false });
    await queue.start();
    const id = await submitNew();
    await queue.discard(id);
    expect(queue.getSnapshot().reports).toEqual([]);
    expect(await outbox.list()).toEqual([]);
  });

  it("keeps stored reports next to ones made while they were being read", async () => {
    const stored = transition({ ...newDraft({ ...CONTENT, id: uuid(900) }) }, { type: "confirm", at: new Date(START).toISOString() }) as QueuedReport;
    const { queue } = setup({ outbox: createTemporaryMemoryOutbox([stored]), online: false });
    const loading = queue.start();
    queue.createDraft(CONTENT);
    await loading;
    expect(queue.getSnapshot().reports.map((r) => r.state)).toEqual(["draft", "queued"]);
  });

  it("gives React a stable snapshot between changes", async () => {
    const { queue } = setup();
    await queue.start();
    expect(queue.getSnapshot()).toBe(queue.getSnapshot());
    expect(queue.getServerSnapshot()).toBe(queue.getServerSnapshot());
  });
});
