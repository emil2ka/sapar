"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { OfflineAiView } from "./controller";
import { offlineAiController } from "./offline-ai";

/** The port has no events, so a download that this screen did not start is followed by asking. */
const POLL_MS = 2_000;

export function useOfflineAi(): OfflineAiView {
  const view = useSyncExternalStore(offlineAiController.subscribe, offlineAiController.getSnapshot, offlineAiController.getServerSnapshot);

  useEffect(() => void offlineAiController.refresh(), []);

  const following = view.status?.state === "downloading" && view.progress === null;
  useEffect(() => {
    if (!following) return;
    const timer = setInterval(() => void offlineAiController.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [following]);

  return view;
}
