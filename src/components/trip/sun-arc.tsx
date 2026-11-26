import { formatClock } from "@/i18n/format";
import { tripScreenMessages } from "@/i18n/trip-screen";
import { useMessages } from "@/i18n/use-locale";

const W = 318;
const BASE = 56;
const RISE = 100;

type SunArcProps = { sunriseMin: number; sunsetMin: number; nowMin: number; endMin: number | null };

/**
 * The day as the sun's path: gold while it is up, a dotted lavender tail for the drive after sunset.
 * The sun stands at the reference time of the departure engine.
 */
export function SunArc({ sunriseMin, sunsetMin, nowMin, endMin }: SunArcProps) {
  const t = useMessages(tripScreenMessages);
  const daylight = Math.max(1, sunsetMin - sunriseMin);
  const last = Math.max(sunsetMin + daylight * 0.2, endMin ?? 0, nowMin);
  const x = (minute: number) => ((minute - sunriseMin) / (last - sunriseMin)) * (W - 4) + 1;
  const setX = x(sunsetMin);
  const endX = x(last);
  const dark = nowMin > sunsetMin;
  const u = Math.min(1, Math.max(0, (nowMin - sunriseMin) / daylight));
  const sun = dark
    ? { x: x(nowMin), y: BASE + ((nowMin - sunsetMin) / Math.max(1, last - sunsetMin)) * 19 }
    : { x: x(Math.max(nowMin, sunriseMin)), y: BASE - 2 * RISE * u * (1 - u) };
  const labelX = Math.min(Math.max(sun.x, 20), W - 20);
  const label = t.arcLabel(formatClock(nowMin), formatClock(sunsetMin), endMin === null ? null : formatClock(endMin));

  return (
    <div className="relative h-[5.125rem]">
      <svg viewBox={`0 0 ${W} 82`} preserveAspectRatio="none" role="img" aria-label={label} className="absolute inset-0 size-full overflow-visible">
        <path d={`M0 ${BASE}H${W}`} className="stroke-ink/25" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <path d={`M1 ${BASE}Q${(1 + setX) / 2} ${BASE - RISE} ${setX} ${BASE}`} fill="none" className="stroke-accent" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        <path
          d={`M${setX} ${BASE}Q${setX + (endX - setX) * 0.45} ${BASE + 14} ${endX} ${BASE + 19}`}
          fill="none"
          className="stroke-night"
          strokeWidth="2.5"
          strokeDasharray="2 6"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle cx={setX} cy={BASE} r="4" className="fill-ink" />
      </svg>
      {/* The sun is HTML so that it stays round when the arc stretches. */}
      <span
        aria-hidden="true"
        className={dark ? "absolute size-[1.125rem] -translate-1/2 rounded-full bg-night" : "absolute size-5 -translate-1/2 rounded-full bg-accent"}
        style={{ left: `${(sun.x / W) * 100}%`, top: sun.y }}
      />
      {/* High sun: the time goes under it; low sun: above it, clear of the labels on the line. */}
      <span
        aria-hidden="true"
        className="absolute -translate-x-1/2 text-[0.8125rem] font-semibold whitespace-nowrap text-accent"
        style={{ left: `${(labelX / W) * 100}%`, top: sun.y < 28 ? sun.y + 14 : sun.y - 32 }}
      >
        {formatClock(nowMin)}
      </span>
      <span aria-hidden="true" className="absolute top-[3.875rem] left-0 text-[0.8125rem] whitespace-nowrap">
        {formatClock(sunriseMin)}
      </span>
      <span aria-hidden="true" className="absolute top-[3.875rem] -translate-x-full text-[0.8125rem] font-medium whitespace-nowrap" style={{ left: `${Math.min(100, (setX / W) * 100 + 4)}%` }}>
        {t.sunset(formatClock(sunsetMin))}
      </span>
    </div>
  );
}
