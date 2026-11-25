"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { RelayText } from "@/i18n/relay";
import { renderFrames, type QrImage } from "./qr-image";
import { useReducedMotion } from "./use-relay";

/** Two frames a second: calm to look at, and the camera has several tries at each. */
const FRAME_MS = 500;

type Loaded = { frames: readonly string[]; images: QrImage[] | null };

/** Shows QR frames in a circle. With reduced motion it starts paused; the buttons always work. */
export function QrPlayer({ t, frames, demo }: { t: RelayText; frames: readonly string[]; demo: boolean }) {
  const reduced = useReducedMotion();
  /** null: the person has not chosen yet. */
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let active = true;
    renderFrames(frames).then(
      (images) => active && setLoaded({ frames, images }),
      () => active && setLoaded({ frames, images: null }),
    );
    return () => {
      active = false;
    };
  }, [frames, attempt]);

  const total = frames.length;
  const playing = total > 1 && (wanted ?? !reduced);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % total), FRAME_MS);
    return () => clearInterval(timer);
  }, [playing, total]);

  if (loaded === null || loaded.frames !== frames) return <p className="text-mute">{t.preparing}</p>;
  if (loaded.images === null) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-danger">
          {t.sendFailed}
        </p>
        <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
          {t.retry}
        </Button>
      </div>
    );
  }

  const shown = index % total;
  const image = loaded.images[shown];
  const step = (by: number) => {
    setWanted(false);
    setIndex((shown + by + total) % total);
  };
  return (
    <div className="mx-auto w-[min(100%,28rem,70dvh)] space-y-3">
      {demo ? <p className="text-center font-medium text-warn">{t.demoBanner}</p> : null}
      <svg
        viewBox={`0 0 ${image.size} ${image.size}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={t.qrAlt(shown + 1, total)}
        className="block w-full bg-white"
      >
        <path d={image.path} className="fill-black" />
      </svg>
      {/* Read out only while the person steps by hand; a running loop would never stop talking. */}
      <p aria-live={playing ? "off" : "polite"} className="text-center tabular-nums">
        {t.frame(shown + 1, total)}
      </p>
      {total > 1 ? (
        <>
          <div role="group" aria-label={t.controls} className="grid grid-cols-3 gap-2">
            <Button variant="secondary" className="px-2" onClick={() => step(-1)}>
              {t.previous}
            </Button>
            <Button variant="secondary" className="px-2" onClick={() => setWanted(!playing)}>
              {playing ? t.pause : t.play}
            </Button>
            <Button variant="secondary" className="px-2" onClick={() => step(1)}>
              {t.next}
            </Button>
          </div>
          <p className="text-sm text-mute">{t.holdStill}</p>
        </>
      ) : (
        <p className="text-center text-sm text-mute">{t.oneFrame}</p>
      )}
    </div>
  );
}
