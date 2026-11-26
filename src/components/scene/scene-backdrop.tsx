"use client";

import { useEffect, useRef, useState } from "react";
import { attachStage } from "@/components/glass/glass-registry";
import { cx } from "@/components/ui/cx";
import type { ScenePhase } from "./phase";
import { coverage, paintRoute, type SceneCamera, type SceneRoute } from "./scene-route";

/** `road`: towards Charyn and Kegen. `region`: the whole region from the north. */
export type SceneName = "road" | "region";

type SceneBackdropProps = {
  scene: SceneName;
  phase: ScenePhase;
  /** Blurred and dimmed under content; the glass over it is CSS and the screen keeps dark colours. */
  muted?: boolean;
  /** The day's road and stops, drawn into the picture. Memoise it: a new object repaints. */
  route?: SceneRoute | null;
  /** With a route: the scenes to choose from, the one that shows most of the road wins. */
  candidates?: readonly SceneName[];
  className?: string;
};

/** Below this share of the road in sight the first candidate is kept. */
const ENOUGH = 0.45;

/**
 * Real relief of the region (Terrain Tiles on AWS) rendered ahead of time. Decorative, so it has no
 * alternative text. Offline: the files are part of the app. With a route, a copy of the picture with the
 * road painted in lies over it. The canvas over both draws the liquid glass of the screen; until it is
 * ready, or where WebGL is missing, the picture shows through and the glass falls back to CSS.
 */
export function SceneBackdrop({ scene, phase, muted = false, route = null, candidates, className }: SceneBackdropProps) {
  const image = useRef<HTMLImageElement>(null);
  const painted = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const choices = (candidates ?? [scene]).join(",");
  const [picked, setPicked] = useState<{ route: SceneRoute; scene: SceneName } | null>(null);
  const [paintedFor, setPaintedFor] = useState<{ route: SceneRoute; key: string; url: string } | null>(null);

  // Which camera shows the road best. Until it is known (or without a route) the first one is used.
  useEffect(() => {
    const list = choices.split(",") as SceneName[];
    if (!route || list.length < 2) return undefined;
    let live = true;
    Promise.all(list.map((name) => coverage(name, route).catch(() => 0))).then((shares) => {
      if (!live) return;
      const best = shares.indexOf(Math.max(...shares));
      setPicked({ route, scene: shares[best] >= ENOUGH ? list[best] : list[0] });
    });
    return () => {
      live = false;
    };
  }, [route, choices]);
  const chosen: SceneName = route && picked?.route === route ? picked.scene : ((choices.split(",")[0] as SceneName) ?? scene);
  const key = `${chosen}|${phase}`;

  // Paint the road into a copy of whatever picture the browser chose (portrait or wide).
  useEffect(() => {
    const base = image.current;
    if (!route || !base) return undefined;
    let live = true;
    let url: string | null = null;
    const paint = () => {
      base
        .decode()
        .then(async () => {
          const camera: SceneCamera = base.currentSrc.includes("/wide-") ? "wide" : chosen;
          const scale = Math.max(window.innerWidth / base.naturalWidth, window.innerHeight / base.naturalHeight);
          const blob = await paintRoute(base, camera, route, scale, phase === "day" || phase === "dawn");
          if (!live || !blob) return;
          if (url) URL.revokeObjectURL(url);
          url = URL.createObjectURL(blob);
          setPaintedFor({ route, key, url });
        })
        .catch(() => undefined);
    };
    if (base.complete && base.naturalWidth > 0) paint();
    base.addEventListener("load", paint);
    return () => {
      live = false;
      base.removeEventListener("load", paint);
      if (url) URL.revokeObjectURL(url);
    };
  }, [route, chosen, phase, key]);
  const overlay = route && paintedFor?.route === route && paintedFor.key === key ? paintedFor.url : null;

  useEffect(() => {
    const picture = overlay ? painted.current : image.current;
    if (muted || !picture || !canvas.current) return undefined;
    return attachStage(canvas.current, picture, phase, chosen === "region");
  }, [phase, chosen, muted, overlay]);

  // Text colours of the whole screen follow the sky: see [data-sky] in globals.css.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.sky = muted ? "dusk" : phase;
    return () => {
      delete root.dataset.sky;
    };
  }, [phase, muted]);

  const look = cx("absolute inset-0 size-full object-cover object-top", muted ? "scene-muted" : null, className);
  return (
    <>
      <picture>
        <source media="(min-width: 64rem)" srcSet={`/scenes/wide-${phase}.webp`} />
        {/* A static local file with two crops: next/image would need a server the APK does not have. */}
        <img ref={image} src={`/scenes/${chosen}-${phase}.webp`} alt="" decoding="async" className={look} />
      </picture>
      {/* A blob made on the device from the picture above: there is nothing for next/image to optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {overlay ? <img ref={painted} src={overlay} alt="" className={look} /> : null}
      {muted ? null : <canvas ref={canvas} aria-hidden="true" className="pointer-events-none invisible absolute inset-0 size-full" />}
    </>
  );
}

/** Dark text on the light skies, light text on the dark ones. */
export function isLightSky(phase: ScenePhase): boolean {
  return phase === "dawn" || phase === "day";
}
