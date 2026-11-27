/**
 * Rules for events that came from another phone. A signature says which phone wrote an event, not that
 * it is true, so an incoming event can only be a short-lived unverified warning. The relay format already
 * drops official and confirmed ones. A signed event cannot be changed: the original is kept for passing on,
 * one that claims to live longer than its type does is refused, and the app shows `asUnverified` of it. Pure.
 */
import { COMMUNITY_CONFIDENCE, EVENT_TTL_MINUTES } from "@/domain/events";
import type { TravelEvent } from "@/domain/types";
import { MAX_HOPS, type SignedEvent } from "./relay-port";

export type RejectReason = "expired" | "too_many_hops" | "own" | "unknown_place" | "demo_off" | "bad_time" | "empty_text";

export type IncomingContext = {
  now: string;
  /** Events made on this phone: they came back. */
  ownIds: ReadonlySet<string>;
  /** Places and road sections of the region pack. */
  known: { poiIds: ReadonlySet<string>; edgeIds: ReadonlySet<string> };
  /** Demo events are accepted only by a build in demo mode. */
  demoAllowed: boolean;
};

export type IncomingResult = { accepted: SignedEvent[]; rejected: Partial<Record<RejectReason, number>> };

/** Clocks of two phones differ; more than this is a wrong or invented time. */
const CLOCK_SKEW_MS = 10 * 60_000;

export function acceptIncoming(events: readonly SignedEvent[], context: IncomingContext): IncomingResult {
  const accepted: SignedEvent[] = [];
  const rejected: IncomingResult["rejected"] = {};
  for (const item of events) {
    const result = acceptOne(item, context);
    if (typeof result === "string") rejected[result] = (rejected[result] ?? 0) + 1;
    else accepted.push(result);
  }
  return { accepted, rejected };
}

function acceptOne(item: SignedEvent, { now, ownIds, known, demoAllowed }: IncomingContext): SignedEvent | RejectReason {
  const nowMs = Date.parse(now);
  if (item.event.source === "demo" && !demoAllowed) return "demo_off";
  if (ownIds.has(item.event.id)) return "own";
  if (item.hops + 1 > MAX_HOPS) return "too_many_hops";
  if (!isKnownPlace(item.event, known)) return "unknown_place";
  if (Date.parse(item.event.observedAt) > nowMs + CLOCK_SKEW_MS) return "bad_time";
  if (item.event.status === "expired") return "expired";
  const event = asUnverified(item.event);
  if (event.description === "") return "empty_text";
  if (event.expiresAt !== item.event.expiresAt) return "bad_time";
  if (Date.parse(event.expiresAt) <= nowMs) return "expired";
  return { ...item, hops: item.hops + 1 };
}

function isKnownPlace({ poiId, edgeId }: TravelEvent, known: IncomingContext["known"]): boolean {
  if (poiId !== undefined && !known.poiIds.has(poiId)) return false;
  if (edgeId !== undefined && !known.edgeIds.has(edgeId)) return false;
  return poiId !== undefined || edgeId !== undefined;
}

export function asUnverified(event: TravelEvent): TravelEvent {
  const longest = Date.parse(event.observedAt) + EVENT_TTL_MINUTES[event.type] * 60_000;
  const tooLong = Date.parse(event.expiresAt) > longest;
  return {
    ...event,
    status: "unverified",
    source: event.source === "demo" ? "demo" : "community",
    confidence: Math.min(event.confidence, COMMUNITY_CONFIDENCE),
    expiresAt: tooLong ? isoSeconds(longest) : event.expiresAt,
    description: plainText(event.description),
  };
}

/** Control and text-direction characters can make a line read differently from what it says. */
export function plainText(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/[؜​-‏‪-‮⁠-⁩﻿]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function isoSeconds(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}
