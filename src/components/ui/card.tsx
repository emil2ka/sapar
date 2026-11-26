import type { HTMLAttributes } from "react";
import { cx } from "./cx";

/**
 * Content on a solid card: dark navy at every hour of the day with its own colours (globals.css), over a
 * muted scene. A card inside a card is a flat section of it. Lists inside are separated by hairlines.
 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("card p-5", className)} {...props} />;
}
