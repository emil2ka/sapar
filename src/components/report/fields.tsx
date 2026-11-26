import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";

/** Labelled controls of the report form. Hint and error are tied to the control, so a screen reader reads both. */

type FieldProps = { id: string; label: string; hint?: string; error?: string | null; className?: string };

function describedBy({ id, hint, error }: FieldProps): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : undefined;
}

function controlClass(error: string | null | undefined, className?: string): string {
  return cx(
    // The scroll margin keeps a focused control clear of the sticky top bar and the bottom navigation.
    "w-full min-w-0 scroll-my-28 rounded-control border bg-ink/[0.07] px-3 text-base text-ink disabled:opacity-60",
    error ? "border-danger" : "border-line",
    className,
  );
}

function FieldFrame({ children, aside, ...field }: FieldProps & { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className={cx("min-w-0", field.className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <label htmlFor={field.id}>{field.label}</label>
        {aside}
      </div>
      {children}
      {field.hint ? (
        <p id={`${field.id}-hint`} className="mt-1.5 text-sm text-mute">
          {field.hint}
        </p>
      ) : null}
      {field.error ? (
        <p id={`${field.id}-error`} className="mt-1.5 text-sm text-danger">
          {field.error}
        </p>
      ) : null}
    </div>
  );
}

type SelectFieldProps = FieldProps & {
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  /** Text of the empty choice; without it there is none. */
  placeholder?: string;
  disabled?: boolean;
  /** Language of the options when it differs from the interface. */
  optionsLang?: string;
};

export function SelectField({ value, onChange, options, placeholder, disabled, optionsLang, ...field }: SelectFieldProps) {
  return (
    <FieldFrame {...field}>
      <select
        id={field.id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={describedBy(field)}
        aria-invalid={field.error ? true : undefined}
        className={controlClass(field.error, "min-h-11")}
      >
        {placeholder === undefined ? null : <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value} lang={optionsLang}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

type TextAreaFieldProps = FieldProps & {
  value: string;
  onChange: (value: string) => void;
  rows: number;
  disabled?: boolean;
  counter?: string;
};

export function TextAreaField({ value, onChange, rows, disabled, counter, ...field }: TextAreaFieldProps) {
  return (
    <FieldFrame {...field} aside={counter ? <span className="shrink-0 text-mute tabular-nums">{counter}</span> : null}>
      <textarea
        id={field.id}
        rows={rows}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={describedBy(field)}
        aria-invalid={field.error ? true : undefined}
        className={controlClass(field.error, "resize-y py-2.5 leading-relaxed")}
      />
    </FieldFrame>
  );
}

type NumberFieldProps = FieldProps & { value: string; onChange: (value: string) => void };

/** Plain digits in a text input: no spinner, no exponent, no locale surprises. */
export function NumberField({ value, onChange, ...field }: NumberFieldProps) {
  return (
    <FieldFrame {...field}>
      <input
        id={field.id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={describedBy(field)}
        className={controlClass(field.error, "min-h-11 tabular-nums")}
      />
    </FieldFrame>
  );
}

type CheckFieldProps = { id: string; label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean };

export function CheckField({ id, label, hint, checked, onChange, disabled }: CheckFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-2.5">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          aria-describedby={`${id}-hint`}
          className="size-5 shrink-0 scroll-my-28 accent-accent"
        />
        {label}
      </label>
      <p id={`${id}-hint`} className="text-sm text-mute">
        {hint}
      </p>
    </div>
  );
}
