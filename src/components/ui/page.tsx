import type { ReactNode } from "react";
import { cx } from "./cx";

/** Standard page frame: gutters, width and the page heading. */
export function Page({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("mx-auto w-full max-w-5xl px-6 py-8 lg:px-12 lg:py-12", className)}>
      <h1 className="text-3xl font-light tracking-tight text-balance lg:text-5xl">{title}</h1>
      <div className="mt-8">{children}</div>
    </div>
  );
}
