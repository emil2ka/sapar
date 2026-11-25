/**
 * Union of events by id (a grow-only set). For two versions of one id the winner is the first in a fixed
 * order: fewer hops, then content. Taking the first in a total order is commutative, associative and
 * idempotent, so phones that met in any order end up with the same set. Pure.
 */
import { MAX_HOPS, type SignedEvent } from "./relay-port";

export function mergeRelay(local: readonly SignedEvent[], incoming: readonly SignedEvent[], now: string): SignedEvent[] {
  const nowMs = Date.parse(now);
  const byId = new Map<string, SignedEvent>();
  for (const item of [...local, ...incoming]) {
    if (!isAlive(item, nowMs)) continue;
    const other = byId.get(item.event.id);
    if (other === undefined || compareVersions(item, other) < 0) byId.set(item.event.id, item);
  }
  return [...byId.values()].sort((a, b) => compareText(a.event.id, b.event.id));
}

function isAlive({ event, hops }: SignedEvent, nowMs: number): boolean {
  if (!Number.isInteger(hops) || hops < 0 || hops > MAX_HOPS) return false;
  return event.status !== "expired" && Date.parse(event.expiresAt) > nowMs;
}

function compareVersions(a: SignedEvent, b: SignedEvent): number {
  return a.hops - b.hops || compareText(canonical(a), canonical(b));
}

function canonical({ event, polarity, publicKey, signature }: SignedEvent): string {
  const fields = Object.entries(event)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => compareText(a, b));
  return JSON.stringify([fields, polarity, publicKey, signature]);
}

/** Not localeCompare: the order must be the same on every phone. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
