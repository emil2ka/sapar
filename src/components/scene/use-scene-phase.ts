"use client";

import { useSyncExternalStore } from "react";
import { almatyNow, phaseAt, type ScenePhase } from "./phase";

function subscribe(listener: () => void): () => void {
  const timer = window.setInterval(listener, 60_000);
  return () => window.clearInterval(timer);
}

function currentPhase(): ScenePhase {
  const { date, minute } = almatyNow(Date.now());
  return phaseAt(date, minute);
}

/** The light outside right now. The prerendered page shows dusk, the look of the app. */
export function useScenePhase(): ScenePhase {
  return useSyncExternalStore(subscribe, currentPhase, () => "dusk");
}
