/**
 * Answer of the offline model → event candidates (GEMMA_FINETUNE.md, section 2). Pure, no I/O.
 *
 * The model answers `none` or one line per event: `type|severity|polarity|wait|price`. Anything else
 * rejects the whole answer, and a person chooses the types. Numbers count only when the report says
 * them; the description is the person's own words, never the model's.
 *
 * B: can move to `src/domain/offline-ai.ts` together with `numbers-in-text.ts` and `keywords.ts`.
 */
import { EventCandidateSchema, type EventCandidate } from "@/domain/contracts";
import { EventTypeSchema, SeveritySchema } from "@/domain/schemas";
import type { EventType, Severity } from "@/domain/types";
import { suggestTypes } from "./keywords";
import { isPriceInText, isWaitInText } from "./numbers-in-text";

export const MODEL_INPUT_MAX = 500;
export const MODEL_EVENTS_MAX = 5;
export const DESCRIPTION_MAX = 300;
/** Five lines of the format are under 200 characters; a longer answer is not this format. */
const MODEL_OUTPUT_MAX = 400;

export type Polarity = "present" | "resolved";

export type OfflineEvent = {
  candidate: EventCandidate;
  polarity: Polarity;
  /** Numbers the model gave that the report does not contain; they are not in the candidate. */
  droppedNumbers: ("wait" | "price")[];
};

export type OfflineOutput =
  | { ok: true; events: OfflineEvent[] }
  | { ok: false; reason: "empty" | "too_long" | "too_many_events" | "bad_line" };

const SEVERITY: Record<string, Severity> = { i: "info", w: "warning", c: "critical" };
const LINE = new RegExp(`^(${EventTypeSchema.options.join("|")})\\|([iwc])\\|([pr])\\|(\\d{1,4}|-)\\|(\\d{1,8}|-)$`);

/** What the model reads: one line, at most 500 characters, cut between words. */
export function modelInput(text: string): string {
  return cutText(text.replace(/\s+/gu, " ").trim(), MODEL_INPUT_MAX);
}

/** `reportText` is the text the model read. */
export function parseModelOutput(raw: string, reportText: string): OfflineOutput {
  const output = raw.replaceAll("\r\n", "\n").trim();
  if (output === "") return { ok: false, reason: "empty" };
  if (output.length > MODEL_OUTPUT_MAX) return { ok: false, reason: "too_long" };
  if (output === "none") return { ok: true, events: [] };

  const lines = output.split("\n");
  if (lines.length > MODEL_EVENTS_MAX) return { ok: false, reason: "too_many_events" };

  const events: OfflineEvent[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const match = LINE.exec(line.trimEnd());
    if (match === null) return { ok: false, reason: "bad_line" };
    const [key, type, severity, polarity, wait, price] = match;
    if (seen.has(key)) continue;
    seen.add(key);
    const event = toEvent({ type, severity, polarity, wait, price }, reportText);
    if (event === null) return { ok: false, reason: "bad_line" };
    events.push(event);
  }
  return { ok: true, events };
}

type Fields = { type: string; severity: string; polarity: string; wait: string; price: string };

function toEvent(fields: Fields, reportText: string): OfflineEvent | null {
  const type = EventTypeSchema.safeParse(fields.type);
  const severity = SeveritySchema.safeParse(SEVERITY[fields.severity]);
  if (!type.success || !severity.success) return null;

  const droppedNumbers: OfflineEvent["droppedNumbers"] = [];
  const keep = (text: string, kind: "wait" | "price", isInText: (value: number, text: string) => boolean): number | null => {
    if (text === "-") return null;
    const value = Number(text);
    if (isInText(value, reportText)) return value;
    droppedNumbers.push(kind);
    return null;
  };

  const candidate = EventCandidateSchema.safeParse({
    type: type.data,
    severity: severity.data,
    description: describeFromReport(type.data, reportText),
    waitMinutes: keep(fields.wait, "wait", isWaitInText),
    priceKzt: keep(fields.price, "price", isPriceInText),
  });
  if (!candidate.success) return null;
  return { candidate: candidate.data, polarity: fields.polarity === "r" ? "resolved" : "present", droppedNumbers };
}

/** The first sentence of the report that is about this type, else the whole report. Verbatim, at most 300 characters. */
export function describeFromReport(type: EventType, reportText: string): string {
  const text = reportText.replace(/\s+/gu, " ").trim();
  const sentences = text.match(/[^\s][^]*?(?:[.!?…]+(?=\s|$)|$)/gu) ?? [text];
  const own = sentences.find((sentence) => suggestTypes(sentence).includes(type));
  return cutText((own ?? text).trim(), DESCRIPTION_MAX);
}

function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  return `${(space > max / 2 ? head.slice(0, space) : head).trimEnd()}…`;
}
