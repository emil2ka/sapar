"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { cx } from "@/components/ui/cx";
import { tripScreenMessages } from "@/i18n/trip-screen";
import { useMessages } from "@/i18n/use-locale";

type TripSheetProps = {
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** Always visible: the sun, the next stops and the two actions. */
  top: ReactNode;
  /** The rest of the trip, scrolled inside the glass once the sheet is up. */
  children: ReactNode;
};

/** Space kept free above the sheet when it is up, CSS pixels: the day line stays readable. */
const TOP_GAP = 92;
/** Tab bar (68) and the gaps around it. */
const BOTTOM_GAP = 96;
const WIDE = "(min-width: 64rem)";

/**
 * A glass sheet with two rests, as on a phone map: a medium one with the essentials and a tall one with
 * everything. On a wide screen it is a side panel that is always open. Drag the grabber or press it.
 */
export function TripSheet({ expanded, onExpandedChange, top, children }: TripSheetProps) {
  const t = useMessages(tripScreenMessages);
  const restId = useId();
  const topRef = useRef<HTMLDivElement>(null);
  const [medium, setMedium] = useState(320);
  const [tall, setTall] = useState(640);
  const [drag, setDrag] = useState<{ start: number; from: number; now: number } | null>(null);
  const [wide, setWide] = useState(false);
  const dragged = useRef(false);

  useLayoutEffect(() => {
    const block = topRef.current;
    if (!block) return undefined;
    const measure = () => {
      setMedium(Math.ceil(block.offsetHeight) + 40);
      // Safe areas are not readable here; max-height in CSS takes them off.
      setTall(Math.max(window.innerHeight - BOTTOM_GAP - TOP_GAP, block.offsetHeight + 40));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(block);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const resting = expanded ? tall : medium;
  const height = drag ? Math.min(tall + 24, Math.max(medium - 24, drag.from + drag.start - drag.now)) : resting;
  const open = wide || expanded;

  return (
    <section
      ref={glassRef}
      data-glass={open ? "sheet" : "pane"}
      aria-label={t.sheetLabel}
      style={wide ? undefined : { height }}
      className={cx(
        "glass fixed inset-x-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-20 mx-auto flex max-h-[calc(100dvh-6rem-env(safe-area-inset-bottom)-5.75rem-env(safe-area-inset-top))] max-w-md flex-col overflow-hidden rounded-[2.5rem]",
        drag ? null : "transition-[height] duration-[450ms] ease-[cubic-bezier(.2,.9,.25,1)]",
        "lg:top-28 lg:right-auto lg:bottom-8 lg:left-8 lg:max-h-none lg:w-[27rem] lg:max-w-none",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={restId}
        aria-label={expanded ? t.less : t.more}
        onClick={() => {
          if (!dragged.current) onExpandedChange(!expanded);
          dragged.current = false;
        }}
        onPointerDown={(event) => {
          if (wide) return;
          dragged.current = false;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrag({ start: event.clientY, from: resting, now: event.clientY });
        }}
        onPointerMove={(event) => setDrag((current) => (current ? { ...current, now: event.clientY } : current))}
        onPointerUp={(event) => {
          if (!drag) return;
          dragged.current = Math.abs(event.clientY - drag.start) > 6;
          setDrag(null);
          if (dragged.current) onExpandedChange(height > (medium + tall) / 2);
        }}
        onPointerCancel={() => setDrag(null)}
        className="flex h-6 w-full shrink-0 cursor-grab touch-none items-start justify-center pt-2 lg:hidden"
      >
        <span aria-hidden="true" className="h-[5px] w-10 rounded-full bg-ink/40" />
      </button>
      <div className={cx("min-h-0 flex-1", open ? "overflow-y-auto overscroll-contain" : "overflow-hidden")}>
        <div ref={topRef} className="px-6 pt-1 pb-4 lg:pt-6">
          {top}
        </div>
        <div id={restId} hidden={!open} className="space-y-4 px-4 pb-8">
          {children}
        </div>
      </div>
    </section>
  );
}
