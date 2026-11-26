"use client";

import type { HTMLAttributes } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { cx } from "./cx";

/**
 * A glass panel over the scene, like the trip sheet of the mockups. Inside another piece of glass it
 * turns into a flat section of it (globals.css). Lists inside are separated by hairlines.
 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div ref={glassRef} data-glass="pane" className={cx("glass rounded-[1.75rem] p-5", className)} {...props} />;
}
