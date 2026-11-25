"use client";

/**
 * Lifecycle of one MapLibre map.
 *
 * Next keeps left pages hidden (React Activity): effects are cleaned up on leaving and run again on
 * return. The map is therefore destroyed and created again each time, which frees the WebGL context
 * of a hidden page; the camera survives in a ref.
 */
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { POI } from "@/domain/types";
import type { Bounds, CameraView } from "./camera";
import type { MapHandle } from "./engine";
import type { RoadLayers } from "./roads";

export type MapStatus = "starting" | "ready" | "failed";

type UseMapOptions = { places: readonly POI[]; roads: RoadLayers; bounds: Bounds | null; label: string };

export function useMap({ places, roads, bounds, label }: UseMapOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<CameraView | null>(null);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  const [status, setStatus] = useState<MapStatus>("starting");
  const [attempt, setAttempt] = useState(0);

  const startWith = useEffectEvent(() => ({ roads, bounds, label, view: viewRef.current }));

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    let active = true;
    let map: MapHandle | null = null;

    const stop = () => {
      if (map !== null) viewRef.current = map.destroy();
      map = null;
      setHandle(null);
    };
    const fail = (reason: unknown) => {
      if (!active) return;
      console.warn("Map is unavailable", reason);
      stop();
      setStatus("failed");
    };

    import("./engine")
      .then(({ startMap }) => {
        if (!active) return;
        map = startMap(container, {
          ...startWith(),
          places,
          onLoad: () => {
            if (active) setStatus("ready");
          },
          onFail: fail,
        });
        setHandle(map);
      })
      .catch(fail);

    return () => {
      active = false;
      stop();
      setStatus("starting");
    };
  }, [places, attempt]);

  useEffect(() => {
    handle?.setRoads(roads);
  }, [handle, roads]);

  useEffect(() => {
    handle?.setLabel(label);
  }, [handle, label]);

  const retry = useCallback(() => {
    setStatus("starting");
    setAttempt((n) => n + 1);
  }, []);

  return { containerRef, handle, status, retry };
}
