import type { ReactNode } from "react";
import { cx } from "./cx";

/** Standard page frame: gutters, width and the page heading. */
export function Page({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx("mx-auto w-full max-w-5xl px-4 py-6 lg:px-8 lg:py-10", className)}>
      <h1 className="text-2xl font-semibold text-balance lg:text-3xl">{title}</h1>
      <div className="mt-6">{children}</div>
    </div>
  );
}
