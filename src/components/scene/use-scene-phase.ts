"use client";

import { useSyncExternalStore } from "react";
import { almatyNow, phaseAt, type ScenePhase } from "./phase";
import { useSky } from "./sky-choice";

function subscribe(listener: () => void): () => void {
  const timer = window.setInterval(listener, 60_000);
  return () => window.clearInterval(timer);
}

function currentPhase(): ScenePhase {
  const { date, minute } = almatyNow(Date.now());
  return phaseAt(date, minute);
}

/** The light of the scenes: the one chosen by hand, else the light outside now. Prerendered: dusk. */
export function useScenePhase(): ScenePhase {
  return useSky(useSyncExternalStore(subscribe, currentPhase, () => "dusk"));
}
