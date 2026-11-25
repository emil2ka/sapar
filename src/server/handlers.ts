/**
 * Framework-free handlers for the AGENTS.md §10 API. Route files pass real dependencies;
 * tests pass fakes. Every response uses JSON and the error envelope on failure.
 */
import "server-only";
import { z } from "zod";
import {
  EventsResponseSchema,
  ExplainRequestSchema,
  ExtractRequestSchema,
  ReportPayloadSchema,
  type ExtractResponse,
} from "@/domain/contracts";
import { explainDiff } from "@/domain/explain";
import { extractCandidates, providerFromEnv, type ExtractionProvider } from "./ai";
import { clientIp, getSession, handle, HttpError, jsonError, readJson, sessionCookieHeader } from "./http";
import { getRegionPack } from "./pack";
import { createRateLimiter, type RateLimiter } from "./rate-limit";
import { createMemoryStore, createSupabaseStore, submitReport, type ReportStore } from "./reports";

export type ApiDeps = {
  provider: ExtractionProvider | null;
  store: ReportStore;
  now: () => Date;
  newId: () => string;
  limits: { extract: RateLimiter; reports: RateLimiter; read: RateLimiter };
  secureCookies: boolean;
};

const EVENTS_PAGE = 500;
const SINCE_OVERLAP_MS = 60_000;

export function handleExtract(request: Request, deps: ApiDeps): Promise<Response> {
  return handle(async () => {
    const session = getSession(request, deps.newId);
    const cookie = sessionCookieHeader(session, deps.secureCookies);
    limitOrThrow(deps.limits.extract, `${session.id}|${clientIp(request)}`, deps.now());
    const body = await readJson(request, ExtractRequestSchema, 8 * 1024);
    const poi = requirePack("almaty").pois.find((p) => p.id === body.poiId);
    if (!poi) throw new HttpError("not_found", `Unknown POI: ${body.poiId}`);

    const result = await extractCandidates(deps.provider, { poiName: poi.name, text: body.text });
    if (!result.ok) return jsonError(result.code, result.message, undefined, cookie);
    const response: ExtractResponse = { events: result.events };
    return Response.json(response, { headers: cookie });
  });
}

export function handleSubmitReport(request: Request, deps: ApiDeps): Promise<Response> {
  return handle(async () => {
    const session = getSession(request, deps.newId);
    const cookie = sessionCookieHeader(session, deps.secureCookies);
    limitOrThrow(deps.limits.reports, `${session.id}|${clientIp(request)}`, deps.now());
    const payload = await readJson(request, ReportPayloadSchema, 16 * 1024);
    const { status, body } = await submitReport({
      payload,
      sessionId: session.id,
      store: deps.store,
      pack: requirePack("almaty"),
      now: deps.now().toISOString(),
      newId: deps.newId,
    });
    return Response.json(body, { status, headers: { ...cookie, "X-Sapar-Store": deps.store.kind } });
  });
}

const EventsQuerySchema = z.object({
  region: z.string().min(1),
  since: z.iso.datetime({ offset: false }).optional(),
});

export function handleEvents(request: Request, deps: ApiDeps): Promise<Response> {
  return handle(async () => {
    limitOrThrow(deps.limits.read, clientIp(request), deps.now());
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const query = EventsQuerySchema.safeParse(params);
    if (!query.success) throw new HttpError("invalid_input", "Invalid query", query.error.issues.map((i) => i.message));
    requirePack(query.data.region);
    // serverTime is taken before reading so nothing inserted during the read is skipped next time.
    const serverTime = deps.now().toISOString();
    // Overlap guards against clock skew between this server and the database; clients merge by event id.
    const since = query.data.since ? new Date(Date.parse(query.data.since) - SINCE_OVERLAP_MS).toISOString() : undefined;
    const events = await deps.store.listLiveEvents({ now: serverTime, since, limit: EVENTS_PAGE });
    const body = EventsResponseSchema.parse({ events, serverTime });
    return Response.json(body, { headers: { "Cache-Control": "no-store", "X-Sapar-Store": deps.store.kind } });
  });
}

export function handleExplain(request: Request, deps: ApiDeps): Promise<Response> {
  return handle(async () => {
    limitOrThrow(deps.limits.read, clientIp(request), deps.now());
    const body = await readJson(request, ExplainRequestSchema, 16 * 1024);
    const pack = requirePack("almaty");
    const names = (id: string) => pack.pois.find((p) => p.id === id)?.name ?? id;
    return Response.json({ text: explainDiff(body.diff, body.reasonCodes, names, body.locale) });
  });
}

function limitOrThrow(limiter: RateLimiter, key: string, now: Date) {
  const result = limiter.check(key, now.getTime());
  if (!result.ok) throw new HttpError("rate_limited", "Too many requests", { retryAfterS: result.retryAfterS });
}

function requirePack(regionId: string) {
  const pack = getRegionPack(regionId);
  if (!pack) throw new HttpError("not_found", `Unknown region: ${regionId}`);
  return pack;
}

// ---- Default dependencies from the environment (one set per server instance) ----

let defaults: ApiDeps | null = null;

export function defaultDeps(): ApiDeps {
  if (defaults) return defaults;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  defaults = {
    provider: providerFromEnv(),
    // Without Supabase credentials reports stay in this instance's memory (local/demo only).
    store: url && key ? createSupabaseStore(url, key) : createMemoryStore(),
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    limits: {
      extract: createRateLimiter(10, 60_000),
      reports: createRateLimiter(20, 60_000),
      read: createRateLimiter(120, 60_000),
    },
    secureCookies: process.env.NODE_ENV === "production",
  };
  return defaults;
}
