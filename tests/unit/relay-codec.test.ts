import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { crc32Hex } from "@/components/relay/crc32";
import { MAX_EVENTS, RelayError, type RelayErrorCode, type SignedEvent } from "@/components/relay/relay-port";
import { temporaryUnsignedRelay as codec } from "@/components/relay/temporary-unsigned-relay";
import type { TravelEvent } from "@/domain/types";

function event(id: string, patch: Partial<TravelEvent> = {}): TravelEvent {
  return {
    id,
    poiId: "charyn",
    type: "parking",
    severity: "warning",
    status: "unverified",
    confidence: 0.4,
    observedAt: "2026-11-26T06:00:00Z",
    expiresAt: "2026-11-26T08:00:00Z",
    source: "community",
    description: `Парковка забита, ждали 40 минут (${id})`,
    waitMinutes: 40,
    ...patch,
  };
}

const item = (id: string, patch: Partial<TravelEvent> = {}, hops = 0): SignedEvent => ({
  event: event(id, patch),
  polarity: "present",
  publicKey: "",
  signature: "",
  hops,
});

/** mulberry32: a small deterministic generator, so a failure can be repeated. */
function generator(seed: number) {
  let a = seed;
  return (max: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % max;
  };
}

/** Text that does not compress well, so a transfer has many frames. */
const noise = (seed: number, length: number) => {
  const next = generator(seed);
  return Array.from({ length }, () => String.fromCharCode(0x430 + next(32))).join("");
};
const many = (count: number) => Array.from({ length: count }, (_, i) => item(`e${String(i).padStart(2, "0")}`, { description: noise(i, 300) }));

async function decode(frames: readonly string[]): Promise<SignedEvent[]> {
  const decoder = codec.createRelayDecoder();
  frames.forEach((frame) => decoder.push(frame));
  return decoder.result();
}

async function rejects(promise: Promise<unknown>, code: RelayErrorCode) {
  const error: unknown = await promise.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(RelayError);
  expect((error as RelayError).code).toBe(code);
}

/** Frames of any payload, the way an attacker could make them: all checksums are right. */
function forge(payload: unknown, raw = typeof payload === "string" ? payload : JSON.stringify(payload)): string[] {
  const text = deflateRawSync(Buffer.from(raw, "utf8")).toString("base64url");
  const parts = text.match(/.{1,320}/g) ?? [];
  const msg = crc32Hex(text);
  return parts.map((data, i) => {
    const part = `${i + 1}/${parts.length}`;
    return `SPR1|${msg}|${part}|${crc32Hex(`${msg}|${part}|${data}`)}|${data}`;
  });
}

function shuffled<T>(list: readonly T[], seed: number): T[] {
  const result = [...list];
  const next = generator(seed);
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = next(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

describe("crc32", () => {
  it("is the standard CRC-32", () => {
    expect(crc32Hex("123456789")).toBe("cbf43926");
    expect(crc32Hex("")).toBe("00000000");
  });
});

describe("encodeRelay", () => {
  it("makes frames of the planned envelope", async () => {
    const frames = await codec.encodeRelay([item("a"), item("b")]);
    frames.forEach((frame, i) => {
      expect(frame).toMatch(new RegExp(`^SPR1\\|[0-9a-f]{8}\\|${i + 1}/${frames.length}\\|[0-9a-f]{8}\\|[A-Za-z0-9_-]+$`));
      expect(frame.length).toBeLessThanOrEqual(360);
    });
  });

  it("gives the same frames for the same events in any order", async () => {
    const events = many(6);
    expect(await codec.encodeRelay(shuffled(events, 7))).toEqual(await codec.encodeRelay(events));
  });

  it("says that it has no signatures and carries none", async () => {
    expect(codec.signed).toBe(false);
    const [back] = await decode(await codec.encodeRelay([{ ...item("a"), publicKey: "key", signature: "sig" }]));
    expect(back).toMatchObject({ publicKey: "", signature: "" });
  });

  it("refuses nothing, too much, invalid events and a mix of demo and real", async () => {
    await rejects(codec.encodeRelay([]), "invalid");
    await rejects(codec.encodeRelay(many(MAX_EVENTS + 1)), "too_large");
    await rejects(codec.encodeRelay([item("a", { description: "" })]), "invalid");
    await rejects(codec.encodeRelay([item("a"), item("b", { source: "demo" })]), "invalid");
  });

  it("refuses what does not fit into the frames", async () => {
    const wide = (seed: number) => {
      const next = generator(seed);
      return Array.from({ length: 500 }, () => String.fromCharCode(0x4e00 + next(8000))).join("");
    };
    const heavy = Array.from({ length: MAX_EVENTS }, (_, i) => item(`e${i}`, { description: wide(i) }));
    await rejects(codec.encodeRelay(heavy), "too_large");
    expect((await codec.encodeRelay(heavy.slice(0, 8))).length).toBeLessThanOrEqual(64);
  });
});

describe("decoder", () => {
  it("returns exactly what was sent", async () => {
    const events = [item("a"), item("b", { type: "closure", priceKzt: 500 }, 3), { ...item("c"), polarity: "resolved" as const }];
    expect(await decode(await codec.encodeRelay(events))).toEqual(events);
  });

  it("keeps Kazakh and Russian letters", async () => {
    const description = "Тұрақ толып кетті, дәретхана жабық. Ёлка «қыс»";
    const [back] = await decode(await codec.encodeRelay([item("a", { description })]));
    expect(back.event.description).toBe(description);
  });

  it("collects frames in any order", async () => {
    const events = many(8);
    const frames = await codec.encodeRelay(events);
    expect(frames.length).toBeGreaterThan(5);
    for (const seed of [1, 2, 3, 4, 5]) expect(await decode(shuffled(frames, seed))).toEqual(events);
    expect(await decode([...frames].reverse())).toEqual(events);
  });

  it("ignores repeated frames and counts each once", async () => {
    const events = many(6);
    const frames = await codec.encodeRelay(events);
    const decoder = codec.createRelayDecoder();
    expect(decoder.push(frames[1])).toMatchObject({ received: 1, total: frames.length, done: false, outcome: "added" });
    expect(decoder.push(frames[1])).toMatchObject({ received: 1, outcome: "duplicate" });
    for (const frame of [...frames, ...frames]) decoder.push(frame);
    expect(decoder.push(frames[0])).toMatchObject({ received: frames.length, done: true, missing: [], outcome: "duplicate" });
    expect(await decoder.result()).toEqual(events);
  });

  it("says which frames are lost and finishes when they come on the next round", async () => {
    const events = many(6);
    const frames = await codec.encodeRelay(events);
    const decoder = codec.createRelayDecoder();
    frames.filter((_, i) => i !== 1 && i !== 3).forEach((frame) => decoder.push(frame));
    expect(decoder.push(frames[0])).toMatchObject({ done: false, missing: [2, 4] });
    await rejects(decoder.result(), "incomplete");
    decoder.push(frames[3]);
    expect(decoder.push(frames[1]).done).toBe(true);
    expect(await decoder.result()).toEqual(events);
  });

  it("rejects an empty decoder", async () => {
    await rejects(codec.createRelayDecoder().result(), "incomplete");
  });

  it("rejects every single changed character of a frame", async () => {
    const [frame, ...rest] = await codec.encodeRelay([item("a")]);
    expect(rest.length).toBeLessThanOrEqual(1);
    for (let i = 0; i < frame.length; i += 1) {
      const changed = `${frame.slice(0, i)}${frame[i] === "0" ? "1" : "0"}${frame.slice(i + 1)}`;
      const progress = codec.createRelayDecoder().push(changed);
      expect(["corrupted", "not_relay"], `character ${i}`).toContain(progress.outcome);
      expect(progress).toMatchObject({ received: 0, done: false });
    }
  });

  it("a corrupted frame does not spoil the transfer", async () => {
    const events = many(6);
    const frames = await codec.encodeRelay(events);
    const decoder = codec.createRelayDecoder();
    decoder.push(frames[0]);
    expect(decoder.push(`${frames[1].slice(0, -1)}!`)).toMatchObject({ outcome: "corrupted", received: 1, total: frames.length });
    expect(decoder.push(frames[1].slice(0, 40)).outcome).toBe("corrupted");
    frames.forEach((frame) => decoder.push(frame));
    expect(await decoder.result()).toEqual(events);
  });

  it.each([
    "https://example.com",
    "",
    "SPR2|00000000|1/1|00000000|AAAA",
    "spr1|00000000|1/1|00000000|AAAA",
  ])("does not take another QR code for a relay: %j", (text) => {
    expect(codec.createRelayDecoder().push(text)).toEqual({ received: 0, total: 0, done: false, outcome: "not_relay", missing: [] });
  });

  it.each([
    ["no frame number", "0/1"],
    ["number over the total", "3/2"],
    ["too many frames", "1/65"],
    ["three digits", "1/100"],
    ["negative", "-1/2"],
  ])("rejects %s even with a right checksum", (_, part) => {
    const data = "AAAA";
    const msg = "0123abcd";
    const progress = codec.createRelayDecoder().push(`SPR1|${msg}|${part}|${crc32Hex(`${msg}|${part}|${data}`)}|${data}`);
    expect(progress).toMatchObject({ outcome: "corrupted", total: 0 });
  });

  it("rejects an overlong frame", () => {
    expect(codec.createRelayDecoder().push(`SPR1|${"A".repeat(5000)}`).outcome).toBe("corrupted");
  });

  it("does not let one transfer overwrite another", async () => {
    const first = many(6);
    const second = many(7).map((i) => ({ ...i, event: { ...i.event, id: `x${i.event.id}` } }));
    const a = await codec.encodeRelay(first);
    const b = await codec.encodeRelay(second);
    const decoder = codec.createRelayDecoder();
    decoder.push(a[0]);
    b.slice(0, -1).forEach((frame) => decoder.push(frame));
    // The other phone is gone; the first transfer goes on from where it was.
    a.slice(1).forEach((frame) => decoder.push(frame));
    expect(await decoder.result()).toEqual(first);
  });

  it("remembers a limited number of transfers", async () => {
    const decoder = codec.createRelayDecoder();
    const long = await codec.encodeRelay(many(6));
    decoder.push(long[0]);
    for (let i = 0; i < 10; i += 1) decoder.push((await codec.encodeRelay([item(`other${i}`)]))[0]);
    // The first one was forgotten: it starts again.
    expect(decoder.push(long[1])).toMatchObject({ received: 1, outcome: "added" });
  });

  it("keeps the first of two contradicting frames", async () => {
    const [frame] = await codec.encodeRelay([item("a")]);
    const [, msg, part] = frame.split("|");
    const data = "AAAA";
    const decoder = codec.createRelayDecoder();
    decoder.push(frame);
    expect(decoder.push(`SPR1|${msg}|${part}|${crc32Hex(`${msg}|${part}|${data}`)}|${data}`).outcome).toBe("corrupted");
    const otherTotal = `1/${Number(part.split("/")[1]) + 1}`;
    expect(decoder.push(`SPR1|${msg}|${otherTotal}|${crc32Hex(`${msg}|${otherTotal}|${data}`)}|${data}`).outcome).toBe("corrupted");
  });
});

describe("untrusted content with right checksums", () => {
  const wire = (patch: Record<string, unknown> = {}) => ({
    v: "unsigned-0",
    demo: false,
    events: [{ event: event("a"), polarity: "present", hops: 0 }],
    ...patch,
  });

  it("the forging helper makes a transfer the decoder reads", async () => {
    expect(await decode(forge(wire()))).toEqual([item("a")]);
  });

  it.each([
    ["not JSON", "{", "damaged"],
    ["not an object", "[]", "invalid"],
    ["another version", JSON.stringify(wire({ v: "signed-1" })), "invalid"],
    ["an extra field", JSON.stringify(wire({ admin: true })), "invalid"],
    ["no events", JSON.stringify(wire({ events: [] })), "invalid"],
    ["a broken event", JSON.stringify(wire({ events: [{ event: { ...event("a"), type: "flood" }, polarity: "present", hops: 0 }] })), "invalid"],
    ["no place", JSON.stringify(wire({ events: [{ event: { ...event("a"), poiId: undefined }, polarity: "present", hops: 0 }] })), "invalid"],
    ["too many hops", JSON.stringify(wire({ events: [{ event: event("a"), polarity: "present", hops: 9 }] })), "invalid"],
    ["negative hops", JSON.stringify(wire({ events: [{ event: event("a"), polarity: "present", hops: -1 }] })), "invalid"],
    ["a long description", JSON.stringify(wire({ events: [{ event: event("a", { description: "x".repeat(501) }), polarity: "present", hops: 0 }] })), "invalid"],
    ["demo among real", JSON.stringify(wire({ events: [{ event: event("a", { source: "demo" }), polarity: "present", hops: 0 }] })), "invalid"],
    ["real among demo", JSON.stringify(wire({ demo: true })), "invalid"],
    [
      "too many events",
      JSON.stringify(wire({ events: Array.from({ length: MAX_EVENTS + 1 }, (_, i) => ({ event: event(`e${i}`, { description: "x" }), polarity: "present", hops: 0 })) })),
      "invalid",
    ],
  ] as const)("rejects %s", async (_, raw, code) => {
    await rejects(decode(forge(raw)), code);
  });

  it("stops unpacking a bomb", async () => {
    const frames = forge(" ".repeat(5_000_000));
    expect(frames.length).toBeLessThanOrEqual(64);
    await rejects(decode(frames), "too_large");
  });

  it("rejects bytes that are not a packed text", async () => {
    const text = "AAAAAAAAAAAA";
    const msg = crc32Hex(text);
    await rejects(decode([`SPR1|${msg}|1/1|${crc32Hex(`${msg}|1/1|${text}`)}|${text}`]), "damaged");
    const invalidUtf8 = deflateRawSync(Buffer.from([0xff, 0xfe, 0xfd])).toString("base64url");
    const id = crc32Hex(invalidUtf8);
    await rejects(decode([`SPR1|${id}|1/1|${crc32Hex(`${id}|1/1|${invalidUtf8}`)}|${invalidUtf8}`]), "damaged");
  });

  it("rejects a transfer put together from different ones", async () => {
    const a = forge(wire({ events: many(6).map((i) => ({ event: i.event, polarity: "present", hops: 0 })) }));
    const msg = a[0].split("|")[1];
    const data = "B".repeat(320);
    const part = `2/${a.length}`;
    const swapped = [a[0], `SPR1|${msg}|${part}|${crc32Hex(`${msg}|${part}|${data}`)}|${data}`, ...a.slice(2)];
    await rejects(decode(swapped), "damaged");
  });
});
