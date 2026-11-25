"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { RelayView } from "./relay-state";
import { relayState } from "./relay-store";

export function useRelayState(): RelayView {
  useEffect(() => void relayState.start(), []);
  return useSyncExternalStore(relayState.subscribe, relayState.getSnapshot, relayState.getServerSnapshot);
}

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeMotion(listener: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeMotion, () => window.matchMedia(REDUCED).matches, () => true);
}
