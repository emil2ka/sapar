/**
 * Port of the relay (PLAN.md, sections 3 and 5). N7 (B) delivers the signed format in `src/domain/relay.ts`.
 *
 * Additions to the planned port, all optional for a caller: `signed`, what happened to a frame, which
 * frames are missing, and a typed error.
 */
import type { TravelEvent } from "@/domain/types";

export type Polarity = "present" | "resolved";

export type SignedEvent = {
  event: TravelEvent;
  polarity: Polarity;
  /** Empty while the format has no signatures. */
  publicKey: string;
  signature: string;
  /** How many phones passed the event on before this one. 0: made on this phone. */
  hops: number;
};

export const MAX_HOPS = 8;
/** Events in one transfer. More than this is too long to film. */
export const MAX_EVENTS = 20;

export type FrameOutcome =
  | "added"
  | "duplicate"
  /** A relay frame that was read wrongly or contradicts the ones before it. */
  | "corrupted"
  /** Some other QR code. */
  | "not_relay";

export type RelayProgress = {
  received: number;
  total: number;
  done: boolean;
  outcome: FrameOutcome;
  /** Numbers of the frames still needed, counted from 1. */
  missing: number[];
};

export type RelayErrorCode = "incomplete" | "damaged" | "invalid" | "too_large" | "unsupported";

export class RelayError extends Error {
  constructor(readonly code: RelayErrorCode) {
    super(code);
    this.name = "RelayError";
  }
}

export interface RelayDecoder {
  push(frame: string): RelayProgress;
  /** Rejects with RelayError. */
  result(): Promise<SignedEvent[]>;
}

export interface RelayCodec {
  /** False: anyone can make an event up, so every received event is unsigned and unverified. */
  readonly signed: boolean;
  /** QR frames, in order. Rejects with RelayError `too_large` when they do not fit. */
  encodeRelay(events: readonly SignedEvent[]): Promise<string[]>;
  createRelayDecoder(): RelayDecoder;
  /** Commutative and idempotent: the order of meetings does not matter. */
  mergeRelay(local: readonly SignedEvent[], incoming: readonly SignedEvent[], now: string): SignedEvent[];
}
