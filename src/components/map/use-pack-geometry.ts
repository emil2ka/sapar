"use client";

/**
 * Road lines of a pack: the detailed ones of the terrain part when they belong to this pack version, otherwise the pack's own.
 * Same temporary source as `useRegionPack`: the bundled files over fetch. When `src/lib/pack.ts` (N4) lands, only the two `fetch`
 * functions change.
 */
import { useCallback, useEffect, useState } from "react";
import type { Coordinates } from "@/domain/types";
import { parseGeometry, type GeometryIndex } from "./roads";
import { parseRoads, ROADS_URL } from "./scene/roads-data";

export type GeometryStatus = "none" | "loading" | "ready" | "error";

export type PackGeometry = {
  lines: GeometryIndex;
  /** Every road once; null = only whole lines of the edges are known. */
  arcs: Coordinates[][] | null;
};

const cache = new Map<string, Promise<PackGeometry>>();
/** Lines that are already here, so that a page opened later draws them at once. */
const loaded = new Map<string, PackGeometry>();

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function fetchGeometry(url: string, version: string): Promise<PackGeometry> {
  try {
    const roads = parseRoads(await fetchJson(ROADS_URL));
    if (roads.packVersion === version) return { lines: roads.lines, arcs: roads.arcs };
  } catch (error) {
    console.warn("Detailed roads are unavailable", error);
  }
  return { lines: parseGeometry(await fetchJson(url)), arcs: null };
}

function loadGeometry(url: string, version: string): Promise<PackGeometry> {
  const key = `${url}@${version}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const promise = fetchGeometry(url, version)
    .then((geometry) => {
      loaded.set(key, geometry);
      return geometry;
    })
    .catch((error: unknown) => {
      cache.delete(key); // let retry() start over
      throw error;
    });
  cache.set(key, promise);
  return promise;
}

export function usePackGeometry(url: string | null, version: string): { status: GeometryStatus; geometry: PackGeometry | null; retry: () => void } {
  const [result, setResult] = useState<{ url: string; geometry: PackGeometry | null } | null>(() => {
    const ready = url === null ? undefined : loaded.get(`${url}@${version}`);
    return ready && url !== null ? { url, geometry: ready } : null;
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (url === null) return;
    let active = true;
    loadGeometry(url, version).then(
      (geometry) => active && setResult({ url, geometry }),
      () => active && setResult({ url, geometry: null }),
    );
    return () => {
      active = false;
    };
  }, [url, version, attempt]);

  const retry = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);

  // A result for another URL belongs to the previous pack.
  const current = result !== null && result.url === url ? result : null;
  if (url === null) return { status: "none", geometry: null, retry };
  if (current === null) return { status: "loading", geometry: null, retry };
  return { status: current.geometry === null ? "error" : "ready", geometry: current.geometry, retry };
}
