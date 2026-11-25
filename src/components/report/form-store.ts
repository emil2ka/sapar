/**
 * Which draft the form shows and what is known about its analysis. The draft itself lives in the report
 * queue; this keeps the form the same when the person looks at another section and comes back.
 */
import { useSyncExternalStore } from "react";
import type { Extraction, ExtractionSource } from "./extract-candidates";

export type Review = Pick<Extraction, "notes" | "resolved"> & { source: ExtractionSource | "edited" };

export type FormState = {
  draftId: string | null;
  /** null until the text was analysed or the person chose to do it alone. */
  review: Review | null;
};

const EMPTY: FormState = { draftId: null, review: null };
const listeners = new Set<() => void>();
let current = EMPTY;

/** For event handlers, which must see a change made earlier in the same tick. */
export function currentForm(): FormState {
  return current;
}

export function setForm(next: FormState): void {
  current = next;
  listeners.forEach((listener) => listener());
}

export function clearForm(): void {
  setForm(EMPTY);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useForm(): FormState {
  return useSyncExternalStore(subscribe, () => current, () => EMPTY);
}
