"use client";

import { useSyncExternalStore } from "react";
import type { ScenePhase } from "./phase";

/** Light of the scenes: "auto" follows the hour (or the trip's clock); the rest pin one look. */
export type SkyChoice = "auto" | ScenePhase;
export const SKY_CHOICES: readonly SkyChoice[] = ["auto", "dawn", "day", "dusk", "night"];

const STORAGE_KEY = "sapar.sky";
const listeners = new Set<() => void>();
let current: SkyChoice | null = null;

function isChoice(value: unknown): value is SkyChoice {
  return typeof value === "string" && (SKY_CHOICES as readonly string[]).includes(value);
}

function read(): SkyChoice {
  if (current !== null) return current;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked; the light simply follows the hour.
  }
  current = isChoice(stored) ? stored : "auto";
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSkyChoice(choice: SkyChoice): void {
  current = choice;
  try {
    window.localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Not remembered, but applied for this visit.
  }
  listeners.forEach((listener) => listener());
}

export function useSkyChoice(): SkyChoice {
  return useSyncExternalStore(subscribe, read, () => "auto");
}

/** The pinned light, or `fallback` (the real one) when the choice is "auto". */
export function useSky(fallback: ScenePhase): ScenePhase {
  const choice = useSkyChoice();
  return choice === "auto" ? fallback : choice;
}
