/**
 * TEMPORARY client of the two report endpoints, until B's `src/lib/api.ts` (N5). Answers are validated
 * with the shared schemas; a page of a hotel Wi-Fi login that answers 200 is not a success.
 */
import type { z } from "zod";
import {
  ApiErrorSchema,
  ExtractResponseSchema,
  ReportResponseSchema,
  type EventCandidate,
  type ReportPayload,
} from "@/domain/contracts";
import { sessionRequestInit } from "./session";
import type { ServerTarget } from "./server-target";

export type SubmitOutcome =
  | { kind: "accepted"; publishedCount: number }
  /** The server understood and refused; repeating the same request cannot help. */
  | { kind: "refused"; reason: "invalid" | "conflict" | "unknown_place"; message: string }
  | { kind: "retry"; reason: "network" | "rate_limited" | "server"; retryAfterMs: number | null };

export type ExtractOutcome =
  | { kind: "ok"; candidates: EventCandidate[] }
  | { kind: "failed"; reason: "network" | "rate_limited" | "unavailable" | "refused" | "not_configured" | "cancelled" };

export type ReportApi = {
  /** False inside an APK built without a server address: nothing can be sent. */
  isConfigured(): Promise<boolean>;
  submit(payload: ReportPayload): Promise<SubmitOutcome>;
  extract(request: { poiId: string; text: string }, signal?: AbortSignal): Promise<ExtractOutcome>;
};

const SUBMIT_TIMEOUT_MS = 20_000;
/** The server itself may try its model twice. The screen has a button to stop waiting. */
const EXTRACT_TIMEOUT_MS = 30_000;

type Answer<T> =
  | { kind: "data"; data: T }
  | { kind: "http"; status: number; code: string | null; message: string; retryAfterMs: number | null }
  | { kind: "unreadable" }
  | { kind: "network" };

export function createReportApi(target: () => Promise<ServerTarget>, fetchImpl: typeof fetch = (...args) => fetch(...args)): ReportApi {
  const post = async <T>(
    base: string,
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<Answer<T>> => {
    const session = sessionRequestInit(base);
    const abort = new AbortController();
    const stop = () => abort.abort();
    const timer = setTimeout(stop, timeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
    try {
      const response = await fetchImpl(`${base}${path}`, {
        method: "POST",
        ...session,
        headers: { "Content-Type": "application/json", Accept: "application/json", ...session.headers },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
      const raw: unknown = await response.json().catch(() => undefined);
      if (response.ok) {
        const parsed = schema.safeParse(raw);
        return parsed.success ? { kind: "data", data: parsed.data } : { kind: "unreadable" };
      }
      const error = ApiErrorSchema.safeParse(raw);
      return {
        kind: "http",
        status: response.status,
        code: error.success ? error.data.error.code : null,
        message: error.success ? error.data.error.message : "",
        retryAfterMs: error.success ? retryAfter(error.data.error.details) : null,
      };
    } catch {
      return { kind: "network" };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  };

  return {
    isConfigured: async () => (await target()).configured,

    async submit(payload) {
      const server = await target();
      if (!server.configured) return { kind: "retry", reason: "server", retryAfterMs: null };
      const answer = await post(server.base, "/api/reports", payload, ReportResponseSchema, SUBMIT_TIMEOUT_MS);
      switch (answer.kind) {
        case "data":
          // An answer about another report proves nothing about this one.
          return answer.data.reportId === payload.id
            ? { kind: "accepted", publishedCount: answer.data.events.length }
            : { kind: "retry", reason: "server", retryAfterMs: null };
        case "network":
          return { kind: "retry", reason: "network", retryAfterMs: null };
        case "unreadable":
          return { kind: "retry", reason: "server", retryAfterMs: null };
        case "http":
          return classifySubmitError(answer);
      }
    },

    async extract(request, signal) {
      const server = await target();
      if (!server.configured) return { kind: "failed", reason: "not_configured" };
      const answer = await post(server.base, "/api/reports/extract", request, ExtractResponseSchema, EXTRACT_TIMEOUT_MS, signal);
      if (signal?.aborted) return { kind: "failed", reason: "cancelled" };
      switch (answer.kind) {
        case "data":
          return { kind: "ok", candidates: answer.data.events };
        case "network":
          return { kind: "failed", reason: "network" };
        case "unreadable":
          return { kind: "failed", reason: "unavailable" };
        case "http":
          if (answer.status === 429) return { kind: "failed", reason: "rate_limited" };
          return { kind: "failed", reason: answer.code !== null && answer.status < 500 ? "refused" : "unavailable" };
      }
    },
  };
}

/** 400 and 409 need the person; network errors, 429 and 5xx are tried again. */
export function classifySubmitError(answer: {
  status: number;
  code: string | null;
  message: string;
  retryAfterMs: number | null;
}): SubmitOutcome {
  const { status, code, message, retryAfterMs } = answer;
  if (status === 429) return { kind: "retry", reason: "rate_limited", retryAfterMs };
  if (status === 409) return { kind: "refused", reason: "conflict", message };
  if (status === 400 || status === 413 || status === 422) return { kind: "refused", reason: "invalid", message };
  // A 404 without our error envelope is some other server, not an unknown place.
  if (status === 404 && code !== null) return { kind: "refused", reason: "unknown_place", message };
  return { kind: "retry", reason: "server", retryAfterMs };
}

function retryAfter(details: unknown): number | null {
  if (typeof details !== "object" || details === null || !("retryAfterS" in details)) return null;
  const seconds = details.retryAfterS;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}
