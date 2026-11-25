import { formatKzt } from "@/i18n/format";
import { TextField } from "./fields";
import { fixedCostPreview, groupDigits, type DraftErrors, type NumberField } from "./form-model";
import { fieldId, type StepProps } from "./step-props";

const COST_FIELDS = [
  "fuelPriceKztPerL",
  "consumptionLPer100Km",
  "foodPerPersonDayKzt",
  "lodgingPerGroupNightKzt",
] as const satisfies readonly NumberField[];

export function StepBudget({ t, draft, errors, errorFor, change, reveal }: StepProps & { errors: DraftErrors }) {
  const preview = fixedCostPreview(draft, errors);

  const numberField = (field: "budgetKzt" | "reserveKzt" | (typeof COST_FIELDS)[number], extra?: { hint?: string; tag?: string }) => (
    <TextField
      key={field}
      id={fieldId(field)}
      inputMode={field === "consumptionLPer100Km" ? "decimal" : "numeric"}
      label={t[field]}
      hint={extra?.hint}
      tag={extra?.tag}
      value={draft[field]}
      onChange={(value) => change(field, value)}
      onBlur={() => {
        change(field, groupDigits(draft[field]));
        reveal(field);
      }}
      error={errorFor(field)}
    />
  );

  return (
    <div className="space-y-8">
      <div className="grid gap-5 sm:grid-cols-2">
        {numberField("budgetKzt")}
        {numberField("reserveKzt", { hint: t.reserveHint })}
      </div>

      <section aria-labelledby="plan-costs">
        <h3 id="plan-costs" className="font-medium">
          {t.costsTitle}
        </h3>
        <p className="mt-1 max-w-prose text-sm text-mute">{t.costsHint}</p>
        <div className="mt-4 grid gap-5 sm:grid-cols-2">
          {COST_FIELDS.map((field) => numberField(field, { tag: t.estimate }))}
        </div>
      </section>

      <p className={preview !== null && preview.leftKzt < 0 ? "text-sm text-warn" : "text-sm text-mute"}>
        {preview === null
          ? null
          : preview.leftKzt < 0
            ? t.previewShort(formatKzt(preview.foodKzt), formatKzt(preview.lodgingKzt), formatKzt(-preview.leftKzt))
            : t.previewFits(formatKzt(preview.foodKzt), formatKzt(preview.lodgingKzt), formatKzt(preview.leftKzt))}
      </p>
    </div>
  );
}
