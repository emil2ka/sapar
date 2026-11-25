"use client";

import { Button } from "@/components/ui/button";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";

export type NoticeState = { text: string; tone: "ok" | "error"; action?: { label: string; run: () => void } };

/** One message about the last action. It stays until it is closed or replaced, so nobody has to hurry. */
export function Notice({ notice, onClose }: { notice: NoticeState | null; onClose: () => void }) {
  const t = useMessages(tripMessages);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 lg:bottom-6 lg:left-auto lg:right-8 lg:w-96"
    >
      {notice ? (
        <div
          className={`pointer-events-auto flex flex-wrap items-center gap-2 rounded-card border bg-raised p-3 ${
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
