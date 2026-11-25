"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { RegionPack, Trip } from "@/domain/types";
import { formatClock } from "@/i18n/format";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { SelectField, TextField } from "./fields";
import { currentOrNextIndex, isOvernight, positionPoiIds, type StopState, type TimelineDay } from "./trip-progress";

type Position = Pick<Trip, "currentPoiId" | "currentDay" | "currentMinute">;

type NowCardProps = {
  trip: Trip;
  pack: RegionPack;
  states: readonly StopState[];
  days: readonly TimelineDay[];
  nameOf: (id: string) => string;
  canRecompute: boolean;
  onVisited: (index: number) => void;
  onSkipped: (index: number) => void;
  onPosition: (position: Position) => Promise<boolean>;
  onRecompute: () => void;
};

export function NowCard({ trip, pack, states, days, nameOf, canRecompute, onVisited, onSkipped, onPosition, onRecompute }: NowCardProps) {
  const t = useMessages(tripMessages);
  const headingId = useId();
  const index = currentOrNextIndex(states);
  const stop = index === -1 ? null : trip.activePlan.stops[index];
  const overnight = stop !== null && isOvernight(stop, pack);
  const unmarked = trip.activePlan.stops.filter((_, i) => states[i] === "unmarked").map((s) => nameOf(s.poiId));

  return (
    <Card>
      {/* Focus lands here after an action: the pressed button is gone by then. */}
      <h2 id="trip-now" tabIndex={-1} className="text-lg font-semibold outline-none">
        {t.nowTitle}
      </h2>
      <p className="mt-2 break-words">{t.nowAt(nameOf(trip.currentPoiId))}</p>
      <p className="text-mute">{t.nowWhen(trip.currentDay, formatClock(trip.currentMinute))}</p>

      <PositionForm trip={trip} pack={pack} nameOf={nameOf} onSave={onPosition} />

      <section aria-labelledby={headingId} className="mt-4 border-t border-line pt-4">
        <h3 id={headingId} className="text-sm text-mute">
          {stop && states[index] === "here" ? t.stateHere : t.nextTitle}
        </h3>
        {stop ? (
          <>
            <p className="break-words font-medium">{overnight ? t.nextNight(nameOf(stop.poiId)) : nameOf(stop.poiId)}</p>
            <p className="text-sm text-mute">
              {states[index] === "here"
                ? overnight
                  ? t.hereNight
                  : t.hereStop
                : stop.day === trip.currentDay
                  ? t.nextAt(formatClock(stop.arrivalMinute))
                  : t.nextDayAt(stop.day, formatClock(stop.arrivalMinute))}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => onVisited(index)} aria-label={t.markAria(overnight ? t.slept(stop.day + 1) : t.visited, nameOf(stop.poiId))}>
                {overnight ? t.slept(stop.day + 1) : t.visited}
              </Button>
              {overnight ? null : (
                <Button variant="secondary" onClick={() => onSkipped(index)} aria-label={t.markAria(t.skipped, nameOf(stop.poiId))}>
                  {t.skipped}
                </Button>
              )}
            </div>
          </>
        ) : (
          <Finish days={days} nameOf={nameOf} atFinish={trip.currentPoiId === trip.input.endId && trip.currentDay === trip.input.days} />
        )}
      </section>

      {unmarked.length > 0 ? <p className="mt-4 text-sm text-warn">{t.unmarkedNotice(unmarked.join(", "))}</p> : null}

      <Button variant="secondary" className="mt-4 w-full" onClick={onRecompute} disabled={!canRecompute}>
        {t.recompute}
      </Button>
    </Card>
  );
}

function Finish({ days, nameOf, atFinish }: { days: readonly TimelineDay[]; nameOf: (id: string) => string; atFinish: boolean }) {
  const t = useMessages(tripMessages);
  const finish = days.at(-1)?.finish;
  if (!finish || atFinish) return <p>{t.nothingAhead}</p>;
  return (
    <>
      <p className="break-words font-medium">{t.nextFinish(nameOf(finish.poiId))}</p>
      {finish.arrivalMinute === null ? null : <p className="text-sm text-mute">{t.finishAt(formatClock(finish.arrivalMinute))}</p>}
    </>
  );
}

function PositionForm({
  trip,
  pack,
  nameOf,
  onSave,
}: {
  trip: Trip;
  pack: RegionPack;
  nameOf: (id: string) => string;
  onSave: (position: Position) => Promise<boolean>;
}) {
  const t = useMessages(tripMessages);
  const id = useId();
  const [draft, setDraft] = useState<{ poiId: string; day: string; time: string } | null>(null);
  const [error, setError] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setDraft(null);
    setError(false);
    toggleRef.current?.focus();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const minute = parseClock(draft.time);
    if (minute === null) {
      setError(true);
      document.getElementById(`${id}-time`)?.focus();
      return;
    }
    if (await onSave({ currentPoiId: draft.poiId, currentDay: Number(draft.day), currentMinute: minute })) close();
  };

  const options = positionPoiIds(pack);
  return (
    <div className="mt-3">
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={draft !== null}
        aria-controls={`${id}-form`}
        onClick={() =>
          draft
            ? close()
            : setDraft({ poiId: trip.currentPoiId, day: String(trip.currentDay), time: formatClock(trip.currentMinute) })
        }
        className="min-h-11 text-left text-accent underline underline-offset-4"
      >
        {t.changePosition}
      </button>
      {draft ? (
        <form id={`${id}-form`} onSubmit={submit} noValidate className="mt-2 space-y-3">
          <SelectField
            id={`${id}-place`}
            label={t.positionPlace}
            hint={t.positionHint}
            value={draft.poiId}
            onChange={(event) => setDraft({ ...draft, poiId: event.target.value })}
          >
            {options.includes(draft.poiId) ? null : <option value={draft.poiId}>{nameOf(draft.poiId)}</option>}
            {options.map((poiId) => (
              <option key={poiId} value={poiId}>
                {nameOf(poiId)}
              </option>
            ))}
          </SelectField>
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              id={`${id}-day`}
              label={t.positionDay}
              value={draft.day}
              onChange={(event) => setDraft({ ...draft, day: event.target.value })}
            >
              {Array.from({ length: trip.input.days }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </SelectField>
            <TextField
              id={`${id}-time`}
              type="time"
              label={t.positionTime}
              error={error ? t.positionTimeError : null}
              value={draft.time}
              onChange={(event) => {
                setError(false);
                setDraft({ ...draft, time: event.target.value });
              }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{t.savePosition}</Button>
            <Button variant="quiet" onClick={close}>
              {t.cancel}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function parseClock(text: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
