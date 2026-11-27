/**
 * The road assistant's reasoning, pure: what the traveler wrote (already read by the model or the keyword
 * hints) plus the trip → what can be done about it. Every action is a question for the planner (a replan
 * draft) or a pointer to a screen; the route itself is always computed by the engine and accepted by the
 * person. The AI understands the trouble, the algorithm solves it.
 */
import { numbersInText } from "@/components/offline-ai/numbers-in-text";
import { attractionsAhead, EMPTY_DRAFT, type ReplanDraft } from "@/components/trip/trip-replan";
import type { EventCandidate } from "@/domain/contracts";
import type { EventType, RegionPack, Trip } from "@/domain/types";
import { placeForms } from "@/i18n/place-forms";

export type Understood = { candidate: EventCandidate; resolved: boolean; poiId: string | null };

export type Suggestion =
  /** Leave a place out of the rest of the trip: closed, a long queue, bad weather there. */
  | { kind: "avoid"; poiId: string; because: EventType; draft: ReplanDraft }
  /** Plan the rest with the money that is left. */
  | { kind: "budget"; remainingKzt: number; draft: ReplanDraft }
  /** Drop what is ahead and drive home the short way. */
  | { kind: "home"; draft: ReplanDraft }
  /** Late or dark: the departure deadline and the ready plan B are on the trip screen. */
  | { kind: "deadline" }
  /** The trouble is over: nothing to change. */
  | { kind: "resolved"; poiId: string | null }
  /** Tell the people driving there: the same text as a report. */
  | { kind: "warn"; poiId: string | null };

export type Situation = { understood: Understood[]; suggestions: Suggestion[] };

/** Waiting this long is worth thinking about the next place instead. */
const LONG_WAIT_MIN = 30;
/** Below this a number is not the money left for a trip. */
const MIN_BUDGET_KZT = 1000;

const MONEY = /(осталось|остал[ао]сь|оста[её]тся|деньг|денег|бюджет|тенге|₸|ақша|қалды|теңге)/iu;
const HOME = /(домой|обратно|назад в|устал|хватит|үйге|қайтамыз|қайтқымыз|шаршад)/iu;
const LATE = /(темн|ноч|не успева|опаздыва|поздно|кеш|қараң|түн|үлгермей)/iu;

export function readSituation(input: {
  text: string;
  candidates: readonly EventCandidate[];
  resolved: readonly EventCandidate[];
  trip: Trip;
  pack: RegionPack;
}): Situation {
  const { text, trip, pack } = input;
  const ahead = attractionsAhead(trip, pack).map((stop) => stop.poiId);
  const named = placeIn(text, pack, ahead);
  // Without a name the trouble is where the traveler is going next.
  const place = named ?? ahead[0] ?? null;

  const understood: Understood[] = [
    ...input.candidates.map((candidate) => ({ candidate, resolved: false, poiId: place })),
    ...input.resolved.map((candidate) => ({ candidate, resolved: true, poiId: place })),
  ];

  const suggestions: Suggestion[] = [];
  const add = (next: Suggestion) => {
    const same = suggestions.some((one) => one.kind === next.kind && poiOf(one) === poiOf(next));
    if (!same) suggestions.push(next);
  };

  if (HOME.test(text) && ahead.length > 0) add({ kind: "home", draft: avoiding(trip, ahead) });

  const money = MONEY.test(text) ? remainingIn(text) : null;
  if (money !== null) add({ kind: "budget", remainingKzt: money, draft: { ...EMPTY_DRAFT, remainingText: String(money) } });

  for (const { candidate, resolved } of understood) {
    if (resolved) {
      add({ kind: "resolved", poiId: place });
      continue;
    }
    if (place !== null && ahead.includes(place) && blocksVisit(candidate)) {
      add({ kind: "avoid", poiId: place, because: candidate.type, draft: avoiding(trip, [place]) });
    }
  }

  if (LATE.test(text) || understood.some(({ candidate }) => candidate.type === "weather" && candidate.severity !== "info")) {
    add({ kind: "deadline" });
  }
  if (understood.some((one) => !one.resolved)) add({ kind: "warn", poiId: place });

  return { understood, suggestions };
}

/** Worth going around: closed, unusable, or a long wait. Toilets and litter are worth a warning only. */
function blocksVisit(candidate: EventCandidate): boolean {
  if (candidate.type === "closure") return true;
  if (candidate.type === "toilet" || candidate.type === "waste" || candidate.type === "price") return false;
  if (candidate.severity === "critical") return true;
  return (candidate.type === "crowd" || candidate.type === "parking") && (candidate.waitMinutes ?? 0) >= LONG_WAIT_MIN;
}

function avoiding(trip: Trip, poiIds: readonly string[]): ReplanDraft {
  const required = new Set(trip.input.requiredPoiIds);
  return { ...EMPTY_DRAFT, avoidPoiIds: [...poiIds], releasePoiIds: poiIds.filter((id) => required.has(id)) };
}

/** "Осталось 30 тысяч", "ақша 40 мың қалды": the largest amount of money in the text. */
function remainingIn(text: string): number | null {
  const amounts = numbersInText(text)
    .filter((mention) => mention.unit !== "minutes" && mention.value >= MIN_BUDGET_KZT)
    .map((mention) => mention.value);
  return amounts.length > 0 ? Math.max(...amounts) : null;
}

/** A place ahead named in the text, by its name or its short form ("Кольсай", "Чарын"). */
function placeIn(text: string, pack: RegionPack, ahead: readonly string[]): string | null {
  const lower = text.toLowerCase();
  for (const id of ahead) {
    const poi = pack.pois.find((one) => one.id === id);
    const names = [poi?.name, placeForms(id, "ru")?.short, placeForms(id, "kk")?.short].filter((name): name is string => !!name);
    // A stem is enough: "Кольсае", "Чарына", "Көлсайда".
    if (names.some((name) => lower.includes(stem(name)))) return id;
  }
  return null;
}

function stem(name: string): string {
  const word = name.toLowerCase().replace(/\s*(№\s*\d+|\d+)$/u, "").trim();
  return word.length > 5 ? word.slice(0, -1) : word;
}

function poiOf(suggestion: Suggestion): string | null {
  return "poiId" in suggestion ? suggestion.poiId : null;
}
