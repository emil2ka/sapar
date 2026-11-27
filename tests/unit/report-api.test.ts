import { describe, expect, it, vi } from "vitest";
import { createReportApi } from "@/components/report/report-api";
import { resolveServerTarget, type ServerTarget } from "@/components/report/server-target";
import type { ReportPayload } from "@/domain/contracts";
import { communityEvent } from "@/domain/events";

const PAYLOAD: ReportPayload = {
  id: "0b8a5f7e-6f0d-4f7e-9c55-0f6f3c1a2b3c",
  poiId: "charyn",
  text: "Туалет закрыт",
  candidates: [{ type: "toilet", severity: "warning", description: "Туалет закрыт", waitMinutes: null, priceKzt: null }],
  createdAt: "2026-11-26T06:00:00.000Z",
};
const EVENT = communityEvent({ id: "e1", poiId: "charyn", candidate: PAYLOAD.candidates[0], reportedAt: PAYLOAD.createdAt, now: PAYLOAD.createdAt });
const SAME_ORIGIN: ServerTarget = { configured: true, base: "" };

function api(answer: () => Response | Promise<Response>, target: ServerTarget = SAME_ORIGIN) {
  const calls: { url: string; init: RequestInit }[] = [];
  const session = { id: "5f0c0d1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f", get: () => session.id, set: (id: string) => void (session.id = id) };
  const client = createReportApi(
    async () => target,
    async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return answer();
    },
    session,
  );
  return { client, calls, session };
}

const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

const error = (status: number, code: string, details?: unknown) =>
  Response.json({ error: { code, message: `about ${code}`, ...(details === undefined ? {} : { details }) } }, { status });

describe("resolveServerTarget", () => {
  it("uses the same origin on the website and nothing in the APK", () => {
    expect(resolveServerTarget(undefined, false)).toEqual({ configured: true, base: "" });
    expect(resolveServerTarget("  ", false)).toEqual({ configured: true, base: "" });
    expect(resolveServerTarget("", true)).toEqual({ configured: false });
  });

  it("uses the configured address in both, without a trailing slash", () => {
    expect(resolveServerTarget("https://sapar.example/", true)).toEqual({ configured: true, base: "https://sapar.example" });
    expect(resolveServerTarget("https://sapar.example", false)).toEqual({ configured: true, base: "https://sapar.example" });
  });

  it("does not call an address that is not http(s)", () => {
    expect(resolveServerTarget("sapar.example", true)).toEqual({ configured: false });
    expect(resolveServerTarget("javascript:alert(1)", false)).toEqual({ configured: false });
  });
});

describe("submit", () => {
  it("posts the payload as JSON with the session", async () => {
    const { client, calls } = api(() => Response.json({ reportId: PAYLOAD.id, events: [EVENT] }, { status: 201 }));
    expect(await client.submit(PAYLOAD)).toEqual({ kind: "accepted", publishedCount: 1 });
    expect(calls[0].url).toBe("/api/reports");
    expect(calls[0].init).toMatchObject({ method: "POST" });
    expect(header(calls[0].init, "X-Sapar-Session")).toBe("5f0c0d1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f");
    expect(JSON.parse(String(calls[0].init.body))).toEqual(PAYLOAD);
  });

  it("goes to the configured server with the session in a header, as the APK does", async () => {
    const { client, calls } = api(() => Response.json({ reportId: PAYLOAD.id, events: [] }), { configured: true, base: "https://sapar.example" });
    await client.submit(PAYLOAD);
    expect(calls[0].url).toBe("https://sapar.example/api/reports");
    expect(calls[0].init.credentials).toBe("omit");
    expect(header(calls[0].init, "X-Sapar-Session")).toBe("5f0c0d1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f");
  });

  it("keeps the session the server gives", async () => {
    const issued = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
    const answer = () => Response.json({ reportId: PAYLOAD.id, events: [] }, { headers: { "X-Sapar-Session": issued } });
    const { client, session } = api(answer);
    await client.submit(PAYLOAD);
    expect(session.id).toBe(issued);
  });

  it.each([
    [400, "invalid_input", { kind: "refused", reason: "invalid", message: "about invalid_input" }],
    [413, "payload_too_large", { kind: "refused", reason: "invalid", message: "about payload_too_large" }],
    [404, "not_found", { kind: "refused", reason: "unknown_place", message: "about not_found" }],
    [409, "conflict", { kind: "refused", reason: "conflict", message: "about conflict" }],
    [500, "internal", { kind: "retry", reason: "server", retryAfterMs: null }],
    [503, "provider_unavailable", { kind: "retry", reason: "server", retryAfterMs: null }],
  ] as const)("%i %s", async (status, code, expected) => {
    expect(await api(() => error(status, code)).client.submit(PAYLOAD)).toEqual(expected);
  });

  it("reads how long to wait after 429", async () => {
    const limited = api(() => error(429, "rate_limited", { retryAfterS: 12 }));
    expect(await limited.client.submit(PAYLOAD)).toEqual({ kind: "retry", reason: "rate_limited", retryAfterMs: 12_000 });
    const strange = api(() => error(429, "rate_limited", { retryAfterS: "soon" }));
    expect(await strange.client.submit(PAYLOAD)).toEqual({ kind: "retry", reason: "rate_limited", retryAfterMs: null });
  });

  it("treats a lost connection as a retry", async () => {
    const { client } = api(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await client.submit(PAYLOAD)).toEqual({ kind: "retry", reason: "network", retryAfterMs: null });
  });

  it("does not take a login page or another report's answer for success", async () => {
    const retry = { kind: "retry", reason: "server", retryAfterMs: null };
    expect(await api(() => new Response("<html>Wi-Fi</html>")).client.submit(PAYLOAD)).toEqual(retry);
    expect(await api(() => Response.json({ ok: true })).client.submit(PAYLOAD)).toEqual(retry);
    expect(await api(() => new Response("Not found", { status: 404 })).client.submit(PAYLOAD)).toEqual(retry);
    const other = api(() => Response.json({ reportId: "1c9b6a8f-7a1e-4a8f-8d66-1a7a4d2b3c4d", events: [] }));
    expect(await other.client.submit(PAYLOAD)).toEqual(retry);
  });

  it("never sends without a server", async () => {
    const { client, calls } = api(() => Response.json({}), { configured: false });
    expect(await client.isConfigured()).toBe(false);
    await client.submit(PAYLOAD);
    expect(await client.extract({ poiId: "charyn", text: "текст" })).toEqual({ kind: "failed", reason: "not_configured" });
    expect(calls).toEqual([]);
  });

  it("stops waiting after the limit", async () => {
    vi.useFakeTimers();
    try {
      const client = createReportApi(
        async () => SAME_ORIGIN,
        (_, init) =>
        new Promise((_resolve, reject) => {
          if (init?.signal?.aborted) reject(new Error("aborted"));
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
      );
      const outcome = client.submit(PAYLOAD);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await outcome).toEqual({ kind: "retry", reason: "network", retryAfterMs: null });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("extract", () => {
  const request = { poiId: "charyn", text: "Туалет закрыт" };

  it("returns validated candidates", async () => {
    const { client, calls } = api(() => Response.json({ events: PAYLOAD.candidates }));
    expect(await client.extract(request)).toEqual({ kind: "ok", candidates: PAYLOAD.candidates });
    expect(calls[0].url).toBe("/api/reports/extract");
  });

  it.each([
    [() => error(503, "provider_unavailable"), "unavailable"],
    [() => error(429, "rate_limited"), "rate_limited"],
    [() => error(404, "not_found"), "refused"],
    [() => Response.json({ events: [{ type: "flood" }] }), "unavailable"],
  ] as const)("failure %#", async (answer, reason) => {
    expect(await api(answer).client.extract(request)).toEqual({ kind: "failed", reason });
  });

  it("can be cancelled", async () => {
    const abort = new AbortController();
    const client = createReportApi(
      async () => SAME_ORIGIN,
      (_, init) =>
        new Promise((_resolve, reject) => {
          if (init?.signal?.aborted) reject(new Error("aborted"));
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const outcome = client.extract(request, abort.signal);
    await Promise.resolve();
    abort.abort();
    expect(await outcome).toEqual({ kind: "failed", reason: "cancelled" });
  });
});
