"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import type { POI } from "@/domain/types";
import type { ReportText } from "@/i18n/report";
import { useLocale } from "@/i18n/use-locale";
import { ConfirmAction } from "./confirm-action";
import { DEMO_MODE } from "./demo-mode";
import { draftErrors, hasErrors, hasTextErrors, REPORT_TEXT_MAX, type DraftErrors } from "./draft-errors";
import { CheckField, SelectField, TextAreaField } from "./fields";
import { focusSoon } from "./focus";
import { analyseForm, changeForm, confirmForm, discardForm, EMPTY_CONTENT, reviewByHand } from "./form-actions";
import { useForm } from "./form-store";
import { PreviewSection } from "./preview-section";
import { refusalLines } from "./report-labels";
import type { QueueView } from "./report-queue";
import { useOnline } from "./use-online";
import { useAnalysisMethod, type AnalysisMethod } from "./use-report-queue";

const PLACE_ID = "report-place";
const TEXT_ID = "report-text";
const PREVIEW_ID = "report-preview";

type ReportFormProps = { t: ReportText; queue: QueueView; places: readonly POI[] | null; placesError: boolean; onRetryPlaces: () => void };

export function ReportForm({ t, queue, places, placesError, onRetryPlaces }: ReportFormProps) {
  const locale = useLocale();
  const form = useForm();
  const online = useOnline();
  const method = useAnalysisMethod(queue);
  /** Errors appear only after the person tried to go on. */
  const [checked, setChecked] = useState<"none" | "text" | "all">("none");
  const [status, setStatus] = useState<"queued" | "store_failed" | "check" | null>(null);
  const [working, setWorking] = useState(false);
  const work = useRef<AbortController | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Leaving the page stops the request; the text stays in the draft.
      work.current?.abort();
    };
  }, []);

  const draft = queue.reports.find((r) => r.id === form.draftId && r.state === "draft") ?? null;
  const content = draft ?? EMPTY_CONTENT;
  const errors = draftErrors(content);
  const review = draft === null ? null : form.review;

  const focusError = (found: DraftErrors) => {
    setStatus("check");
    const index = found.descriptions.findIndex((e) => e !== null);
    const id = found.place ? PLACE_ID : found.text !== null ? TEXT_ID : `candidate-${index}-description`;
    document.getElementById(id)?.focus();
  };

  const textReady = () => {
    setChecked((current) => (current === "all" ? "all" : "text"));
    setStatus(null);
    if (!hasTextErrors(errors)) return true;
    focusError(errors);
    return false;
  };

  const analyse = async () => {
    if (working || !textReady()) return;
    const abort = new AbortController();
    work.current = abort;
    setWorking(true);
    const result = await analyseForm(abort.signal);
    if (!mounted.current) return;
    work.current = null;
    setWorking(false);
    if (result === "done") focusSoon(PREVIEW_ID);
  };

  const byHand = () => {
    if (!textReady()) return;
    reviewByHand();
    focusSoon(PREVIEW_ID);
  };

  const confirm = async () => {
    setChecked("all");
    setStatus(null);
    if (hasErrors(errors)) {
      focusError(errors);
      return;
    }
    try {
      if (!(await confirmForm())) {
        setStatus("check");
        return;
      }
      setChecked("none");
      setStatus("queued");
      document.getElementById(PLACE_ID)?.focus();
    } catch {
      setStatus("store_failed");
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    // Enter in a field may start the analysis, but only the button itself confirms a report.
    if (review === null) void analyse();
  };

  const show = checked !== "none";
  return (
    <form noValidate onSubmit={onSubmit} aria-busy={working} className="space-y-5">
      <SelectField
        id={PLACE_ID}
        label={t.place}
        value={places?.some((poi) => poi.id === content.poiId) ? content.poiId : ""}
        onChange={(poiId) => changeForm({ poiId })}
        options={(places ?? []).map((poi) => ({ value: poi.id, label: poi.name }))}
        placeholder={places === null && !placesError ? t.placeLoading : t.placeChoose}
        optionsLang={locale === "ru" ? undefined : "ru"}
        disabled={places === null || working}
        error={show && errors.place ? t.errorPlace : null}
      />
      {placesError ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-danger">{t.placeError}</p>
          <Button variant="secondary" onClick={onRetryPlaces}>
            {t.retry}
          </Button>
        </div>
      ) : null}

      <TextAreaField
        id={TEXT_ID}
        label={t.text}
        hint={t.textHint}
        rows={5}
        value={content.text}
        onChange={(text) => changeForm({ text })}
        disabled={working}
        counter={t.textCount(content.text.trim().length, REPORT_TEXT_MAX)}
        error={errorText(show ? errors.text : errors.text === "long" ? "long" : null, t)}
      />

      {DEMO_MODE ? (
        <CheckField
          id="report-demo"
          label={t.demo}
          hint={t.demoHint}
          checked={content.demo}
          onChange={(demo) => changeForm({ demo })}
          disabled={working}
        />
      ) : null}

      <div>
        <Link
          href="/offline"
          className={cx(
            "press mb-3 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
            method === "device" ? "border-accent text-ink" : "border-line text-mute",
          )}
        >
          <Icon name="spark" className={cx("size-4", method === "device" && "text-accent")} />
          {method === "device" ? t.aiOnPhone : t.aiAbout}
        </Link>
        <div className="flex flex-wrap gap-2">
          {review === null ? (
            <Button type="submit" disabled={working}>
              {analyseLabel(method, t)}
            </Button>
          ) : (
            <Button variant="secondary" disabled={working} onClick={() => void analyse()}>
              {t.analyseAgain}
            </Button>
          )}
          {review === null ? (
            <Button variant="quiet" disabled={working} onClick={byHand}>
              {t.manual}
            </Button>
          ) : null}
        </div>
        <p className="mt-2 max-w-prose text-sm text-mute">{analyseHint(method, t)}</p>
        <div role="status" className="mt-2 flex flex-wrap items-center gap-x-3">
          {working ? (
            <>
              <span>{t.working}</span>
              <Button variant="quiet" onClick={() => work.current?.abort()}>
                {t.stopWaiting}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {review !== null && draft !== null ? (
        <PreviewSection
          t={t}
          headingId={PREVIEW_ID}
          candidates={draft.candidates}
          review={review}
          refusal={refusalLines(draft, t)}
          errors={checked === "all" ? errors : null}
        />
      ) : null}

      {review !== null && draft !== null ? (
        <div className="flex flex-wrap gap-2 border-t border-line pt-5">
          <Button disabled={working} onClick={() => void confirm()}>
            {online && queue.serverConfigured !== false ? t.confirm : t.confirmOffline}
          </Button>
          <ConfirmAction
            label={t.clear}
            question={t.confirmClear}
            confirmLabel={t.actionRemove}
            keepLabel={t.keep}
            disabled={working}
            onConfirm={() => {
              setChecked("none");
              setStatus(null);
              discardForm().catch(() => setStatus("store_failed"));
            }}
          />
        </div>
      ) : null}

      <p role="status" className={status === "queued" ? "text-ink" : "text-danger"}>
        {status === "queued" ? t.queued : status === "store_failed" ? t.errorStore : status === "check" ? t.errorCheck : null}
      </p>
    </form>
  );
}

function errorText(error: DraftErrors["text"], t: ReportText): string | null {
  if (error === null) return null;
  return error === "empty" ? t.errorText : t.errorTextLong(REPORT_TEXT_MAX);
}

function analyseLabel(method: AnalysisMethod | null, t: ReportText): string {
  switch (method) {
    case "device":
      return t.analyseDevice;
    case "server":
      return t.analyseServer;
    case "keywords":
      return t.analyseKeywords;
    case null:
      return t.analyse;
  }
}

/** Says who reads the text before the person presses the button. */
function analyseHint(method: AnalysisMethod | null, t: ReportText): string | null {
  switch (method) {
    case "device":
      return t.hintDevice;
    case "server":
      return t.hintServer;
    case "keywords":
      return t.hintKeywords;
    case null:
      return null;
  }
}
