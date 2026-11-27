"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cx } from "./cx";

/** Shorter loads never show the loader: a flash of it looks worse than a blank moment. */
const DELAY_MS = 150;

const BARS = ["w-11/12", "w-8/12", "w-10/12", "w-6/12"] as const;

/**
 * Something is really loading: a glass sheet the shape of what is coming, a soft light running over it, and
 * the SAPAR pin whose road keeps drawing itself (globals.css, "Loading"). Keeps its height while it waits, so
 * nothing jumps when it appears.
 */
export function Loading({ label, rows = 3, className }: { label: string; rows?: number; className?: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        "relative min-h-56 overflow-hidden rounded-[2rem] p-6 sm:p-7",
        shown ? "glass fade-in" : "",
        className,
      )}
    >
      {shown ? (
        <>
          <div className="flex items-center gap-4">
            <LoadingMark />
            <p className="text-mute">{label}</p>
          </div>
          <div aria-hidden="true" className="mt-7 space-y-3.5">
            {Array.from({ length: rows }, (_, i) => (
              <span key={i} className={cx("block h-3 rounded-full bg-ink/10", BARS[i % BARS.length])} />
            ))}
          </div>
          <span aria-hidden="true" className="loading-sheen pointer-events-none absolute inset-0" />
        </>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </div>
  );
}

/** The pin with its S road drawing, fading and drawing again. */
function LoadingMark() {
  return (
    <svg viewBox="150 88 216 344" aria-hidden="true" className="logo-mark h-10 w-auto shrink-0 overflow-visible">
      <path d="M249.6 414.6L159.2 306.9A129 129 0 1 1 356.8 306.9L266.4 414.6Q258 424.6 249.6 414.6Z" fill="#ffd27d" />
      <path
        className="loading-road"
        pathLength={1}
        d="M305 168C270 170 222 180 206 200C190 222 205 240 240 255C280 272 325 285 322 310C320 333 285 343 244 352"
        fill="none"
        stroke="#183a6b"
        strokeWidth="33"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * The loader until `ready`, then the content. Content that was ready from the start appears as it is (the
 * page transition already moves it); content that had to wait surfaces softly in place of the loader.
 */
export function Reveal({ ready, label, rows, children }: { ready: boolean; label: string; rows?: number; children: ReactNode }) {
  const [readyAtStart] = useState(ready);
  if (!ready) return <Loading label={label} rows={rows} />;
  return readyAtStart ? <>{children}</> : <div className="reveal">{children}</div>;
}
