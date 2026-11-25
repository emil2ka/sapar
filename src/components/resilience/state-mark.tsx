import { cx } from "@/components/ui/cx";

export type MarkState = "good" | "caution" | "bad";

/** Circle, triangle and square: the shapes differ without colour. Decorative, the words stand next to it. */
export function StateMark({ state, className }: { state: MarkState; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cx("shrink-0", state === "good" ? "text-accent" : state === "caution" ? "text-warn" : "text-danger", className ?? "size-6")}
    >
      {state === "good" ? (
        <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-4-9 3 3 5-6" />
      ) : state === "caution" ? (
        <path d="M12 4 2.5 20h19L12 4Zm0 6v5m0 2.5h.01" />
      ) : (
        <path d="M4 4h16v16H4V4Zm5 5 6 6m0-6-6 6" />
      )}
    </svg>
  );
}
