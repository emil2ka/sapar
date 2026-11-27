import type { HTMLInputTypeAttribute, ReactNode } from "react";
import { cx } from "@/components/ui/cx";

/** Labelled form controls. Hint and error are tied to the control, so a screen reader reads both. */

type FieldProps = {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  /** Short tag for values that are assumptions, e.g. "оценка". */
  tag?: string;
  className?: string;
};

function describedBy({ id, hint, error }: FieldProps): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

function controlClass(error: string | undefined): string {
  return cx(
    // The scroll margin keeps a focused control clear of the sticky top bar and the bottom navigation.
    "min-h-11 w-full min-w-0 scroll-my-28 rounded-control border bg-field px-3 text-base text-ink",
    error ? "border-danger" : "border-ink/20",
  );
}

function FieldFrame({ children, ...field }: FieldProps & { children: ReactNode }) {
  return (
    <div className={cx("min-w-0", field.className)}>
      <label htmlFor={field.id} className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
        {field.label}
        {field.tag ? <EstimateTag text={field.tag} /> : null}
      </label>
      {children}
      {field.hint ? (
        <p id={`${field.id}-hint`} className="mt-1.5 text-sm text-mute">
          {field.hint}
        </p>
      ) : null}
      {field.error ? <FieldErrorText id={`${field.id}-error`} text={field.error} /> : null}
    </div>
  );
}

export function EstimateTag({ text }: { text: string }) {
  return <span className="shrink-0 rounded-md border border-line px-1.5 text-xs leading-5 text-mute">{text}</span>;
}

export function FieldErrorText({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className="mt-1.5 text-sm text-danger">
      {text}
    </p>
  );
}

type TextFieldProps = FieldProps & {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  type?: HTMLInputTypeAttribute;
  inputMode?: "numeric" | "decimal";
};

export function TextField({ value, onChange, onBlur, type = "text", inputMode, ...field }: TextFieldProps) {
  return (
    <FieldFrame {...field}>
      <input
        id={field.id}
        type={type}
        inputMode={inputMode}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-describedby={describedBy(field)}
        aria-invalid={field.error ? true : undefined}
        className={cx(controlClass(field.error), inputMode && "tabular-nums")}
      />
    </FieldFrame>
  );
}

/**
 * A date picked with the phone's own picker but shown in the app's language. iOS draws a date input at
 * its own width (it stuck out of the panel) and in the phone's language («5 Dec 2026»): here the input
 * fills its box and its text is hidden behind `display`, except while it is being edited.
 */
export function DateField({ value, onChange, onBlur, display, ...field }: Omit<TextFieldProps, "type" | "inputMode"> & { display: string }) {
  return (
    <FieldFrame {...field}>
      <div className="relative">
        <input
          id={field.id}
          type="date"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          aria-describedby={describedBy(field)}
          aria-invalid={field.error ? true : undefined}
          className={cx(controlClass(field.error), "date-input peer text-transparent focus:text-ink")}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-10 left-3 flex items-center truncate text-base text-ink peer-focus:opacity-0"
        >
          {display}
        </span>
      </div>
    </FieldFrame>
  );
}

type SelectFieldProps = FieldProps & {
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
};

export function SelectField({ value, onChange, options, disabled, ...field }: SelectFieldProps) {
  return (
    <FieldFrame {...field}>
      <select
        id={field.id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={describedBy(field)}
        aria-invalid={field.error ? true : undefined}
        className={cx(controlClass(field.error), "disabled:opacity-60")}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

type ChoiceProps = {
  type: "checkbox" | "radio";
  id?: string;
  name?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  className?: string;
};

/** A native checkbox or radio with the whole row as its label. */
export function Choice({ type, id, name, checked, onChange, children, className }: ChoiceProps) {
  return (
    <label className={cx("flex min-h-11 cursor-pointer gap-2.5", className)}>
      <input
        id={id}
        type={type}
        name={name}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-5 shrink-0 scroll-my-28 accent-accent"
      />
      {children}
    </label>
  );
}
