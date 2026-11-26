import type { Locale } from "./messages";

/**
 * Short names of the pack's places for the scene ("Чарын", not "Чарынский каньон (Долина замков)") and
 * the form "from the place" for "Выехать с Чарына до". Unknown ids fall back to the pack's name.
 */
type Forms = { short: string; from: string };

const RU: Record<string, Forms> = {
  almaty: { short: "Алматы", from: "из Алматы" },
  saty: { short: "Саты", from: "из Саты" },
  kegen: { short: "Кеген", from: "из Кегена" },
  esik: { short: "Есик", from: "из Есика" },
  basshi: { short: "Басши", from: "из Басши" },
  qonaev: { short: "Конаев", from: "из Конаева" },
  charyn: { short: "Чарын", from: "с Чарына" },
  "black-canyon": { short: "Чёрный каньон", from: "из Чёрного каньона" },
  "moon-canyon": { short: "Лунный каньон", from: "из Лунного каньона" },
  "kolsai-1": { short: "Кольсай", from: "с Кольсая" },
  "kolsai-2": { short: "Кольсай №2", from: "с Кольсая №2" },
  kaindy: { short: "Каинды", from: "с Каинды" },
  "big-almaty-lake": { short: "Большое Алматинское", from: "с Большого Алматинского" },
  "issyk-lake": { short: "Иссык", from: "с Иссыкского озера" },
  bartogay: { short: "Бартогай", from: "с Бартогая" },
  medeu: { short: "Медеу", from: "с Медеу" },
  shymbulak: { short: "Шымбулак", from: "с Шымбулака" },
  "kok-tobe": { short: "Кок-Тобе", from: "с Кок-Тобе" },
  "butakovka-waterfall": { short: "Бутаковский водопад", from: "с Бутаковского водопада" },
  "bear-waterfall": { short: "Медвежий водопад", from: "с Медвежьего водопада" },
  "tamgaly-tas": { short: "Тамгалы-Тас", from: "из Тамгалы-Тас" },
  "singing-dune": { short: "Поющий бархан", from: "с Поющего бархана" },
  "aktau-mountains": { short: "Актау", from: "с гор Актау" },
};

const KK: Record<string, Forms> = {
  almaty: { short: "Алматы", from: "Алматыдан" },
  saty: { short: "Саты", from: "Сатыдан" },
  kegen: { short: "Кеген", from: "Кегеннен" },
  esik: { short: "Есік", from: "Есіктен" },
  basshi: { short: "Басшы", from: "Басшыдан" },
  qonaev: { short: "Қонаев", from: "Қонаевтан" },
  charyn: { short: "Шарын", from: "Шарыннан" },
  "black-canyon": { short: "Қара шатқал", from: "Қара шатқалдан" },
  "moon-canyon": { short: "Ай шатқалы", from: "Ай шатқалынан" },
  "kolsai-1": { short: "Көлсай", from: "Көлсайдан" },
  "kolsai-2": { short: "Көлсай №2", from: "Көлсай №2-ден" },
  kaindy: { short: "Қайыңды", from: "Қайыңдыдан" },
  "big-almaty-lake": { short: "Үлкен Алматы көлі", from: "Үлкен Алматы көлінен" },
  "issyk-lake": { short: "Есік көлі", from: "Есік көлінен" },
  bartogay: { short: "Бартоғай", from: "Бартоғайдан" },
  medeu: { short: "Медеу", from: "Медеуден" },
  shymbulak: { short: "Шымбұлақ", from: "Шымбұлақтан" },
  "kok-tobe": { short: "Көктөбе", from: "Көктөбеден" },
  "butakovka-waterfall": { short: "Бутаков сарқырамасы", from: "Бутаков сарқырамасынан" },
  "bear-waterfall": { short: "Аю сарқырамасы", from: "Аю сарқырамасынан" },
  "tamgaly-tas": { short: "Таңбалытас", from: "Таңбалытастан" },
  "singing-dune": { short: "Әнші құм", from: "Әнші құмнан" },
  "aktau-mountains": { short: "Ақтау", from: "Ақтау тауларынан" },
};

export function placeForms(id: string, locale: Locale): Forms | null {
  return (locale === "kk" ? KK : RU)[id] ?? null;
}
