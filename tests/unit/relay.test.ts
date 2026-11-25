import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";

import {
  MAX_RELAY_HOPS,
  RELAY_FRAME_DATA_CHARS,
  RELAY_FRAME_PREFIX,
  canonicalJson,
  crc32Hex,
  createDeviceKeyPair,
  createRelayDecoder,
  encodeRelay,
  evidenceFromRelay,
  exportPublicKey,
  joinRelay,
  mergeRelay,
  relayToTravelEvents,
  signEvent,
  verifyAndMergeRelay,
  verifySignedEvent,
  type SignedEvent,
} from "@/domain/relay";
import { fuseTrust } from "@/domain/trust";
import type { TravelEvent } from "@/domain/types";

const NOW = "2026-12-05T08:00:00.000Z";
const DESCRIPTIONS = [
  "Парковка у смотровой площадки переполнена, ждём около 40 минут",
  "Туалет на входе закрыт на ремонт",
  "Дорога после моста размыта, легковые разворачивают",
  "Очередь на въезд в парк, примерно 25 машин",
  "Цена входа выросла, кассир говорит про новый тариф",
];

function makeEvent(i: number, overrides: Partial<TravelEvent> = {}): TravelEvent {
  const types = ["parking", "toilet", "closure", "crowd", "price"] as const;
  return {
    id: `11111111-2222-4333-8444-${String(i).padStart(12, "0")}`,
    poiId: ["charyn", "kolsai", "issyk", "medeu", "big-almaty-lake"][i % 5],
    type: types[i % 5],
    severity: i % 3 === 0 ? "critical" : "warning",
    status: "unverified",
    confidence: 0.4,
    observedAt: "2026-12-05T07:30:00.000Z",
    expiresAt: "2026-12-05T13:30:00.000Z",
    source: "community",
    description: DESCRIPTIONS[i % DESCRIPTIONS.length],
    ...(i % 5 === 0 ? { waitMinutes: 40 } : {}),
    ...overrides,
  };
}

function shuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let state = seed;
  for (let i = out.length - 1; i > 0; i--) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

async function decodeAll(frames: string[]): Promise<SignedEvent[]> {
  const decoder = createRelayDecoder();
  for (const frame of frames) decoder.push(frame);
  return decoder.result();
}

let deviceA: CryptoKeyPair;
let deviceB: CryptoKeyPair;
let signed20: SignedEvent[];

beforeAll(async () => {
  deviceA = await createDeviceKeyPair();
  deviceB = await createDeviceKeyPair();
  signed20 = await Promise.all(Array.from({ length: 20 }, (_, i) => signEvent(makeEvent(i), "present", i % 2 ? deviceB : deviceA)));
});

describe("device keys and signatures", () => {
  it("creates a P-256 pair with a non-extractable private key and an exportable public key", async () => {
    expect(deviceA.privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("pkcs8", deviceA.privateKey)).rejects.toThrow();
    const spki = await exportPublicKey(deviceA);
    expect(spki).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(spki).not.toBe(await exportPublicKey(deviceB));
  });

  it("signs with hops 0 and verifies", async () => {
    const signed = await signEvent(makeEvent(1), "present", deviceA);
    expect(signed.hops).toBe(0);
    expect(signed.publicKey).toBe(await exportPublicKey(deviceA));
    expect(await verifySignedEvent(signed)).toBe(true);
  });

  it("canonical JSON ignores key order and undefined fields", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, "x"], c: undefined } })).toBe(canonicalJson({ a: { d: [1, "x"] }, b: 1 }));
  });

  it("rejects tampered content, signature, key, polarity and extra fields", async () => {
    const signed = await signEvent(makeEvent(2), "present", deviceA);
    const other = await signEvent(makeEvent(2), "present", deviceB);
    const flipped = signed.signature[10] === "A" ? "B" : "A";
    const tampered: unknown[] = [
      { ...signed, event: { ...signed.event, description: "Дорога открыта" } },
      { ...signed, event: { ...signed.event, expiresAt: "2026-12-31T00:00:00.000Z" } },
      { ...signed, event: { ...signed.event, status: "confirmed" } },
      { ...signed, polarity: "resolved" },
      { ...signed, signature: signed.signature.slice(0, 10) + flipped + signed.signature.slice(11) },
      { ...signed, publicKey: other.publicKey },
      { ...signed, event: { ...signed.event, extra: "smuggled" } },
      { ...signed, publicKey: "not-a-key" },
      { ...signed, hops: -1 },
      null,
      "SPR1",
    ];
    for (const item of tampered) expect(await verifySignedEvent(item)).toBe(false);
    // hops is not covered by the signature (relays increment it).
    expect(await verifySignedEvent({ ...signed, hops: 3 })).toBe(true);
  });

  it("refuses to sign events a relay may not carry", async () => {
    await expect(signEvent(makeEvent(3, { status: "confirmed" }), "present", deviceA)).rejects.toThrow(/unverified/);
    await expect(signEvent(makeEvent(3, { source: "official" }), "present", deviceA)).rejects.toThrow(/community/);
    await expect(signEvent(makeEvent(3, { polarity: "resolved" }), "present", deviceA)).rejects.toThrow(/polarity/);
  });
});

describe("QR frames", () => {
  it("round-trips 20 signed events through shuffled, duplicated frames", async () => {
    const frames = await encodeRelay(signed20);
    expect(frames.length).toBeGreaterThan(1);
    for (const frame of frames) {
      expect(frame.startsWith(`${RELAY_FRAME_PREFIX}|`)).toBe(true);
      expect(frame.length).toBeLessThanOrEqual(RELAY_FRAME_DATA_CHARS + 31);
    }
    const decoder = createRelayDecoder();
    let last = { received: 0, total: 0, done: false };
    for (const frame of shuffle([...frames, ...frames.slice(0, 3)], 7)) last = decoder.push(frame);
    expect(last).toEqual({ received: frames.length, total: frames.length, done: true });
    const decoded = await decoder.result();
    expect(decoded).toHaveLength(20);
    expect(new Set(decoded.map((s) => s.signature))).toEqual(new Set(signed20.map((s) => s.signature)));
  });

  it("is deterministic and independent of input order", async () => {
    expect(await encodeRelay(shuffle(signed20, 3))).toEqual(await encodeRelay(signed20));
  });

  it("encodes an empty set as one frame", async () => {
    const frames = await encodeRelay([]);
    expect(frames).toHaveLength(1);
    expect(await decodeAll(frames)).toEqual([]);
  });

  it("ignores bad CRC, foreign prefixes, malformed and foreign-message frames", async () => {
    const frames = await encodeRelay(signed20.slice(0, 10));
    const otherFrames = await encodeRelay(signed20.slice(10));
    const decoder = createRelayDecoder();
    const [, , , crc, data] = frames[0].split("|");
    const corrupted = frames[0].replace(`|${data}`, `|${data[0] === "A" ? "B" : "A"}${data.slice(1)}`);
    expect(crc32Hex(data)).toBe(crc);

    expect(decoder.push(corrupted)).toEqual({ received: 0, total: 0, done: false });
    expect(decoder.push(frames[0].replace("SPR1", "SPR2"))).toEqual({ received: 0, total: 0, done: false });
    expect(decoder.push("hello world")).toEqual({ received: 0, total: 0, done: false });
    expect(decoder.push(frames[0].replace(/\|1\//, "|0/")).received).toBe(0);
    decoder.push(frames[0]);
    expect(decoder.push(otherFrames[1]).received).toBe(1);
    await expect(decoder.result()).rejects.toThrow(/incomplete/);
    for (const frame of frames) decoder.push(frame);
    expect(await decoder.result()).toHaveLength(10);
  });

  it("drops only the tampered and invalid events inside a message", async () => {
    const good = signed20.slice(0, 5);
    const forged = { ...signed20[5], event: { ...signed20[5].event, severity: "info" as const } };
    const wrongKey = { ...signed20[6], publicKey: good[1].publicKey === signed20[6].publicKey ? good[0].publicKey : good[1].publicKey };
    const frames = await encodeRelay([...good, forged, wrongKey]);
    const decoded = await decodeAll(shuffle(frames, 11));
    expect(decoded.map((s) => s.signature).sort()).toEqual(good.map((s) => s.signature).sort());
  });
});

describe("merge (G-Set by event id + signer)", () => {
  const ids = ["e1", "e2", "e3"];
  const keys = ["kAAAA", "kBBBB", "kCCCC"];
  const times = ["2026-12-05T06:00:00.000Z", "2026-12-05T07:00:00.000Z"];
  const expiries = ["2026-12-05T07:59:59.000Z", NOW, "2026-12-05T12:00:00.000Z"];

  const arbSigned: fc.Arbitrary<SignedEvent> = fc
    .record({
      id: fc.constantFrom(...ids),
      key: fc.constantFrom(...keys),
      observedAt: fc.constantFrom(...times),
      expiresAt: fc.constantFrom(...expiries),
      hops: fc.integer({ min: 0, max: MAX_RELAY_HOPS + 2 }),
      signature: fc.constantFrom("sigA", "sigB", "sigC"),
      polarity: fc.constantFrom("present" as const, "resolved" as const),
    })
    .map((r) => ({
      event: { ...makeEvent(1), id: r.id, observedAt: r.observedAt, expiresAt: r.expiresAt },
      polarity: r.polarity,
      publicKey: r.key,
      signature: r.signature,
      hops: r.hops,
    }));
  const arbSet = fc.array(arbSigned, { maxLength: 12 });
  const entryKeys = (set: SignedEvent[]) => set.map((s) => `${s.event.id}/${s.publicKey}`);

  it("join is commutative, associative and idempotent", () => {
    fc.assert(
      fc.property(arbSet, arbSet, arbSet, (a, b, c) => {
        expect(joinRelay(a, b, NOW)).toEqual(joinRelay(b, a, NOW));
        expect(joinRelay(joinRelay(a, b, NOW), c, NOW)).toEqual(joinRelay(a, joinRelay(b, c, NOW), NOW));
        const ab = joinRelay(a, b, NOW);
        expect(joinRelay(ab, ab, NOW)).toEqual(ab);
        expect(joinRelay(ab, a, NOW)).toEqual(ab);
      }),
    );
  });

  it("mergeRelay is idempotent and the order of meetings does not matter", () => {
    fc.assert(
      fc.property(arbSet, arbSet, arbSet, (x, a, b) => {
        const once = mergeRelay(x, a, NOW);
        expect(mergeRelay(once, a, NOW)).toEqual(once);
        expect(mergeRelay(mergeRelay(x, a, NOW), b, NOW)).toEqual(mergeRelay(mergeRelay(x, b, NOW), a, NOW));
      }),
    );
  });

  it("mergeRelay yields the same entries whichever side is local (hops below the cap)", () => {
    const lowHops = fc.array(
      arbSigned.map((s) => ({ ...s, hops: s.hops % MAX_RELAY_HOPS })),
      { maxLength: 12 },
    );
    fc.assert(
      fc.property(lowHops, lowHops, (a, b) => {
        expect(entryKeys(mergeRelay(a, b, NOW))).toEqual(entryKeys(mergeRelay(b, a, NOW)));
      }),
    );
  });

  it("drops expired and over-hop events and increments incoming hops", () => {
    const base = { ...makeEvent(1), id: "e1" };
    const mk = (hops: number, expiresAt: string, key = "kAAAA"): SignedEvent => ({
      event: { ...base, expiresAt },
      polarity: "present",
      publicKey: key,
      signature: "sig",
      hops,
    });
    const future = "2026-12-05T12:00:00.000Z";
    expect(mergeRelay([], [mk(0, NOW)], NOW)).toEqual([]); // expiresAt <= now
    expect(mergeRelay([], [mk(MAX_RELAY_HOPS, future)], NOW)).toEqual([]); // becomes 9
    expect(mergeRelay([mk(MAX_RELAY_HOPS + 1, future)], [], NOW)).toEqual([]);
    expect(mergeRelay([], [mk(MAX_RELAY_HOPS - 1, future)], NOW)[0].hops).toBe(MAX_RELAY_HOPS);
    // Same entry seen locally at fewer hops wins.
    expect(mergeRelay([mk(2, future)], [mk(2, future)], NOW)[0].hops).toBe(2);
    // Different signers of the same event id are kept side by side.
    expect(mergeRelay([mk(0, future, "kAAAA")], [mk(0, future, "kBBBB")], NOW)).toHaveLength(2);
  });

  it("keeps a signer's latest observation for the same event id", () => {
    const early = { ...makeEvent(1), id: "e1", observedAt: "2026-12-05T06:00:00.000Z" };
    const late = { ...early, observedAt: "2026-12-05T07:00:00.000Z" };
    const a: SignedEvent = { event: early, polarity: "present", publicKey: "kAAAA", signature: "s1", hops: 0 };
    const b: SignedEvent = { event: late, polarity: "resolved", publicKey: "kAAAA", signature: "s2", hops: 3 };
    expect(joinRelay([a], [b], NOW)).toEqual([b]);
    expect(joinRelay([b], [a], NOW)).toEqual([b]);
  });

  it("verifyAndMergeRelay lets only verified events in", async () => {
    const forged = { ...signed20[0], event: { ...signed20[0].event, description: "Подделка" } };
    const merged = await verifyAndMergeRelay([], [signed20[1], forged, { junk: true }], NOW);
    expect(merged).toHaveLength(1);
    expect(merged[0].signature).toBe(signed20[1].signature);
    expect(merged[0].hops).toBe(1);
  });
});

describe("trust from relayed evidence", () => {
  it("counts each device key once, however many times it relays", async () => {
    const event = makeEvent(4);
    const fromA1 = await signEvent(event, "present", deviceA);
    const fromA2 = await signEvent({ ...event, observedAt: "2026-12-05T07:45:00.000Z" }, "present", deviceA);
    const fromB = await signEvent(event, "present", deviceB);

    const onlyA = fuseTrust(evidenceFromRelay([fromA1, fromA2, { ...fromA2, hops: 4 }]), event.type, NOW);
    expect(onlyA).toBe(fuseTrust(evidenceFromRelay([fromA2]), event.type, NOW));
    const aAndB = fuseTrust(evidenceFromRelay([fromA1, fromA2, fromB]), event.type, NOW);
    expect(aAndB).toBeGreaterThan(onlyA);
    expect(evidenceFromRelay([fromB])[0]).toEqual({
      eventId: event.id,
      sourceKey: fromB.publicKey,
      polarity: "present",
      observedAt: event.observedAt,
    });
  });

  it("relayToTravelEvents fuses signers, stays unverified, and resolved evidence lowers confidence", async () => {
    const event = makeEvent(2); // closure
    const a = await signEvent(event, "present", deviceA);
    const b = await signEvent({ ...event, observedAt: "2026-12-05T07:40:00.000Z" }, "present", deviceB);
    const [one] = relayToTravelEvents([a], NOW);
    const [two] = relayToTravelEvents([a, b], NOW);
    expect(one.status).toBe("unverified");
    expect(two.status).toBe("unverified");
    expect(two.observedAt).toBe(event.observedAt);
    expect(two.confidence).toBeGreaterThan(one.confidence);

    const resolvedB = await signEvent({ ...event, observedAt: "2026-12-05T07:40:00.000Z" }, "resolved", deviceB);
    const [disputed] = relayToTravelEvents([a, resolvedB], NOW);
    expect(disputed.confidence).toBeLessThan(one.confidence);
    expect(relayToTravelEvents([a], "2026-12-06T08:00:00.000Z")).toEqual([]);
  });
});
