/**
 * What the top of a trip says: one line, one big time and a plate under it. Pure; the numbers come from
 * the departure engine (E8), this file only chooses which of them is the headline.
 */
import type { DepartureView } from "@/components/resilience/departure";
import { formatClock, formatDuration } from "@/i18n/format";
import type { Locale } from "@/i18n/messages";
import type { tripScreenMessages } from "@/i18n/trip-screen";

type Texts = (typeof tripScreenMessages)["ru"];

export type HeroPlate = { text: string; tone: "accent" | "late" };
export type HeroView = { label: string; big: string | null; plate: HeroPlate | null };

export function heroView(view: DepartureView, nameOf: (id: string) => string, t: Texts, locale: Locale): HeroView {
  switch (view.kind) {
    case "finished":
      return { label: t.finished, big: null, plate: null };
    case "nothing_to_drive":
      return { label: t.nothingToDrive, big: null, plate: null };
    case "unknown_road":
      return { label: t.unknownRoad, big: null, plate: null };
    case "ready": {
      const { current } = view;
      const place = nameOf(current.poiId);
      const label = current.tomorrow ? t.tomorrowFrom(place) : t.leaveFrom(place);
      if (current.leaveBy === null || current.reserveMin === null) {
        return { label: t.late, big: formatClock(current.expectedMin), plate: { text: t.lateHint, tone: "late" } };
      }
      const plate: HeroPlate =
        view.state === "late"
          ? { text: t.lateHint, tone: "late" }
          : { text: current.reserveMin === 0 ? t.noReserve : t.reserve(formatDuration(current.reserveMin, locale)), tone: "accent" };
      return { label, big: formatClock(current.leaveBy.latestMin), plate };
    }
  }
}
