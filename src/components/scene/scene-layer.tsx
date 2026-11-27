"use client";

/**
 * One scene behind every page. Pages say which picture, light and road they want (`useScene`); the
 * picture and its glass canvas stay mounted in the shell, so moving between pages does not load the
 * picture again or flash. Named for view transitions: the scene stays still while the page changes.
 */
import { usePathname } from "next/navigation";
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { ScenePhase } from "./phase";
import { SceneBackdrop, type SceneName } from "./scene-backdrop";
import type { SceneRoute } from "./scene-route";
import { useScenePhase } from "./use-scene-phase";

export type SceneRequest = {
  scene: SceneName;
  /** null: the light of now (or the one chosen by hand). */
  phase?: ScenePhase | null;
  /** Memoise it: a new object repaints the road. */
  route?: SceneRoute | null;
  /** Keep it a module constant: a new array asks for the scene again. */
  candidates?: readonly SceneName[];
};

const DEFAULT: SceneRequest = { scene: "region" };

let current: SceneRequest = DEFAULT;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The page's scene. The last page's request stays until the next page makes its own. */
export function useScene({ scene, phase = null, route = null, candidates }: SceneRequest): void {
  useLayoutEffect(() => {
    current = { scene, phase, route, candidates };
    listeners.forEach((listener) => listener());
  }, [scene, phase, route, candidates]);
}

export function SceneLayer() {
  const request = useSyncExternalStore(subscribe, () => current, () => DEFAULT);
  const now = useScenePhase();
  // The landing's scene comes out of the dark on the first visit (globals.css, data-intro-done).
  const intro = usePathname() === "/";
  return (
    <div
      aria-hidden="true"
      className={intro ? "scene-in fixed inset-0 -z-10 overflow-hidden" : "fixed inset-0 -z-10 overflow-hidden"}
      style={{ viewTransitionName: "scene" }}
    >
      <SceneBackdrop scene={request.scene} phase={request.phase ?? now} route={request.route ?? null} candidates={request.candidates} />
    </div>
  );
}
