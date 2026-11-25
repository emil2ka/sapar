/**
 * Draft of the trip form and the last submitted request, shared by /plan and /plan/results.
 * Memory first, mirrored to sessionStorage so a reload or a discarded tab does not empty the form.
 * Trips are not stored here (see `components/planner/trip-store.ts`).
 */
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { DEFAULT_DRAFT, PlannerDraftSchema, type DraftField, type PlannerDraft } from "@/components/planner/form-model";
import { TripInputSchema } from "@/domain/schemas";
import type { TripInput } from "@/domain/types";

const STORAGE_KEY = "sapar.planner.v1";

/** `now` is the clock at submit time, so the same request always gives the same plans. */
const PlanRequestSchema = z.object({ input: TripInputSchema, now: z.iso.datetime({ offset: false }) });
export type PlanRequest = z.infer<typeof PlanRequestSchema>;

const StoredSchema = z.object({ draft: PlannerDraftSchema, request: PlanRequestSchema.nullable() });

/** `restored` is false only while rendering on the server and hydrating. */
export type PlannerState = z.infer<typeof StoredSchema> & { restored: boolean };

const SERVER_STATE: PlannerState = { draft: DEFAULT_DRAFT, request: null, restored: false };
const listeners = new Set<() => void>();
let current: PlannerState | null = null;

function restore(): z.infer<typeof StoredSchema> | null {
  try {
    const text = window.sessionStorage.getItem(STORAGE_KEY);
    if (text === null) return null;
    const stored = StoredSchema.safeParse(JSON.parse(text));
    return stored.success ? stored.data : null;
  } catch {
    return null; // Blocked or damaged storage: start from the defaults.
  }
}

function read(): PlannerState {
  current ??= { draft: DEFAULT_DRAFT, request: null, ...restore(), restored: true };
  return current;
}

function write(next: PlannerState): void {
  current = next;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ draft: next.draft, request: next.request }));
  } catch {
    // Not mirrored; the form still works until a reload.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlannerState(): PlannerState {
  return useSyncExternalStore(subscribe, read, () => SERVER_STATE);
}

export function changeDraft<K extends DraftField>(field: K, value: PlannerDraft[K]): void {
  const state = read();
  write({ ...state, draft: { ...state.draft, [field]: value } });
}

export function submitPlanRequest(input: TripInput, now: string): void {
  write({ ...read(), request: { input, now } });
}
