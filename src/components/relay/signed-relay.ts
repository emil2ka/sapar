/**
 * The relay format of the app: B's signed events (`src/domain/relay.ts`, N7) behind the screen's port.
 * The core's decoder only counts frames; the screen also wants to know what happened to each frame and
 * which ones are still missing, so this file reads the frame header itself for that and nothing more.
 */
import { crc32Hex, createRelayDecoder as createCoreDecoder, encodeRelay, joinRelay } from "@/domain/relay";
import { RelayError, type FrameOutcome, type RelayCodec, type RelayDecoder, type RelayProgress } from "./relay-port";

const FRAME = /^SPR1\|([0-9a-f]{8})\|(\d{1,3})\/(\d{1,3})\|([0-9a-f]{8})\|([A-Za-z0-9_-]*)$/;

export const signedRelay: RelayCodec = {
  signed: true,

  async encodeRelay(events) {
    if (!canRelay()) throw new RelayError("unsupported");
    try {
      return await encodeRelay([...events]);
    } catch (error) {
      throw new RelayError(error instanceof RangeError ? "too_large" : "invalid");
    }
  },

  createRelayDecoder,

  // Incoming hops are counted by `acceptIncoming`, so this is the plain join of the two sets.
  mergeRelay: (local, incoming, now) => joinRelay([...local], [...incoming], now),
};

/** Compression and signatures: an old WebView or a page served over plain http has neither. */
export function canRelay(): boolean {
  return typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined" && globalThis.crypto?.subtle !== undefined;
}

function createRelayDecoder(): RelayDecoder {
  const core = createCoreDecoder();
  const seen = new Set<number>();
  let message: string | null = null;
  let received = 0;
  let total = 0;
  let done = false;

  const progress = (outcome: FrameOutcome): RelayProgress => ({
    received,
    total,
    done,
    outcome,
    missing: Array.from({ length: total }, (_, i) => i + 1).filter((index) => !seen.has(index)),
  });

  return {
    push(frame) {
      const text = typeof frame === "string" ? frame.trim() : "";
      const next = core.push(text);
      const header = FRAME.exec(text);
      const index = header ? Number(header[2]) : 0;
      let outcome: FrameOutcome;
      if (next.received > received && header) {
        message ??= header[1];
        seen.add(index);
        outcome = "added";
      } else if (!text.startsWith("SPR1|")) {
        outcome = "not_relay";
      } else if (header && header[1] === message && seen.has(index) && crc32Hex(header[5]) === header[4]) {
        outcome = "duplicate";
      } else {
        outcome = "corrupted";
      }
      received = next.received;
      total = next.total;
      done = next.done;
      return progress(outcome);
    },

    async result() {
      if (!done) throw new RelayError("incomplete");
      let events;
      try {
        events = await core.result();
      } catch {
        throw new RelayError("damaged");
      }
      // Nobody sends an empty transfer: a complete one with nothing that passes the checks was forged or broken.
      if (events.length === 0) throw new RelayError("invalid");
      return events;
    },
  };
}
