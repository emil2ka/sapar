/** Which events this phone can pass on, and their QR frames. */
import { communityEvent } from "@/domain/events";
import type { QueuedReport } from "@/components/report/report-state";
import { MAX_EVENTS, MAX_HOPS, RelayError, type RelayCodec, type SignedEvent } from "./relay-port";

/**
 * Events of the reports this person confirmed. The id comes from the report, so it is the same on every
 * call. Server events have ids of their own: the same observation received both ways is two events until
 * B makes the ids equal.
 */
export function ownEvents(reports: readonly QueuedReport[]): SignedEvent[] {
  return reports.filter(canPassOn).flatMap((report) =>
    report.candidates.map((candidate, index) => {
      const at = report.createdAt ?? "";
      const event = communityEvent({ id: `${report.id}:${index}`, poiId: report.poiId, candidate, reportedAt: at, now: at });
      return unsigned(report.demo ? { ...event, source: "demo" } : event);
    }),
  );
}

/** Not a draft, not a report the server refused and the person has not looked at. */
function canPassOn(report: QueuedReport): boolean {
  return report.createdAt !== null && report.state !== "draft" && report.state !== "needs_confirmation";
}

export function unsigned(event: SignedEvent["event"]): SignedEvent {
  return { event, polarity: "present", publicKey: "", signature: "", hops: 0 };
}

export type Transfer = { frames: string[]; sent: SignedEvent[]; omitted: number };

/** Own and received events together, newest first; real and demo are never in one transfer. */
export function selectOutgoing(codec: RelayCodec, own: readonly SignedEvent[], received: readonly SignedEvent[], now: string, demo: boolean): SignedEvent[] {
  const wanted = (item: SignedEvent) => (item.event.source === "demo") === demo;
  return codec
    .mergeRelay(own.filter(wanted), received.filter(wanted), now)
    .filter((item) => item.hops < MAX_HOPS && Date.parse(item.event.observedAt) <= Date.parse(now) + 60_000)
    .sort((a, b) => Date.parse(b.event.observedAt) - Date.parse(a.event.observedAt) || (a.event.id < b.event.id ? -1 : 1));
}

/** Takes as many of the newest events as one transfer can carry. */
export async function prepareTransfer(codec: RelayCodec, events: readonly SignedEvent[]): Promise<Transfer> {
  let count = Math.min(events.length, MAX_EVENTS);
  while (count > 0) {
    const sent = events.slice(0, count);
    try {
      return { frames: await codec.encodeRelay(sent), sent, omitted: events.length - count };
    } catch (error) {
      if (!(error instanceof RelayError) || error.code !== "too_large") throw error;
      count = Math.min(count - 1, Math.floor(count * 0.75));
    }
  }
  return { frames: [], sent: [], omitted: events.length };
}
