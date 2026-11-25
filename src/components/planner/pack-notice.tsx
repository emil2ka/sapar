import type { PackState } from "@/components/pack/use-region-pack";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import type { PlannerText } from "@/i18n/planner";
import type { PlaceOptions } from "./places";

export type PackView = { status: PackState["status"]; places: PlaceOptions | null; retry: () => void };

/** Says that the region data is loading or failed; renders nothing once it is here. */
export function PackNotice({ t, pack, className }: { t: PlannerText; pack: PackView; className?: string }) {
  if (pack.status === "ready") return null;
  return (
    <div role="status" className={cx("flex flex-wrap items-center gap-3 text-sm text-mute", className)}>
      {pack.status === "loading" ? t.packLoading : t.packError}
      {pack.status === "error" ? (
        <Button variant="secondary" onClick={pack.retry}>
          {t.retry}
        </Button>
      ) : null}
    </div>
  );
}
