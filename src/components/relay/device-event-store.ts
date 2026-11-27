/**
 * Received events in IndexedDB (B's `relayEvents` store, N4/N7). They survive a restart of the app.
 * The store keeps one entry per event id, so a second phone's signature of the same event is not kept.
 */
import { SignedEventSchema } from "@/domain/relay";
import { getDb } from "@/lib/idb";
import type { SignedEvent } from "./relay-port";
import type { RelayEventStore } from "./relay-state";

export function createDeviceEventStore(): RelayEventStore {
  return {
    persistent: true,

    async load() {
      const rows = await (await getDb()).listRelayEvents();
      return rows.filter((row): row is SignedEvent => SignedEventSchema.safeParse(row).success);
    },

    async save(events) {
      const db = await getDb();
      const keep = new Set(events.map((item) => item.event.id));
      const gone = (await db.listRelayEvents()).map((item) => item.event.id).filter((id) => !keep.has(id));
      if (gone.length > 0) await db.deleteRelayEvents(gone);
      if (events.length > 0) await db.putRelayEvents([...events]);
    },
  };
}
