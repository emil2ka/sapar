import { describe, expect, it } from "vitest";
import { acceptIncoming, asUnverified, plainText, type IncomingContext } from "@/components/relay/incoming";
import { signOwn } from "@/components/relay/device-key";
import { ownEvents, prepareTransfer, selectOutgoing } from "@/components/relay/outgoing";
import { MAX_EVENTS, MAX_HOPS, RelayError, type RelayCodec, type SignedEvent } from "@/components/relay/relay-port";
import { createRelayState, MAX_STORED, type RelayEventStore } from "@/components/relay/relay-state";
import { signedRelay as codec } from "@/components/relay/signed-relay";
import { newDraft, transition, type QueuedReport, type ReportStep } from "@/components/report/report-state";
import { isEventActive } from "@/domain/events";
import { createDeviceKeyPair, verifySignedEvent } from "@/domain/relay";
import { TravelEventSchema } from "@/domain/schemas";

const NOW = "2026-11-26T07:00:00Z";

function item(id: string, patch: Partial<SignedEvent["event"]> = {}, hops = 0): SignedEvent {
  return {
    event: {
      id,
      poiId: "charyn",
      type: "parking",
      severity: "warning",
      status: "unverified",
      confidence: 0.4,
      observedAt: "2026-11-26T06:30:00Z",
      expiresAt: "2026-11-26T08:30:00Z",
      source: "community",
      description: "Парковка забита",
      ...patch,
    },
    polarity: "present",
    // Only the shape: the state and the rules below never check signatures, the decoder does.
    publicKey: "pk",
    signature: "sig",
    hops,
  };
}

const PAIR = createDeviceKeyPair();
const signed = async (events: SignedEvent[]) => (await signOwn(events.map((one) => one.event), await PAIR)).map((one, i) => ({ ...one, hops: events[i].hops }));

function memoryStore(initial: readonly SignedEvent[] = []): RelayEventStore {
  let rows = [...initial];
  return {
    persistent: false,
    load: async () => [...rows],
    save: async (events) => {
      rows = [...events];
    },
  };
}

const context = (patch: Partial<IncomingContext> = {}): IncomingContext => ({
  now: NOW,
  ownIds: new Set(),
  known: { poiIds: new Set(["charyn", "medeu"]), edgeIds: new Set(["almaty__charyn"]) },
  demoAllowed: false,
  ...patch,
});

describe("acceptIncoming", () => {
  it("accepts an ordinary event with one more hop", () => {
    expect(acceptIncoming([item("a", {}, 2)], context())).toEqual({ accepted: [item("a", {}, 3)], rejected: {} });
  });

  it("keeps what was signed as it came", () => {
    const [kept] = acceptIncoming([item("a", { description: "  Закрыто\n " }, 1)], context()).accepted;
    expect(kept).toEqual(item("a", { description: "  Закрыто\n " }, 2));
  });

  it("shows an event that claims to be official as an unverified traveler's report", () => {
    const claim = item("a", { type: "closure", status: "confirmed", source: "official", confidence: 1, severity: "critical", expiresAt: "2099-01-01T00:00:00Z" });
    const event = asUnverified(claim.event);
    expect(event).toMatchObject({ status: "unverified", source: "community", confidence: 0.4, expiresAt: "2026-11-26T12:30:00Z" });
    expect(TravelEventSchema.safeParse(event).success).toBe(true);
    expect(isEventActive(event, NOW)).toBe(true);
  });

  it("never raises a low confidence and never prolongs a short life", () => {
    expect(asUnverified(item("a", { confidence: 0.1, expiresAt: "2026-11-26T07:10:00Z" }).event)).toMatchObject({
      confidence: 0.1,
      expiresAt: "2026-11-26T07:10:00Z",
    });
  });

  it.each([
    ["expired", item("a", { expiresAt: NOW })],
    ["expired", item("a", { status: "expired" })],
    // Claims to live longer than its type allows: a signed event cannot be cut down, so it is refused.
    ["bad_time", item("a", { observedAt: "2026-11-26T04:00:00Z", expiresAt: "2026-11-27T00:00:00Z" })],
    ["bad_time", item("a", { expiresAt: "2099-01-01T00:00:00Z" })],
    ["too_many_hops", item("a", {}, MAX_HOPS)],
    ["unknown_place", item("a", { poiId: "atlantis" })],
    ["unknown_place", item("a", { poiId: undefined, edgeId: "a__b" })],
    ["unknown_place", item("a", { edgeId: "a__b" })],
    ["bad_time", item("a", { observedAt: "2026-11-26T09:00:00Z", expiresAt: "2026-11-26T11:00:00Z" })],
    ["empty_text", item("a", { description: "‮​" })],
    ["demo_off", item("a", { source: "demo" })],
    ["own", item("mine")],
  ] as const)("rejects: %s", (reason, event) => {
    expect(acceptIncoming([event], context({ ownIds: new Set(["mine"]) }))).toEqual({ accepted: [], rejected: { [reason]: 1 } });
  });

  it("takes the last allowed hop and a road section", () => {
    const { accepted } = acceptIncoming([item("a", {}, MAX_HOPS - 1), item("b", { poiId: undefined, edgeId: "almaty__charyn" })], context());
    expect(accepted.map((i) => i.hops)).toEqual([MAX_HOPS, 1]);
  });

  it("forgives a clock that is a few minutes ahead", () => {
    const ahead = item("a", { observedAt: "2026-11-26T07:05:00Z", expiresAt: "2026-11-26T09:05:00Z" });
    expect(acceptIncoming([ahead], context()).accepted).toHaveLength(1);
  });

  it("keeps a demo event a demo event", () => {
    const { accepted } = acceptIncoming([item("a", { source: "demo", status: "confirmed" })], context({ demoAllowed: true }));
    expect(asUnverified(accepted[0].event)).toMatchObject({ source: "demo", status: "unverified" });
  });

  it("is the same for every phone and every repeat", () => {
    const claim = item("a", { confidence: 1, description: "  Закрыто\n‮ " });
    const once = acceptIncoming([claim], context()).accepted;
    const twice = acceptIncoming([{ ...once[0], hops: claim.hops }], context()).accepted;
    expect(twice).toEqual(once);
  });
});

describe("plainText", () => {
  it.each([
    ["Туалет‮ткрыт", "Туалетткрыт"],
    ["строка\nвторая\t третья", "строка вторая третья"],
    ["нулевой​пробел", "нулевойпробел"],
    ["\u0000\u0007звонок", "звонок"],
    ["Қазақша «мәтін» — 40 ₸", "Қазақша «мәтін» — 40 ₸"],
    ["<b>жирный</b>", "<b>жирный</b>"],
  ])("%j → %j", (text, expected) => {
    expect(plainText(text)).toBe(expected);
  });
});

describe("outgoing events", () => {
  const candidate = { type: "parking", severity: "warning", description: "Парковка забита", waitMinutes: 40, priceKzt: null } as const;
  /** Report ids are UUIDs; the tests name them by one letter. */
  const uuid = (letter: string) => `00000000-0000-4000-8000-00000000000${letter}`;
  const report = (letter: string, demo: boolean, ...steps: ReportStep[]): QueuedReport =>
    steps.reduce<QueuedReport>(
      (r, step) => {
        const next = transition(r, step);
        if (next === null) throw new Error(`illegal: ${r.state} + ${step.type}`);
        return next;
      },
      newDraft({ id: uuid(letter), poiId: "charyn", text: "Парковка забита, ждали 40 минут", candidates: [candidate, { ...candidate, type: "toilet", waitMinutes: null }], demo }),
    );
  const CONFIRM: ReportStep = { type: "confirm", at: "2026-11-26T06:30:15.250Z" };
  const SEND: ReportStep = { type: "send", at: NOW };

  it("come from confirmed reports only", () => {
    const states = [
      report("a", false),
      report("b", false, CONFIRM),
      report("c", false, CONFIRM, SEND),
      report("d", false, CONFIRM, SEND, { type: "accepted", publishedCount: 2 }),
      report("e", false, CONFIRM, SEND, { type: "refused", reason: "invalid", message: "" }),
      report("f", false, CONFIRM, SEND, { type: "refused", reason: "conflict", message: "" }, { type: "edit", newId: uuid("0") }),
    ];
    expect(states.map((r) => r.state)).toEqual(["draft", "queued", "sending", "synced", "needs_confirmation", "draft"]);
    expect(ownEvents(states).map((event) => event.id)).toEqual(["b", "c", "d"].flatMap((l) => [`${uuid(l)}:0`, `${uuid(l)}:1`]));
  });

  it("are unverified and have a stable id", () => {
    const queued = report("b", false, CONFIRM);
    const [first] = ownEvents([queued]);
    expect(first).toMatchObject({ id: `${uuid("b")}:0`, status: "unverified", source: "community", confidence: 0.4, waitMinutes: 40, observedAt: "2026-11-26T06:30:15Z" });
    expect(TravelEventSchema.safeParse(first).success).toBe(true);
    expect(ownEvents([report("b", false, CONFIRM, SEND)])).toEqual(ownEvents([queued]));
  });

  it("are signed by this phone with no hops", async () => {
    const [first] = await signOwn(ownEvents([report("b", false, CONFIRM)]), await PAIR);
    expect(first).toMatchObject({ hops: 0, polarity: "present" });
    expect(await verifySignedEvent(first)).toBe(true);
    expect(await verifySignedEvent({ ...first, event: { ...first.event, description: "Другое" } })).toBe(false);
  });

  it("of a rehearsal are demo events", () => {
    expect(ownEvents([report("b", true, CONFIRM)]).map((event) => event.source)).toEqual(["demo", "demo"]);
  });

  it("never mix demo and real", () => {
    const own = [item("real"), item("demo", { source: "demo" })];
    const ids = (demo: boolean) => selectOutgoing(codec, own, [item("far", {}, 2)], NOW, demo).map((i) => i.event.id);
    expect(ids(false).sort()).toEqual(["far", "real"]);
    expect(ids(true)).toEqual(["demo"]);
  });

  it("leave out expired events and the ones at the hop limit, newest first", () => {
    const received = [
      item("old", { observedAt: "2026-11-26T06:00:00Z" }, 1),
      item("new", { observedAt: "2026-11-26T06:50:00Z" }, MAX_HOPS - 1),
      item("edge", {}, MAX_HOPS),
      item("gone", { expiresAt: NOW }, 1),
    ];
    expect(selectOutgoing(codec, [], received, NOW, false).map((i) => i.event.id)).toEqual(["new", "old"]);
  });

  it("fit into one transfer, and the rest is counted", async () => {
    const events = await signed(Array.from({ length: MAX_EVENTS + 3 }, (_, i) => item(`e${i}`)));
    const transfer = await prepareTransfer(codec, events);
    expect(transfer.sent).toHaveLength(MAX_EVENTS);
    expect(transfer.omitted).toBe(3);
    const decoder = codec.createRelayDecoder();
    transfer.frames.forEach((frame) => decoder.push(frame));
    expect(await decoder.result()).toHaveLength(MAX_EVENTS);
  });

  it("are cut down when they are too long", async () => {
    const small: Pick<RelayCodec, "encodeRelay"> = {
      encodeRelay: async (events) => {
        if (events.length > 4) throw new RelayError("too_large");
        return ["frame"];
      },
    };
    const transfer = await prepareTransfer({ ...codec, ...small }, Array.from({ length: 10 }, (_, i) => item(`e${i}`)));
    expect(transfer.sent.length).toBeLessThanOrEqual(4);
    expect(transfer.sent.length + transfer.omitted).toBe(10);
  });

  it("may be none", async () => {
    expect(await prepareTransfer(codec, [])).toEqual({ frames: [], sent: [], omitted: 0 });
  });

  it("do not hide another failure", async () => {
    const broken: RelayCodec = { ...codec, encodeRelay: () => Promise.reject(new RelayError("unsupported")) };
    await expect(prepareTransfer(broken, [item("a")])).rejects.toBeInstanceOf(RelayError);
  });
});

describe("received events", () => {
  const setup = (initial: SignedEvent[] = []) => {
    const store = memoryStore(initial);
    return { store, state: createRelayState(codec, store) };
  };

  it("are added once, however often they are scanned", async () => {
    const { state } = setup();
    expect(await state.receive([item("a"), item("b")], context())).toEqual({ added: 2, known: 0, rejected: {} });
    const before = state.getSnapshot().received;
    expect(await state.receive([item("b"), item("a")], context())).toEqual({ added: 0, known: 2, rejected: {} });
    expect(state.getSnapshot().received).toEqual(before);
  });

  it("do not depend on the order of meetings", async () => {
    const [first, second] = [setup().state, setup().state];
    const [a, b] = [[item("x", {}, 2), item("y")], [item("x", { description: "Иначе" }, 1), item("z")]];
    await first.receive(a, context());
    await first.receive(b, context());
    await second.receive(b, context());
    await second.receive(a, context());
    expect(first.getSnapshot().received).toEqual(second.getSnapshot().received);
  });

  it("go through three phones with a growing number of hops", async () => {
    const phones = [setup().state, setup().state, setup().state];
    let outgoing = await signed([item("a")]);
    const hops: number[] = [];
    for (const phone of phones) {
      const decoder = codec.createRelayDecoder();
      (await codec.encodeRelay(outgoing)).forEach((frame) => decoder.push(frame));
      await phone.receive(await decoder.result(), context());
      outgoing = selectOutgoing(codec, [], phone.getSnapshot().received, NOW, false);
      hops.push(outgoing[0].hops);
    }
    expect(hops).toEqual([1, 2, 3]);
  });

  it("keep demo apart from real", async () => {
    const { state, store } = setup();
    await state.receive([item("d", { source: "demo" })], context({ demoAllowed: true }));
    await state.receive([item("r")], context({ demoAllowed: true }));
    const view = state.getSnapshot();
    expect(view.demo.map((i) => i.event.id)).toEqual(["d"]);
    expect(view.received.map((i) => i.event.id)).toEqual(["r"]);
    const again = createRelayState(codec, store);
    await again.start();
    expect(again.getSnapshot().demo.every((i) => i.event.source === "demo")).toBe(true);
    expect(again.getSnapshot().received.some((i) => i.event.source === "demo")).toBe(false);
  });

  it("cannot become real by sharing an id with a demo event", async () => {
    const { state } = setup();
    await state.receive([item("same", { source: "demo" })], context({ demoAllowed: true }));
    await state.receive([item("same")], context({ demoAllowed: true }));
    expect(state.getSnapshot().demo[0].event.source).toBe("demo");
    expect(state.getSnapshot().received[0].event.source).toBe("community");
  });

  it("only take a real demo event as a demo event", async () => {
    const { state } = setup();
    await state.addDemo(item("fake"), NOW);
    expect(state.getSnapshot().demo).toEqual([]);
    await state.addDemo(item("d", { source: "demo" }), NOW);
    expect(state.getSnapshot().demo).toHaveLength(1);
    expect(state.getSnapshot().received).toEqual([]);
  });

  it("can be removed one by one and all together", async () => {
    const { state, store } = setup();
    await state.receive([item("a"), item("b")], context());
    await state.remove("a");
    expect(state.getSnapshot().received.map((i) => i.event.id)).toEqual(["b"]);
    await state.clear();
    expect(state.getSnapshot().received).toEqual([]);
    expect(await store.load()).toEqual([]);
  });

  it("are limited in number, newest kept", async () => {
    const { state } = setup();
    for (let batch = 0; batch < 12; batch += 1) {
      const minute = String(batch).padStart(2, "0");
      const events = Array.from({ length: MAX_EVENTS }, (_, i) => item(`b${batch}-${i}`, { observedAt: `2026-11-26T06:${minute}:00Z`, expiresAt: "2026-11-26T08:00:00Z" }));
      await state.receive(events, context());
    }
    const { received } = state.getSnapshot();
    expect(received).toHaveLength(MAX_STORED);
    expect(received.some((i) => i.event.id.startsWith("b0-"))).toBe(false);
    expect(received.some((i) => i.event.id.startsWith("b11-"))).toBe(true);
  });

  it("are not shown as saved when the phone refused to save them", async () => {
    const { store } = setup();
    const state = createRelayState(codec, { ...store, save: () => Promise.reject(new Error("quota")) });
    await expect(state.receive([item("a")], context())).rejects.toThrow("quota");
    expect(state.getSnapshot().received).toEqual([]);
  });
});
