import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { cx } from "@/components/ui/cx";

const CONTROL = "min-h-11 w-full rounded-control border border-line bg-ink/[0.06] px-3 text-base text-ink aria-[invalid=true]:border-danger";

type FieldProps = { id: string; label: string; hint?: string; error?: string | null };

function describedBy({ id, hint, error }: FieldProps): string | undefined {
  return [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
}

function FieldFrame({ id, label, hint, error, children }: FieldProps & { children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-sm text-mute">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-sm text-mute">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextField({ id, label, hint, error, className, ...props }: FieldProps & Omit<InputHTMLAttributes<HTMLInputElement>, "id">) {
  const field = { id, label, hint, error };
  return (
    <FieldFrame {...field}>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy(field)} className={cx(CONTROL, className)} {...props} />
    </FieldFrame>
  );
}

export function SelectField({ id, label, hint, error, className, children, ...props }: FieldProps & Omit<SelectHTMLAttributes<HTMLSelectElement>, "id">) {
  const field = { id, label, hint, error };
  return (
    <FieldFrame {...field}>
      <select id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy(field)} className={cx(CONTROL, className)} {...props}>
        {children}
      </select>
    </FieldFrame>
  );
}

type CheckboxRowsProps = {
  legend: string;
  hint?: string;
  options: readonly { id: string; label: string }[];
  selected: readonly string[];
  onChange: (selected: string[]) => void;
};

export function CheckboxRows({ legend, hint, options, selected, onChange }: CheckboxRowsProps) {
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium">{legend}</legend>
      {hint ? <p className="mt-1 text-sm text-mute">{hint}</p> : null}
      <div className="mt-1">
        {options.map((option) => (
          <label key={option.id} className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-accent"
              checked={selected.includes(option.id)}
              onChange={(event) =>
                onChange(event.target.checked ? [...selected, option.id] : selected.filter((id) => id !== option.id))
              }
            />
            <span className="min-w-0 break-words">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
