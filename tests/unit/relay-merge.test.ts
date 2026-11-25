import { describe, expect, it } from "vitest";
import { mergeRelay } from "@/components/relay/merge";
import { MAX_HOPS, type SignedEvent } from "@/components/relay/relay-port";

const NOW = "2026-11-26T07:00:00Z";

function item(id: string, hops: number, patch: Partial<SignedEvent["event"]> = {}, polarity: SignedEvent["polarity"] = "present"): SignedEvent {
  return {
    event: {
      id,
      poiId: "charyn",
      type: "parking",
      severity: "warning",
      status: "unverified",
      confidence: 0.4,
      observedAt: "2026-11-26T06:00:00Z",
      expiresAt: "2026-11-26T08:00:00Z",
      source: "community",
      description: "Парковка забита",
      ...patch,
    },
    polarity,
    publicKey: "",
    signature: "",
    hops,
  };
}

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

/** Sets with the same ids in different versions, expired events and impossible hops. */
function randomSet(seed: number): SignedEvent[] {
  const next = generator(seed);
  return Array.from({ length: next(8) }, () =>
    item(
      `e${next(5)}`,
      next(11) - 1,
      {
        description: `версия ${next(3)}`,
        expiresAt: next(4) === 0 ? "2026-11-26T06:30:00Z" : "2026-11-26T08:00:00Z",
        status: next(6) === 0 ? "expired" : "unverified",
      },
      next(2) === 0 ? "present" : "resolved",
    ),
  );
}

const SETS = Array.from({ length: 60 }, (_, i) => randomSet(i * 7919 + 1));

describe("mergeRelay", () => {
  it("is commutative", () => {
    for (const a of SETS) for (const b of SETS.slice(0, 20)) expect(mergeRelay(a, b, NOW)).toEqual(mergeRelay(b, a, NOW));
  });

  it("is associative", () => {
    for (let i = 0; i + 2 < SETS.length; i += 1) {
      const [a, b, c] = [SETS[i], SETS[i + 1], SETS[i + 2]];
      expect(mergeRelay(mergeRelay(a, b, NOW), c, NOW)).toEqual(mergeRelay(a, mergeRelay(b, c, NOW), NOW));
    }
  });

  it("is idempotent", () => {
    for (const a of SETS) {
      const merged = mergeRelay(a, [], NOW);
      expect(mergeRelay(merged, merged, NOW)).toEqual(merged);
      expect(mergeRelay(merged, a, NOW)).toEqual(merged);
    }
  });

  it("does not depend on the order of events inside a set", () => {
    for (const a of SETS) expect(mergeRelay([...a].reverse(), [], NOW)).toEqual(mergeRelay(a, [], NOW));
  });

  it("does not change its arguments", () => {
    const [a, b] = [structuredClone(SETS[3]), structuredClone(SETS[4])];
    mergeRelay(a, b, NOW);
    expect([a, b]).toEqual([SETS[3], SETS[4]]);
  });

  it("drops expired events and more than 8 hops", () => {
    const kept = item("kept", MAX_HOPS);
    expect(
      mergeRelay(
        [kept, item("far", MAX_HOPS + 1), item("strange", 1.5), item("negative", -1)],
        [item("old", 1, { expiresAt: NOW }), item("marked", 1, { status: "expired" })],
        NOW,
      ),
    ).toEqual([kept]);
  });

  it("keeps the version with fewer hops, so this phone's own event stays", () => {
    const own = item("a", 0, { description: "своё" });
    expect(mergeRelay([own], [item("a", 1, { description: "чужое" })], NOW)).toEqual([own]);
    expect(mergeRelay([item("a", 4)], [item("a", 2)], NOW)).toEqual([item("a", 2)]);
  });

  it("treats a missing field and an undefined one alike", () => {
    const plain = item("a", 1);
    const same = item("a", 1, { waitMinutes: undefined });
    expect(mergeRelay([plain], [same], NOW)).toHaveLength(1);
    expect(mergeRelay([plain], [same], NOW)).toEqual(mergeRelay([same], [plain], NOW));
  });
});
