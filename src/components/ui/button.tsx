import type { ButtonHTMLAttributes } from "react";
import { cx } from "./cx";

/** `night` is for actions about driving after sunset. */
export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger" | "night";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-primary font-semibold text-on-primary hover:brightness-95",
  secondary: "border border-ink/35 bg-transparent font-medium text-ink hover:border-ink/60 hover:bg-ink/8",
  quiet: "font-medium text-mute hover:bg-ink/8 hover:text-ink",
  danger: "border border-danger/60 font-medium text-danger hover:bg-danger/10",
  night: "bg-night font-semibold text-on-night hover:brightness-105",
};

/** Shared by Button and links that look like buttons. */
export function buttonClass(variant: ButtonVariant = "primary", className?: string): string {
  return cx(
    "inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-base transition-colors",
    "disabled:pointer-events-none disabled:opacity-50",
    VARIANT[variant],
    className,
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant };

export function Button({ variant = "primary", className, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, className)} {...props} />;
}
