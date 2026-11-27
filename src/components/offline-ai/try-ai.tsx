"use client";

import { useState, type CSSProperties } from "react";
import { fromKeywords } from "@/components/report/extract-candidates";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import type { EventCandidate } from "@/domain/contracts";
import { formatKzt } from "@/i18n/format";
import type { OfflineAiText } from "@/i18n/offline-ai";
import { eventTypeLabels, severityLabels } from "@/i18n/report";
import { useLocale } from "@/i18n/use-locale";
import { offlineAi } from "./offline-ai";
import { modelInput, parseModelOutput } from "./report-output";
import { useOfflineAi } from "./use-offline-ai";

type Found = { candidate: EventCandidate; resolved: boolean };
type Result = { source: "device" | "keywords"; seconds: number | null; events: Found[]; fellBack: boolean };

/**
 * Try the model on any text, right here: what it understood, as the events a report would carry, and how
 * long the phone took. Nothing is sent or saved. Without the model the keyword hints answer, and say so.
 */
export function TryAi({ t }: { t: OfflineAiText }) {
  const locale = useLocale();
  const { status } = useOfflineAi();
  const samples = [t.trySample1, t.trySample2, t.trySample3];
  const [text, setText] = useState(samples[0]);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = status?.state === "ready";

  async function run() {
    const input = modelInput(text);
    if (input === "") return;
    setBusy(true);
    const keywords = (fellBack: boolean): Result => ({
      source: "keywords",
      seconds: null,
      fellBack,
      events: fromKeywords(input).candidates.map((candidate) => ({ candidate, resolved: false })),
    });
    try {
      if (!ready) {
        setResult(keywords(false));
        return;
      }
      const started = performance.now();
      const output = parseModelOutput(await offlineAi.extract(input), input);
      const seconds = (performance.now() - started) / 1000;
      setResult(
        output.ok
          ? {
              source: "device",
              seconds,
              fellBack: false,
              events: output.events.map((event) => ({ candidate: event.candidate, resolved: event.polarity === "resolved" })),
            }
          : keywords(true),
      );
    } catch {
      setResult(keywords(true));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="try-ai" className="space-y-4 rounded-[1.75rem] border border-line p-5">
      <div>
        <h3 id="try-ai" className="text-lg font-semibold">
          {t.tryTitle}
        </h3>
        <p className="mt-1 text-mute">{ready ? t.tryIntroReady : t.tryIntroKeywords}</p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {samples.map((sample) => (
          <li key={sample}>
            <button
              type="button"
              onClick={() => {
                setText(sample);
                setResult(null);
              }}
              className={cx(
                "press rounded-full border px-3 py-1.5 text-left text-sm",
                text === sample ? "border-accent text-ink" : "border-line text-mute",
              )}
            >
              {sample}
            </button>
          </li>
        ))}
      </ul>
      <label className="block">
        <span className="sr-only">{t.tryLabel}</span>
        <textarea
          value={text}
          maxLength={500}
          rows={3}
          onChange={(event) => {
            setText(event.target.value);
            setResult(null);
          }}
          className="w-full resize-none rounded-control border border-line bg-field px-4 py-3 text-ink"
        />
      </label>
      <Button onClick={() => void run()} disabled={busy || text.trim() === ""}>
        {busy ? t.tryBusy : t.tryRun}
      </Button>

      {result === null ? null : (
        <div role="status" className="space-y-3">
          <p className="text-sm text-mute">
            {result.source === "device"
              ? t.tryByModel(result.seconds === null ? "" : result.seconds.toFixed(1).replace(".", ","))
              : result.fellBack
                ? t.tryModelFailed
                : t.tryByKeywords}
          </p>
          {result.events.length === 0 ? (
            <p>{t.tryNothing}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {result.events.map(({ candidate, resolved }, i) => (
                <li
                  key={`${candidate.type}-${i}`}
                  className="rise rounded-control bg-ink/6 px-4 py-3"
                  style={{ "--i": i * 2 } as CSSProperties}
                >
                  <span className="block font-medium">{eventTypeLabels[locale][candidate.type]}</span>
                  <span className="block text-sm text-mute">
                    {[
                      resolved ? t.tryResolved : severityLabels[locale][candidate.severity],
                      candidate.waitMinutes === null ? null : t.tryWait(candidate.waitMinutes),
                      candidate.priceKzt === null ? null : formatKzt(candidate.priceKzt),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
