"use client";

import { cx } from "@/components/ui/cx";
import { LOCALES, type Locale } from "@/i18n/messages";
import { shellMessages } from "@/i18n/shell";
import { setLocale, useLocale, useMessages } from "@/i18n/use-locale";

const LABEL: Record<Locale, { short: string; full: string }> = {
  ru: { short: "РУС", full: "Русский" },
  kk: { short: "ҚАЗ", full: "Қазақша" },
};

export function LocaleSwitch() {
  const locale = useLocale();
  const t = useMessages(shellMessages);
  return (
    <div role="group" aria-label={t.language} className="inline-flex rounded-control border border-line p-0.5">
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-label={LABEL[option].full}
          aria-pressed={option === locale}
          onClick={() => setLocale(option)}
          className={cx(
            "min-h-9 min-w-11 rounded-[10px] px-2 text-sm font-medium",
            option === locale ? "bg-raised text-ink" : "text-mute hover:text-ink",
          )}
        >
          {LABEL[option].short}
        </button>
      ))}
    </div>
  );
}
