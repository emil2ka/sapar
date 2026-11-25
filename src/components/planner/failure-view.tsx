import type { ReactNode } from "react";
import type { Failure } from "@/domain/contracts";
import { formatKzt } from "@/i18n/format";
import type { PlannerText } from "@/i18n/planner";
import { useLocale } from "@/i18n/use-locale";
import { fieldLabel } from "./error-text";
import { failureReason, type FailureReason } from "./failure";
import { PlannerDraftSchema } from "./form-model";

export function failureTitle(t: PlannerText, code: Failure["code"]): string {
  if (code === "search_exhausted") return t.exhaustedTitle;
  if (code === "invalid_input") return t.invalidTitle;
  return t.infeasibleTitle;
}

type FailureViewProps = { t: PlannerText; failure: Failure; nameOf: (poiId: string) => string };

/** Why there is no plan, in the traveler's language, and what can be changed about it. */
export function FailureView({ t, failure, nameOf }: FailureViewProps) {
  const locale = useLocale();
  const reason = failureReason(failure);
  return <div className="space-y-2 text-mute">{reasonBody(t, reason, nameOf, locale === "ru")}</div>;
}

function reasonBody(t: PlannerText, reason: FailureReason, nameOf: (poiId: string) => string, russian: boolean): ReactNode {
  switch (reason.kind) {
    case "required_unavailable":
      return (
        <>
          <p>{t.reasonRequired}</p>
          <ul className="list-disc space-y-1 pl-5">
            {reason.places.map(({ poiId, block }) => (
              <li key={poiId}>
                <span className="text-ink">{nameOf(poiId)}</span>: {t[`required_${block}`]}
              </li>
            ))}
          </ul>
          <p>{t.adviceRequired}</p>
        </>
      );
    case "budget_below_fixed_costs":
      return (
        <>
          <p>
            {t.reasonBudget(
              formatKzt(reason.foodKzt),
              formatKzt(reason.lodgingKzt),
              formatKzt(reason.reserveKzt),
              formatKzt(reason.budgetKzt),
              formatKzt(reason.shortfallKzt),
            )}
          </p>
          <p>{t.adviceBudget}</p>
        </>
      );
    case "no_road":
      return <p>{t.reasonNoRoad(nameOf(reason.fromId), nameOf(reason.endId))}</p>;
    case "no_combination":
      return (
        <>
          <p>{t.reasonNoCombination}</p>
          <p>{t.adviceCombination}</p>
        </>
      );
    case "search_limit":
      return (
        <>
          <p>{t.reasonSearchLimit}</p>
          <p>{t.adviceSearch}</p>
        </>
      );
    case "unknown_places":
      return <p>{t.reasonUnknownPlaces(reason.poiIds.join(", "))}</p>;
    case "invalid_fields":
      return <p>{t.reasonFields(reason.fields.map((field) => inputFieldLabel(t, field)).join(", "))}</p>;
    case "invalid_pack":
      return <p>{t.reasonPack}</p>;
    case "other":
      // The core words its own messages in Russian only; no translation is invented for them.
      return <p>{russian && reason.message !== "" ? `${reason.message}.` : t.reasonOther}</p>;
  }
}

function inputFieldLabel(t: PlannerText, field: string): string {
  const known = PlannerDraftSchema.keyof().safeParse(field);
  return known.success ? fieldLabel(t, known.data) : field;
}
