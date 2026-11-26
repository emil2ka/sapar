import { useId } from "react";
import { cx } from "@/components/ui/cx";

/** The mark: a gold map pin with a winding road inside it, shaped like an S. Same drawing as src/app/icon.svg. */
export function LogoMark({ className }: { className?: string }) {
  const gold = useId();
  return (
    <svg viewBox="128 80 256 384" aria-hidden="true" className={cx("h-7 w-auto", className)}>
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe2a8" />
          <stop offset="1" stopColor="#ff9f2e" />
        </linearGradient>
      </defs>
      <path d="M256 452C196 372 128 300 128 220a128 128 0 0 1 256 0c0 80-68 152-128 232Z" fill={`url(#${gold})`} />
      <path d="M300 150H234a34 34 0 0 0 0 68h44a34 34 0 0 1 0 68H200" fill="none" stroke="#0b1f3f" strokeWidth="26" strokeLinecap="round" />
      <circle cx="200" cy="286" r="15" fill="#0b1f3f" />
    </svg>
  );
}

/** Mark and wordmark, as chosen on the design canvas ("Логотип: варианты", 4 Метка-путь). */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="text-[1.1875rem] font-normal tracking-[0.02em]">Sapar</span>
    </span>
  );
}
