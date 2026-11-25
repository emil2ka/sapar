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
    <div role="group" aria-label={t.language} className="inline-flex gap-1">
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          aria-label={LABEL[option].full}
          aria-pressed={option === locale}
          onClick={() => setLocale(option)}
          className={cx(
            "min-h-11 min-w-11 rounded-full px-2 text-sm",
            option === locale ? "font-semibold" : "font-normal opacity-75 hover:opacity-100",
          )}
        >
          {LABEL[option].short}
        </button>
      ))}
    </div>
  );
}
