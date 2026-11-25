"use client";

/**
 * Road lines of a pack. Same temporary source as `useRegionPack`: the bundled file over fetch. When
 * `src/lib/pack.ts` (N4) lands, only `fetchGeometry` changes.
 */
import { useCallback, useEffect, useState } from "react";
import { parseGeometry, type GeometryIndex } from "./roads";

export type GeometryStatus = "none" | "loading" | "ready" | "error";

const cache = new Map<string, Promise<GeometryIndex>>();

async function fetchGeometry(url: string): Promise<GeometryIndex> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parseGeometry(await response.json());
}

function loadGeometry(url: string): Promise<GeometryIndex> {
  const cached = cache.get(url);
  if (cached) return cached;
  const promise = fetchGeometry(url).catch((error: unknown) => {
    cache.delete(url); // let retry() start over
    throw error;
  });
  cache.set(url, promise);
  return promise;
}

export function usePackGeometry(url: string | null): {
  status: GeometryStatus;
  lines: GeometryIndex | null;
  retry: () => void;
} {
  const [result, setResult] = useState<{ url: string; lines: GeometryIndex | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (url === null) return;
    let active = true;
    loadGeometry(url).then(
      (lines) => active && setResult({ url, lines }),
      () => active && setResult({ url, lines: null }),
    );
    return () => {
      active = false;
    };
  }, [url, attempt]);

  const retry = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);

  // A result for another URL belongs to the previous pack.
  const current = result !== null && result.url === url ? result : null;
  if (url === null) return { status: "none", lines: null, retry };
  if (current === null) return { status: "loading", lines: null, retry };
  return { status: current.lines === null ? "error" : "ready", lines: current.lines, retry };
}
