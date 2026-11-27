/** The relay format the app uses: signed events of N7. */
import type { RelayCodec } from "./relay-port";
import { signedRelay } from "./signed-relay";

export * from "./relay-port";

export const relay: RelayCodec = signedRelay;
