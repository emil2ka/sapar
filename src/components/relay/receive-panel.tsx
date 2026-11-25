"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { DEMO_MODE } from "@/components/report/demo-mode";
import type { QueuedReport } from "@/components/report/report-state";
import type { RegionPack } from "@/domain/types";
import type { RelayText } from "@/i18n/relay";
import { createFrameReader, loadQrDecoder, openBackCamera, showStream } from "./camera";
import { ownEvents } from "./outgoing";
import { relay, RelayError, type RelayDecoder, type RelayErrorCode, type RelayProgress } from "./relay";
import { knownPlaces } from "./relay-places";
import type { ReceiveSummary } from "./relay-state";
import { relayState } from "./relay-store";
import { createScanner, type Scanner, type ScannerState } from "./scanner";
import { errorLabel, frameHint, rejectedLines, scannerLabel } from "./receive-labels";

type Result = { kind: "done"; summary: ReceiveSummary } | { kind: "error"; code: RelayErrorCode | "store" };

type ReceivePanelProps = { t: RelayText; reports: readonly QueuedReport[]; pack: RegionPack };

export function ReceivePanel({ t, reports, pack }: ReceivePanelProps) {
  const video = useRef<HTMLVideoElement>(null);
  const scanner = useRef<Scanner | null>(null);
  const decoder = useRef<RelayDecoder | null>(null);
  const [state, setState] = useState<ScannerState>("idle");
  const [progress, setProgress] = useState<RelayProgress | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const finish = async (complete: RelayDecoder) => {
    try {
      const events = await complete.result();
      const summary = await relayState.receive(events, {
        now: new Date().toISOString(),
        ownIds: new Set(ownEvents(reports).map((item) => item.event.id)),
        known: knownPlaces(pack),
        demoAllowed: DEMO_MODE,
      });
      setResult({ kind: "done", summary });
    } catch (error) {
      setResult({ kind: "error", code: error instanceof RelayError ? error.code : "store" });
    }
  };

  const onText = useEffectEvent((text: string) => {
    const current = decoder.current;
    if (current === null) return;
    const next = current.push(text);
    setProgress(next);
    if (!next.done) return;
    // Good or bad, the next scan starts with an empty decoder.
    decoder.current = null;
    setProgress(null);
    scanner.current?.stop();
    void finish(current);
  });

  useEffect(() => {
    const own = createScanner<MediaStream>({
      openCamera: openBackCamera,
      loadDecoder: loadQrDecoder,
      show: (stream) => showStream(video.current, stream),
      isHidden: () => document.hidden,
      readFrame: createFrameReader(() => video.current),
      schedule: (run, delayMs) => {
        const timer = setTimeout(run, delayMs);
        return () => clearTimeout(timer);
      },
      onText: (text) => onText(text),
      onState: setState,
    });
    scanner.current = own;
    const pause = () => own.pause();
    const onHidden = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", pause);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", pause);
      own.stop();
      scanner.current = null;
    };
  }, []);

  const on = state === "starting" || state === "scanning";

  const start = () => {
    setResult(null);
    decoder.current ??= relay.createRelayDecoder();
    void scanner.current?.start();
  };

  const restart = () => {
    decoder.current = relay.createRelayDecoder();
    setProgress(null);
    setResult(null);
  };

  const partial = progress !== null && progress.received > 0 && !progress.done;
  return (
    <section aria-labelledby="relay-receive" className="space-y-5">
      <h2 id="relay-receive" className="text-xl font-semibold">
        {t.receiveTitle}
      </h2>
      <p className="max-w-prose text-mute">{t.receiveHint}</p>

      <video
        ref={video}
        muted
        playsInline
        aria-label={t.cameraView}
        className={cx(
          "mx-auto aspect-square w-[min(100%,28rem,60dvh)] rounded-card border border-line bg-surface object-cover",
          on ? "block" : "hidden",
        )}
      />

      <p role="status" className={cx("max-w-prose empty:absolute", PROBLEM.has(state) && "text-danger")}>
        {scannerLabel(state, t)}
      </p>

      {partial ? (
        <div className="space-y-2">
          <progress aria-label={t.progressLabel} max={progress.total} value={progress.received} className="h-2 w-full accent-accent" />
          <p role="status" className="tabular-nums">
            {t.progress(progress.received, progress.total)} {on ? null : t.partialKept}
          </p>
          {progress.missing.length <= 12 ? (
            <p className="text-sm text-mute tabular-nums">{t.missing(progress.missing.join(", "))}</p>
          ) : null}
        </div>
      ) : null}
      {/* Changes with every look of the camera, so it is not read out. */}
      {on && progress !== null ? <p className="min-h-6 text-sm text-mute">{frameHint(progress.outcome, t)}</p> : null}

      <div className="flex flex-wrap gap-2">
        {on ? (
          <Button variant="secondary" onClick={() => scanner.current?.stop()}>
            {t.stop}
          </Button>
        ) : (
          <Button onClick={start}>{result?.kind === "done" ? t.again : partial ? t.resume : t.start}</Button>
        )}
        {partial ? (
          <Button variant="quiet" onClick={restart}>
            {t.restart}
          </Button>
        ) : null}
      </div>

      <div role="status" className="space-y-1 empty:absolute">
        {result === null ? null : result.kind === "error" ? (
          <p className="text-danger">{errorLabel(result.code, t)}</p>
        ) : (
          <>
            <p className="font-medium">{t.done(result.summary.added, result.summary.known)}</p>
            {rejectedLines(result.summary.rejected, t).map((line) => (
              <p key={line} className="text-sm text-mute">
                {line}
              </p>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

const PROBLEM: ReadonlySet<ScannerState> = new Set(["denied", "no_camera", "busy", "unsupported", "failed"]);
