import type { IconName } from "@/components/ui/icon";

export type NavKey = "plan" | "trip" | "explore" | "report" | "more" | "offline" | "relay";
export type NavItem = { key: NavKey; href: string; icon: IconName };

const PLAN: NavItem = { key: "plan", href: "/plan", icon: "route" };
const TRIP: NavItem = { key: "trip", href: "/trip", icon: "car" };
const EXPLORE: NavItem = { key: "explore", href: "/explore", icon: "place" };
const REPORT: NavItem = { key: "report", href: "/report", icon: "report" };
const MORE: NavItem = { key: "more", href: "/more", icon: "more" };

/** Sections that live behind "More" on a phone and in the header on a wide screen. */
export const SECONDARY_NAV: readonly NavItem[] = [
  { key: "offline", href: "/offline", icon: "download" },
  { key: "relay", href: "/relay", icon: "relay" },
];

export const BOTTOM_NAV: readonly NavItem[] = [PLAN, TRIP, EXPLORE, REPORT, MORE];
export const HEADER_NAV: readonly NavItem[] = [PLAN, TRIP, EXPLORE, REPORT, ...SECONDARY_NAV];

/** Pages whose scene runs under the header. The header is transparent there. */
const IMMERSIVE: readonly string[] = ["/"];

export function isImmersive(pathname: string): boolean {
  return IMMERSIVE.includes(pathname);
}

function isUnder(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** On a phone "More" is also current while one of its sections is open. */
export function isCurrent(pathname: string, item: NavItem): boolean {
  if (isUnder(pathname, item.href)) return true;
  return item.key === "more" && SECONDARY_NAV.some((section) => isUnder(pathname, section.href));
}
