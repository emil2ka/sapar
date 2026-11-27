import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { NightDriving } from "@/domain/types";
import { formatClock, formatDuration } from "@/i18n/format";
import type { PlannerText } from "@/i18n/planner";
import { useLocale } from "@/i18n/use-locale";
import { Choice, DateField, FieldErrorText, SelectField, TextField } from "./fields";
import { DAILY_MINUTE_OPTIONS, DAY_OPTIONS, NIGHT_DRIVING_OPTIONS } from "./form-model";
import { PackNotice, type PackView } from "./pack-notice";
import { formatPickedDate } from "./plan-view";
import { fieldId, type StepProps } from "./step-props";

export function StepTrip({ t, draft, errorFor, change, reveal, pack }: StepProps & { pack: PackView }) {
  const locale = useLocale();
  const bases = pack.places?.bases.map((poi) => ({ value: poi.id, label: poi.name })) ?? [];

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="grid gap-5 sm:col-span-2 sm:grid-cols-2">
        {(["startId", "endId"] as const).map((field) => (
          <SelectField
            key={field}
            id={fieldId(field)}
            label={t[field]}
            value={draft[field]}
            // Until the pack is here the chosen id is kept, but there is nothing to choose from yet.
            options={withCurrent(bases, draft[field], pack.places === null ? "…" : draft[field])}
            disabled={pack.places === null}
            onChange={(value) => change(field, value)}
            error={errorFor(field)}
          />
        ))}
        <PackNotice t={t} pack={pack} className="sm:col-span-2" />
      </div>

      <DateField
        id={fieldId("startDate")}
        label={t.startDate}
        value={draft.startDate}
        display={formatPickedDate(draft.startDate, locale)}
        onChange={(value) => change("startDate", value)}
        onBlur={() => reveal("startDate")}
        error={errorFor("startDate")}
      />

      <DaysField t={t} draft={draft} errorFor={errorFor} change={change} />

      <TextField
        id={fieldId("people")}
        inputMode="numeric"
        label={t.peopleField}
        value={draft.people}
        onChange={(value) => change("people", value)}
        onBlur={() => reveal("people")}
        error={errorFor("people")}
      />

      <SelectField
        id={fieldId("dailyMinutes")}
        label={t.dailyMinutes}
        hint={dailyHint(t, draft.dailyMinutes)}
        value={draft.dailyMinutes}
        options={withCurrent(
          DAILY_MINUTE_OPTIONS.map((value) => ({ value, label: formatDuration(Number(value), locale) })),
          draft.dailyMinutes,
          draft.dailyMinutes,
        )}
        onChange={(value) => change("dailyMinutes", value)}
        error={errorFor("dailyMinutes")}
      />

      <SelectField
        id={fieldId("nightDriving")}
        label={t.nightDriving}
        value={draft.nightDriving}
        options={NIGHT_DRIVING_OPTIONS.map((value) => ({ value, label: nightDrivingLabel(t, value) }))}
        onChange={(value) => change("nightDriving", NIGHT_DRIVING_OPTIONS.find((option) => option === value) ?? draft.nightDriving)}
        error={errorFor("nightDriving")}
      />
    </div>
  );
}

function DaysField({ t, draft, errorFor, change }: Pick<StepProps, "t" | "draft" | "errorFor" | "change">) {
  const error = errorFor("days");
  const errorId = `${fieldId("days")}-error`;
  return (
    <fieldset className="min-w-0" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1.5 text-sm">{t.daysLegend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {DAY_OPTIONS.map((value, index) => (
          <Choice
            key={value}
            type="radio"
            id={index === 0 ? fieldId("days") : undefined}
            name={fieldId("days")}
            checked={draft.days === value}
            onChange={(checked) => checked && change("days", value)}
            className="items-center rounded-control border border-line bg-field px-2 text-sm has-checked:border-accent"
          >
            {t.days(Number(value))}
          </Choice>
        ))}
      </div>
      {error ? <FieldErrorText id={errorId} text={error} /> : null}
    </fieldset>
  );
}

function nightDrivingLabel(t: PlannerText, value: NightDriving): string {
  return { allow: t.nightDrivingAllow, avoid: t.nightDrivingAvoid, forbid: t.nightDrivingForbid }[value];
}

/** A select always has its current value among the options, even one the data no longer offers. */
function withCurrent(options: { value: string; label: string }[], value: string, label: string) {
  return options.some((option) => option.value === value) ? options : [{ value, label }, ...options];
}

function dailyHint(t: PlannerText, dailyMinutes: string): string | undefined {
  const minutes = Number(dailyMinutes);
  if (!Number.isFinite(minutes)) return undefined;
  const end = DAY_START_MINUTE + minutes;
  const hint = end >= 1440 ? t.dailyHintNextDay : t.dailyHint;
  return hint(formatClock(DAY_START_MINUTE), formatClock(end));
}
