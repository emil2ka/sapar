import type { HTMLAttributes } from "react";
import { cx } from "./cx";

/**
 * A quiet panel: a tint of the text colour, so it reads on the dark ground, on dark glass and on light glass
 * alike. Lists inside it are separated by hairlines, not by nested cards.
 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("rounded-card bg-ink/[0.07] p-5", className)} {...props} />;
}
