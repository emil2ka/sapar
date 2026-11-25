/** What is missing in a draft, field by field. The limits are the ones of the shared schemas. Pure. */
import { DESCRIPTION_MAX } from "@/components/offline-ai/report-output";
import type { EventCandidate } from "@/domain/contracts";
import { toPayload, type QueuedReport } from "./report-state";

export const REPORT_TEXT_MAX = 1000;
export const CANDIDATES_MAX = 5;

export type DraftErrors = {
  place: boolean;
  text: "empty" | "long" | null;
  /** One entry per candidate, in order. */
  descriptions: ("empty" | "long" | null)[];
};

type Content = Pick<QueuedReport, "poiId" | "text" | "candidates">;

export function draftErrors(content: Content): DraftErrors {
  return {
    place: content.poiId === "",
    text: lengthError(content.text, REPORT_TEXT_MAX),
    descriptions: content.candidates.map((c: EventCandidate) => lengthError(c.description, DESCRIPTION_MAX)),
  };
}

function lengthError(text: string, max: number): "empty" | "long" | null {
  const length = text.trim().length;
  return length === 0 ? "empty" : length > max ? "long" : null;
}

export function hasTextErrors(errors: DraftErrors): boolean {
  return errors.place || errors.text !== null;
}

export function hasErrors(errors: DraftErrors): boolean {
  return hasTextErrors(errors) || errors.descriptions.some((e) => e !== null);
}

/** The schema is the last word: true only when the report can really be queued. */
export function isSendable(draft: QueuedReport, at: string): boolean {
  return toPayload(draft, draft.createdAt ?? at) !== null;
}

/** "" is unknown; anything but digits is ignored, so a wait or a price is always a whole number or unknown. */
export function parseWholeNumber(text: string, maxDigits: number): number | null {
  const digits = text.replace(/\D/g, "").slice(0, maxDigits);
  return digits === "" ? null : Number(digits);
}
