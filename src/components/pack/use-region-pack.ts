"use client";

/**
 * Region pack for the UI. TEMPORARY source: the bundled file over fetch. When `src/lib/pack.ts`
 * (N4: IndexedDB, hash check) lands, only `fetchPack` changes; consumers keep this hook.
 */
import { useCallback, useEffect, useState } from "react";
import { validatePack } from "@/domain/pack";
import type { RegionPack } from "@/domain/types";

export const PACK_URL = "/packs/almaty/pack.json";

export type PackState =
  | { status: "loading" }
  | { status: "ready"; pack: RegionPack }
  | { status: "error"; message: string };

let cached: Promise<RegionPack> | null = null;
/** The pack once it is here: a page opened later starts with it, without a "loading" frame. */
let loaded: RegionPack | null = null;

async function fetchPack(): Promise<RegionPack> {
  const response = await fetch(PACK_URL);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const result = validatePack(await response.json());
  if (!result.ok) throw new Error(result.issues[0] ?? "invalid pack");
  return result.pack;
}

function loadPack(): Promise<RegionPack> {
  cached ??= fetchPack()
    .then((pack) => (loaded = pack))
    .catch((error: unknown) => {
      cached = null; // let retry() start over
      throw error;
    });
  return cached;
}

export function useRegionPack(): { state: PackState; retry: () => void } {
  const [state, setState] = useState<PackState>(() => (loaded ? { status: "ready", pack: loaded } : { status: "loading" }));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loaded && attempt === 0) return undefined;
    let active = true;
    loadPack().then(
      (pack) => active && setState({ status: "ready", pack }),
      (error: unknown) =>
        active && setState({ status: "error", message: error instanceof Error ? error.message : "unknown error" }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
