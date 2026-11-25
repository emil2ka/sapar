import type { PlannerText } from "@/i18n/planner";
import type { DraftField, PlannerDraft } from "./form-model";

export type StepProps = {
  t: PlannerText;
  draft: PlannerDraft;
  /** Text of a visible error, undefined while the field is fine or not checked yet. */
  errorFor: (field: DraftField) => string | undefined;
  change: <K extends DraftField>(field: K, value: PlannerDraft[K]) => void;
  /** The field was left: from now on its error is shown next to it. */
  reveal: (field: DraftField) => void;
};

export function fieldId(field: DraftField): string {
  return `plan-${field}`;
}
