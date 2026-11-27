/**
 * Reports kept on the device (AGENTS.md §11). One list in B's settings store under `ui.reportOutbox`,
 * written whole on every change and one change at a time, so a report stored before sending survives a
 * crash or a restart of the app. Rows that cannot be read are dropped on reading.
 */
import { z } from "zod";
import { EventCandidateSchema } from "@/domain/contracts";
import { getDb } from "@/lib/idb";
import type { ReportOutbox } from "./outbox-port";
import type { QueuedReport } from "./report-state";

const KEY = "ui.reportOutbox";

const when = z.string().nullable();

const QueuedReportSchema = z.object({
  id: z.string().min(1),
  state: z.enum(["draft", "queued", "sending", "needs_confirmation", "synced", "failed"]),
  poiId: z.string(),
  text: z.string(),
  candidates: z.array(EventCandidateSchema),
  demo: z.boolean(),
  createdAt: when,
  attempts: z.number().int().nonnegative(),
  lastAttemptAt: when,
  nextAttemptAt: when,
  issue: z.enum(["network", "rate_limited", "server", "invalid", "conflict", "unknown_place", "expired", "too_many_attempts"]).nullable(),
  message: z.string().nullable(),
  publishedCount: z.number().int().nonnegative().nullable(),
}) satisfies z.ZodType<QueuedReport>;

export function createDeviceOutbox(): ReportOutbox {
  let last: Promise<unknown> = Promise.resolve();

  const read = async (): Promise<QueuedReport[]> => {
    const raw = await (await getDb()).getSetting(KEY);
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((row) => {
      const parsed = QueuedReportSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
  };

  const write = (change: (rows: QueuedReport[]) => QueuedReport[]): Promise<void> => {
    const next = last.then(async () => {
      const db = await getDb();
      await db.setSetting(KEY, change(await read()));
    });
    last = next.catch(() => undefined);
    return next;
  };

  /** Inserts, or replaces in place, so the list keeps its order. */
  const upsert = (rows: QueuedReport[], report: QueuedReport) =>
    rows.some((row) => row.id === report.id) ? rows.map((row) => (row.id === report.id ? report : row)) : [...rows, report];

  return {
    persistent: true,
    list: () => last.then(read),
    put: (report) => write((rows) => upsert(rows, report)),
    replace: (oldId, report) => write((rows) => upsert(rows.filter((row) => row.id !== oldId), report)),
    remove: (id) => write((rows) => rows.filter((row) => row.id !== id)),
  };
}
