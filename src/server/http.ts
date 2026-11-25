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
    if (error instanceof HttpError) return jsonError(error.code, error.message, error.details);
    console.error("Unhandled API error", error instanceof Error ? error.message : "unknown");
    return jsonError("internal", "Internal error");
  }
}

// ---- Anonymous session (report ownership + rate limiting). Not an identity system. ----

export const SESSION_COOKIE = "sapar_sid";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type Session = { id: string; isNew: boolean };

export function getSession(request: Request, newId: () => string = () => crypto.randomUUID()): Session {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  const value = match?.slice(SESSION_COOKIE.length + 1);
  return value && UUID_RE.test(value) ? { id: value.toLowerCase(), isNew: false } : { id: newId(), isNew: true };
}

export function sessionCookieHeader(session: Session, secure: boolean): HeadersInit | undefined {
  if (!session.isNew) return undefined;
  const attrs = [`${SESSION_COOKIE}=${session.id}`, "Path=/api", "HttpOnly", "SameSite=Lax", "Max-Age=31536000"];
  if (secure) attrs.push("Secure");
  return { "Set-Cookie": attrs.join("; ") };
}

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
