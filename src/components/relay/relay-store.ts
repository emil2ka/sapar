/** Received events of this phone, kept in IndexedDB. */
import { createDeviceEventStore } from "./device-event-store";
import { relay } from "./relay";
import { createRelayState } from "./relay-state";

export const relayState = createRelayState(relay, createDeviceEventStore());
