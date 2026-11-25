/**
 * Events received on this phone. Real and demo events live in two separate lists and are merged
 * separately. Nothing here talks to a server: received events are never uploaded.
 */
import type { IncomingContext, RejectReason } from "./incoming";
import { acceptIncoming } from "./incoming";
import type { RelayCodec, SignedEvent } from "./relay-port";

/** N4 (B): implement over the `events` store of IndexedDB. Rows are validated on reading. */
export interface RelayEventStore {
  /** False when events are lost on restart. The screen must say so. */
  readonly persistent: boolean;
  load(): Promise<SignedEvent[]>;
  save(events: readonly SignedEvent[]): Promise<void>;
}

export type RelayView = {
  received: readonly SignedEvent[];
  demo: readonly SignedEvent[];
  persistent: boolean;
};

export type ReceiveSummary = { added: number; known: number; rejected: Partial<Record<RejectReason, number>> };

export type RelayState = {
  subscribe(listener: () => void): () => void;
  getSnapshot(): RelayView;
  getServerSnapshot(): RelayView;
  start(): Promise<void>;
  receive(events: readonly SignedEvent[], context: IncomingContext): Promise<ReceiveSummary>;
  /** A labelled demo event made on this phone, only in demo mode. */
  addDemo(item: SignedEvent, now: string): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
};

/** Someone filming a wall of QR codes cannot fill the phone. */
export const MAX_STORED = 200;

export function createRelayState(codec: Pick<RelayCodec, "mergeRelay">, store: RelayEventStore): RelayState {
  let view: RelayView = { received: [], demo: [], persistent: store.persistent };
  const emptyView = view;
  const listeners = new Set<() => void>();
  let started: Promise<void> | null = null;

  const isDemo = (item: SignedEvent) => item.event.source === "demo";

  const set = (received: readonly SignedEvent[], demo: readonly SignedEvent[]) => {
    view = { received, demo, persistent: store.persistent };
    listeners.forEach((listener) => listener());
  };

  const save = async (received: readonly SignedEvent[], demo: readonly SignedEvent[]) => {
    await store.save([...received, ...demo]);
    set(received, demo);
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => view,
    getServerSnapshot: () => emptyView,

    async start() {
      started ??= store.load().then(
        (stored) => {
          const now = new Date().toISOString();
          set(
            codec.mergeRelay(view.received, stored.filter((item) => !isDemo(item)), now),
            codec.mergeRelay(view.demo, stored.filter(isDemo), now),
          );
        },
        () => {
          started = null; // the next visit tries to read again
        },
      );
      await started;
    },

    async receive(events, context) {
      const { accepted, rejected } = acceptIncoming(events, context);
      const before = new Set([...view.received, ...view.demo].map((item) => item.event.id));
      const ids = new Set(accepted.map((item) => item.event.id));
      const known = [...ids].filter((id) => before.has(id)).length;
      await save(
        newest(codec.mergeRelay(view.received, accepted.filter((item) => !isDemo(item)), context.now)),
        newest(codec.mergeRelay(view.demo, accepted.filter(isDemo), context.now)),
      );
      return { added: ids.size - known, known, rejected };
    },

    async addDemo(item, now) {
      if (!isDemo(item)) return;
      await save(view.received, newest(codec.mergeRelay(view.demo, [item], now)));
    },

    async remove(id) {
      const keep = (item: SignedEvent) => item.event.id !== id;
      await save(view.received.filter(keep), view.demo.filter(keep));
    },

    async clear() {
      await save([], []);
    },
  };
}

function newest(events: readonly SignedEvent[]): readonly SignedEvent[] {
  if (events.length <= MAX_STORED) return events;
  return events.toSorted((a, b) => Date.parse(b.event.observedAt) - Date.parse(a.event.observedAt)).slice(0, MAX_STORED);
}
