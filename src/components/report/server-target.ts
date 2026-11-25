/** Which server the app talks to. Empty `NEXT_PUBLIC_API_URL`: the website's own origin, nothing in the APK. */
import { detectPlatform, isNativePlatform } from "@/components/offline-ai/platform";

/** `base` is "" for the same origin, otherwise an origin without a trailing slash. */
export type ServerTarget = { configured: true; base: string } | { configured: false };

export function resolveServerTarget(apiUrl: string | undefined, native: boolean): ServerTarget {
  const url = (apiUrl ?? "").trim().replace(/\/+$/, "");
  if (url === "") return native ? { configured: false } : { configured: true, base: "" };
  return /^https?:\/\/[^\s/]/i.test(url) ? { configured: true, base: url } : { configured: false };
}

/** Inside the APK a relative request would go to the APK's own files, so an empty base means "not configured". */
export async function serverTarget(): Promise<ServerTarget> {
  // NEXT_PUBLIC_* is inlined at build time, so the name must be written out in full.
  return resolveServerTarget(process.env.NEXT_PUBLIC_API_URL, isNativePlatform(await detectPlatform()));
}
