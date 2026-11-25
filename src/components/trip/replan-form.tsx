"use client";

import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import type { RegionPack, Trip } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import { resilienceMessages } from "@/i18n/resilience";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { EventList } from "./event-list";
import { CheckboxRows, TextField } from "./fields";
import { parseKzt, spentTotal, totalFromRemaining } from "./trip-budget";
import { activeEvents, attractionsAhead, releasableRequired, remainingFieldText, type BudgetFieldError, type ReplanDraft } from "./trip-replan";
import { useNow } from "./use-trip";

export const REMAINING_FIELD_ID = "replan-remaining";

type ReplanFormProps = {
  trip: Trip;
  pack: RegionPack;
  nameOf: (id: string) => string;
  draft: ReplanDraft;
  error: BudgetFieldError | null;
  /** Places the last proposal added; the traveler may refuse them too. */
  addedPoiIds: readonly string[];
  demoMode: boolean;
  /** Plan B (E8): nights the sheet was opened to do without. */
  assumableNights: readonly string[];
  onChange: (draft: ReplanDraft) => void;
  onSubmit: () => void;
};

export function ReplanForm({ trip, pack, nameOf, draft, error, addedPoiIds, demoMode, assumableNights, onChange, onSubmit }: ReplanFormProps) {
  const t = useMessages(tripMessages);
  const resilience = useMessages(resilienceMessages);
  const now = useNow();
  const option = (id: string) => ({ id, label: nameOf(id) });

  const ahead = attractionsAhead(trip, pack).map((stop) => stop.poiId);
  const avoided = trip.input.avoidPoiIds ?? [];
  // Ticked places stay in the list even when they are no longer part of any route.
  const avoidable = [...new Set([...ahead, ...addedPoiIds, ...draft.avoidPoiIds])].filter((id) => !avoided.includes(id));
  const required = releasableRequired(trip);
  const remainingText = draft.remainingText ?? remainingFieldText(trip);
  const remaining = draft.remainingText === null ? null : parseKzt(draft.remainingText);
  const total = remaining === null ? null : totalFromRemaining(remaining, trip);
  const errorText = error === "not_a_number" ? t.errNumber : error === "below_reserve" ? t.errReserve : error === "empty" ? t.errEmpty : null;
  const hasPrepayable = trip.expenses.some((expense) => ["fuel", "food", "lodging"].includes(expense.category));

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <h3 className="text-lg font-semibold">{t.changesTitle}</h3>

      <div className="space-y-2">
        <TextField
          id={REMAINING_FIELD_ID}
          label={t.remainingField}
          hint={t.remainingHint(formatKzt(spentTotal(trip)), formatKzt(trip.input.reserveKzt))}
          error={errorText}
          inputMode="numeric"
          autoComplete="off"
          value={remainingText}
          onChange={(event) => onChange({ ...draft, remainingText: event.target.value })}
        />
        {total?.ok && total.totalKzt !== trip.input.budgetKzt ? <p className="text-sm">{t.remainingTotal(formatKzt(total.totalKzt))}</p> : null}
        {hasPrepayable ? <p className="text-sm text-warn">{t.prepaidNote}</p> : null}
      </div>

      <div>
        {avoidable.length > 0 ? (
          <CheckboxRows
            legend={t.avoidTitle}
            options={avoidable.map(option)}
            selected={draft.avoidPoiIds}
            onChange={(avoidPoiIds) => onChange({ ...draft, avoidPoiIds })}
          />
        ) : (
          <p className="text-mute">{t.avoidNone}</p>
        )}
        {avoided.length > 0 ? <p className="mt-1 text-sm text-mute">{t.alreadyAvoided(avoided.map(nameOf).join(", "))}</p> : null}
      </div>

      {required.length > 0 ? (
        <CheckboxRows
          legend={t.releaseTitle}
          hint={t.releaseHint}
          options={required.map(option)}
          selected={draft.releasePoiIds}
          onChange={(releasePoiIds) => onChange({ ...draft, releasePoiIds })}
        />
      ) : null}

      {assumableNights.length > 0 ? (
        <CheckboxRows
          legend={resilience.sheetNightTitle}
          hint={resilience.sheetNightHint}
          options={assumableNights.map((id) => ({ id, label: resilience.sheetNightOption(nameOf(id)) }))}
          selected={draft.noNightPoiIds}
          onChange={(noNightPoiIds) => onChange({ ...draft, noNightPoiIds })}
        />
      ) : null}

      <section aria-labelledby="replan-events">
        <h4 id="replan-events" className="font-medium">
          {t.eventsTitle}
        </h4>
        <p className="mb-2 mt-1 text-sm text-mute">{t.eventsHint}</p>
        <EventList events={activeEvents(pack.events, now)} nameOf={nameOf} />
      </section>

      {demoMode && ahead.length > 0 ? (
        <div className="rounded-card border border-dashed border-warn p-4">
          <CheckboxRows
            legend={t.demoTitle}
            hint={t.demoHint}
            options={ahead.map(option)}
            selected={draft.demoClosedPoiIds}
            onChange={(demoClosedPoiIds) => onChange({ ...draft, demoClosedPoiIds })}
          />
        </div>
      ) : null}

      <Button type="submit" className="w-full">
        {t.compute}
      </Button>
    </form>
  );
}
