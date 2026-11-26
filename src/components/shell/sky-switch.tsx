"use client";

import { SKY_CHOICES, setSkyChoice, useSkyChoice } from "@/components/scene/sky-choice";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { shellMessages } from "@/i18n/shell";
import { useMessages } from "@/i18n/use-locale";

/** One round button that steps through the lights: auto, dawn, day, dusk, night. */
export function SkyButton({ className }: { className?: string }) {
  const t = useMessages(shellMessages);
  const choice = useSkyChoice();
  const next = SKY_CHOICES[(SKY_CHOICES.indexOf(choice) + 1) % SKY_CHOICES.length];
  return (
    <button
      type="button"
      onClick={() => setSkyChoice(next)}
      aria-label={t.skyNext(t[`sky_${choice}`], t[`sky_${next}`])}
      title={t[`sky_${choice}`]}
      className={cx("inline-flex size-11 items-center justify-center rounded-full hover:bg-ink/10", className)}
    >
      <Icon name={choice} className="size-[1.375rem]" />
    </button>
  );
}

/** For "More": a switch for the light to follow the hour, and the four lights to pin one by hand. */
export function SkyChoices() {
  const t = useMessages(shellMessages);
  const choice = useSkyChoice();
  const auto = choice === "auto";
  const lights = SKY_CHOICES.filter((option) => option !== "auto");
  return (
    <div className="space-y-4">
      <label className="flex min-h-11 cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block font-medium">{t.skyAuto}</span>
          <span className="mt-0.5 block text-sm text-mute">{t.skyAutoHint}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={auto}
          onChange={(event) => setSkyChoice(event.target.checked ? "auto" : "dusk")}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="relative mt-1 h-7 w-12 shrink-0 rounded-full bg-ink/20 transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-6 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5"
        />
      </label>
      <div>
        <p className="mb-2 text-sm text-mute">{t.skyManual}</p>
        <div role="group" aria-label={t.sky} className="grid grid-cols-4 gap-1.5">
          {lights.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === choice}
              onClick={() => setSkyChoice(option)}
              className={cx(
                "flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl text-xs",
                option === choice ? "bg-primary font-semibold text-on-primary" : "bg-ink/[0.07] hover:bg-ink/12",
              )}
            >
              <Icon name={option} className="size-6" />
              {t[`sky_${option}`]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
