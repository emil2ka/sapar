"use client";

import type { HTMLAttributes } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { cx } from "./cx";

/**
 * A glass panel over the scene. Inside another piece of glass it turns into a flat section of it
 * (globals.css). Lists inside it are separated by hairlines, not by nested cards.
 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div ref={glassRef} data-glass="pane" className={cx("glass rounded-[1.75rem] p-5", className)} {...props} />;
}
