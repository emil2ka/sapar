"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_LOCALE, isLocale, type Locale, type Messages, type MessageShape } from "./messages";

const STORAGE_KEY = "sapar.locale";
const listeners = new Set<() => void>();
let current: Locale | null = null;

function readLocale(): Locale {
  if (current !== null) return current;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked; the default locale still works.
  }
  current = isLocale(stored) ? stored : DEFAULT_LOCALE;
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setLocale(locale: Locale): void {
  current = locale;
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Not persisted, but applied for this visit.
  }
  listeners.forEach((listener) => listener());
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, readLocale, () => DEFAULT_LOCALE);
}

export function useMessages<T>(messages: Messages<T>): MessageShape<T> {
  return messages[useLocale()];
}
