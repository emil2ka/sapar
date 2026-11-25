"use client";

/**
 * Runs the local planner for a submitted request without holding back the first paint. The worker
 * port (`src/lib/engine.ts`, B) can replace the body of `afterNextPaint` later; callers stay the same.
 */
import { useCallback, useEffect, useState } from "react";
import { planAllProfiles } from "@/domain/planner";
import type { RegionPack } from "@/domain/types";
import type { PlanRequest } from "@/stores/planner";

export type ProfileResult = ReturnType<typeof planAllProfiles>[number];

export type PlanResultsState =
  | { status: "computing" }
  | { status: "ready"; entries: ProfileResult[] }
  | { status: "failed" };

type Computed = { request: PlanRequest; pack: RegionPack; state: PlanResultsState };

export function usePlanResults(request: PlanRequest, pack: RegionPack): { state: PlanResultsState; retry: () => void } {
  const [computed, setComputed] = useState<Computed | null>(null);
  // Results belong to one request and one pack; anything else counts as not computed yet.
  const current = computed !== null && computed.request === request && computed.pack === pack ? computed.state : null;
  const done = current !== null;

  useEffect(() => {
    if (done) return;
    return afterNextPaint(() => setComputed({ request, pack, state: compute(request, pack) }));
  }, [request, pack, done]);

  const retry = useCallback(() => setComputed(null), []);
  return { state: current ?? { status: "computing" }, retry };
}

function compute(request: PlanRequest, pack: RegionPack): PlanResultsState {
  try {
    return { status: "ready", entries: planAllProfiles(request.input, pack, request.now) };
  } catch {
    // The planner reports expected problems as results; reaching this is a defect, shown as one.
    return { status: "failed" };
  }
}

/** Two steps: the frame with the progress text is painted first, then the synchronous search runs. */
function afterNextPaint(run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const frame = requestAnimationFrame(() => {
    timer = setTimeout(run, 0);
  });
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}
