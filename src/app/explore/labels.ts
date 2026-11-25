/** Codes of the pack → words. Pure: the caller passes the messages of the current language. */
import type { RouteBlocker } from "@/components/map/places";
import type { POI, SourceKind } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import type { exploreMessages } from "@/i18n/map";
import { entranceFee, type Access, type FeePart } from "./catalogue";

export type ExploreText = (typeof exploreMessages)["ru"];

export function accessLabel(access: Access, t: ExploreText): string {
  const labels: Record<Access, string> = {
    car: t.accessCar,
    transfer: t.accessTransfer,
    walk: t.accessWalk,
    unknown: t.accessUnknown,
  };
  return labels[access];
}

export function sourceLabel(source: SourceKind, t: ExploreText): string {
  const labels: Record<SourceKind, string> = {
    official: t.sourceOfficial,
    provider: t.sourceProvider,
    community: t.sourceCommunity,
    demo: t.sourceDemo,
  };
  return labels[source];
}

export function blockerLabel(blocker: RouteBlocker, t: ExploreText): string {
  const labels: Record<RouteBlocker, string> = {
    walk: t.blockerWalk,
    transfer: t.blockerTransfer,
    access_unknown: t.blockerAccessUnknown,
    fee_unknown: t.blockerFeeUnknown,
    no_roads: t.blockerNoRoads,
  };
  return labels[blocker];
}

/** Three states: null is "unknown", never "no". */
export function presenceLabel(value: boolean | null, t: ExploreText): string {
  if (value === null) return t.unknown;
  return value ? t.yes : t.no;
}

export function signalLabel(signal: POI["infrastructure"]["mobileSignal"], t: ExploreText): string {
  const labels: Record<POI["infrastructure"]["mobileSignal"], string> = {
    good: t.signalGood,
    weak: t.signalWeak,
    none: t.signalNone,
    unknown: t.unknown,
  };
  return labels[signal];
}

function feePartLabel(part: FeePart, t: ExploreText): string {
  switch (part.kind) {
    case "per_person":
      return t.feePerPerson(formatKzt(part.amountKzt));
    case "per_group":
      return t.feePerGroup(formatKzt(part.amountKzt));
    case "per_person_unknown":
      return t.feePerPersonUnknown;
    case "per_group_unknown":
      return t.feePerGroupUnknown;
  }
}

/** Amounts from demo data are marked as an estimate. */
export function feeLabel(poi: POI, t: ExploreText): string {
  const fee = entranceFee(poi);
  if (fee.kind === "unknown") return t.unknown;
  const text = fee.parts.map((part) => feePartLabel(part, t)).join(", ");
  const hasAmount = fee.parts.some((part) => part.kind === "per_person" || part.kind === "per_group");
  return hasAmount && poi.provenance.source === "demo" ? `${text} (${t.estimate})` : text;
}
