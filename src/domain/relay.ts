/**
 * Offline relay of signed events over animated QR (PLAN.md §5, C0). Pure format, no camera or DOM.
 *
 * C0 publishes the types and signatures so the UI (E7) can be built against them; the implementation
 * (ECDSA P-256 via WebCrypto, deflate-raw, frames `SPR1|msg|i/n|crc32|data`, G-Set merge) lands in N7.
 */
import type { TravelEvent } from "./types";

export type SignedEvent = {
  event: TravelEvent;
  polarity: "present" | "resolved";
  /** Base64url SPKI of the device's ECDSA P-256 public key (device pseudonym). */
  publicKey: string;
  /** Base64url ECDSA P-256 / SHA-256 signature over the canonical JSON of {event, polarity}. */
  signature: string;
  /** How many devices relayed it; dropped above MAX_RELAY_HOPS. */
  hops: number;
};

export const MAX_RELAY_HOPS = 8;
export const RELAY_FRAME_PREFIX = "SPR1";

export type RelayDecoderProgress = { received: number; total: number; done: boolean };
export type RelayDecoder = { push(frame: string): RelayDecoderProgress; result(): Promise<SignedEvent[]> };

/** Encodes events into QR frame strings. Implemented in N7. */
export async function encodeRelay(events: SignedEvent[]): Promise<string[]> {
  void events;
  throw new Error("encodeRelay is not implemented yet (N7)");
}

/** Collects frames in any order; result() verifies signatures and drops invalid events. Implemented in N7. */
export function createRelayDecoder(): RelayDecoder {
  throw new Error("createRelayDecoder is not implemented yet (N7)");
}

/** G-Set merge by event id: commutative and idempotent; drops expired and over-hop events. Implemented in N7. */
export function mergeRelay(local: SignedEvent[], incoming: SignedEvent[], now: string): SignedEvent[] {
  void incoming;
  void now;
  void local;
  throw new Error("mergeRelay is not implemented yet (N7)");
}
