"use client";

import { RouteMap } from "@/components/map/route-map";
import type { Plan, Profile, RegionPack } from "@/domain/types";

export type MappedPlan = { profile: Profile; plan: Plan };

type RouteMapSlotProps = { pack: RegionPack; plans: readonly MappedPlan[]; startDate?: string };

/** The first plan on the map above the cards (E3, E9). Rendered only when at least one plan exists. */
export function RouteMapSlot({ pack, plans, startDate }: RouteMapSlotProps) {
  const first = plans[0];
  if (!first) return null;
  return <RouteMap pack={pack} plan={first.plan} startDate={startDate} className="min-h-[24rem]" />;
}
