/**
 * This phone's relay key (N7). Made once and kept in IndexedDB; the private half cannot be read out of
 * the browser. Without IndexedDB the key lives until the page is closed, so the phone still signs.
 */
import { createDeviceKeyPair, exportPublicKey, signEvent } from "@/domain/relay";
import type { TravelEvent } from "@/domain/types";
import { getDb } from "@/lib/idb";
import type { SignedEvent } from "./relay-port";

let key: Promise<CryptoKeyPair> | null = null;

export function deviceKey(): Promise<CryptoKeyPair> {
  key ??= loadKey().catch((error: unknown) => {
    key = null;
    throw error;
  });
  return key;
}

async function loadKey(): Promise<CryptoKeyPair> {
  const db = await getDb().catch(() => null);
  const stored = await db?.getDeviceKey().catch(() => null);
  if (stored) return stored.keyPair;
  const pair = await createDeviceKeyPair();
  const record = { publicKey: await exportPublicKey(pair), keyPair: pair, createdAt: new Date().toISOString() };
  await db?.saveDeviceKey(record).catch(() => undefined);
  return pair;
}

/** Signs what this phone observed. An event the relay may not carry is left out, not sent unsigned. */
export async function signOwn(events: readonly TravelEvent[], pair?: CryptoKeyPair): Promise<SignedEvent[]> {
  const keys = pair ?? (await deviceKey());
  const signed = await Promise.allSettled(events.map((event) => signEvent(event, "present", keys)));
  return signed.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
}
