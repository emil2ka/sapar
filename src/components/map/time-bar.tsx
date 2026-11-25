"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import type { POI } from "@/domain/types";
import { formatClock, formatDuration } from "@/i18n/format";
import { mapMessages } from "@/i18n/map";
import { useLocale, useMessages } from "@/i18n/use-locale";
import type { Clock } from "./clock";
import { dayStyle, ROUTE_LOOK } from "./palette";
import { shortName } from "./places";
import { darkMinutes, momentAt, sliderRange, type DaySchedule } from "./scene/schedule";

export type DayLight = { sunrise: number; sunset: number };

type TimeBarProps = {
  clock: Clock;
  /** Days of the plan; empty = only the sun of today. */
  days: readonly DaySchedule[];
  /** Sunrise and sunset when there is no plan. */
  today: DayLight;
  pois: readonly POI[];
  /** The page chose the day already. */
  dayLocked: boolean;
  onChange: (day: number, minute: number) => void;
  /** Button in front of the days. */
  action?: ReactNode;
};

const THUMB =
  "[&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-4 [&::-webkit-slider-thumb]:border-ground [&::-webkit-slider-thumb]:bg-ink " +
  "[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-4 [&::-moz-range-thumb]:border-ground [&::-moz-range-thumb]:bg-ink";

/** Civil twilight lasts about this long here in winter; after it the road is lit by headlights only. */
const DUSK_MIN = 30;

/** The time slider: moves the sun and the car. A native range input, so keys and screen readers work as everywhere. */
export function TimeBar({ clock, days, today, pois, dayLocked, onChange, action }: TimeBarProps) {
  const t = useMessages(mapMessages);
  const locale = useLocale();
  const sliderId = useId();
  const moment = useSyncExternalStore(clock.subscribe, clock.get, clock.get);
  const schedule = days.find((item) => item.day === moment.day) ?? days[0];
  const light: DayLight = schedule ?? today;
  const range = sliderRange(schedule ?? { ...today, start: today.sunrise, end: today.sunset });
  const minute = Math.min(range.max, Math.max(range.min, Math.round(moment.minute)));
  const name = (id: string) => shortName(pois.find((poi) => poi.id === id)?.name ?? id);

  const at = schedule === undefined ? null : momentAt(schedule, minute);
  const where = at === null ? null : at.kind === "drive" ? t.carOnRoad(name(at.drive.from), name(at.drive.to)) : t.carAt(name(at.poiId));
  const phase = minute >= light.sunrise && minute < light.sunset ? t.lightDay : Math.min(Math.abs(minute - light.sunset), Math.abs(light.sunrise - minute)) <= DUSK_MIN ? t.lightDusk : t.lightNight;
  const dark = schedule === undefined ? 0 : darkMinutes(schedule);
  const share = (value: number) => `${(Math.min(1, Math.max(0, (value - range.min) / (range.max - range.min))) * 100).toFixed(2)}%`;

  return (
    <section aria-label={t.dayLight} className="flex flex-col gap-1 rounded-card border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {action}
          {days.length > 1 && !dayLocked ? (
            <div role="group" aria-label={t.chooseDay} className="flex flex-wrap gap-2">
              {days.map((item) => (
                <button
                  key={item.day}
                  type="button"
                  aria-pressed={item.day === schedule?.day}
                  onClick={() => onChange(item.day, Math.min(Math.max(minute, sliderRange(item).min), sliderRange(item).max))}
                  className={cx(
                    "flex min-h-11 items-center gap-2 rounded-control border px-3 text-sm",
                    item.day === schedule?.day ? "border-accent bg-raised font-medium text-ink" : "border-line text-mute hover:bg-raised hover:text-ink",
                  )}
                >
                  <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: dayStyle(item.day).color }} />
                  {t.day(item.day)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <p className="text-lg font-semibold tabular-nums">
          <label htmlFor={sliderId} className="sr-only">
            {t.timeOfDay}
          </label>
          {formatClock(minute)} <span className="text-sm font-normal text-mute">{phase}</span>
        </p>
      </div>

      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-3 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-line">
          <div className="absolute inset-y-0 bg-mute/45" style={{ left: share(light.sunrise), right: `calc(100% - ${share(light.sunset)})` }} />
          {schedule?.items.map((item, i) =>
            item.kind !== "drive" ? null : (
              <div key={i}>
                <div className="absolute inset-y-[1.5px]" style={{ left: share(item.start), right: `calc(100% - ${share(item.end)})`, background: dayStyle(schedule.day).color }} />
                {item.dark.map((span) => (
                  <div
                    key={span.from}
                    className="absolute inset-y-[1.5px] py-[1.25px]"
                    style={{
                      background: ROUTE_LOOK.night.color,
                      left: share(item.start + span.from * (item.end - item.start)),
                      right: `calc(100% - ${share(item.start + span.to * (item.end - item.start))})`,
                    }}
                  >
                    <div className="h-full" style={{ background: ROUTE_LOOK.night.inside }} />
                  </div>
                ))}
              </div>
            ),
          )}
        </div>
        <input
          id={sliderId}
          type="range"
          min={range.min}
          max={range.max}
          step={5}
          value={minute}
          aria-valuetext={[formatClock(minute), phase, where].filter(Boolean).join(", ")}
          onChange={(event) => onChange(schedule?.day ?? 1, Number(event.currentTarget.value))}
          className={cx("relative m-0 block h-11 w-full cursor-pointer appearance-none bg-transparent", THUMB)}
        />
      </div>

      <div className="flex justify-between gap-x-4 text-sm text-mute tabular-nums">
        <span>
          {t.sunrise} {formatClock(light.sunrise)}
        </span>
        <span>
          {t.sunset} {formatClock(light.sunset)}
        </span>
      </div>
      <p className="mt-1 text-sm">{where ?? <span className="text-mute">{t.sunToday}</span>}</p>
      {schedule === undefined ? null : (
        <p className="text-sm text-mute" style={dark > 0 ? { color: ROUTE_LOOK.night.color } : undefined}>{dark > 0 ? t.darkTotal(formatDuration(dark, locale)) : t.darkNone}</p>
      )}
    </section>
  );
}
