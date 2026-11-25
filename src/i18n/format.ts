/** Display formatting. Domain values stay integers: KZT, minutes, meters. */
import type { Locale } from "./messages";

const integer = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

const UNITS: Record<Locale, { hour: string; minute: string; km: string }> = {
  ru: { hour: "ч", minute: "мин", km: "км" },
  kk: { hour: "сағ", minute: "мин", km: "км" },
};

export function formatKzt(amount: number): string {
  return `${integer.format(amount)} ₸`;
}

/** Signed difference; zero has no sign. */
export function formatKztDelta(amount: number): string {
  const sign = amount > 0 ? "+" : amount < 0 ? "−" : "";
  return `${sign}${integer.format(Math.abs(amount))} ₸`;
}

export function formatDuration(minutes: number, locale: Locale): string {
  const unit = UNITS[locale];
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} ${unit.minute}`;
  return rest === 0 ? `${hours} ${unit.hour}` : `${hours} ${unit.hour} ${rest} ${unit.minute}`;
}

export function formatDistance(meters: number, locale: Locale): string {
  const km = meters / 1000;
  return `${km < 10 ? oneDecimal.format(km) : integer.format(km)} ${UNITS[locale].km}`;
}

/** Minutes since local midnight → "08:30". Values past 24 h wrap (overnight departures). */
export function formatClock(minuteOfDay: number): string {
  const minute = ((minuteOfDay % 1440) + 1440) % 1440;
  const hh = String(Math.floor(minute / 60)).padStart(2, "0");
  return `${hh}:${String(minute % 60).padStart(2, "0")}`;
}
