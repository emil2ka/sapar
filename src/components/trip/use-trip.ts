"use client";

import { useCallback, useEffect, useState } from "react";
import type { Trip } from "@/domain/types";
import { tripRepository } from "./trip-repository";

type Loaded<T> = { status: "loading" } | { status: "error" } | { status: "ready"; value: T };
export type Loadable<T> = Loaded<T> & { retry: () => void };

/** Loads once and again after every repository change. `load` must be stable. */
function useRepository<T>(load: () => Promise<T>): Loadable<T> {
  const [state, setState] = useState<{ load: () => Promise<T>; value: Loaded<T> }>({ load, value: { status: "loading" } });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let latest = 0;
    const refresh = () => {
      const ticket = ++latest;
      const settle = (value: Loaded<T>) => {
        if (active && ticket === latest) setState({ load, value });
      };
      load().then(
        (value) => settle({ status: "ready", value }),
        () => settle({ status: "error" }),
      );
    };
    refresh();
    const unsubscribe = tripRepository.subscribe(refresh);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [load, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return state.load === load ? { ...state.value, retry } : { status: "loading", retry };
}

export function useTrip(id: string): Loadable<Trip | null> {
  return useRepository(useCallback(() => tripRepository.getTrip(id), [id]));
}

const listTrips = () => tripRepository.listTrips();

export function useTrips(): Loadable<Trip[]> {
  return useRepository(listTrips);
}

const MINUTE_MS = 60_000;

/** Current moment (ISO UTC), refreshed every minute so that expired events disappear. */
export function useNow(): string {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date().toISOString()), MINUTE_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Random ids need a secure context; a plain http address on a phone does not have `randomUUID`. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
