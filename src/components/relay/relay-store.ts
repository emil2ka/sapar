/** Received events of this phone. N4 (B): replace the store with the IndexedDB one. */
import { relay } from "./relay";
import { createRelayState } from "./relay-state";
import { createTemporaryMemoryEventStore } from "./temporary-memory-event-store";

export const relayState = createRelayState(relay, createTemporaryMemoryEventStore());
