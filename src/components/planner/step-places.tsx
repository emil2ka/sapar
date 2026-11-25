import type { POI } from "@/domain/types";
import { formatDuration, formatKzt } from "@/i18n/format";
import type { Locale } from "@/i18n/messages";
import { interestLabels, type Interest, type PlannerText } from "@/i18n/planner";
import { useLocale } from "@/i18n/use-locale";
import { Choice } from "./fields";
import { selectedRequired } from "./form-model";
import { PackNotice, type PackView } from "./pack-notice";
import { fieldId, type StepProps } from "./step-props";

type StepPlacesProps = StepProps & { pack: PackView; interests: readonly Interest[] };

export function StepPlaces({ t, draft, change, pack, interests }: StepPlacesProps) {
  const locale = useLocale();
  const required = selectedRequired(draft, pack.places);

  return (
    <div className="space-y-8">
      <fieldset>
        <legend className="font-medium">{t.interests}</legend>
        <p className="mt-1 text-sm text-mute">{t.interestsHint}</p>
        <div className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
          {interests.map((interest, index) => (
            <Choice
              key={interest}
              type="checkbox"
              id={index === 0 ? fieldId("interests") : undefined}
              checked={draft.interests.includes(interest)}
              onChange={(checked) => change("interests", toggled(draft.interests, interest, checked))}
              className="items-center"
            >
              {interestLabels[locale][interest]}
            </Choice>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-medium">{t.requiredTitle}</legend>
        <p className="mt-1 max-w-prose text-sm text-mute">{t.requiredHint}</p>
        <PackNotice t={t} pack={pack} className="mt-3" />
        {pack.places ? (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {pack.places.selectable.map((poi, index) => (
              <li key={poi.id}>
                <Choice
                  type="checkbox"
                  id={index === 0 ? fieldId("requiredPoiIds") : undefined}
                  checked={required.includes(poi.id)}
                  onChange={(checked) => change("requiredPoiIds", toggled(required, poi.id, checked))}
                  className="items-start py-3"
                >
                  <span className="min-w-0">
                    <span className="block">{poi.name}</span>
                    <span className="block text-sm text-mute">{placeFacts(t, poi, locale)}</span>
                  </span>
                </Choice>
              </li>
            ))}
          </ul>
        ) : null}
      </fieldset>

      {pack.places && pack.places.blocked.length > 0 ? (
        <section aria-labelledby="plan-blocked">
          <h3 id="plan-blocked" className="text-sm font-medium text-mute">
            {t.blockedTitle}
          </h3>
          <ul className="mt-2 space-y-2 text-sm">
            {pack.places.blocked.map(({ poi, reasons }) => (
              <li key={poi.id}>
                {poi.name}
                <span className="text-mute">: {reasons.map((reason) => t[`block_${reason}`]).join("; ")}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function toggled(values: readonly string[], value: string, on: boolean): string[] {
  const rest = values.filter((item) => item !== value);
  return on ? [...rest, value] : rest;
}

/** Selectable places always have known fees; a zero is shown as the number in the data, not as "free". */
function placeFacts(t: PlannerText, poi: POI, locale: Locale): string {
  const perPerson = poi.feePerPersonKzt ?? 0;
  const fixed = poi.fixedFeeKzt ?? 0;
  const facts = [t.visitTime(formatDuration(poi.visitMinutes, locale))];
  if (perPerson > 0) facts.push(t.feePerPerson(formatKzt(perPerson)));
  if (fixed > 0) facts.push(t.feeFixed(formatKzt(fixed)));
  if (perPerson === 0 && fixed === 0) facts.push(t.feeZero(formatKzt(0)));
  return facts.join(", ");
}
