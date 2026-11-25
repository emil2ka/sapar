/** TEMPORARY: keeps reports until the app or the page is restarted. Replaced by IndexedDB in N4/N5. */
import type { ReportOutbox } from "./outbox-port";
import type { QueuedReport } from "./report-state";

export function createTemporaryMemoryOutbox(initial: readonly QueuedReport[] = []): ReportOutbox {
  const rows = new Map(initial.map((report) => [report.id, report]));
  return {
    persistent: false,
    list: async () => [...rows.values()],
    put: async (report) => {
      rows.set(report.id, report);
    },
    replace: async (oldId, report) => {
      rows.delete(oldId);
      rows.set(report.id, report);
    },
    remove: async (id) => {
      rows.delete(id);
    },
  };
}
