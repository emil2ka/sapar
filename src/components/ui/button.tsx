"use client";

import type { ButtonHTMLAttributes } from "react";
import { glassRef } from "@/components/glass/glass-registry";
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

/**
 * Main and secondary buttons are glass: a solid one for the main action, a clear one for the rest. Their
 * fill comes from the glass (globals.css), so they carry no background of their own.
 */
const GLASS: Partial<Record<ButtonVariant, { kind: "solid" | "ghost"; look: string }>> = {
  primary: { kind: "solid", look: "font-semibold hover:brightness-105" },
  secondary: { kind: "ghost", look: "font-medium text-ink hover:brightness-110" },
};

export function Button({ variant = "primary", className, type = "button", ...props }: ButtonProps) {
  const glass = GLASS[variant];
  if (!glass) return <button type={type} className={buttonClass(variant, className)} {...props} />;
  return (
    <button
      ref={glassRef}
      data-glass={glass.kind}
      type={type}
      className={cx(
        "glass inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-base transition-[filter]",
        "disabled:pointer-events-none disabled:opacity-50",
        glass.look,
        className,
      )}
      {...props}
    />
  );
}
