/** Small inline icon set, 24×24 stroke icons. Decorative: pair every icon with text. */
const PATHS = {
  route: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7",
  car: "M5 16v2m14-2v2M4 12l1.6-4.4A2 2 0 0 1 7.5 6.3h9a2 2 0 0 1 1.9 1.3L20 12M4 12h16v4H4v-4Zm3.5 2h.01m8.99 0h.01",
  place: "M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  report: "M5 5h14v11H9l-4 3.5V5Zm4 4h6m-6 3h4",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  download: "M12 4v10m0 0 4-4m-4 4-4-4M5 19h14",
  relay: "M4 4h6v6H4V4Zm10 0h6v6h-6V4ZM4 14h6v6H4v-6Zm10 0h2v2h-2v-2Zm4 0h2m-6 4v2m4-2h2v2",
  offline: "M4 4l16 16M8.5 12.8a5 5 0 0 1 4-1.3M5 9.5A10 10 0 0 1 8.6 7.3m3.2-.6A10 10 0 0 1 19 9.5M12 17.5h.01",
  chevron: "M9 6l6 6-6 6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  spark: "M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Zm6 12 .8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8L18 15Z",
  auto: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2",
  dawn: "M3 18h18M7 18a5 5 0 0 1 10 0M12 4v5m0-5L9.5 6.5M12 4l2.5 2.5M5 11l1.5 1.5M19 11l-1.5 1.5",
  day: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
  dusk: "M3 18h18M7 18a5 5 0 0 1 10 0M12 4v5m0 0L9.5 6.5M12 9l2.5-2.5M5 11l1.5 1.5M19 11l-1.5 1.5",
  night: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 2.6 : 1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ?? "size-6"}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
