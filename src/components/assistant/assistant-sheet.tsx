"use client";

import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { changeForm } from "@/components/report/form-actions";
import { extractCandidates, type ExtractionSource } from "@/components/report/extract-candidates";
import { offlineAi } from "@/components/offline-ai/offline-ai";
import { isBrowserOnline, reportApi } from "@/components/report/queue";
import { attractionsAhead, type ReplanDraft } from "@/components/trip/trip-replan";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import type { RegionPack, Trip } from "@/domain/types";
import { assistantMessages, type AssistantText } from "@/i18n/assistant";
import { formatKzt } from "@/i18n/format";
import { eventTypeLabels } from "@/i18n/report";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { readSituation, type Situation, type Suggestion } from "./situation";

type Result = { situation: Situation; source: ExtractionSource; seconds: number };

type AssistantSheetProps = {
  trip: Trip;
  pack: RegionPack;
  nameOf: (id: string) => string;
  onClose: () => void;
  /** Opens the replan sheet with this question; it answers at once, and only "Accept" changes the trip. */
  onReplan: (draft: ReplanDraft) => void;
  /** The departure deadline and plan B on the trip screen. */
  onDeadline: () => void;
};

/**
 * "Something went wrong?" The traveler says it in their own words; the model on the phone (or the
 * server, or the keyword hints) reads it, `readSituation` turns it into actions, and every action is
 * a question for the planner that the person accepts or not.
 */
export function AssistantSheet({ trip, pack, nameOf, onClose, onReplan, onDeadline }: AssistantSheetProps) {
  const t = useMessages(assistantMessages);
  const locale = useLocale();
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const work = useRef<AbortController | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const samples = [t.sample1, t.sample2, t.sample3, t.sample4, t.sample5];

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      work.current?.abort();
      dialog?.close();
    };
  }, []);

  async function help(said: string) {
    const clean = said.trim();
    if (clean === "" || busy) return;
    work.current?.abort();
    const controller = new AbortController();
    work.current = controller;
    setBusy(true);
    const started = performance.now();
    const next = attractionsAhead(trip, pack)[0]?.poiId ?? trip.currentPoiId;
    try {
      const read = await extractCandidates({ offlineAi, api: reportApi, isOnline: isBrowserOnline }, { poiId: next, text: clean }, controller.signal);
      if (controller.signal.aborted) return;
      const situation = readSituation({ text: clean, candidates: read.candidates, resolved: read.resolved, trip, pack });
      setResult({ situation, source: read.source, seconds: (performance.now() - started) / 1000 });
    } finally {
      if (work.current === controller) setBusy(false);
    }
  }

  const warn = (poiId: string | null) => {
    changeForm({ poiId: poiId ?? "", text: text.trim(), candidates: [] });
    onClose();
    router.push("/report");
  };

  const act = (suggestion: Suggestion) => {
    switch (suggestion.kind) {
      case "avoid":
      case "budget":
      case "home":
        onReplan(suggestion.draft);
        return;
      case "deadline":
        onDeadline();
        return;
      case "warn":
        warn(suggestion.poiId);
        return;
      case "resolved":
        onClose();
        return;
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-none overflow-hidden border-line bg-ground p-0 text-ink backdrop:bg-ground/80 lg:w-[40rem] lg:border-l"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 lg:px-6">
          <h2 id={titleId} className="flex items-center gap-2 py-2 text-lg font-semibold">
            <Icon name="spark" className="size-5 text-accent" />
            {t.title}
          </h2>
          <Button variant="quiet" className="shrink-0" onClick={onClose}>
            {t.close}
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 lg:px-6">
          <p className="text-mute">{t.lead}</p>
          <ul className="flex flex-wrap gap-2">
            {samples.map((sample) => (
              <li key={sample}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setText(sample);
                    void help(sample);
                  }}
                  className="press rounded-full border border-line px-3 py-1.5 text-left text-sm text-mute disabled:opacity-50"
                >
                  {sample}
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void help(text);
            }}
            className="space-y-3"
          >
            <label className="block">
              <span className="sr-only">{t.label}</span>
              <textarea
                value={text}
                maxLength={500}
                rows={3}
                placeholder={t.placeholder}
                onChange={(event) => setText(event.target.value)}
                className="w-full resize-none rounded-control border border-line bg-field px-4 py-3 text-ink placeholder:text-mute"
              />
            </label>
            <Button type="submit" disabled={busy || text.trim() === ""}>
              {busy ? t.busy : t.run}
            </Button>
          </form>

          {result === null ? null : <Answer t={t} locale={locale} result={result} nameOf={nameOf} onAct={act} />}
          <p className="text-sm text-mute">{t.honest}</p>
        </div>
      </div>
    </dialog>
  );
}

function Answer({
  t,
  locale,
  result,
  nameOf,
  onAct,
}: {
  t: AssistantText;
  locale: "ru" | "kk";
  result: Result;
  nameOf: (id: string) => string;
  onAct: (suggestion: Suggestion) => void;
}) {
  const { situation, source } = result;
  const by =
    source === "device" ? t.byDevice(result.seconds.toFixed(1).replace(".", ",")) : source === "server" ? t.byServer : t.byKeywords;
  return (
    <div role="status" className="space-y-5">
      {situation.understood.length > 0 ? (
        <section className="space-y-2">
          <h3 className="flex items-baseline justify-between gap-3 font-medium">
            {t.understood}
            <span className="text-sm font-normal text-mute">{by}</span>
          </h3>
          <ul className="flex flex-wrap gap-2">
            {situation.understood.map(({ candidate, resolved, poiId }, i) => (
              <li
                key={`${candidate.type}-${i}`}
                className="rise rounded-full bg-accent/15 px-3 py-1.5 text-sm"
                style={{ "--i": i * 2 } as CSSProperties}
              >
                {eventTypeLabels[locale][candidate.type]}
                {poiId === null ? null : <span className="text-mute"> {t.at(nameOf(poiId))}</span>}
                {resolved ? <span className="text-mute"> · {t.resolvedTag}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {situation.suggestions.length === 0 ? (
        <p>{t.nothing}</p>
      ) : (
        <section className="space-y-3">
          <h3 className="font-medium">{t.todo}</h3>
          <ul className="space-y-3">
            {situation.suggestions.map((suggestion, i) => {
              const words = wording(suggestion, t, nameOf);
              return (
                <li
                  key={`${suggestion.kind}-${i}`}
                  className={cx("rise rounded-card border p-4", i === 0 ? "border-accent" : "border-line")}
                  style={{ "--i": 3 + i * 2 } as CSSProperties}
                >
                  <p className="font-semibold">{words.title}</p>
                  <p className="mt-1 text-mute">{words.text}</p>
                  <Button variant={i === 0 ? "primary" : "secondary"} className="mt-3" onClick={() => onAct(suggestion)}>
                    {words.action}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function wording(suggestion: Suggestion, t: AssistantText, nameOf: (id: string) => string): { title: string; text: string; action: string } {
  switch (suggestion.kind) {
    case "avoid":
      return {
        title: t.avoidTitle(nameOf(suggestion.poiId)),
        text:
          suggestion.because === "closure"
            ? t.avoidClosure
            : suggestion.because === "crowd" || suggestion.because === "parking"
              ? t.avoidWait
              : t.avoidOther,
        action: t.compute,
      };
    case "budget":
      return { title: t.budgetTitle(formatKzt(suggestion.remainingKzt)), text: t.budgetText, action: t.compute };
    case "home":
      return { title: t.homeTitle, text: t.homeText, action: t.compute };
    case "deadline":
      return { title: t.deadlineTitle, text: t.deadlineText, action: t.show };
    case "resolved":
      return { title: t.resolvedTitle, text: t.resolvedText, action: t.close };
    case "warn":
      return { title: t.warnTitle, text: t.warnText, action: t.write };
  }
}
