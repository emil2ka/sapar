import type { HTMLAttributes } from "react";
import { cx } from "./cx";

/** The panel that rises over a scene: rounded on top on a phone, a rounded panel on a wide screen. */
export function Sheet({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cx("rounded-t-sheet bg-surface px-6 pt-6 pb-6 lg:rounded-sheet", className)} {...props} />;
}
