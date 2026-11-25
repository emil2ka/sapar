/**
 * Storage port of the report queue (AGENTS.md §11: `reports` and `outbox`). N4/N5 (B): implement it over
 * IndexedDB. Rules for an adapter:
 * - `put` inserts or replaces by id and resolves only after the write is durable: a report is sent only
 *   after it is stored, so it survives a crash in the middle;
 * - `replace` removes `oldId` and writes the report in one transaction (the id changes after a 409);
 * - `list` validates rows and drops the ones it cannot read.
 */
import type { QueuedReport } from "./report-state";

export interface ReportOutbox {
  /** False when reports are lost on restart. The screen must say so. */
  readonly persistent: boolean;
  list(): Promise<QueuedReport[]>;
  put(report: QueuedReport): Promise<void>;
  replace(oldId: string, report: QueuedReport): Promise<void>;
  remove(id: string): Promise<void>;
}
