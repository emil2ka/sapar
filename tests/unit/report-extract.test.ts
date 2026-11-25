import { describe, expect, it } from "vitest";
import type { OfflineAiState } from "@/components/offline-ai/port";
import { extractCandidates, fromKeywords, type ExtractionDeps } from "@/components/report/extract-candidates";
import type { ExtractOutcome } from "@/components/report/report-api";
import { EventCandidateSchema } from "@/domain/contracts";

const REQUEST = { poiId: "charyn", text: "Парковка забита, ждали минут сорок, туалет закрыт" };
const SERVER_CANDIDATE = { type: "crowd", severity: "info", description: "Много людей", waitMinutes: null, priceKzt: null } as const;

function deps(options: { ai?: OfflineAiState; answer?: string | Error; server?: ExtractOutcome; online?: boolean }) {
  const calls = { device: [] as string[], server: 0 };
  const value: ExtractionDeps = {
    offlineAi: {
      status: async () => ({ state: options.ai ?? "unsupported", ramMb: null, freeMb: null }),
      extract: async (text) => {
        calls.device.push(text);
        if (options.answer instanceof Error) throw options.answer;
        return options.answer ?? "none";
      },
    },
    api: {
      extract: async () => {
        calls.server += 1;
        return options.server ?? { kind: "failed", reason: "unavailable" };
      },
    },
    isOnline: () => options.online ?? true,
  };
  return { value, calls };
}

describe("extractCandidates", () => {
  it("uses the phone's model first and does not call the server", async () => {
    const { value, calls } = deps({ ai: "ready", answer: "parking|w|p|40|-\ntoilet|w|p|-|-", server: { kind: "ok", candidates: [SERVER_CANDIDATE] } });
    const result = await extractCandidates(value, REQUEST);
    expect(result).toMatchObject({ source: "device", notes: [], resolved: [] });
    expect(result.candidates.map((c) => c.type)).toEqual(["parking", "toilet"]);
    expect(calls.server).toBe(0);
  });

  it("accepts that the model found nothing", async () => {
    const { value, calls } = deps({ ai: "ready", answer: "none" });
    expect(await extractCandidates(value, REQUEST)).toEqual({ source: "device", candidates: [], resolved: [], notes: [] });
    expect(calls.server).toBe(0);
  });

  it("keeps solved problems apart, because the contract cannot carry them", async () => {
    const { value } = deps({ ai: "ready", answer: "closure|w|r|-|-\ncrowd|i|p|-|-" });
    const result = await extractCandidates(value, { ...REQUEST, text: "Уже открыли, но людей много" });
    expect(result.candidates.map((c) => c.type)).toEqual(["crowd"]);
    expect(result.resolved.map((c) => c.type)).toEqual(["closure"]);
  });

  it("says when numbers were dropped and when the text was cut", async () => {
    const dropped = await extractCandidates(deps({ ai: "ready", answer: "parking|w|p|15|-" }).value, REQUEST);
    expect(dropped.notes).toEqual(["numbers_dropped"]);
    const cut = deps({ ai: "ready", answer: "none" });
    const long = await extractCandidates(cut.value, { ...REQUEST, text: "слово ".repeat(160) });
    expect(long.notes).toEqual(["device_cut"]);
    expect(cut.calls.device[0].length).toBeLessThanOrEqual(500);
  });

  it("drops a malformed answer as a whole and goes to the server", async () => {
    const { value } = deps({ ai: "ready", answer: "parking|w|p|40|-\nИ ещё туалет", server: { kind: "ok", candidates: [SERVER_CANDIDATE] } });
    expect(await extractCandidates(value, REQUEST)).toEqual({
      source: "server",
      candidates: [SERVER_CANDIDATE],
      resolved: [],
      notes: ["device_malformed"],
    });
  });

  it("goes down to keywords when the model and the server fail", async () => {
    const { value } = deps({ ai: "ready", answer: new Error("out of memory"), server: { kind: "failed", reason: "unavailable" } });
    const result = await extractCandidates(value, REQUEST);
    expect(result).toMatchObject({ source: "keywords", notes: ["device_failed", "server_failed"] });
    expect(result.candidates.map((c) => c.type)).toEqual(["parking", "toilet"]);
  });

  it.each([
    ["not_configured", "server_not_configured"],
    ["rate_limited", "server_limited"],
    ["network", "server_unreachable"],
    ["refused", "server_failed"],
  ] as const)("server %s → note %s", async (reason, note) => {
    expect((await extractCandidates(deps({ server: { kind: "failed", reason } }).value, REQUEST)).notes).toEqual([note]);
  });

  it.each(["unsupported", "absent", "downloading", "failed"] as const)("does not ask a model that is %s", async (ai) => {
    const { value, calls } = deps({ ai, server: { kind: "ok", candidates: [] } });
    expect((await extractCandidates(value, REQUEST)).source).toBe("server");
    expect(calls.device).toEqual([]);
  });

  it("makes no request without a network", async () => {
    const { value, calls } = deps({ online: false });
    expect(await extractCandidates(value, REQUEST)).toMatchObject({ source: "keywords", notes: ["offline"] });
    expect(calls.server).toBe(0);
  });

  it("stops waiting when the person asks", async () => {
    const abort = new AbortController();
    const { value } = deps({});
    const waiting: ExtractionDeps = {
      ...value,
      api: {
        extract: (_, signal) =>
          new Promise((resolve) => signal?.addEventListener("abort", () => resolve({ kind: "failed", reason: "cancelled" }))),
      },
    };
    const result = extractCandidates(waiting, REQUEST, abort.signal);
    setTimeout(() => abort.abort(), 0);
    expect(await result).toMatchObject({ source: "keywords", notes: ["cancelled"] });
  });

  it("survives a plugin that does not answer about its status", async () => {
    const { value } = deps({ online: false });
    const broken: ExtractionDeps = { ...value, offlineAi: { ...value.offlineAi, status: () => Promise.reject(new Error("no plugin")) } };
    expect((await extractCandidates(broken, REQUEST)).source).toBe("keywords");
  });
});

describe("fromKeywords", () => {
  it("suggests types only, with neutral defaults and the person's own words", () => {
    const { candidates } = fromKeywords("Вход 2000 тенге. Ждали 40 минут в очереди.");
    expect(candidates.map((c) => c.type)).toEqual(["price", "crowd"]);
    for (const candidate of candidates) {
      expect(candidate).toMatchObject({ severity: "warning", waitMinutes: null, priceKzt: null });
      expect(EventCandidateSchema.safeParse(candidate).success).toBe(true);
    }
    expect(candidates[0].description).toBe("Вход 2000 тенге.");
  });

  it("leaves the choice to the person when there are no hints", () => {
    expect(fromKeywords("Очень красиво")).toEqual({ source: "manual", candidates: [], resolved: [] });
  });
});
