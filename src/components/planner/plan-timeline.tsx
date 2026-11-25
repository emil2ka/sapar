import { formatClock, formatDistance, formatDuration } from "@/i18n/format";
import type { Locale } from "@/i18n/messages";
import type { PlannerText } from "@/i18n/planner";
import { formatTripDate, type TimelineDay, type TimelineItem, type TimelineLeg } from "./plan-view";

type PlanTimelineProps = {
  t: PlannerText;
  locale: Locale;
  days: readonly TimelineDay[];
  startDate: string;
  nameOf: (poiId: string) => string;
};

export function PlanTimeline({ t, locale, days, startDate, nameOf }: PlanTimelineProps) {
  return (
    <div className="space-y-5">
      {days.map((day) => (
        <section key={day.day}>
          <h4 className="text-sm text-mute">{t.dayTitle(day.day, formatTripDate(startDate, day.day, locale))}</h4>
          {day.idle ? (
            <p className="mt-2">{idleText(t, day, nameOf)}</p>
          ) : (
            <ol className="mt-2 space-y-2.5">
              <Row time={formatClock(day.startMinute)}>{t.departure(nameOf(day.startPoiId))}</Row>
              {day.items.map((item) => (
                <Row key={`${item.kind}-${item.poiId}`} time={itemTime(item)} leg={legText(t, locale, item.leg)}>
                  {itemText(t, item, nameOf)}
                </Row>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}

function Row({ time, leg, children }: { time: string; leg?: string | null; children: string }) {
  return (
    <li className="grid grid-cols-[6.25rem_minmax(0,1fr)] gap-x-2">
      <span className="text-sm leading-6 text-mute tabular-nums">{time}</span>
      <span>
        {children}
        {leg ? <span className="block text-sm text-mute">{leg}</span> : null}
      </span>
    </li>
  );
}

function itemTime(item: TimelineItem): string {
  if (item.kind === "visit") return `${formatClock(item.arrivalMinute)}–${formatClock(item.departureMinute)}`;
  return item.arrivalMinute === null ? "" : formatClock(item.arrivalMinute);
}

function itemText(t: PlannerText, item: TimelineItem, nameOf: (poiId: string) => string): string {
  const name = nameOf(item.poiId);
  if (item.kind === "overnight") return t.overnight(name);
  return item.kind === "finish" ? t.finish(name) : name;
}

function legText(t: PlannerText, locale: Locale, leg: TimelineLeg | null): string | null {
  return leg ? t.leg(formatDistance(leg.distanceM, locale), formatDuration(leg.durationMin, locale)) : null;
}

/** A day spent at the base: said plainly instead of listing times where nothing happens. */
function idleText(t: PlannerText, day: TimelineDay, nameOf: (poiId: string) => string): string {
  const last = day.items.at(-1);
  if (last === undefined) return nameOf(day.startPoiId);
  return last.kind === "finish" ? t.idleFinish(nameOf(last.poiId)) : t.idleNight(nameOf(last.poiId));
}
