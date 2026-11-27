"use client";

import type { ReactNode } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { SceneBackdrop, type SceneName } from "@/components/scene/scene-backdrop";
import { useScenePhase } from "@/components/scene/use-scene-phase";
import { cx } from "./cx";

/** `panel: false` for pages that lay out their own glass (the planner form, route cards, the catalogue). */
type PageProps = { title: string; children: ReactNode; className?: string; scene?: SceneName; panel?: boolean };

/**
 * Standard page frame: the region at the light of this hour behind the whole page, the heading over the
 * sky and the content on one glass panel. Cards inside it turn into flat sections of it.
 */
export function Page({ title, children, className, scene = "region", panel = true }: PageProps) {
  const phase = useScenePhase();
  return (
    <>
      {/* Named, so that it stays in place while the page slides (app-shell.tsx). */}
      <div className="fixed inset-0 -z-10 overflow-hidden" style={{ viewTransitionName: "scene" }}>
        <SceneBackdrop scene={scene} phase={phase} />
      </div>
      <div className={cx("mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-12 lg:py-12", className)}>
        <h1 className="on-scene rise px-2 text-3xl font-light tracking-tight text-balance lg:px-0 lg:text-5xl">{title}</h1>
        {panel ? (
          <div ref={glassRef} data-glass="pane" className="glass rise mt-6 rounded-[2rem] p-5 [--d:80ms] sm:p-7">
            {children}
          </div>
        ) : (
          <div className="mt-6">{children}</div>
        )}
      </div>
    </>
  );
}
