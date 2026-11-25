/**
 * Trust fusion for community evidence (PLAN.md §4.6, C0). Pure.
 *
 * Log-odds sum over INDEPENDENT source keys: each key counts once (its latest evidence), weighted by
 * an age decay scaled to the event type's TTL; "resolved" evidence pulls the other way. Returns a
 * probability-like score in (0, 1). It never confirms anything by itself: high trust may raise a
 * penalty or suggest a replan, but `confirmed` stays a human/operator action.
 * Limitation: several devices of one person look like independent keys.
 */
import { COMMUNITY_CONFIDENCE, EVENT_TTL_MINUTES } from "./events";
import type { TravelEvent } from "./types";

export type Evidence = { eventId: string; sourceKey: string; polarity: "present" | "resolved"; observedAt: string };

/** Log-odds added by one fresh independent report (likelihood ratio ≈ 4). */
export const REPORT_LOG_ODDS = 1.4;
/** Prior chosen so that one fresh report gives exactly COMMUNITY_CONFIDENCE (0.4). */
export const PRIOR_LOG_ODDS = Math.log(COMMUNITY_CONFIDENCE / (1 - COMMUNITY_CONFIDENCE)) - REPORT_LOG_ODDS;

export function fuseTrust(evidence: Evidence[], type: TravelEvent["type"], now: string): number {
  const nowMs = Date.parse(now);
  const ttlMs = EVENT_TTL_MINUTES[type] * 60_000;

  const latestByKey = new Map<string, Evidence>();
  for (const item of evidence) {
    const ageMs = nowMs - Date.parse(item.observedAt);
    if (ageMs < 0 || ageMs >= ttlMs) continue; // future-dated or expired evidence is ignored
    const current = latestByKey.get(item.sourceKey);
    if (!current || Date.parse(item.observedAt) > Date.parse(current.observedAt)) latestByKey.set(item.sourceKey, item);
  }
  if (latestByKey.size === 0) return 0;

  let logOdds = PRIOR_LOG_ODDS;
  for (const item of latestByKey.values()) {
    const decay = 1 - (nowMs - Date.parse(item.observedAt)) / ttlMs; // linear: 1 when fresh → 0 at TTL
    logOdds += (item.polarity === "present" ? 1 : -1) * REPORT_LOG_ODDS * decay;
  }
  const p = 1 / (1 + Math.exp(-logOdds));
  return Math.round(p * 1000) / 1000;
}
