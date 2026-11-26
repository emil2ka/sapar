"use client";

import { glassRef } from "@/components/glass/glass-registry";
import { cx } from "@/components/ui/cx";
import type { HeroView } from "./trip-hero";

type TripTopProps = { dayLine: string; dateLine: string; hero: HeroView };

/**
 * The top of the trip over the muted scene: day and date, then the one time that matters and a plate
 * under it. Only the headline is announced, and only when it changes.
 */
export function TripTop({ dayLine, dateLine, hero }: TripTopProps) {
  return (
    <div className="px-3 pt-[calc(2.375rem+env(safe-area-inset-top))] text-ink lg:px-0 lg:pt-28">
      <div className="flex justify-between text-[0.9375rem]">
        <span className="font-medium">{dayLine}</span>
        <span>{dateLine}</span>
      </div>
      <div role="status" className="mt-6">
        <p className="text-[1.0625rem]">{hero.label}</p>
        {hero.big ? <p className="figure -ml-1 text-[6rem] leading-[6rem] lg:text-[8.5rem] lg:leading-[8.25rem]">{hero.big}</p> : null}
      </div>
      {hero.plate ? (
        <p
          ref={glassRef}
          data-glass={hero.plate.tone === "late" ? "solid" : "accent"}
          className={cx(
            "glass mt-3 inline-flex h-[2.375rem] items-center rounded-full px-4 text-base font-semibold",
            hero.plate.tone === "late" ? "text-white [--glass-solid:var(--color-danger-deep)]" : null,
          )}
        >
          {hero.plate.text}
        </p>
      ) : null}
    </div>
  );
}
