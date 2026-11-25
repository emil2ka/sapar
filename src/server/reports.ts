/**
 * Report persistence and submission (AGENTS.md §10–11).
 *
 * - Client UUID = idempotency key. Same id + same session + same payload → the stored result.
 *   Same id with another session or a different payload → conflict.
 * - The server assigns event ids, status (unverified), source (community), confidence and TTL.
 * - Demo reports are stored with demo = true; their events never appear in live event reads.
 * - Supabase writes go through the server with the service role key only.
 */
import "server-only";
import { createHash } from "node:crypto";
import type { ReportPayload, ReportResponse } from "@/domain/contracts";
import { communityEvent } from "@/domain/events";
import type { RegionPack, TravelEvent } from "@/domain/types";
import { HttpError } from "./http";

export type StoredReport = {
  id: string;
  sessionId: string;
  poiId: string;
  body: string;
  createdAt: string;
  demo: boolean;
  payloadHash: string;
  events: TravelEvent[];
};

export interface ReportStore {
  readonly kind: "supabase" | "memory";
  findReport(id: string): Promise<StoredReport | null>;
  /** Atomic: report and its events are stored together or not at all. */
  insertReport(report: StoredReport): Promise<"inserted" | "conflict">;
  /** Non-demo, non-expired events received after `since` (server receive time), oldest first. */
  listLiveEvents(args: { now: string; since?: string; limit: number }): Promise<TravelEvent[]>;
}

export async function submitReport(args: {
  payload: ReportPayload;
  sessionId: string;
  store: ReportStore;
  pack: RegionPack;
  now: string;
  newId: () => string;
}): Promise<{ status: 200 | 201; body: ReportResponse }> {
  const { payload, sessionId, store } = args;
  if (!args.pack.pois.some((p) => p.id === payload.poiId)) {
    throw new HttpError("not_found", `Unknown POI: ${payload.poiId}`);
  }
  const payloadHash = hashPayload(payload);

  const resolveExisting = (existing: StoredReport) => {
    if (existing.sessionId !== sessionId || existing.payloadHash !== payloadHash) {
      throw new HttpError("conflict", "A different report already uses this id");
    }
    return { status: 200 as const, body: { reportId: existing.id, events: existing.events } };
  };

  const existing = await store.findReport(payload.id);
  if (existing) return resolveExisting(existing);

  const demo = payload.demo ?? false;
  const events = payload.candidates.map((candidate) =>
    communityEvent({ id: args.newId(), poiId: payload.poiId, candidate, reportedAt: payload.createdAt, now: args.now }),
  );
  const report: StoredReport = {
    id: payload.id,
    sessionId,
    poiId: payload.poiId,
    body: payload.text.trim(),
    createdAt: payload.createdAt,
    demo,
    payloadHash,
    events,
  };
  if ((await store.insertReport(report)) === "conflict") {
    const raced = await store.findReport(payload.id);
    if (raced) return resolveExisting(raced);
    throw new HttpError("conflict", "Report id conflict");
  }
  return { status: 201, body: { reportId: report.id, events } };
}

export function hashPayload(payload: ReportPayload): string {
  const canonical = JSON.stringify([
    payload.id,
    payload.poiId,
    payload.text.trim(),
    payload.createdAt,
    payload.demo ?? false,
    payload.candidates.map((c) => [c.type, c.severity, c.description, c.waitMinutes, c.priceKzt]),
  ]);
  return createHash("sha256").update(canonical).digest("hex");
}

// ---- In-memory store: local development and tests. Per instance, lost on restart. ----

export function createMemoryStore(): ReportStore {
  const reports = new Map<string, StoredReport>();
  const received: { event: TravelEvent; demo: boolean; receivedAt: string }[] = [];
  let clock = 0;
  return {
    kind: "memory",
    async findReport(id) {
      return reports.get(id) ?? null;
    },
    async insertReport(report) {
      if (reports.has(report.id)) return "conflict";
      reports.set(report.id, report);
      // Monotonic receive time so `since` paging is stable even within one millisecond.
      clock = Math.max(clock + 1, Date.now());
      const receivedAt = new Date(clock).toISOString();
      for (const event of report.events) received.push({ event, demo: report.demo, receivedAt });
      return "inserted";
    },
    async listLiveEvents({ now, since, limit }) {
      const nowMs = Date.parse(now);
      return received
        .filter((r) => !r.demo && r.event.status !== "expired" && Date.parse(r.event.expiresAt) > nowMs)
        .filter((r) => since === undefined || r.receivedAt > since)
        .slice(0, limit)
        .map((r) => r.event);
    },
  };
}

// ---- Supabase (PostgREST) store. Server-only: uses the service role key. ----

type EventRow = {
  id: string;
  poi_id: string | null;
  edge_id: string | null;
  type: TravelEvent["type"];
  severity: TravelEvent["severity"];
  status: TravelEvent["status"];
  confidence: number | string;
  source: TravelEvent["source"];
  description: string;
  observed_at: string;
  expires_at: string;
  wait_minutes: number | null;
  price_kzt: number | null;
};

type ReportRow = {
  id: string;
  session_id: string;
  poi_id: string;
  body: string;
  created_at: string;
  demo: boolean;
  payload_hash: string;
  events: EventRow[];
};

export function createSupabaseStore(url: string, serviceRoleKey: string, fetchImpl: typeof fetch = fetch): ReportStore {
  const base = `${url.replace(/\/$/, "")}/rest/v1`;
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const call = async (path: string, init?: RequestInit): Promise<unknown> => {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, { ...init, headers, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new HttpError("provider_unavailable", "Report storage unreachable");
    }
    if (!res.ok) throw new HttpError("provider_unavailable", `Report storage returned HTTP ${res.status}`);
    return res.json();
  };

  return {
    kind: "supabase",
    async findReport(id) {
      const rows = (await call(
        `/reports?id=eq.${encodeURIComponent(id)}&select=id,session_id,poi_id,body,created_at,demo,payload_hash,events(*)`,
      )) as ReportRow[];
      const row = rows[0];
      if (!row) return null;
      return {
        id: row.id,
        sessionId: row.session_id,
        poiId: row.poi_id,
        body: row.body,
        createdAt: row.created_at,
        demo: row.demo,
        payloadHash: row.payload_hash,
        events: row.events.map(fromEventRow),
      };
    },
    async insertReport(report) {
      const result = await call("/rpc/submit_report", {
        method: "POST",
        body: JSON.stringify({
          p_report: {
            id: report.id,
            session_id: report.sessionId,
            poi_id: report.poiId,
            body: report.body,
            created_at: report.createdAt,
            demo: report.demo,
            payload_hash: report.payloadHash,
          },
          p_events: report.events.map(toEventRow),
        }),
      });
      return result === "conflict" ? "conflict" : "inserted";
    },
    async listLiveEvents({ now, since, limit }) {
      const filters = [
        "select=*",
        "demo=is.false",
        "status=neq.expired",
        `expires_at=gt.${encodeURIComponent(now)}`,
        ...(since ? [`created_at=gt.${encodeURIComponent(since)}`] : []),
        "order=created_at.asc",
        `limit=${limit}`,
      ];
      const rows = (await call(`/events?${filters.join("&")}`)) as EventRow[];
      return rows.map(fromEventRow);
    },
  };
}

function toEventRow(event: TravelEvent): Omit<EventRow, "edge_id"> & { edge_id: string | null } {
  return {
    id: event.id,
    poi_id: event.poiId ?? null,
    edge_id: event.edgeId ?? null,
    type: event.type,
    severity: event.severity,
    status: event.status,
    confidence: event.confidence,
    source: event.source,
    description: event.description,
    observed_at: event.observedAt,
    expires_at: event.expiresAt,
    wait_minutes: event.waitMinutes ?? null,
    price_kzt: event.priceKzt ?? null,
  };
}

function fromEventRow(row: EventRow): TravelEvent {
  return {
    id: row.id,
    ...(row.poi_id !== null ? { poiId: row.poi_id } : {}),
    ...(row.edge_id !== null ? { edgeId: row.edge_id } : {}),
    type: row.type,
    severity: row.severity,
    status: row.status,
    confidence: Number(row.confidence),
    source: row.source,
    description: row.description,
    observedAt: toIsoUtc(row.observed_at),
    expiresAt: toIsoUtc(row.expires_at),
    ...(row.wait_minutes !== null ? { waitMinutes: row.wait_minutes } : {}),
    ...(row.price_kzt !== null ? { priceKzt: row.price_kzt } : {}),
  };
}

/** Postgres returns "2026-12-05T03:00:00+00:00"; the contract wants Z-suffixed UTC. */
function toIsoUtc(value: string): string {
  return `${new Date(value).toISOString().slice(0, 19)}Z`;
}
