import type { HTMLAttributes } from "react";
import { cx } from "./cx";

/** A plum panel. Lists inside it are separated by hairlines, not by nested cards. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("rounded-card bg-surface p-5", className)} {...props} />;
}
