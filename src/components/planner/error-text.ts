import type { PlannerText } from "@/i18n/planner";
import { groupDigits, type DraftField, type FieldError } from "./form-model";

export function errorText(t: PlannerText, error: FieldError): string {
  switch (error.code) {
    case "required":
      return t.errorRequired;
    case "number":
      return t.errorNumber;
    case "integer":
      return t.errorInteger;
    case "date":
      return t.errorDate;
    case "place":
      return t.errorPlace;
    case "reserve_above_budget":
      return t.errorReserve;
    case "min":
      return t.errorMin(groupDigits(String(error.limit)));
    case "above":
      return t.errorAbove(groupDigits(String(error.limit)));
    case "max":
      return t.errorMax(groupDigits(String(error.limit)));
    case "invalid":
      return t.errorInvalid;
  }
}

/** The label a field carries in the form, for messages that name fields elsewhere. */
export function fieldLabel(t: PlannerText, field: DraftField): string {
  switch (field) {
    case "days":
      return t.daysLegend;
    case "people":
      return t.peopleField;
    case "requiredPoiIds":
      return t.requiredTitle;
    default:
      return t[field];
  }
}
