"use client";

import { useEffect, useEffectEvent } from "react";
import { Button } from "@/components/ui/button";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";

export type NoticeState = { text: string; tone: "ok" | "error"; action?: { label: string; run: () => void } };

/** A plain "done" goes by itself; one with an action (undo) or an error stays until it is closed or replaced. */
const PLAIN_MS = 4_000;

/**
 * One message about the last action. On a phone it comes at the top, clear of the sheet and its buttons.
 */
export function Notice({ notice, onClose }: { notice: NoticeState | null; onClose: () => void }) {
  const t = useMessages(tripMessages);
  const plain = notice !== null && notice.tone === "ok" && notice.action === undefined;
  // The timer starts per message; a new onClose on every render of the screen must not restart it.
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!plain) return undefined;
    const timer = window.setTimeout(() => close(), PLAIN_MS);
    return () => window.clearTimeout(timer);
  }, [plain, notice]);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-4 top-[calc(0.75rem+env(safe-area-inset-top))] z-40 lg:top-auto lg:bottom-6 lg:left-auto lg:right-8 lg:w-96"
    >
      {notice ? (
        <div
          className={`rise pointer-events-auto flex flex-wrap items-center gap-2 rounded-card border bg-raised p-3 shadow-lg ${
            notice.tone === "error" ? "border-danger" : "border-line"
          }`}
        >
          <p className="min-w-0 flex-1 basis-40 break-words">{notice.text}</p>
          {notice.action ? (
            <Button variant="secondary" onClick={notice.action.run}>
              {notice.action.label}
            </Button>
          ) : null}
          <Button variant="quiet" onClick={onClose}>
            {t.close}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
