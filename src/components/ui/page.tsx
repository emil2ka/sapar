"use client";

import type { ReactNode } from "react";
import { SceneBackdrop, type SceneName } from "@/components/scene/scene-backdrop";
import { useScenePhase } from "@/components/scene/use-scene-phase";
import { cx } from "./cx";

/** `panel: false` for pages that lay out their own cards (the planner form, route cards, the catalogue). */
type PageProps = { title: string; children: ReactNode; className?: string; scene?: SceneName; panel?: boolean };

/**
 * Standard page frame: the region at the light of this hour, muted, behind the whole page; the heading
 * over it and the content on one solid card. Cards inside it turn into flat sections of it.
 */
export function Page({ title, children, className, scene = "region", panel = true }: PageProps) {
  const phase = useScenePhase();
  return (
    <>
      <div className="fixed inset-0 -z-10 overflow-hidden">
        <SceneBackdrop scene={scene} phase={phase} muted />
      </div>
      <div className={cx("mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-12 lg:py-12", className)}>
        <h1 className="px-2 text-3xl font-light tracking-tight text-balance lg:px-0 lg:text-5xl">{title}</h1>
        {panel ? (
          <div className="card mt-6 p-5 sm:p-7">
            {children}
          </div>
        ) : (
          <div className="mt-6">{children}</div>
        )}
      </div>
    </>
  );
}
