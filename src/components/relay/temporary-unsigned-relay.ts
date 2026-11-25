/**
 * TEMPORARY relay format without signatures, until B's N7. The envelope is the planned one,
 * `SPR1|msg|i/n|crc32|data`; inside is compressed JSON marked `unsigned-0`, so the signed format will
 * not read it and this one will not read the signed format.
 *
 * Everything that comes from the camera is untrusted: frame length, frame count, compressed and unpacked
 * size, event count and every field are checked before anything is used.
 */
import { z } from "zod";
import { TravelEventSchema } from "@/domain/schemas";
import { crc32Hex } from "./crc32";
import { mergeRelay } from "./merge";
import {
  MAX_EVENTS,
  MAX_HOPS,
  RelayError,
  type FrameOutcome,
  type RelayCodec,
  type RelayDecoder,
  type RelayProgress,
  type SignedEvent,
} from "./relay-port";

/** A frame of this size is a 73×73 QR code at error correction level M. */
const DATA_CHARS = 320;
const MAX_FRAMES = 64;
const MAX_FRAME_CHARS = 360;
const MAX_JSON_BYTES = 64 * 1024;
/** Transfers remembered at once, if another phone gets into the picture. */
const MAX_MESSAGES = 3;

const FRAME = /^SPR1\|([0-9a-f]{8})\|([1-9]\d?)\/([1-9]\d?)\|([0-9a-f]{8})\|([A-Za-z0-9_-]{1,320})$/;

const WireSchema = z
  .strictObject({
    v: z.literal("unsigned-0"),
    demo: z.boolean(),
    events: z
      .array(
        z.strictObject({
          event: TravelEventSchema,
          polarity: z.enum(["present", "resolved"]),
          hops: z.number().int().min(0).max(MAX_HOPS),
        }),
      )
      .min(1)
      .max(MAX_EVENTS),
  })
  // A transfer is either all demo or all real, never a mix.
  .refine((wire) => wire.events.every(({ event }) => (event.source === "demo") === wire.demo));

export const temporaryUnsignedRelay: RelayCodec = { signed: false, encodeRelay, createRelayDecoder, mergeRelay };

async function encodeRelay(events: readonly SignedEvent[]): Promise<string[]> {
  if (events.length === 0) throw new RelayError("invalid");
  if (events.length > MAX_EVENTS) throw new RelayError("too_large");
  const wire = {
    v: "unsigned-0",
    demo: events[0].event.source === "demo",
    events: events
      .map(({ event, polarity, hops }) => ({ event, polarity, hops }))
      .sort((a, b) => (a.event.id < b.event.id ? -1 : 1)),
  };
  const parsed = WireSchema.safeParse(wire);
  if (!parsed.success) throw new RelayError("invalid");
  const json = new TextEncoder().encode(JSON.stringify(parsed.data));
  if (json.byteLength > MAX_JSON_BYTES) throw new RelayError("too_large");

  const text = toBase64Url(await deflate(json));
  const total = Math.ceil(text.length / DATA_CHARS);
  if (total > MAX_FRAMES) throw new RelayError("too_large");
  const msg = crc32Hex(text);
  return Array.from({ length: total }, (_, i) => {
    const data = text.slice(i * DATA_CHARS, (i + 1) * DATA_CHARS);
    const part = `${i + 1}/${total}`;
    return `SPR1|${msg}|${part}|${crc32Hex(`${msg}|${part}|${data}`)}|${data}`;
  });
}

type Frame = { msg: string; index: number; total: number; data: string };

function readFrame(text: string): Frame | Extract<FrameOutcome, "corrupted" | "not_relay"> {
  if (!text.startsWith("SPR1|")) return "not_relay";
  if (text.length > MAX_FRAME_CHARS) return "corrupted";
  const match = FRAME.exec(text);
  if (match === null) return "corrupted";
  const [, msg, i, n, crc, data] = match;
  const index = Number(i);
  const total = Number(n);
  if (index > total || total > MAX_FRAMES) return "corrupted";
  if (crc32Hex(`${msg}|${i}/${n}|${data}`) !== crc) return "corrupted";
  return { msg, index, total, data };
}

type Message = { total: number; parts: Map<number, string> };

function createRelayDecoder(): RelayDecoder {
  /** Oldest first; the one seen last is the one being collected. */
  const messages = new Map<string, Message>();

  const latest = (): [string, Message] | undefined => [...messages.entries()].at(-1);

  const progress = (outcome: FrameOutcome): RelayProgress => {
    const message = latest()?.[1];
    if (message === undefined) return { received: 0, total: 0, done: false, outcome, missing: [] };
    const missing = Array.from({ length: message.total }, (_, i) => i + 1).filter((i) => !message.parts.has(i));
    return { received: message.parts.size, total: message.total, done: missing.length === 0, outcome, missing };
  };

  return {
    push(text) {
      const frame = readFrame(text);
      if (typeof frame === "string") return progress(frame);

      const known = messages.get(frame.msg);
      if (known !== undefined && known.total !== frame.total) return progress("corrupted");
      const message = known ?? { total: frame.total, parts: new Map<number, string>() };
      const part = message.parts.get(frame.index);
      if (part !== undefined && part !== frame.data) return progress("corrupted");

      message.parts.set(frame.index, frame.data);
      messages.delete(frame.msg);
      messages.set(frame.msg, message);
      const oldest = messages.keys().next();
      if (messages.size > MAX_MESSAGES && !oldest.done) messages.delete(oldest.value);
      return progress(part === undefined ? "added" : "duplicate");
    },

    async result() {
      const current = latest();
      if (current === undefined || current[1].parts.size < current[1].total) throw new RelayError("incomplete");
      const [msg, message] = current;
      const text = Array.from({ length: message.total }, (_, i) => message.parts.get(i + 1) ?? "").join("");
      if (crc32Hex(text) !== msg) throw new RelayError("damaged");
      return readEvents(await inflate(fromBase64Url(text)));
    },
  };
}

function readEvents(json: string): SignedEvent[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new RelayError("damaged");
  }
  const wire = WireSchema.safeParse(raw);
  if (!wire.success) throw new RelayError("invalid");
  // No signature is ever taken from this format.
  return wire.data.events.map(({ event, polarity, hops }) => ({ event, polarity, hops, publicKey: "", signature: "" }));
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (typeof CompressionStream === "undefined") throw new RelayError("unsupported");
  return collect(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw")), MAX_JSON_BYTES * 2);
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (typeof DecompressionStream === "undefined") throw new RelayError("unsupported");
  try {
    const json = await collect(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")), MAX_JSON_BYTES);
    return new TextDecoder("utf-8", { fatal: true }).decode(json);
  } catch (error) {
    throw error instanceof RelayError ? error : new RelayError("damaged");
  }
}

/** Stops reading as soon as the limit is passed, so a small frame cannot unpack into a huge text. */
async function collect(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new RelayError("too_large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return all;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    throw new RelayError("damaged");
  }
}
