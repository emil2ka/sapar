/** The relay format the app uses. N7 (B): replace the right-hand side with the signed codec and delete the temporary file. */
import type { RelayCodec } from "./relay-port";
import { temporaryUnsignedRelay } from "./temporary-unsigned-relay";

export * from "./relay-port";

export const relay: RelayCodec = temporaryUnsignedRelay;
