import type { Plan, Profile, RegionPack } from "@/domain/types";
import type { PlannerText } from "@/i18n/planner";

export type MappedPlan = { profile: Profile; plan: Plan };

type RouteMapSlotProps = { t: PlannerText; pack: RegionPack; plans: readonly MappedPlan[] };

/**
 * SLOT FOR E3. At merge time replace the body with `<RouteMap />`: `pack` and every plan on screen are
 * already here. Rendered above the cards at full width, and only when at least one plan exists.
 */
export function RouteMapSlot({ t }: RouteMapSlotProps) {
  return (
    <div data-slot="route-map" className="rounded-card border border-dashed border-line p-4 text-sm text-mute">
      {t.mapSlot}
    </div>
  );
}
