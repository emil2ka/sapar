"use client";

/**
 * Lifecycle of the flat MapLibre map.
 *
 * Next keeps left pages hidden (React Activity): effects are cleaned up on leaving and run again on return. The map is therefore
 * destroyed and created again each time, which frees the WebGL context of a hidden page; the camera survives in a ref. It is also
 * destroyed while the 3D view is on.
 */
import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type { POI } from "@/domain/types";
import type { Bounds, CameraView } from "./camera";
import type { MapHandle } from "./engine";
import type { RoadLayers } from "./roads";

export type MapStatus = "starting" | "ready" | "failed";

type UseMapOptions = {
  enabled: boolean;
  places: readonly POI[];
  roads: RoadLayers;
  bounds: Bounds | null;
  label: string;
  /** Camera shared with the 3D view. */
  viewRef: RefObject<CameraView | null>;
};

export function useMap({ enabled, places, roads, bounds, label, viewRef }: UseMapOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  const [status, setStatus] = useState<MapStatus>("starting");
  const [attempt, setAttempt] = useState(0);

  const startWith = useEffectEvent(() => ({ roads, bounds, label, view: viewRef.current }));

  useEffect(() => {
    const container = containerRef.current;
    if (container === null || !enabled) return;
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
  }, [enabled, places, attempt, viewRef]);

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
