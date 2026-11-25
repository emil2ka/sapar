"use client";

/** Lifecycle of the 3D view: three, the terrain and the scene are loaded only when somebody asks for it. */
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type { POI } from "@/domain/types";
import type { Bounds, CameraView } from "./camera";
import type { RoadLayers } from "./roads";
import type { SceneHandle, TourInfo } from "./scene/scene";

export type SceneStatus = "off" | "loading" | "ready" | "failed";

type UseSceneOptions = {
  enabled: boolean;
  places: readonly POI[];
  roads: RoadLayers;
  bounds: Bounds | null;
  label: string;
  /** Keys of the picture, for screen readers. */
  help: string;
  viewRef: RefObject<CameraView | null>;
  /** The camera of the flat map at the moment the scene starts. */
  currentView: () => CameraView | null;
  onTour: (info: TourInfo | null) => void;
};

/** Weak devices get elevation with a point every 222 m: a quarter of the memory. */
function terrainZoom(): number {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return memory !== undefined && memory <= 2 ? 9 : 10;
}

export function useScene({ enabled, places, roads, bounds, label, help, viewRef, currentView, onTour }: UseSceneOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [handle, setHandle] = useState<SceneHandle | null>(null);
  const [status, setStatus] = useState<SceneStatus>("off");
  const [progress, setProgress] = useState(0);

  const startWith = useEffectEvent(() => ({ roads, bounds, label, help, view: currentView() ?? viewRef.current }));
  const tell = useEffectEvent(onTour);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null || !enabled) return;
    let active = true;
    let scene: SceneHandle | null = null;
    let release: (() => void) | null = null;

    const stop = () => {
      if (scene !== null) viewRef.current = scene.destroy();
      scene = null;
      release?.();
      release = null;
      setHandle(null);
    };
    const fail = (reason: unknown) => {
      if (!active) return;
      console.warn("3D is unavailable", reason);
      stop();
      setStatus("failed");
    };

    setStatus("loading");
    setProgress(0);
    Promise.all([import("./scene/scene"), import("./scene/terrain-load")])
      .then(async ([{ startScene }, { loadTerrain, holdTerrain }]) => {
        if (!active) return;
        release = holdTerrain();
        const terrain = await loadTerrain(terrainZoom(), (share) => {
          if (active) setProgress(Math.round(share * 100));
        });
        if (!active) return;
        scene = startScene(container, {
          ...startWith(),
          terrain,
          places,
          onReady: () => {
            if (!active) return;
            setHandle(scene);
            setStatus("ready");
          },
          onFail: fail,
          onTour: (info) => {
            if (active) tell(info);
          },
        });
      })
      .catch(fail);

    return () => {
      active = false;
      stop();
      setStatus("off");
    };
  }, [enabled, places, viewRef]);

  useEffect(() => {
    handle?.setRoads(roads);
  }, [handle, roads]);

  useEffect(() => {
    handle?.setLabel(label);
  }, [handle, label]);

  return { containerRef, handle, status, progress };
}
