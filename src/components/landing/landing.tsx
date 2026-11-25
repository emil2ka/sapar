"use client";

import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { landingMessages } from "@/i18n/landing";
import { useMessages } from "@/i18n/use-locale";

export function Landing() {
  const t = useMessages(landingMessages);
  const steps = [
    { title: t.planTitle, text: t.planText },
    { title: t.tripTitle, text: t.tripText },
    { title: t.changeTitle, text: t.changeText },
    { title: t.replanTitle, text: t.replanText },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 lg:px-8 lg:py-20">
      <section>
        <h1 className="max-w-3xl text-4xl leading-[1.1] font-semibold tracking-tight text-balance lg:text-6xl">{t.title}</h1>
        <p className="mt-6 max-w-2xl text-lg leading-relaxed text-mute">{t.lead}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/plan" className={buttonClass("primary", "min-h-12 px-6")}>
            {t.start}
          </Link>
          <Link href="/explore" className={buttonClass("secondary", "min-h-12 px-6")}>
            {t.places}
          </Link>
        </div>
      </section>

      <section aria-labelledby="loop" className="mt-16 lg:mt-24">
        <h2 id="loop" className="text-xl font-semibold">
          {t.loopTitle}
        </h2>
        <ol className="mt-6 grid gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, index) => (
            <li key={step.title} className="bg-surface p-5">
              <span className="text-sm text-accent tabular-nums">{index + 1}</span>
              <h3 className="mt-2 font-medium">{step.title}</h3>
              <p className="mt-1 text-mute">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-16 grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="text-xl font-semibold">{t.offlineTitle}</h2>
          <p className="mt-3 max-w-prose leading-relaxed text-mute">{t.offlineText}</p>
        </div>
        <div>
          <h2 className="text-xl font-semibold">{t.aiTitle}</h2>
          <p className="mt-3 max-w-prose leading-relaxed text-mute">{t.aiText}</p>
        </div>
      </section>

      <p className="mt-16 border-t border-line pt-6 text-sm text-mute">{t.demoNote}</p>
    </div>
  );
}
