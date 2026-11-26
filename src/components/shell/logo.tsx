import { cx } from "@/components/ui/cx";

/** The mark: a gold map pin with a winding road inside it, shaped like an S. Same drawing as src/app/icon.svg. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="150 88 216 344" aria-hidden="true" className={cx("h-7 w-auto", className)}>
      <path d="M249.6 414.6L159.2 306.9A129 129 0 1 1 356.8 306.9L266.4 414.6Q258 424.6 249.6 414.6Z" fill="#ffd27d" />
      <path d="M305 168C270 170 222 180 206 200C190 222 205 240 240 255C280 272 325 285 322 310C320 333 285 343 244 352" fill="none" stroke="#183a6b" strokeWidth="33" />
      <circle cx="305" cy="168" r="16.5" fill="#183a6b" />
    </svg>
  );
}

/** Mark and wordmark, as Emil chose: the pin with the S road ("Метка-путь"). */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="text-[1.1875rem] font-normal tracking-[0.02em]">Sapar</span>
    </span>
  );
}
