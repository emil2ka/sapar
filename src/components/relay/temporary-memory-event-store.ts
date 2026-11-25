/** TEMPORARY: keeps received events until the app or the page is restarted. Replaced by IndexedDB in N4. */
import type { SignedEvent } from "./relay-port";
import type { RelayEventStore } from "./relay-state";

export function createTemporaryMemoryEventStore(initial: readonly SignedEvent[] = []): RelayEventStore {
  let rows = [...initial];
  return {
    persistent: false,
    load: async () => [...rows],
    save: async (events) => {
      rows = [...events];
    },
  };
}
