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
import {
  clientIp,
  getSession,
  handle,
  HttpError,
  jsonError,
  parseAllowedOrigins,
  preflight,
  readJson,
  sessionHeaders,
  withCors,
  type Session,
} from "./http";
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
  /** CORS allowlist (Capacitor origins + CORS_ALLOWED_ORIGINS). Default: Capacitor origins only. */
  allowedOrigins?: readonly string[];
};

const originsOf = (deps: ApiDeps) => deps.allowedOrigins ?? parseAllowedOrigins(undefined);

/** Runs a handler with the error envelope and CORS headers on every response. */
function api(request: Request, deps: ApiDeps, fn: () => Promise<Response>): Promise<Response> {
  return handle(fn).then((response) => withCors(request, response, originsOf(deps)));
}

export function handleOptions(request: Request, deps: ApiDeps): Response {
  return preflight(request, originsOf(deps));
}

/**
 * KNOWLEDGE bug #3: the limit is ALWAYS keyed by client IP, so dropping or rotating the session cannot
 * bypass it; a presented session gets its own additional limit (several users behind one NAT still
 * share the IP budget, which is the safe side for a demo).
 */
function limitWrite(limiter: RateLimiter, request: Request, session: Session, now: Date) {
  limitOrThrow(limiter, `ip|${clientIp(request)}`, now);
  if (!session.isNew) limitOrThrow(limiter, `sid|${session.id}`, now);
}

const EVENTS_PAGE = 500;
const SINCE_OVERLAP_MS = 60_000;

export function handleExtract(request: Request, deps: ApiDeps): Promise<Response> {
  return api(request, deps, async () => {
    const session = getSession(request, deps.newId);
    const cookie = sessionHeaders(session, deps.secureCookies);
    limitWrite(deps.limits.extract, request, session, deps.now());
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
  return api(request, deps, async () => {
    const session = getSession(request, deps.newId);
    const cookie = sessionHeaders(session, deps.secureCookies);
    limitWrite(deps.limits.reports, request, session, deps.now());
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
  return api(request, deps, async () => {
    limitOrThrow(deps.limits.read, `ip|${clientIp(request)}`, deps.now());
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
  return api(request, deps, async () => {
    limitOrThrow(deps.limits.read, `ip|${clientIp(request)}`, deps.now());
    const body = await readJson(request, ExplainRequestSchema, 16 * 1024);
    const pack = requirePack("almaty");
    const names = (id: string) => pack.pois.find((p) => p.id === id)?.name ?? id;
    return Response.json({ text: explainDiff(body.diff, body.reasonCodes, names, body.locale) });
  });
}

/**
 * GET /api/packs/[region]: the bundled, validated RegionPack. Asset URLs inside it are absolute paths on
 * this origin. ETag = pack version; `If-None-Match` or `?version=` equal to it → 304.
 */
export function handlePack(request: Request, regionId: string, deps: ApiDeps): Promise<Response> {
  return api(request, deps, async () => {
    limitOrThrow(deps.limits.read, `ip|${clientIp(request)}`, deps.now());
    const pack = requirePack(regionId);
    const etag = `"${pack.version}"`;
    const headers = { ETag: etag, "Cache-Control": "public, max-age=300" };
    const version = new URL(request.url).searchParams.get("version");
    const ifNoneMatch = request.headers.get("if-none-match");
    if (version === pack.version || ifNoneMatch === etag) return new Response(null, { status: 304, headers });
    return Response.json(pack, { headers });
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
    allowedOrigins: parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS),
  };
  return defaults;
}
