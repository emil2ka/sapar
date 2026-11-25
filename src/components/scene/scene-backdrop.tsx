import { cx } from "@/components/ui/cx";
import type { ScenePhase } from "./phase";

/** `road`: towards Charyn and Kegen. `region`: the whole region from the north. */
export type SceneName = "road" | "region";

const PORTRAIT: Record<SceneName, Record<ScenePhase, string>> = {
  road: { dawn: "road-dawn", day: "road-day", dusk: "road-dusk", night: "road-night" },
  region: { dawn: "region-dawn", day: "region-dawn", dusk: "region-dusk", night: "region-night" },
};

type SceneBackdropProps = { scene: SceneName; phase: ScenePhase; className?: string };

/**
 * Real relief of the region (Terrain Tiles on AWS) rendered ahead of time, without any route: routes
 * belong to a trip and are drawn by the map. Decorative, so it has no alternative text. Offline: the
 * files are part of the app.
 */
export function SceneBackdrop({ scene, phase, className }: SceneBackdropProps) {
  return (
    <picture aria-hidden="true">
      <source media="(min-width: 64rem)" srcSet={`/scenes/wide-${phase}.webp`} />
      {/* A static local file with two crops: next/image would add a server the APK does not have. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/scenes/${PORTRAIT[scene][phase]}.webp`}
        alt=""
        decoding="async"
        className={cx("absolute inset-0 size-full object-cover object-top", className)}
      />
    </picture>
  );
}

/** Dark text on the light skies, light text on the dark ones. */
export function isLightSky(phase: ScenePhase): boolean {
  return phase === "dawn" || phase === "day";
}
