import { describe, expect, it } from "vitest";
import { createDeviceEventStore } from "@/components/relay/device-event-store";
import { deviceKey, signOwn } from "@/components/relay/device-key";
import { RelayError, type RelayErrorCode } from "@/components/relay/relay-port";
import { signedRelay as codec } from "@/components/relay/signed-relay";
import { createDeviceKeyPair } from "@/domain/relay";
import type { TravelEvent } from "@/domain/types";

const event = (i: number): TravelEvent => ({
  id: `e${i}`,
  poiId: "charyn",
  type: "parking",
  severity: "warning",
  status: "unverified",
  confidence: 0.4,
  observedAt: "2026-11-26T06:30:00Z",
  expiresAt: "2026-11-26T08:30:00Z",
  source: "community",
  description: `Парковка забита, орын жоқ №${i}`,
});

const PAIR = await createDeviceKeyPair();
const EVENTS = await signOwn(Array.from({ length: 12 }, (_, i) => event(i)), PAIR);
const FRAMES = await codec.encodeRelay(EVENTS);

async function code(work: Promise<unknown>): Promise<RelayErrorCode | null> {
  try {
    await work;
    return null;
  } catch (error) {
    return error instanceof RelayError ? error.code : null;
  }
}

describe("signed relay behind the screen's port", () => {
  it("says it signs and gives back exactly what was sent", async () => {
    expect(codec.signed).toBe(true);
    expect(FRAMES.length).toBeGreaterThan(1);
    const decoder = codec.createRelayDecoder();
    FRAMES.toReversed().forEach((frame) => decoder.push(frame));
    expect(await decoder.result()).toEqual(EVENTS.toSorted((a, b) => (a.event.id < b.event.id ? -1 : 1)));
  });

  it("tells each frame apart: new, repeated, broken, not ours", () => {
    const decoder = codec.createRelayDecoder();
    expect(decoder.push(FRAMES[0]).outcome).toBe("added");
    expect(decoder.push(FRAMES[0]).outcome).toBe("duplicate");
    const broken = FRAMES[1].slice(0, -3) + (FRAMES[1].endsWith("AAA") ? "BBB" : "AAA");
    expect(decoder.push(broken).outcome).toBe("corrupted");
    expect(decoder.push("https://example.com").outcome).toBe("not_relay");
  });

  it("says which frames are still missing and finishes on the next round", () => {
    const decoder = codec.createRelayDecoder();
    FRAMES.forEach((frame, i) => i !== 1 && decoder.push(frame));
    const waiting = decoder.push(FRAMES[0]);
    expect(waiting).toMatchObject({ done: false, missing: [2], total: FRAMES.length, received: FRAMES.length - 1 });
    expect(decoder.push(FRAMES[1])).toMatchObject({ done: true, missing: [] });
  });

  it("refuses an unfinished transfer", async () => {
    const decoder = codec.createRelayDecoder();
    decoder.push(FRAMES[0]);
    expect(await code(decoder.result())).toBe("incomplete");
  });

  it("refuses a transfer whose events were changed after signing", async () => {
    const forged = EVENTS.map((one) => ({ ...one, event: { ...one.event, description: "Всё закрыто" } }));
    const decoder = codec.createRelayDecoder();
    (await codec.encodeRelay(forged)).forEach((frame) => decoder.push(frame));
    expect(await code(decoder.result())).toBe("invalid");
  });

  it("merges without counting hops: the incoming rules do that", () => {
    expect(codec.mergeRelay(EVENTS, EVENTS, "2026-11-26T07:00:00Z")).toEqual(codec.mergeRelay(EVENTS, [], "2026-11-26T07:00:00Z"));
    expect(codec.mergeRelay([], EVENTS, "2026-11-26T07:00:00Z").every((one) => one.hops === 0)).toBe(true);
  });

  it("keeps received events on the device and the key across calls", async () => {
    const store = createDeviceEventStore();
    await store.save(EVENTS.slice(0, 3));
    expect((await store.load()).map((one) => one.event.id).sort()).toEqual(["e0", "e1", "e2"]);
    await store.save(EVENTS.slice(1, 2));
    expect((await store.load()).map((one) => one.event.id)).toEqual(["e1"]);
    expect(await deviceKey()).toBe(await deviceKey());
  });
});
