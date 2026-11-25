/**
 * Time slack per stop (PLAN.md §4.4, C0): a backward pass over each day finds the latest moment the
 * traveler may leave a stop and still finish the day within the daily limit, before sunset (unless
 * nightDriving is "allow") and within known opening hours. Pure.
 *
 * slackMin = latestDepartureMin − planned departure. Negative slack means the plan already breaks the
 * binding limit (e.g. it reaches the night's base after sunset).
 */
import { DEFAULT_NIGHT_DRIVING, sunTimes, tripDate } from "./daylight";
import { DAY_START_MINUTE } from "./optimizer";
import type { Plan, POI, RegionPack, TripInput } from "./types";

export type SlackLimit = "daylight" | "daily_limit" | "opening_hours";
export type StopSlack = {
  poiId: string;
  day: number;
  latestDepartureMin: number;
  slackMin: number;
  limitedBy: SlackLimit;
};

type DayNode = { poiId: string; departureMin: number | null; visitMinutes: number; isStart: boolean };

export function computeSlack(plan: Plan, input: TripInput, pack: RegionPack): StopSlack[] {
  const poiById = new Map(pack.pois.map((p) => [p.id, p]));
  // Transfer POIs (jeep, gondola) are left from their transfer point: the car is there.
  const routeNode = (id: string) => poiById.get(id)?.transfer?.fromPoiId ?? id;
  const edgeDuration = (fromId: string, toId: string) => {
    const from = routeNode(fromId);
    const to = routeNode(toId);
    return from === to ? 0 : (pack.edges.find((e) => e.id === `${from}__${to}`)?.durationMin ?? null);
  };
  const isBase = (id: string) => pack.overnightBaseIds.includes(id);
  const nightDriving = input.nightDriving ?? DEFAULT_NIGHT_DRIVING;
  const result: StopSlack[] = [];

  let dayStartNode = input.startId;
  for (let day = 1; day <= input.days; day += 1) {
    const dayStops = plan.stops.filter((s) => s.day === day && s.status !== "skipped");
    const attractions = dayStops.filter((s) => !isBase(s.poiId) || s.departureMinute < 1440);
    const overnight = dayStops.find((s) => isBase(s.poiId) && s.departureMinute >= 1440);
    const endNode = overnight?.poiId ?? (day === input.days ? input.endId : dayStartNode);

    const firstLeg = attractions.length > 0 ? edgeDuration(dayStartNode, attractions[0].poiId) : edgeDuration(dayStartNode, endNode);
    const firstArrival = attractions[0]?.arrivalMinute ?? overnight?.arrivalMinute ?? null;
    const startDeparture = firstLeg !== null && firstArrival !== null ? firstArrival - firstLeg : DAY_START_MINUTE;

    const nodes: DayNode[] = [
      { poiId: dayStartNode, departureMin: startDeparture, visitMinutes: 0, isStart: true },
      ...attractions.map((s) => {
        // Transfer stops carry times at the POI; the car leaves the transfer point after the way back.
        const transfer = (poiById.get(s.poiId) as POI | undefined)?.transfer;
        const half = transfer ? Math.round(transfer.durationMin / 2) : 0;
        const back = transfer ? transfer.durationMin - half : 0;
        return {
          poiId: s.poiId,
          departureMin: s.departureMinute + back,
          visitMinutes: s.departureMinute - s.arrivalMinute + half + back,
          isStart: false,
        };
      }),
    ];
    if (nodes.length === 1 && endNode === dayStartNode) {
      dayStartNode = endNode;
      continue; // idle day: nothing to leave
    }

    // Latest arrival at the day's end node.
    const dayLimit = DAY_START_MINUTE + input.dailyMinutes;
    const endPoi = poiById.get(endNode);
    let latestArrival = dayLimit;
    let limitedBy: SlackLimit = "daily_limit";
    if (nightDriving !== "allow" && endPoi) {
      const { sunsetMin } = sunTimes(tripDate(input.startDate, day), endPoi.coordinates);
      if (sunsetMin < latestArrival) {
        latestArrival = sunsetMin;
        limitedBy = "daylight";
      }
    }

    let nextId = endNode;
    const weekday = new Date(`${tripDate(input.startDate, day)}T00:00:00Z`).getUTCDay();
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const node = nodes[i];
      const leg = edgeDuration(node.poiId, nextId);
      if (leg === null) break; // geometry not in pack: no honest slack beyond this point
      let latestDeparture = latestArrival - leg;
      let nodeLimit: SlackLimit = limitedBy;
      const windows = poiById.get(node.poiId)?.openingWindows?.filter((w) => w.weekday === weekday);
      if (!node.isStart && windows && windows.length > 0) {
        const closes = Math.max(...windows.map((w) => toMinute(w.end)));
        if (closes < latestDeparture) {
          latestDeparture = closes;
          nodeLimit = "opening_hours";
        }
      }
      if (node.departureMin !== null) {
        result.push({
          poiId: node.poiId,
          day,
          latestDepartureMin: latestDeparture,
          slackMin: latestDeparture - node.departureMin,
          limitedBy: nodeLimit,
        });
      }
      latestArrival = latestDeparture - node.visitMinutes;
      limitedBy = nodeLimit;
      nextId = node.poiId;
    }
    dayStartNode = endNode;
  }

  // Backward pass pushed entries in reverse; return them in route order.
  return result.sort((a, b) => a.day - b.day || order(plan, a) - order(plan, b));
}

function order(plan: Plan, slack: StopSlack): number {
  const index = plan.stops.findIndex((s) => s.day === slack.day && s.poiId === slack.poiId && s.departureMinute < 1440);
  return index === -1 ? -1 : index; // the day's start node comes first
}

function toMinute(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
