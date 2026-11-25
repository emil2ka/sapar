/**
 * Typed network client for the AGENTS.md §10 API. Every success payload is validated with the shared
 * contract schemas; every failure is an `ApiError` (never fake data). Planning never goes through here.
 *
 * - `baseUrl`: "" (same origin, web build) or the remote API origin (APK, e.g. "https://sapar.example").
 * - Session: sends `X-Sapar-Session` from `session.get()`; a session id the server issues in the response
 *   header is handed to `session.set()`. `sessionFromDb(db)` keeps it in settings.apiSessionId and
 *   creates a UUID up front so parallel first requests share one session.
 */
import { z } from "zod";
import {
  ApiErrorSchema,
  EventsResponseSchema,
  ExplainResponseSchema,
  ExtractResponseSchema,
  ReportResponseSchema,
  type EventCandidate,
  type EventsResponse,
  type ExplainRequest,
  type ExtractRequest,
  type ReportPayload,
  type ReportResponse,
} from "@/domain/contracts";
import { RegionPackSchema } from "@/domain/schemas";
import type { RegionPack } from "@/domain/types";
import type { SaparDb } from "./db";

export const SESSION_HEADER = "X-Sapar-Session";

export type ApiErrorKind = "network" | "timeout" | "aborted" | "http" | "invalid_response";

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    /** Server error code (envelope), or the kind for non-HTTP failures. */
    readonly code: string,
    message: string,
    /** HTTP status; 0 when no response arrived. */
    readonly status: number = 0,
    readonly details?: unknown,
    readonly retryAfterS?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Worth retrying later: no response, timeout, rate limit, server/provider trouble, garbage (captive portal). */
  get transient(): boolean {
    if (this.kind === "network" || this.kind === "timeout" || this.kind === "invalid_response") return true;
    if (this.kind === "aborted") return false;
    return this.status === 429 || this.status >= 500;
  }

  /** The server answered (so the network is up), whatever the status. */
  get reachedServer(): boolean {
    return this.kind === "http" || this.kind === "invalid_response";
  }
}

export type SessionStore = {
  get(): Promise<string | undefined> | string | undefined;
  set(id: string): Promise<void> | void;
};

export type ApiClientOptions = {
  /** "" = same origin. No trailing slash needed. */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Per-request timeout. Default 10 s (extraction may call a model). */
  timeoutMs?: number;
  session?: SessionStore;
};

export type RequestOptions = { signal?: AbortSignal };

export type PackFetchResult = { status: "ok"; pack: RegionPack } | { status: "not_modified" };

export interface ApiClient {
  extractReport(body: ExtractRequest, options?: RequestOptions): Promise<{ events: EventCandidate[] }>;
  /** 201 new / 200 duplicate of the same UUID: both resolve with the stored result. */
  submitReport(payload: ReportPayload, options?: RequestOptions): Promise<ReportResponse>;
  getEvents(query: { region: string; since?: string }, options?: RequestOptions): Promise<EventsResponse>;
  explain(body: ExplainRequest, options?: RequestOptions): Promise<{ text: string }>;
  /** Pass the version you have to get `not_modified` instead of the full pack. */
  getPack(region: string, query?: { version?: string }, options?: RequestOptions): Promise<PackFetchResult>;
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const base = (options.baseUrl ?? "").replace(/\/+$/, "");
  const fetchImpl = options.fetch ?? ((...args: Parameters<typeof fetch>) => globalThis.fetch(...args));
  const timeoutMs = options.timeoutMs ?? 10_000;

  async function request<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown; headers?: Record<string, string> },
    schema: z.ZodType<T> | null,
    requestOptions: RequestOptions = {},
    allowNotModified = false,
  ): Promise<T | "not_modified"> {
    const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    const sessionId = await options.session?.get();
    if (sessionId) headers[SESSION_HEADER] = sessionId;

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    requestOptions.signal?.addEventListener("abort", onAbort, { once: true });
    if (requestOptions.signal?.aborted) controller.abort();

    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: init.method,
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
        cache: "no-store",
        // The session travels in the header; cookies are only a same-origin fallback.
        credentials: base ? "omit" : "same-origin",
      });
    } catch (error) {
      if (timedOut) throw new ApiError("timeout", "timeout", `Нет ответа за ${timeoutMs} мс`);
      if (requestOptions.signal?.aborted) throw new ApiError("aborted", "aborted", "Запрос отменён");
      throw new ApiError("network", "network", "Нет связи с сервером", 0, error instanceof Error ? error.message : undefined);
    } finally {
      clearTimeout(timer);
      requestOptions.signal?.removeEventListener("abort", onAbort);
    }

    const issued = response.headers.get(SESSION_HEADER);
    if (issued && issued !== sessionId) await options.session?.set(issued);

    if (allowNotModified && response.status === 304) return "not_modified";

    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      if (timedOut) throw new ApiError("timeout", "timeout", `Нет ответа за ${timeoutMs} мс`);
      throw new ApiError("invalid_response", "invalid_response", `Ответ ${response.status} не JSON`, response.status);
    }

    if (!response.ok) {
      const envelope = ApiErrorSchema.safeParse(raw);
      const retryHeader = Number(response.headers.get("Retry-After"));
      const details = envelope.success ? envelope.data.error.details : undefined;
      const retryDetail = (details as { retryAfterS?: unknown } | undefined)?.retryAfterS;
      const retryAfterS = typeof retryDetail === "number" ? retryDetail : Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : undefined;
      if (!envelope.success) {
        throw new ApiError("http", `http_${response.status}`, `HTTP ${response.status}`, response.status, undefined, retryAfterS);
      }
      throw new ApiError("http", envelope.data.error.code, envelope.data.error.message, response.status, details, retryAfterS);
    }

    if (!schema) return raw as T;
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        "invalid_response",
        "invalid_response",
        "Ответ сервера не соответствует контракту",
        response.status,
        parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`),
      );
    }
    return parsed.data;
  }

  const value = <T>(result: T | "not_modified"): T => {
    if (result === "not_modified") throw new ApiError("invalid_response", "invalid_response", "Неожиданный 304");
    return result;
  };

  return {
    extractReport: async (body, o) =>
      value(await request("/api/reports/extract", { method: "POST", body }, ExtractResponseSchema, o)),
    submitReport: async (payload, o) => value(await request("/api/reports", { method: "POST", body: payload }, ReportResponseSchema, o)),
    getEvents: async ({ region, since }, o) => {
      const params = new URLSearchParams({ region });
      if (since) params.set("since", since);
      return value(await request(`/api/events?${params}`, { method: "GET" }, EventsResponseSchema, o));
    },
    explain: async (body, o) => value(await request("/api/explain", { method: "POST", body }, ExplainResponseSchema, o)),
    getPack: async (region, query = {}, o) => {
      const params = query.version ? `?${new URLSearchParams({ version: query.version })}` : "";
      const result = await request(
        `/api/packs/${encodeURIComponent(region)}${params}`,
        { method: "GET" },
        RegionPackSchema,
        o,
        true,
      );
      return result === "not_modified" ? { status: "not_modified" } : { status: "ok", pack: result };
    },
  };
}

/** Session id kept in the db settings; a UUID is created on first use. */
export function sessionFromDb(db: SaparDb, newId: () => string = () => crypto.randomUUID()): SessionStore {
  let pending: Promise<string> | null = null;
  return {
    get() {
      pending ??= (async () => {
        const existing = await db.getSetting("apiSessionId");
        if (existing) return existing;
        const id = newId();
        await db.setSetting("apiSessionId", id);
        return id;
      })();
      return pending;
    },
    async set(id) {
      pending = Promise.resolve(id);
      await db.setSetting("apiSessionId", id);
    },
  };
}
