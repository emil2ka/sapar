"use client";

import { Card } from "@/components/ui/card";
import type { Trip } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import { formatBalance, tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { categoryLabel } from "./category-label";
import { summarizeBudget } from "./trip-budget";

export function BudgetPanel({ trip }: { trip: Trip }) {
  const t = useMessages(tripMessages);
  const summary = summarizeBudget(trip);
  return (
    <Card>
      <h2 className="text-lg font-semibold">{t.budgetTitle}</h2>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
        <dt className="text-mute">{t.budgetTotal}</dt>
        <dd className="text-right">{formatKzt(summary.budgetKzt)}</dd>
        <dt className="text-mute">{t.spent}</dt>
        <dd className="text-right">{formatKzt(summary.spentKzt)}</dd>
        <dt className="font-medium">{t.remaining}</dt>
        <dd className="text-right font-medium">{formatBalance(summary.remainingKzt)}</dd>
        <dt className="text-mute">{t.reserve}</dt>
        <dd className="text-right">{formatKzt(summary.reserveKzt)}</dd>
        <dt className="text-mute">{t.planTotal}</dt>
        <dd className="text-right">{formatKzt(summary.plannedKzt)}</dd>
      </dl>
      {summary.remainingKzt < 0 ? (
        <p className="mt-3 text-sm text-danger">{t.overBudget}</p>
      ) : summary.belowReserve ? (
        <p className="mt-3 text-sm text-warn">{t.belowReserve}</p>
      ) : null}

      <table className="mt-4 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-mute">
            <th scope="col" className="py-2 pr-2 text-left font-normal">
              {t.category}
            </th>
            <th scope="col" className="py-2 pr-2 text-right font-normal">
              {t.planned}
            </th>
            <th scope="col" className="py-2 text-right font-normal">
              {t.actual}
            </th>
          </tr>
        </thead>
        <tbody>
          {summary.rows.map((row) => (
            <tr key={row.category} className="border-t border-line align-top">
              <th scope="row" className="py-2 pr-2 text-left font-normal">
                {categoryLabel(row.category, t)}
                {row.actualKzt > row.plannedKzt ? <span className="block text-warn">{t.abovePlan}</span> : null}
              </th>
              <td className="py-2 pr-2 text-right">{formatKzt(row.plannedKzt)}</td>
              <td className="py-2 text-right">{formatKzt(row.actualKzt)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-line font-medium">
            <th scope="row" className="py-2 pr-2 text-left font-medium">
              {t.total}
            </th>
            <td className="py-2 pr-2 text-right">{formatKzt(summary.plannedKzt)}</td>
            <td className="py-2 text-right">{formatKzt(summary.spentKzt)}</td>
          </tr>
        </tfoot>
      </table>
    </Card>
  );
}
