import { describe, expect, it } from "vitest";
import { RegionPackSchema } from "@/domain/schemas";
import {
  handleEvents,
  handleExtract,
  handleOptions,
  handlePack,
  handleSubmitReport,
  type ApiDeps,
} from "@/server/handlers";
import { getSession, parseAllowedOrigins } from "@/server/http";
import { createRateLimiter } from "@/server/rate-limit";
import { createMemoryStore } from "@/server/reports";

const NOW = new Date("2026-12-05T06:00:00Z");
const SESSION = "33333333-3333-4333-8333-333333333333";
const OTHER = "44444444-4444-4444-8444-444444444444";
const ORIGINS = parseAllowedOrigins("https://sapar.example, https://staging.sapar.example/");

function deps(overrides: Partial<ApiDeps> = {}): ApiDeps {
  let n = 0;
  return {
    provider: null,
    store: createMemoryStore(),
    now: () => NOW,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    limits: {
      extract: createRateLimiter(100, 60_000),
      reports: createRateLimiter(100, 60_000),
      read: createRateLimiter(100, 60_000),
    },
    secureCookies: false,
    allowedOrigins: ORIGINS,
    ...overrides,
  };
}

function req(path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Request {
  return new Request(`http://localhost${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "Content-Type": "application/json", ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

const report = (id: string) => ({
  id,
  poiId: "charyn",
  text: "Очередь на парковку",
  candidates: [{ type: "parking", severity: "warning", description: "Очередь", waitMinutes: 20, priceKzt: null }],
  createdAt: "2026-12-05T05:30:00Z",
});

describe("session in X-Sapar-Session header", () => {
  it("header wins over cookie; invalid header falls back to cookie, then a new id", () => {
    const both = req("/x", { headers: { "x-sapar-session": SESSION.toUpperCase(), cookie: `sapar_sid=${OTHER}` } });
    expect(getSession(both)).toEqual({ id: SESSION, isNew: false, source: "header" });
    const badHeader = req("/x", { headers: { "x-sapar-session": "nope", cookie: `sapar_sid=${OTHER}` } });
    expect(getSession(badHeader)).toMatchObject({ id: OTHER, source: "cookie" });
    expect(getSession(req("/x"), () => "new-id")).toEqual({ id: "new-id", isNew: true, source: "new" });
  });

  it("a newly issued session is echoed in the response header (and cookie); a known one is not", async () => {
    const d = deps();
    const fresh = await handleSubmitReport(req("/api/reports", { body: report("6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1a91") }), d);
    expect(fresh.status).toBe(201);
    const issued = fresh.headers.get("x-sapar-session");
    expect(issued).toMatch(/^00000000-0000-4000-8000-/);
    expect(fresh.headers.get("set-cookie")).toContain(`sapar_sid=${issued}`);

    const known = await handleSubmitReport(
      req("/api/reports", { body: report("6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1a92"), headers: { "x-sapar-session": SESSION } }),
      d,
    );
    expect(known.headers.get("x-sapar-session")).toBeNull();
    expect(known.headers.get("set-cookie")).toBeNull();
  });

  it("idempotent resend with the same header session returns the stored result", async () => {
    const d = deps();
    const headers = { "x-sapar-session": SESSION };
    const body = report("6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1a93");
    const first = await handleSubmitReport(req("/api/reports", { body, headers }), d);
    const again = await handleSubmitReport(req("/api/reports", { body, headers }), d);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    const otherSession = await handleSubmitReport(req("/api/reports", { body, headers: { "x-sapar-session": OTHER } }), d);
    expect(otherSession.status).toBe(409);
  });
});

describe("CORS", () => {
  it("allowlist = Capacitor origins + env, exact match", () => {
    expect(ORIGINS).toEqual([
      "capacitor://localhost",
      "https://localhost",
      "http://localhost",
      "https://sapar.example",
      "https://staging.sapar.example",
    ]);
  });

  it("allowed origin gets CORS + exposed headers on success and on errors", async () => {
    for (const origin of ["capacitor://localhost", "https://localhost", "https://sapar.example"]) {
      const res = await handleEvents(req("/api/events?region=almaty", { headers: { origin } }), deps());
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
      expect(res.headers.get("access-control-expose-headers")).toContain("X-Sapar-Session");
      expect(res.headers.get("access-control-expose-headers")).toContain("X-Sapar-Store");
      expect(res.headers.get("vary")).toContain("Origin");
    }
    const error = await handleExtract(req("/api/reports/extract", { body: { poiId: "charyn", text: "x" }, headers: { origin: "https://localhost" } }), deps());
    expect(error.status).toBe(503);
    expect(error.headers.get("access-control-allow-origin")).toBe("https://localhost");
  });

  it("disallowed origin gets no CORS headers", async () => {
    const res = await handleEvents(req("/api/events?region=almaty", { headers: { origin: "https://evil.example" } }), deps());
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("OPTIONS preflight allows the session header for allowed origins only", () => {
    const ok = handleOptions(
      req("/api/reports", {
        method: "OPTIONS",
        headers: { origin: "capacitor://localhost", "access-control-request-headers": "content-type,x-sapar-session" },
      }),
      deps(),
    );
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-origin")).toBe("capacitor://localhost");
    expect(ok.headers.get("access-control-allow-headers")).toContain("X-Sapar-Session");
    expect(ok.headers.get("access-control-allow-methods")).toContain("POST");
    const denied = handleOptions(req("/api/reports", { method: "OPTIONS", headers: { origin: "https://evil.example" } }), deps());
    expect(denied.status).toBe(204);
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("rate limit keyed by IP (KNOWLEDGE bug #3)", () => {
  const extract = (d: ApiDeps, headers: Record<string, string>) =>
    handleExtract(req("/api/reports/extract", { body: { poiId: "charyn", text: "Очередь" }, headers }), d);

  it("requests without any session cannot bypass the limit", async () => {
    const d = deps({ limits: { ...deps().limits, extract: createRateLimiter(2, 60_000) } });
    const ip = { "x-forwarded-for": "10.0.0.1" };
    expect((await extract(d, ip)).status).toBe(503); // allowed (no provider → 503)
    expect((await extract(d, ip)).status).toBe(503);
    const blocked = await extract(d, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    // Rotating sessions from the same IP does not help either.
    expect((await extract(d, { ...ip, "x-sapar-session": OTHER })).status).toBe(429);
    // Another IP has its own budget.
    expect((await extract(d, { "x-forwarded-for": "10.0.0.2" })).status).toBe(503);
  });

  it("a session is an additional limit across IPs", async () => {
    const d = deps({ limits: { ...deps().limits, extract: createRateLimiter(1, 60_000) } });
    expect((await extract(d, { "x-forwarded-for": "10.0.0.3", "x-sapar-session": SESSION })).status).toBe(503);
    expect((await extract(d, { "x-forwarded-for": "10.0.0.4", "x-sapar-session": SESSION })).status).toBe(429);
  });

  it("report submission is limited the same way", async () => {
    const d = deps({ limits: { ...deps().limits, reports: createRateLimiter(1, 60_000) } });
    const ip = { "x-forwarded-for": "10.0.0.5" };
    expect((await handleSubmitReport(req("/api/reports", { body: report("6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1a94"), headers: ip }), d)).status).toBe(201);
    expect((await handleSubmitReport(req("/api/reports", { body: report("6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1a95"), headers: ip }), d)).status).toBe(429);
  });
});

describe("GET /api/packs/[region]", () => {
  it("returns the bundled valid pack with an ETag", async () => {
    const res = await handlePack(req("/api/packs/almaty"), "almaty", deps());
    expect(res.status).toBe(200);
    const pack = RegionPackSchema.parse(await res.json());
    expect(pack.regionId).toBe("almaty");
    expect(res.headers.get("etag")).toBe(`"${pack.version}"`);

    const byVersion = await handlePack(req(`/api/packs/almaty?version=${pack.version}`), "almaty", deps());
    expect(byVersion.status).toBe(304);
    const byEtag = await handlePack(req("/api/packs/almaty", { headers: { "if-none-match": `"${pack.version}"` } }), "almaty", deps());
    expect(byEtag.status).toBe(304);
    expect((await handlePack(req("/api/packs/almaty?version=old"), "almaty", deps())).status).toBe(200);
  });

  it("unknown region → 404 envelope", async () => {
    const res = await handlePack(req("/api/packs/atlantis"), "atlantis", deps());
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });
});
