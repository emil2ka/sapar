"use client";

import Link from "next/link";
import { SceneBackdrop, isLightSky } from "@/components/scene/scene-backdrop";
import { useScenePhase } from "@/components/scene/use-scene-phase";
import { buttonClass } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Sheet } from "@/components/ui/sheet";
import { landingMessages } from "@/i18n/landing";
import { useMessages } from "@/i18n/use-locale";

export function Landing() {
  const t = useMessages(landingMessages);
  const phase = useScenePhase();
  const steps = [
    { title: t.planTitle, text: t.planText },
    { title: t.tripTitle, text: t.tripText },
    { title: t.changeTitle, text: t.changeText },
    { title: t.replanTitle, text: t.replanText },
  ];

  return (
    <>
      <section className="relative flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] flex-col justify-between overflow-hidden lg:min-h-dvh">
        <SceneBackdrop scene="region" phase={phase} />
        <h1
          className={cx(
            "relative max-w-3xl px-6 pt-24 text-[2.5rem] leading-[1.12] font-light tracking-tight text-balance lg:px-12 lg:pt-36 lg:text-7xl",
            isLightSky(phase) ? "text-on-dawn" : "text-ink",
          )}
        >
          {t.title}
        </h1>
        <Sheet className="relative mt-24 lg:m-12 lg:max-w-lg lg:p-8">
          <p className="text-lg leading-relaxed">{t.lead}</p>
          <p className="mt-3 text-sm text-mute">{t.demoNote}</p>
          <div className="mt-6 flex gap-3">
            <Link href="/plan" className={buttonClass("primary", "min-h-14 flex-1")}>
              {t.start}
            </Link>
            <Link href="/explore" className={buttonClass("secondary", "min-h-14")}>
              {t.places}
            </Link>
          </div>
        </Sheet>
      </section>

      <div className="mx-auto w-full max-w-6xl px-6 py-16 lg:px-12 lg:py-28">
        <section aria-labelledby="loop">
          <h2 id="loop" className="text-2xl font-light tracking-tight lg:text-4xl">
            {t.loopTitle}
          </h2>
          <ol className="mt-8 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-4">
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

        <section className="mt-14 grid gap-12 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-light tracking-tight text-night">{t.offlineTitle}</h2>
            <p className="mt-3 max-w-prose text-lg leading-relaxed">{t.offlineText}</p>
          </div>
          <div>
            <h2 className="text-2xl font-light tracking-tight text-accent">{t.aiTitle}</h2>
            <p className="mt-3 max-w-prose text-lg leading-relaxed">{t.aiText}</p>
          </div>
        </section>
      </div>
    </>
  );
}
