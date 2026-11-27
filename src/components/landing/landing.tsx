"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, type CSSProperties } from "react";
import { glassRef, holdCss } from "@/components/glass/glass-registry";
import { usePackGeometry } from "@/components/map/use-pack-geometry";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { departureView } from "@/components/resilience/departure";
import { useScene } from "@/components/scene/scene-layer";
import type { SceneRoute } from "@/components/scene/scene-route";
import { APK_URL, IPA_URL } from "@/components/download/downloads";
import { useChrome } from "@/components/shell/use-chrome";
import { useInApp } from "@/components/shell/use-in-app";
import { Icon } from "@/components/ui/icon";
import { useNow, useTrips } from "@/components/trip/use-trip";
import { placeNames } from "@/components/trip/place-names";
import { buildTimeline } from "@/components/trip/trip-progress";
import { formatClock } from "@/i18n/format";
import { landingMessages } from "@/i18n/landing";
import { tripScreenMessages } from "@/i18n/trip-screen";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { placeForms } from "@/i18n/place-forms";

/** How long the entrance moves glass: CSS glass stands in until it settles (glass-registry.ts). */
const ENTRANCE_MS = 1700;

/**
 * One screen over the region at the light of this hour, as in the approved mockup. The relief comes out of
 * the dark, the title lines surface one by one, then the card. On a wide screen the title and the card sit
 * together on the left and what SAPAR does stands on the right.
 */
export function Landing() {
  const t = useMessages(landingMessages);
  const trip = useActiveTrip();
  useChrome("float");
  const inApp = useInApp();
  useScene({ scene: "region", route: trip?.route ?? null });
  // The entrance plays once per visit to the site, not every time the tab bar comes back here.
  useEffect(() => {
    const root = document.documentElement;
    if (root.dataset.introDone !== undefined) return undefined;
    holdCss(ENTRANCE_MS);
    const done = window.setTimeout(() => (root.dataset.introDone = ""), ENTRANCE_MS);
    return () => window.clearTimeout(done);
  }, []);

  const features = [
    { icon: "spark", title: t.featureAiTitle, text: t.featureAiText, href: "/trip" },
    { icon: "route", title: t.featureReplanTitle, text: t.featureReplanText, href: "/plan" },
    { icon: "relay", title: t.featureRelayTitle, text: t.featureRelayText, href: "/relay" },
  ] as const;

  return (
    <section className="intro relative -mb-[calc(6rem+env(safe-area-inset-bottom))] flex min-h-dvh flex-col lg:mb-0">
      <div className="relative flex flex-1 flex-col lg:mx-auto lg:grid lg:w-full lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-end lg:gap-x-12 lg:px-12 lg:pt-32 lg:pb-14 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-1 flex-col lg:self-center">
          <h1 className="on-scene relative px-6 pt-[calc(5rem+env(safe-area-inset-top))] text-[2.5rem] leading-[1.12] font-light tracking-[-0.035em] text-balance text-ink lg:max-w-3xl lg:px-0 lg:pt-0 lg:text-7xl">
            {t.title.split(" ").map((word, i) => (
              <Fragment key={i}>
                {i > 0 ? " " : null}
                <span className="rise-blur inline-block [--d:250ms]" style={{ "--i": i } as CSSProperties}>
                  {word}
                </span>
              </Fragment>
            ))}
          </h1>
          <div className="relative mt-auto flex flex-col gap-3 px-3 pt-16 pb-[calc(6.25rem+env(safe-area-inset-bottom))] lg:mt-10 lg:max-w-xl lg:px-0 lg:pt-0 lg:pb-0">
            {trip ? <ActiveTrip trip={trip} /> : null}
            <div ref={glassRef} data-glass="pane" className="glass rise rounded-[2.5rem] px-6 pt-6 pb-5 [--d:750ms]">
              <p className="text-[1.0625rem] leading-relaxed">{t.lead}</p>
              <div className="mt-5 flex gap-2.5">
                <Link
                  ref={glassRef}
                  data-glass="solid"
                  href="/plan"
                  className="glass press flex min-h-[3.25rem] min-w-0 flex-1 items-center justify-center rounded-full px-3 text-[1.0625rem] font-semibold whitespace-nowrap"
                >
                  {t.start}
                </Link>
                <Link
                  ref={glassRef}
                  data-glass="ghost"
                  href="/explore"
                  className="glass press flex min-h-[3.25rem] w-24 shrink-0 items-center justify-center rounded-full font-medium"
                >
                  {t.places}
                </Link>
              </div>
              {inApp === false && (APK_URL || IPA_URL) ? (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                  {APK_URL ? (
                    <a href={APK_URL} download className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-4 text-sm font-medium">
                      <Icon name="download" className="size-4" />
                      {t.getApk}
                    </a>
                  ) : null}
                  {IPA_URL ? (
                    <a href={IPA_URL} download className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-4 text-sm font-medium">
                      <Icon name="download" className="size-4" />
                      {t.getIpa}
                    </a>
                  ) : null}
                  <Link href="/download" className="press inline-flex min-h-11 items-center px-2 text-sm text-mute underline-offset-4 hover:underline">
                    {t.howToInstall}
                  </Link>
                </div>
              ) : null}
              {/* On a phone the feature tiles do not fit: the AI gets its own line. */}
              <Link href="/trip" className="press mt-4 flex items-center gap-2 text-sm text-mute lg:hidden">
                <Icon name="spark" className="size-4 shrink-0 text-accent" />
                {t.aiLine}
              </Link>
            </div>
          </div>
        </div>
        <ul aria-label={t.featuresLabel} className="hidden flex-col gap-3 lg:flex">
          {features.map((feature, i) => (
            <li key={feature.title} className="rise [--d:1000ms]" style={{ "--i": i * 2 } as CSSProperties}>
              <Link
                ref={glassRef}
                data-glass="pane"
                href={feature.href}
                className="glass press flex items-start gap-4 rounded-[1.75rem] p-5"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent/15 text-accent">
                  <Icon name={feature.icon} className="size-6" />
                </span>
                <span className="min-w-0">
                  <span className="block font-medium">{feature.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-mute">{feature.text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

type ActiveTripView = { id: string; day: number; days: number; label: string; time: string; route: SceneRoute | null };

/** The most recent trip with a departure ahead: its deadline for the card, its whole road for the scene. */
function useActiveTrip(): ActiveTripView | null {
  const t = useMessages(tripScreenMessages);
  const locale = useLocale();
  const trips = useTrips();
  const { state } = useRegionPack();
  const pack = state.status === "ready" ? state.pack : null;
  const { geometry } = usePackGeometry(pack?.geometryAssetUrl ?? null, pack?.version ?? "");
  const now = useNow();
  const trip = trips.status === "ready" ? [...trips.value].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] : undefined;
  const view = useMemo(() => (trip && pack ? departureView(trip, pack, now) : null), [trip, pack, now]);
  const route = useMemo<SceneRoute | null>(() => {
    if (!trip || !pack || !geometry) return null;
    const lines = buildTimeline(trip.activePlan, trip.input, pack).flatMap((day) =>
      [...day.stops.map((item) => item.leg), day.finish?.leg ?? null].flatMap((leg) => {
        const line = leg?.edge ? geometry.lines.get(leg.edge.geometryId) : undefined;
        return line ? [line] : [];
      }),
    );
    return lines.length > 0 ? { lines, stops: [] } : null;
  }, [trip, pack, geometry]);
  if (!trip || !pack || view?.kind !== "ready" || view.current.leaveBy === null) return null;
  const from = placeForms(view.current.poiId, locale)?.from;
  const label = from ? t.leaveFrom(from) : t.leavePlace(placeNames(pack)(view.current.poiId));
  return { id: trip.id, day: view.day, days: trip.input.days, label, time: formatClock(view.current.leaveBy.latestMin), route };
}

/** The trip under way: its next departure deadline. */
function ActiveTrip({ trip }: { trip: ActiveTripView }) {
  const t = useMessages(tripScreenMessages);
  return (
    <Link
      ref={glassRef}
      data-glass="pane"
      href={`/trip?id=${encodeURIComponent(trip.id)}`}
      className="glass rise press grid min-h-24 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[2.125rem] px-6 [--d:650ms]"
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm text-mute">{t.onTheWay(trip.day, trip.days)}</span>
        <span className="text-[1.0625rem] leading-snug font-medium text-balance">{trip.label}</span>
      </span>
      <span className="figure text-5xl text-glow [[data-sky=day]_&]:text-accent [[data-sky=dawn]_&]:text-accent">{trip.time}</span>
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
