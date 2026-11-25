"use client";

import { useSyncExternalStore } from "react";
import { Icon } from "@/components/ui/icon";
import { shellMessages } from "@/i18n/shell";
import { useMessages } from "@/i18n/use-locale";

function subscribe(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Shown only when the browser reports no network. `navigator.onLine === true` proves nothing. */
export function ConnectionBadge() {
  const t = useMessages(shellMessages);
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  return (
    <span role="status" className="inline-flex">
      {online ? null : (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-night-deep px-3 py-1.5 text-sm text-night">
          <Icon name="offline" className="size-4" />
          {t.offlineBadge}
        </span>
      )}
    </span>
  );
}
