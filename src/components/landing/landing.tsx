"use client";

import Link from "next/link";
import { useMemo } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { departureView } from "@/components/resilience/departure";
import { SceneBackdrop } from "@/components/scene/scene-backdrop";
import { useScenePhase } from "@/components/scene/use-scene-phase";
import { useChrome } from "@/components/shell/use-chrome";
import { useNow, useTrips } from "@/components/trip/use-trip";
import { placeNames } from "@/components/trip/place-names";
import { formatClock } from "@/i18n/format";
import { landingMessages } from "@/i18n/landing";
import { tripScreenMessages } from "@/i18n/trip-screen";
import { useMessages } from "@/i18n/use-locale";

/** One screen over the region at the light of this hour, as in the approved mockup. */
export function Landing() {
  const t = useMessages(landingMessages);
  const phase = useScenePhase();
  useChrome("float");

  return (
    <section className="relative -mb-[calc(6rem+env(safe-area-inset-bottom))] flex min-h-dvh flex-col lg:mb-0">
      <div className="fixed inset-0 overflow-hidden">
        <SceneBackdrop scene="region" phase={phase} />
      </div>
      <h1 className="relative px-6 pt-[calc(5rem+env(safe-area-inset-top))] text-[2.5rem] leading-[1.12] font-light tracking-[-0.035em] text-balance text-ink lg:max-w-3xl lg:px-12 lg:pt-36 lg:text-7xl">
        {t.title}
      </h1>
      <div className="relative mt-auto flex flex-col gap-3 px-3 pt-16 pb-[calc(6.25rem+env(safe-area-inset-bottom))] lg:max-w-xl lg:px-12 lg:pb-12">
        <ActiveTrip />
        <div ref={glassRef} data-glass="pane" className="glass rounded-[2.5rem] px-6 pt-6 pb-5">
          <p className="text-[1.0625rem] leading-relaxed">{t.lead}</p>
          <p className="mt-2 text-sm text-mute">{t.demoNote}</p>
          <div className="mt-5 flex gap-2.5">
            <Link ref={glassRef} data-glass="solid" href="/plan" className="glass flex min-h-[3.25rem] min-w-0 flex-1 items-center justify-center rounded-full px-3 text-[1.0625rem] font-semibold whitespace-nowrap">
              {t.start}
            </Link>
            <Link ref={glassRef} data-glass="ghost" href="/explore" className="glass flex min-h-[3.25rem] w-24 shrink-0 items-center justify-center rounded-full font-medium">
              {t.places}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The trip under way, if there is one: its next departure deadline. Hidden otherwise. */
function ActiveTrip() {
  const t = useMessages(tripScreenMessages);
  const trips = useTrips();
  const { state } = useRegionPack();
  const pack = state.status === "ready" ? state.pack : null;
  const now = useNow();
  const trip = trips.status === "ready" ? [...trips.value].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] : undefined;
  const view = useMemo(() => (trip && pack ? departureView(trip, pack, now) : null), [trip, pack, now]);
  if (!trip || !pack || view?.kind !== "ready" || view.current.leaveBy === null) return null;
  const nameOf = placeNames(pack);

  return (
    <Link
      ref={glassRef}
      data-glass="pane"
      href={`/trip?id=${encodeURIComponent(trip.id)}`}
      className="glass grid min-h-24 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[2.125rem] px-6"
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm text-mute">{t.onTheWay(view.day, trip.input.days)}</span>
        <span className="truncate text-[1.0625rem] font-medium">{t.leaveFrom(nameOf(view.current.poiId))}</span>
      </span>
      <span className="figure text-5xl text-glow [[data-sky=day]_&]:text-accent [[data-sky=dawn]_&]:text-accent">{formatClock(view.current.leaveBy.latestMin)}</span>
    </Link>
  );
}

/** "How it works", "Without a network", "Where the AI is": moved from the landing to "More". */
export function AboutSections() {
  const t = useMessages(landingMessages);
  const steps = [
    { title: t.planTitle, text: t.planText },
    { title: t.tripTitle, text: t.tripText },
    { title: t.changeTitle, text: t.changeText },
    { title: t.replanTitle, text: t.replanText },
  ];
  return (
    <>
      <section aria-labelledby="loop" className="mt-12">
        <h2 id="loop" className="text-2xl font-light tracking-tight lg:text-4xl">
          {t.loopTitle}
        </h2>
        <ol className="mt-6 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, index) => (
            <li key={step.title} className="border-t border-line py-6">
              <span aria-hidden="true" className="figure text-5xl text-accent">
                {index + 1}
              </span>
              <h3 className="mt-3 text-lg font-medium">{step.title}</h3>
              <p className="mt-1 text-mute">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="mt-10 grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="text-2xl font-light tracking-tight text-night">{t.offlineTitle}</h2>
          <p className="mt-3 max-w-prose text-lg leading-relaxed">{t.offlineText}</p>
        </div>
        <div>
          <h2 className="text-2xl font-light tracking-tight text-accent">{t.aiTitle}</h2>
          <p className="mt-3 max-w-prose text-lg leading-relaxed">{t.aiText}</p>
        </div>
      </section>
    </>
  );
}
