import { cx } from "@/components/ui/cx";

/**
 * The mark: a gold map pin with a winding road inside it, shaped like an S. Same drawing as src/app/icon.svg.
 * On first show the pin drops into place and the road draws itself (globals.css, `.logo-*`).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="150 88 216 344" aria-hidden="true" className={cx("logo-mark h-[2.125rem] w-auto overflow-visible", className)}>
      <g className="logo-pin">
        <path d="M249.6 414.6L159.2 306.9A129 129 0 1 1 356.8 306.9L266.4 414.6Q258 424.6 249.6 414.6Z" fill="#ffd27d" />
        <path
          className="logo-road"
          pathLength={1}
          d="M305 168C270 170 222 180 206 200C190 222 205 240 240 255C280 272 325 285 322 310C320 333 285 343 244 352"
          fill="none"
          stroke="#183a6b"
          strokeWidth="33"
        />
        <circle className="logo-dot" cx="305" cy="168" r="16.5" fill="#183a6b" />
      </g>
    </svg>
  );
}

/** Mark and wordmark: the pin with the S road ("Метка-путь") and SAPAR in wide capitals. */
export function Logo() {
  return (
    <span className="logo inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[0.9375rem] font-medium tracking-[0.2em] lg:text-base">SAPAR</span>
    </span>
  );
}
