"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useOfflineAi } from "@/components/offline-ai/use-offline-ai";
import { reportQueue, startReportQueue } from "./queue";
import type { QueueView } from "./report-queue";
import { useOnline } from "./use-online";

export function useReportQueue(): QueueView {
  useEffect(() => startReportQueue(), []);
  return useSyncExternalStore(reportQueue.subscribe, reportQueue.getSnapshot, reportQueue.getServerSnapshot);
}

export type AnalysisMethod = "device" | "server" | "keywords";

/** Who will read the text if the person asks now. null while it is not known yet. */
export function useAnalysisMethod(queue: QueueView): AnalysisMethod | null {
  const { status, error } = useOfflineAi();
  const online = useOnline();
  if (status === null && error === null) return null;
  if (status?.state === "ready") return "device";
  if (queue.serverConfigured === null) return null;
  return online && queue.serverConfigured ? "server" : "keywords";
}
