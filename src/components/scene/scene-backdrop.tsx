"use client";

import { useEffect, useRef } from "react";
import { attachStage } from "@/components/glass/glass-registry";
import { cx } from "@/components/ui/cx";
import type { ScenePhase } from "./phase";

/** `road`: towards Charyn and Kegen. `region`: the whole region from the north. */
export type SceneName = "road" | "region";

/** `muted`: blurred and dimmed under content; the glass over it is CSS and the screen keeps dark colours. */
type SceneBackdropProps = { scene: SceneName; phase: ScenePhase; muted?: boolean; className?: string };

/**
 * Real relief of the region (Terrain Tiles on AWS) rendered ahead of time, without any route: routes
 * belong to a trip and are drawn by the map. Decorative, so it has no alternative text. Offline: the
 * files are part of the app. The canvas over the picture draws the liquid glass of the screen; until it
 * is ready, or where WebGL is missing, the picture shows through and the glass falls back to CSS.
 */
export function SceneBackdrop({ scene, phase, muted = false, className }: SceneBackdropProps) {
  const image = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (muted || !image.current || !canvas.current) return undefined;
    return attachStage(canvas.current, image.current, phase, scene === "region");
  }, [phase, scene, muted]);

  // Text colours of the whole screen follow the sky: see [data-sky] in globals.css.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.sky = muted ? "dusk" : phase;
    return () => {
      delete root.dataset.sky;
    };
  }, [phase, muted]);

  return (
    <>
      <picture>
        <source media="(min-width: 64rem)" srcSet={`/scenes/wide-${phase}.webp`} />
        {/* A static local file with two crops: next/image would need a server the APK does not have. */}
        <img
          ref={image}
          src={`/scenes/${scene}-${phase}.webp`}
          alt=""
          decoding="async"
          className={cx("absolute inset-0 size-full object-cover object-top", muted ? "scene-muted" : null, className)}
        />
      </picture>
      {muted ? null : <canvas ref={canvas} aria-hidden="true" className="pointer-events-none invisible absolute inset-0 size-full" />}
    </>
  );
}

/** Dark text on the light skies, light text on the dark ones. */
export function isLightSky(phase: ScenePhase): boolean {
  return phase === "dawn" || phase === "day";
}
