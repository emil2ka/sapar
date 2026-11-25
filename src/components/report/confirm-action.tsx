"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type ConfirmActionProps = {
  label: string;
  /** Accessible name when several identical buttons are on the page. */
  ariaLabel?: string;
  question: string;
  confirmLabel: string;
  keepLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
};

/** A button that asks once more in place. Focus moves to the safe answer and back to the button. */
export function ConfirmAction({ label, ariaLabel, question, confirmLabel, keepLabel, onConfirm, disabled }: ConfirmActionProps) {
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLDivElement>(null);
  const wasAsking = useRef(false);

  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (wasAsking.current) opener.current?.querySelector("button")?.focus();
    wasAsking.current = asking;
  }, [asking]);

  if (!asking) {
    return (
      <div ref={opener} className="contents">
        <Button variant="quiet" aria-label={ariaLabel} disabled={disabled} onClick={() => setAsking(true)}>
          {label}
        </Button>
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-label={question}
      className="flex basis-full flex-wrap items-center gap-2"
      onKeyDown={(event) => {
        if (event.key === "Escape") setAsking(false);
      }}
    >
      <p className="basis-full text-sm">{question}</p>
      <Button
        variant="danger"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
      <button
        ref={keep}
        type="button"
        onClick={() => setAsking(false)}
        className="min-h-11 rounded-control px-4 font-medium text-mute hover:bg-raised hover:text-ink"
      >
        {keepLabel}
      </button>
    </div>
  );
}
