/**
 * The two report endpoints as the queue sees them, over B's API client (`src/lib/api.ts`, N5). The client
 * validates every answer (a hotel Wi-Fi login page that answers 200 is not a success) and carries the
 * session in the `X-Sapar-Session` header, which also reaches a server on another origin, as from the APK.
 * This file only sorts the failures into "try again" and "needs the person".
 */
import type { EventCandidate, ReportPayload } from "@/domain/contracts";
import { ApiError, createApiClient, sessionFromDb, type SessionStore } from "@/lib/api";
import { getDb } from "@/lib/idb";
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

export function createReportApi(
  target: () => Promise<ServerTarget>,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  session: SessionStore = deviceSession(),
): ReportApi {
  const client = (base: string, timeoutMs: number) => createApiClient({ baseUrl: base, fetch: fetchImpl, timeoutMs, session });

  return {
    isConfigured: async () => (await target()).configured,

    async submit(payload) {
      const server = await target();
      if (!server.configured) return { kind: "retry", reason: "server", retryAfterMs: null };
      try {
        const answer = await client(server.base, SUBMIT_TIMEOUT_MS).submitReport(payload);
        // An answer about another report proves nothing about this one.
        return answer.reportId === payload.id
          ? { kind: "accepted", publishedCount: answer.events.length }
          : { kind: "retry", reason: "server", retryAfterMs: null };
      } catch (error) {
        return submitFailure(error);
      }
    },

    async extract(request, signal) {
      const server = await target();
      if (!server.configured) return { kind: "failed", reason: "not_configured" };
      try {
        const answer = await client(server.base, EXTRACT_TIMEOUT_MS).extractReport(request, { signal });
        return { kind: "ok", candidates: answer.events };
      } catch (error) {
        if (signal?.aborted) return { kind: "failed", reason: "cancelled" };
        if (!(error instanceof ApiError)) return { kind: "failed", reason: "unavailable" };
        if (error.kind === "network" || error.kind === "timeout") return { kind: "failed", reason: "network" };
        if (error.kind === "http" && error.status === 429) return { kind: "failed", reason: "rate_limited" };
        return { kind: "failed", reason: error.kind === "http" && error.status < 500 && envelopeCode(error) !== null ? "refused" : "unavailable" };
      }
    },
  };
}

/** The session id lives in the device database, so a resend after a restart is the same session. */
function deviceSession(): SessionStore {
  let store: Promise<SessionStore> | null = null;
  const open = () => (store ??= getDb().then((db) => sessionFromDb(db)));
  return {
    get: async () => (await open()).get(),
    set: async (id) => (await open()).set(id),
  };
}

function submitFailure(error: unknown): SubmitOutcome {
  if (!(error instanceof ApiError) || error.kind === "invalid_response") return { kind: "retry", reason: "server", retryAfterMs: null };
  if (error.kind !== "http") return { kind: "retry", reason: "network", retryAfterMs: null };
  const seconds = error.retryAfterS;
  const code = envelopeCode(error);
  return classifySubmitError({
    status: error.status,
    code,
    message: code === null ? "" : error.message,
    retryAfterMs: typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null,
  });
}

/** The client names an answer without our error envelope `http_<status>`: then there is no code. */
function envelopeCode(error: ApiError): string | null {
  return error.code === `http_${error.status}` ? null : error.code;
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
