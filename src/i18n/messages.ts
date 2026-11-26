/**
 * UI strings. Every feature keeps its own file in `src/i18n/` (no shared registry, so features
 * never edit the same file). Russian is the source; the type makes Kazakh cover every key.
 *
 *   export const plannerMessages = defineMessages(
 *     { title: "Новая поездка", nights: (n: number) => `${n} ноч.` },
 *     { title: "Жаңа сапар", nights: (n: number) => `${n} түн` },
 *   );
 */
export const LOCALES = ["ru", "kk"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ru";

export type MessageValue = string | ((...args: never[]) => string);
export type MessageShape<T> = { [K in keyof T]: T[K] extends string ? string : T[K] };
export type Messages<T> = Record<Locale, MessageShape<T>>;

export function defineMessages<T extends Record<string, MessageValue>>(ru: T, kk: MessageShape<T>): Messages<T> {
  // `ru` only loses its literal types here; the keys and signatures are the same.
  return { ru: ru as unknown as MessageShape<T>, kk };
}

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}
