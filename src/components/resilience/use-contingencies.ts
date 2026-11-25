"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ContingencyInput } from "./contingency-job";
import { runContingencies } from "./contingency-runner";
import { createContingencySession, type ContingencySession, type ContingencySnapshot, type FinishedReport } from "./contingency-session";

/** Answers outlive the screen, so coming back to the trip does not calculate them again. */
const remembered: FinishedReport[] = [];

/** `input` null: nothing to calculate (another pack version, a finished trip). */
export function useContingencies(input: ContingencyInput | null): { snapshot: ContingencySnapshot; session: ContingencySession } {
  const [session] = useState(() => createContingencySession(runContingencies, remembered));
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  useEffect(() => {
    if (input) session.request(input);
    else session.stop();
  }, [session, input]);
  useEffect(() => () => session.stop(), [session]);
  return { snapshot, session };
}
