/** HTTP helpers for route handlers: error envelope (AGENTS.md §10), bounded JSON bodies, sessions. */
import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";

export type ErrorCode =
  | "invalid_input"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "provider_unavailable"
  | "extraction_failed"
  | "payload_too_large"
  | "internal";

const STATUS: Record<ErrorCode, number> = {
  invalid_input: 400,
  not_found: 404,
  conflict: 409,
  payload_too_large: 413,
  rate_limited: 429,
  internal: 500,
  provider_unavailable: 503,
  extraction_failed: 503,
};

export function jsonError(code: ErrorCode, message: string, details?: unknown, headers?: HeadersInit): Response {
  return Response.json(
    { error: details === undefined ? { code, message } : { code, message, details } },
    { status: STATUS[code], headers },
  );
}

export class HttpError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Reads and validates a JSON body no larger than `maxBytes`. Throws HttpError. */
export async function readJson<T>(request: Request, schema: z.ZodType<T>, maxBytes = 16 * 1024): Promise<T> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new HttpError("payload_too_large", `Body over ${maxBytes} bytes`);
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new HttpError("payload_too_large", `Body over ${maxBytes} bytes`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new HttpError("invalid_input", "Body is not valid JSON");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(
      "invalid_input",
      "Invalid request body",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  return parsed.data;
}

/** Runs a handler and turns HttpError / unexpected errors into the error envelope. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    // Let Next.js internal control-flow errors (e.g. prerender bail-out) through untouched.
    unstable_rethrow(error);
    if (error instanceof HttpError) {
      const retryAfterS = (error.details as { retryAfterS?: unknown } | undefined)?.retryAfterS;
      const headers = typeof retryAfterS === "number" ? { "Retry-After": String(retryAfterS) } : undefined;
      return jsonError(error.code, error.message, error.details, headers);
    }
    console.error("Unhandled API error", error instanceof Error ? error.message : "unknown");
    return jsonError("internal", "Internal error");
  }
}

// ---- Anonymous session (report ownership + rate limiting). Not an identity system. ----
//
// The APK runs on another origin (capacitor://localhost, https://localhost), where the HttpOnly cookie
// never arrives, so the session travels in the `X-Sapar-Session` header first; the cookie remains as a
// fallback for the same-origin web build. A newly issued id is echoed in the `X-Sapar-Session` response
// header (and Set-Cookie) so either kind of client can keep it.

export const SESSION_COOKIE = "sapar_sid";
export const SESSION_HEADER = "x-sapar-session";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type Session = { id: string; isNew: boolean; source: "header" | "cookie" | "new" };

export function getSession(request: Request, newId: () => string = () => crypto.randomUUID()): Session {
  const header = request.headers.get(SESSION_HEADER)?.trim();
  if (header && UUID_RE.test(header)) return { id: header.toLowerCase(), isNew: false, source: "header" };
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  const value = match?.slice(SESSION_COOKIE.length + 1);
  if (value && UUID_RE.test(value)) return { id: value.toLowerCase(), isNew: false, source: "cookie" };
  return { id: newId(), isNew: true, source: "new" };
}

/** Headers announcing a newly issued session (cookie for the web, header for the APK). */
export function sessionHeaders(session: Session, secure: boolean): Record<string, string> {
  if (!session.isNew) return {};
  const attrs = [`${SESSION_COOKIE}=${session.id}`, "Path=/api", "HttpOnly", "SameSite=Lax", "Max-Age=31536000"];
  if (secure) attrs.push("Secure");
  return { "Set-Cookie": attrs.join("; "), "X-Sapar-Session": session.id };
}

export function clientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

// ---- CORS (APK and other allowed origins) ----

/** Origins of the Capacitor WebView (Android uses https://localhost by default, iOS capacitor://localhost). */
export const CAPACITOR_ORIGINS = ["capacitor://localhost", "https://localhost", "http://localhost"] as const;

/** Allowlist = Capacitor origins + comma-separated `CORS_ALLOWED_ORIGINS`. Exact origin match only. */
export function parseAllowedOrigins(env: string | undefined): string[] {
  const extra = (env ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return [...new Set([...CAPACITOR_ORIGINS, ...extra])];
}

const CORS_BASE = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Sapar-Session, If-None-Match",
  "Access-Control-Expose-Headers": "X-Sapar-Session, X-Sapar-Store, ETag, Retry-After",
  "Access-Control-Max-Age": "600",
};

/** CORS headers for an allowed cross-origin request; empty for same-origin or disallowed origins. */
export function corsHeaders(request: Request, allowedOrigins: readonly string[]): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !allowedOrigins.includes(origin)) return {};
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin", ...CORS_BASE };
}

/** OPTIONS preflight: 204 with CORS headers for allowed origins, 204 without them otherwise (browser blocks). */
export function preflight(request: Request, allowedOrigins: readonly string[]): Response {
  return new Response(null, { status: 204, headers: { ...corsHeaders(request, allowedOrigins), Vary: "Origin" } });
}

/** Adds CORS headers to a finished response (success or error envelope). */
export function withCors(request: Request, response: Response, allowedOrigins: readonly string[]): Response {
  const headers = corsHeaders(request, allowedOrigins);
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}
