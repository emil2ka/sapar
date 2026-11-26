"use client";

import { glassRef } from "@/components/glass/glass-registry";
import { cx } from "@/components/ui/cx";
import type { HeroView } from "./trip-hero";

/** `covered`: the sheet is up on a phone and lies over this place. */
type TripTopProps = { dayLine: string; dateLine: string; hero: HeroView; covered: boolean };

/**
 * The top of the trip over the scene: day and date, then the one time that matters and a plate under it.
 * Only the headline is announced, and only when it changes.
 */
export function TripTop({ dayLine, dateLine, hero, covered }: TripTopProps) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 px-6 pt-[calc(2.375rem+env(safe-area-inset-top))] text-ink lg:left-[36rem] lg:pt-32">
      <div className="flex justify-between text-[0.9375rem] lg:hidden">
        <span className="font-medium">{dayLine}</span>
        <span>{dateLine}</span>
      </div>
      {/* Glass is drawn under the page, so whatever the sheet covers has to step back by itself. */}
      <div className={cx("transition-opacity duration-300", covered ? "max-lg:opacity-0" : null)}>
        <div role="status" className="mt-6 lg:mt-0">
          <p className="text-[1.0625rem]">{hero.label}</p>
          {hero.big ? (
            <p className="figure -ml-1.5 text-[7.25rem] leading-[6.875rem] [[data-sky=dawn]_&]:font-light [[data-sky=day]_&]:font-light lg:text-[10rem] lg:leading-[9.5rem]">
              {hero.big}
            </p>
          ) : null}
        </div>
        {hero.plate ? (
          <p
            ref={glassRef}
            data-glass={hero.plate.tone === "late" ? "solid" : "accent"}
            className={cx(
              "glass mt-4 inline-flex h-[2.375rem] items-center rounded-full px-4 text-base font-semibold",
              hero.plate.tone === "late" ? "text-white [--glass-solid:var(--color-danger-deep)]" : null,
            )}
          >
            {hero.plate.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}
