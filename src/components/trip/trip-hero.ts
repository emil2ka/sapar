/**
 * What the top of a trip says: one line, one big time and a plate under it. Pure; the numbers come from
 * the departure engine (E8), this file only chooses which of them is the headline.
 */
import type { DepartureView } from "@/components/resilience/departure";
import { formatClock, formatDuration } from "@/i18n/format";
import type { Locale } from "@/i18n/messages";
import type { tripScreenMessages } from "@/i18n/trip-screen";

type Texts = (typeof tripScreenMessages)["ru"];

/** Under an hour in words, as on the mockup ("10 минут"); longer as "2 ч 54 мин". */
function reserveText(minutes: number, t: Texts, locale: Locale): string {
  return minutes < 60 ? t.minutes(minutes) : formatDuration(minutes, locale);
}

export type HeroPlate = { text: string; tone: "accent" | "late" };
export type HeroView = { label: string; big: string | null; plate: HeroPlate | null };

/** `fromOf`: "с Чарына" for a place, null when there is no such form; then the name is used. */
export function heroView(view: DepartureView, nameOf: (id: string) => string, fromOf: (id: string) => string | null, t: Texts, locale: Locale): HeroView {
  switch (view.kind) {
    case "finished":
      return { label: t.finished, big: null, plate: null };
    case "nothing_to_drive":
      return { label: t.nothingToDrive, big: null, plate: null };
    case "unknown_road":
      return { label: t.unknownRoad, big: null, plate: null };
    case "ready": {
      const { current } = view;
      const from = fromOf(current.poiId);
      const place = nameOf(current.poiId);
      const label = from ? (current.tomorrow ? t.tomorrowFrom(from) : t.leaveFrom(from)) : current.tomorrow ? t.tomorrowPlace(place) : t.leavePlace(place);
      if (current.leaveBy === null || current.reserveMin === null) {
        return { label: t.late, big: formatClock(current.expectedMin), plate: { text: t.lateHint, tone: "late" } };
      }
      const plate: HeroPlate =
        view.state === "late"
          ? { text: t.lateHint, tone: "late" }
          : { text: current.reserveMin === 0 ? t.noReserve : t.reserve(reserveText(current.reserveMin, t, locale)), tone: "accent" };
      return { label, big: formatClock(current.leaveBy.latestMin), plate };
    }
  }
}
