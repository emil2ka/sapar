/**
 * Offline relay of signed events over animated QR (PLAN.md §5, N7). Pure format, no camera or DOM.
 *
 * Uses only Web platform globals available in browsers and Node ≥ 22: `crypto.subtle` (ECDSA P-256 /
 * SHA-256), `CompressionStream`/`DecompressionStream('deflate-raw')`, `Blob`, `btoa`/`atob`.
 *
 * Wire format: canonical JSON of the event list → deflate-raw → base64url → frames
 *   `SPR1|<msgId>|<i>/<n>|<crc32>|<data>`
 * with `i` 1-based, `msgId` = first 8 hex of SHA-256 over the whole base64url payload (deterministic from
 * content), `crc32` = IEEE CRC-32 of the frame's `data` as 8 lowercase hex.
 *
 * Trust rules (AGENTS.md §9): a relayed event is always `unverified` and from `community`/`demo`;
 * anything claiming `confirmed`/`expired` status or an `official`/`provider` source is dropped. Trust
 * grows only through `fuseTrust` over independent public keys; nothing here ever confirms an event.
 *
 * Set semantics: a G-Set keyed by (event.id, publicKey). The task asked for a key of event.id alone; we
 * add the signer because corroboration IS several devices signing the same event id — keyed by id alone,
 * the relay would keep one signer per event and `fuseTrust` could never see independent evidence.
 * Limitations: `hops` is not signed (a relay can lower it); several keys of one person look independent.
 */
import { z } from "zod";

import { PolaritySchema, TravelEventSchema } from "./schemas";
import { fuseTrust, type Evidence } from "./trust";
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

/**
 * Base64url characters of payload per frame. Header is at most 31 chars (`SPR1|` + 8 + `|` + `999/999`
 * + `|` + 8 + `|`), so a frame is ≤ 271 bytes: fits QR version 12 at ECC level M (287 bytes, byte mode,
 * 65×65 modules) — dense enough to keep the loop short, sparse enough for jsQR on a phone screen.
 */
export const RELAY_FRAME_DATA_CHARS = 240;
/** Hard cap on frames per message (≈ 46 KB compressed, several hundred events). */
export const RELAY_MAX_FRAMES = 256;
/** Decompression-bomb guard: a decoded message never inflates beyond this many bytes. */
export const RELAY_MAX_INFLATED_BYTES = 1_000_000;

export type RelayDecoderProgress = { received: number; total: number; done: boolean };
export type RelayDecoder = { push(frame: string): RelayDecoderProgress; result(): Promise<SignedEvent[]> };

const ECDSA_KEY = { name: "ECDSA", namedCurve: "P-256" } as const;
const ECDSA_SIGN = { name: "ECDSA", hash: "SHA-256" } as const;
const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/);

/** Structural schema of a SignedEvent (shape only; `verifySignedEvent` checks the signature). */
export const SignedEventSchema = z.object({
  event: TravelEventSchema,
  polarity: PolaritySchema,
  publicKey: base64url.max(256),
  signature: base64url.max(128),
  hops: z.number().int().nonnegative(),
});

// ---------------------------------------------------------------------------------------------------
// Encoding helpers

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

/** JSON with object keys sorted recursively and undefined properties omitted; stable across devices. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("canonicalJson: non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
    return `{${entries.join(",")}}`;
  }
  throw new TypeError(`canonicalJson: unsupported type ${typeof value}`);
}

function toBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** IEEE CRC-32 of an ASCII/UTF-8 string, as 8 lowercase hex chars. */
export function crc32Hex(text: string): string {
  let crc = 0xffffffff;
  for (const byte of textEncoder.encode(text)) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

async function readAll(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function deflateRaw(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const out = await readAll(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw")), Infinity);
  if (!out) throw new Error("deflate failed");
  return out;
}

async function inflateRaw(bytes: Uint8Array<ArrayBuffer>, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return await readAll(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")), maxBytes);
  } catch {
    return null;
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", textEncoder.encode(text)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------------------------------
// Device keys and signatures

/** New device key pair: ECDSA P-256, private key NON-extractable (store the CryptoKeyPair in IndexedDB). */
export async function createDeviceKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(ECDSA_KEY, false, ["sign", "verify"]);
}

/** Base64url SPKI of the public half (public keys stay exportable even when the pair is not). */
export async function exportPublicKey(pair: CryptoKeyPair): Promise<string> {
  return toBase64url(new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey)));
}

/** Bytes that are signed: canonical JSON of {event, polarity}. A relay can forward but not alter them. */
export function signingPayload(event: TravelEvent, polarity: SignedEvent["polarity"]): string {
  return canonicalJson({ event, polarity });
}

/** Why a well-formed event may still not travel by relay (null = allowed). */
function relayPolicyViolation(event: TravelEvent, polarity: SignedEvent["polarity"]): string | null {
  if (event.status !== "unverified") return "relayed events must be unverified";
  if (event.source !== "community" && event.source !== "demo") return "relayed events must come from community or demo";
  if (event.polarity !== undefined && event.polarity !== polarity) return "event.polarity contradicts polarity";
  return null;
}

/** Signs an event with this device's key (hops 0). Throws on an invalid or non-relayable event. */
export async function signEvent(
  event: TravelEvent,
  polarity: SignedEvent["polarity"],
  keyPair: CryptoKeyPair,
): Promise<SignedEvent> {
  const parsed = TravelEventSchema.parse(event);
  const violation = relayPolicyViolation(parsed, polarity);
  if (violation) throw new Error(`signEvent: ${violation}`);
  const signature = await crypto.subtle.sign(ECDSA_SIGN, keyPair.privateKey, textEncoder.encode(signingPayload(parsed, polarity)));
  return {
    event: parsed,
    polarity,
    publicKey: await exportPublicKey(keyPair),
    signature: toBase64url(new Uint8Array(signature)),
    hops: 0,
  };
}

const importedKeys = new Map<string, Promise<CryptoKey | null>>();

function importPublicKey(publicKey: string): Promise<CryptoKey | null> {
  let key = importedKeys.get(publicKey);
  if (!key) {
    const spki = fromBase64url(publicKey);
    key = spki ? crypto.subtle.importKey("spki", spki, ECDSA_KEY, false, ["verify"]).catch(() => null) : Promise.resolve(null);
    if (importedKeys.size > 1024) importedKeys.clear();
    importedKeys.set(publicKey, key);
  }
  return key;
}

/** True only for a well-formed, relay-policy-compliant event whose signature matches its key. Never throws. */
export async function verifySignedEvent(signed: unknown): Promise<boolean> {
  const parsed = SignedEventSchema.safeParse(signed);
  if (!parsed.success) return false;
  const { event, polarity, publicKey, signature } = parsed.data;
  if (relayPolicyViolation(event, polarity)) return false;
  // Zod strips unknown keys; if anything was stripped, the signed bytes differ from what we would verify.
  try {
    if (canonicalJson((signed as { event: unknown }).event) !== canonicalJson(event)) return false;
  } catch {
    return false;
  }
  const key = await importPublicKey(publicKey);
  const sig = fromBase64url(signature);
  if (!key || !sig) return false;
  try {
    return await crypto.subtle.verify(ECDSA_SIGN, key, sig, textEncoder.encode(signingPayload(event, polarity)));
  } catch {
    return false;
  }
}

/** Keeps only entries that pass `verifySignedEvent`, returned as parsed SignedEvents in input order. */
export async function verifySignedEvents(list: readonly unknown[]): Promise<SignedEvent[]> {
  const verdicts = await Promise.all(list.map((item) => verifySignedEvent(item)));
  return list.flatMap((item, i) => (verdicts[i] ? [SignedEventSchema.parse(item) as SignedEvent] : []));
}

// ---------------------------------------------------------------------------------------------------
// Frames

function setKey(signed: SignedEvent): string {
  return `${signed.event.id}\u0000${signed.publicKey}`;
}

function byKey(a: SignedEvent, b: SignedEvent): number {
  const ka = setKey(a);
  const kb = setKey(b);
  if (ka !== kb) return ka < kb ? -1 : 1;
  return a.signature < b.signature ? -1 : a.signature > b.signature ? 1 : 0;
}

/**
 * Encodes events into QR frame strings (show them in a loop). Order of `events` does not matter; the
 * same set always yields the same frames. Throws RangeError above RELAY_MAX_FRAMES (send fewer events).
 */
export async function encodeRelay(events: SignedEvent[]): Promise<string[]> {
  const json = canonicalJson([...events].sort(byKey));
  const data = toBase64url(await deflateRaw(textEncoder.encode(json)));
  const total = Math.max(1, Math.ceil(data.length / RELAY_FRAME_DATA_CHARS));
  if (total > RELAY_MAX_FRAMES) throw new RangeError(`encodeRelay: ${total} frames exceed ${RELAY_MAX_FRAMES}`);
  const msgId = (await sha256Hex(data)).slice(0, 8);
  const frames: string[] = [];
  for (let i = 0; i < total; i++) {
    const chunk = data.slice(i * RELAY_FRAME_DATA_CHARS, (i + 1) * RELAY_FRAME_DATA_CHARS);
    frames.push(`${RELAY_FRAME_PREFIX}|${msgId}|${i + 1}/${total}|${crc32Hex(chunk)}|${chunk}`);
  }
  return frames;
}

const FRAME_RE = /^SPR1\|([0-9a-f]{8})\|([1-9]\d{0,2})\/([1-9]\d{0,2})\|([0-9a-f]{8})\|([A-Za-z0-9_-]+)$/;

/**
 * Collects frames in any order. Ignores duplicates, foreign prefixes, malformed frames and bad CRC.
 * Locks onto the first valid message id; frames of another message are ignored (to follow a sender
 * that changed its set, create a new decoder). `result()` rejects only while incomplete; a complete
 * message that fails to inflate/parse yields [], and every invalid or tampered event is dropped.
 */
export function createRelayDecoder(): RelayDecoder {
  let msgId: string | null = null;
  let total = 0;
  const chunks = new Map<number, string>();
  const progress = (): RelayDecoderProgress => ({ received: chunks.size, total, done: total > 0 && chunks.size === total });

  return {
    push(frame: string): RelayDecoderProgress {
      const match = FRAME_RE.exec(typeof frame === "string" ? frame.trim() : "");
      if (!match) return progress();
      const [, id, iText, nText, crc, data] = match;
      const index = Number(iText);
      const count = Number(nText);
      if (index > count || count > RELAY_MAX_FRAMES || data.length > RELAY_FRAME_DATA_CHARS) return progress();
      if (crc32Hex(data) !== crc) return progress();
      if (msgId === null) {
        msgId = id;
        total = count;
      } else if (id !== msgId || count !== total) {
        return progress();
      }
      if (!chunks.has(index)) chunks.set(index, data);
      return progress();
    },

    async result(): Promise<SignedEvent[]> {
      if (!progress().done) throw new Error("relay message is incomplete");
      const data = Array.from({ length: total }, (_, i) => chunks.get(i + 1) ?? "").join("");
      if ((await sha256Hex(data)).slice(0, 8) !== msgId) return [];
      const compressed = fromBase64url(data);
      if (!compressed) return [];
      const inflated = await inflateRaw(compressed, RELAY_MAX_INFLATED_BYTES);
      if (!inflated) return [];
      let parsed: unknown;
      try {
        parsed = JSON.parse(textDecoder.decode(inflated));
      } catch {
        return [];
      }
      if (!Array.isArray(parsed)) return [];
      return verifySignedEvents(parsed);
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// G-Set merge

function isLive(signed: SignedEvent, nowMs: number): boolean {
  return signed.hops <= MAX_RELAY_HOPS && Date.parse(signed.event.expiresAt) > nowMs;
}

/**
 * Total order used to pick one entry per (id, publicKey): the signer's latest observation first (lets a
 * device update its own report, e.g. present → resolved), then fewer hops, then the smaller signature,
 * then the smaller canonical JSON. Being a total order makes the join commutative and associative.
 */
function preferred(a: SignedEvent, b: SignedEvent): SignedEvent {
  const ta = Date.parse(a.event.observedAt);
  const tb = Date.parse(b.event.observedAt);
  if (ta !== tb) return ta > tb ? a : b;
  if (a.hops !== b.hops) return a.hops < b.hops ? a : b;
  if (a.signature !== b.signature) return a.signature < b.signature ? a : b;
  return canonicalJson(a) <= canonicalJson(b) ? a : b;
}

/**
 * The CRDT join of two replicas: commutative, associative, idempotent. Drops structurally invalid,
 * non-relayable, expired (`expiresAt <= now`) and over-hop entries. Output sorted by (id, publicKey).
 * Synchronous, so it cannot check signatures: feed it only verified events (decoder `result()`,
 * `verifySignedEvents`, or use `verifyAndMergeRelay`).
 */
export function joinRelay(a: readonly SignedEvent[], b: readonly SignedEvent[], now: string): SignedEvent[] {
  const nowMs = Date.parse(now);
  const bySetKey = new Map<string, SignedEvent>();
  for (const item of [...a, ...b]) {
    const parsed = SignedEventSchema.safeParse(item);
    if (!parsed.success) continue;
    const signed = parsed.data as SignedEvent;
    if (relayPolicyViolation(signed.event, signed.polarity) || !isLive(signed, nowMs)) continue;
    const key = setKey(signed);
    const current = bySetKey.get(key);
    bySetKey.set(key, current ? preferred(current, signed) : signed);
  }
  return [...bySetKey.values()].sort(byKey);
}

/**
 * Merges what another device relayed into the local set: incoming hop counts are incremented by one,
 * then joined. Idempotent and independent of the order of meetings; the resulting set of
 * (event, signer) entries is the same whichever side is "local" (only hop counts reflect direction).
 */
export function mergeRelay(local: SignedEvent[], incoming: SignedEvent[], now: string): SignedEvent[] {
  return joinRelay(
    local,
    incoming.map((signed) => ({ ...signed, hops: signed.hops + 1 })),
    now,
  );
}

/** Verifies every incoming signature, then `mergeRelay`. */
export async function verifyAndMergeRelay(local: SignedEvent[], incoming: readonly unknown[], now: string): Promise<SignedEvent[]> {
  return mergeRelay(local, await verifySignedEvents(incoming), now);
}

// ---------------------------------------------------------------------------------------------------
// Trust

/** One Evidence per signed entry; `sourceKey` is the device public key, so fuseTrust counts a device once. */
export function evidenceFromRelay(signed: readonly SignedEvent[]): Evidence[] {
  return signed.map((item) => ({
    eventId: item.event.id,
    sourceKey: item.publicKey,
    polarity: item.polarity,
    observedAt: item.event.observedAt,
  }));
}

/**
 * Collapses relayed entries into one TravelEvent per event id for the planner/UI ("по эстафете"):
 * content of the earliest observation (the original report), status always `unverified`,
 * `confidence = fuseTrust` over all independent signers (resolved evidence lowers it). Events whose
 * fused trust is 0 (all evidence stale) are omitted. Never yields `confirmed`.
 */
export function relayToTravelEvents(signed: readonly SignedEvent[], now: string): TravelEvent[] {
  const groups = new Map<string, SignedEvent[]>();
  for (const item of signed) groups.set(item.event.id, [...(groups.get(item.event.id) ?? []), item]);
  const out: TravelEvent[] = [];
  for (const [id, items] of [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const original = items.reduce((best, item) => {
      const tb = Date.parse(best.event.observedAt);
      const ti = Date.parse(item.event.observedAt);
      return ti < tb || (ti === tb && item.publicKey < best.publicKey) ? item : best;
    });
    const confidence = fuseTrust(evidenceFromRelay(items), original.event.type, now);
    if (confidence === 0) continue;
    const { polarity: _ignored, ...event } = original.event;
    void _ignored;
    out.push({ ...event, id, status: "unverified", confidence });
  }
  return out;
}
