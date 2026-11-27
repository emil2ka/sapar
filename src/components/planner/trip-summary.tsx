"use client";

import { glassRef } from "@/components/glass/glass-registry";
import { placeNames } from "@/components/trip/place-names";
import type { RegionPack } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import { plannerMessages } from "@/i18n/planner";
import { useLocale, useMessages } from "@/i18n/use-locale";
import type { PlannerDraft } from "./form-model";
import { formatTripDate } from "./plan-view";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** What the form holds so far, beside it on a wide screen. Values are shown as typed; checks stay in the form. */
export function TripSummary({ draft, pack }: { draft: PlannerDraft; pack: RegionPack | null }) {
  const t = useMessages(plannerMessages);
  const locale = useLocale();
  const nameOf = placeNames(pack);
  const budget = Number(draft.budgetKzt);
  const rows = [
    { label: t.glanceDate, value: DATE.test(draft.startDate) ? formatTripDate(draft.startDate, 1, locale) : "—" },
    { label: t.glanceDays, value: draft.days || "—" },
    { label: t.glancePeople, value: draft.people || "—" },
    { label: t.glanceBudget, value: draft.budgetKzt !== "" && Number.isFinite(budget) ? formatKzt(budget) : "—" },
  ];
  const places = draft.requiredPoiIds.map(nameOf);

  return (
    <aside
      ref={glassRef}
      data-glass="pane"
      aria-label={t.glanceTitle}
      className="glass rise hidden h-fit rounded-[2rem] p-6 [--d:160ms] lg:sticky lg:top-28 lg:block"
    >
      <h2 className="text-sm text-mute">{t.glanceTitle}</h2>
      <p className="mt-2 text-2xl leading-snug font-light text-balance">
        {nameOf(draft.startId)} → {nameOf(draft.endId)}
      </p>
      <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4">
        {rows.map((row) => (
          <div key={row.label}>
            <dt className="text-sm text-mute">{row.label}</dt>
            <dd className="figure-sm mt-0.5 text-lg">{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 border-t border-line pt-4">
        <p className="text-sm text-mute">{t.glancePlaces}</p>
        <p className="mt-1">{places.length > 0 ? places.join(", ") : t.glanceAnyPlaces}</p>
      </div>
    </aside>
  );
}
