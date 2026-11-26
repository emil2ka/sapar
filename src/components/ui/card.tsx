"use client";

import type { HTMLAttributes } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { cx } from "./cx";

/**
 * A panel of content over the scene: the dense sheet material (glass at the rim, nearly solid inside, so
 * text and fields stay readable). Inside another piece of glass it turns into a flat section of it
 * (globals.css). Lists inside it are separated by hairlines, not by nested cards.
 */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div ref={glassRef} data-glass="sheet" className={cx("glass rounded-[1.75rem] p-5", className)} {...props} />;
}
