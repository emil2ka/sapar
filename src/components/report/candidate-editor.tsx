"use client";

import { Button } from "@/components/ui/button";
import { DESCRIPTION_MAX } from "@/components/offline-ai/report-output";
import type { EventCandidate } from "@/domain/contracts";
import { EventTypeSchema, SeveritySchema } from "@/domain/schemas";
import { eventTypeLabels, severityLabels, type ReportText } from "@/i18n/report";
import { useLocale } from "@/i18n/use-locale";
import { parseWholeNumber, type DraftErrors } from "./draft-errors";
import { NumberField, SelectField, TextAreaField } from "./fields";

type CandidateEditorProps = {
  t: ReportText;
  index: number;
  candidate: EventCandidate;
  error: DraftErrors["descriptions"][number];
  onChange: (patch: Partial<EventCandidate>) => void;
  onRemove: () => void;
};

/** One event of the preview. Every value can be changed; an empty number means "not known". */
export function CandidateEditor({ t, index, candidate, error, onChange, onRemove }: CandidateEditorProps) {
  const locale = useLocale();
  const id = (name: string) => `candidate-${index}-${name}`;
  const title = t.event(index + 1);
  return (
    <fieldset className="border-t border-line pt-5">
      <legend className="sr-only">{title}</legend>
      <div className="flex items-center justify-between gap-3">
        <p aria-hidden="true" className="font-medium">
          {title}
        </p>
        <Button variant="quiet" aria-label={`${t.eventRemove}: ${title}`} onClick={onRemove} className="-mr-4">
          {t.eventRemove}
        </Button>
      </div>
      <div className="mt-2 grid gap-4 sm:grid-cols-2">
        <SelectField
          id={id("type")}
          label={t.eventType}
          value={candidate.type}
          onChange={(value) => {
            const type = EventTypeSchema.safeParse(value);
            if (type.success) onChange({ type: type.data });
          }}
          options={EventTypeSchema.options.map((value) => ({ value, label: eventTypeLabels[locale][value] }))}
        />
        <SelectField
          id={id("severity")}
          label={t.eventSeverity}
          value={candidate.severity}
          onChange={(value) => {
            const severity = SeveritySchema.safeParse(value);
            if (severity.success) onChange({ severity: severity.data });
          }}
          options={SeveritySchema.options.map((value) => ({ value, label: severityLabels[locale][value] }))}
        />
        <TextAreaField
          id={id("description")}
          label={t.eventDescription}
          rows={2}
          value={candidate.description}
          onChange={(description) => onChange({ description })}
          counter={t.textCount(candidate.description.length, DESCRIPTION_MAX)}
          error={error === "empty" ? t.errorDescription : error === "long" ? t.errorDescriptionLong(DESCRIPTION_MAX) : null}
          className="sm:col-span-2"
        />
        <NumberField
          id={id("wait")}
          label={t.eventWait}
          value={candidate.waitMinutes === null ? "" : String(candidate.waitMinutes)}
          onChange={(value) => onChange({ waitMinutes: parseWholeNumber(value, 4) })}
        />
        <NumberField
          id={id("price")}
          label={t.eventPrice}
          value={candidate.priceKzt === null ? "" : String(candidate.priceKzt)}
          onChange={(value) => onChange({ priceKzt: parseWholeNumber(value, 7) })}
        />
      </div>
    </fieldset>
  );
}
