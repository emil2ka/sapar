"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Page } from "@/components/ui/page";
import { plannerMessages, type Interest } from "@/i18n/planner";
import { useMessages } from "@/i18n/use-locale";
import { changeDraft, submitPlanRequest, usePlannerState } from "@/stores/planner";
import { errorText } from "./error-text";
import { hasErrors, parseDraft, STEP_COUNT, STEP_FIELDS, validateDraft, type DraftErrors, type DraftField } from "./form-model";
import type { PackView } from "./pack-notice";
import { placeOptions } from "./places";
import { StepBudget } from "./step-budget";
import { StepPlaces } from "./step-places";
import { fieldId, type StepProps } from "./step-props";
import { StepTrip } from "./step-trip";
import { TripSummary } from "./trip-summary";

const HEADING_ID = "plan-step-title";
const LAST_STEP = STEP_COUNT - 1;

export function PlannerForm({ interests }: { interests: readonly Interest[] }) {
  const t = useMessages(plannerMessages);
  const router = useRouter();
  const { draft } = usePlannerState();
  const { state: packState, retry } = useRegionPack();
  const places = useMemo(() => (packState.status === "ready" ? placeOptions(packState.pack) : null), [packState]);

  const [step, setStep] = useState(0);
  // Which way the last step change went, so the next step slides in from that side.
  const [forward, setForward] = useState(true);
  const [revealed, setRevealed] = useState<ReadonlySet<DraftField>>(new Set<DraftField>());
  // Element to focus once the next step is on screen. Cleared on use, so coming back to a hidden
  // page (its effects run again) does not move the focus.
  const pendingFocus = useRef<string | null>(null);

  useEffect(() => {
    if (pendingFocus.current === null) return;
    document.getElementById(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [step]);

  const errors = validateDraft(draft, places);
  const steps = [t.stepTrip, t.stepBudget, t.stepPlaces];

  function reveal(fields: readonly DraftField[]) {
    setRevealed((shown) => new Set([...shown, ...fields]));
  }

  function showStep(next: number, focusId: string) {
    if (next === step) {
      document.getElementById(focusId)?.focus();
      return;
    }
    pendingFocus.current = focusId;
    setForward(next > step);
    setStep(next);
  }

  /** Shows the first step before `limit` that has an error; false when there is none. */
  function stopAtError(found: DraftErrors, limit: number): boolean {
    const broken = STEP_FIELDS.findIndex((fields, index) => index < limit && hasErrors(found, fields));
    if (broken === -1) return false;
    const fields: readonly DraftField[] = STEP_FIELDS[broken];
    const first = fields.find((field) => found[field] !== undefined);
    reveal(fields);
    showStep(broken, first ? fieldId(first) : HEADING_ID);
    return true;
  }

  function goTo(target: number) {
    if (target > step && stopAtError(errors, target)) return;
    showStep(target, HEADING_ID);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < LAST_STEP) {
      goTo(step + 1);
      return;
    }
    const parsed = parseDraft(draft, places);
    if (!parsed.ok) {
      stopAtError(parsed.errors, STEP_COUNT);
      return;
    }
    submitPlanRequest(parsed.input, new Date().toISOString());
    router.push("/plan/results");
  }

  const pack: PackView = { status: packState.status, places, retry };
  const stepProps: StepProps = {
    t,
    draft,
    errorFor: (field) => {
      const error = errors[field];
      return error && revealed.has(field) ? errorText(t, error) : undefined;
    },
    change: changeDraft,
    reveal: (field) => reveal([field]),
  };

  return (
    <Page title={t.title} panel={false}>
      <div className="lg:grid lg:grid-cols-[minmax(0,42rem)_minmax(0,1fr)] lg:items-start lg:gap-8">
        <form ref={glassRef} data-glass="pane" noValidate onSubmit={handleSubmit} className="glass rise max-w-2xl rounded-[2rem] p-5 [--d:80ms] sm:p-7">
          <nav aria-label={t.stepsLabel}>
            <ol className="grid grid-cols-3 gap-2">
              {steps.map((name, index) => (
                <li key={name}>
                  <button
                    type="button"
                    aria-current={index === step ? "step" : undefined}
                    onClick={() => goTo(index)}
                    className={cx(
                      "relative flex min-h-11 w-full items-center gap-2 border-t-2 border-line text-left text-sm transition-colors",
                      index === step ? "font-medium text-ink" : "text-mute hover:text-ink",
                    )}
                  >
                    {/* Steps behind and the current one fill with gold, so the line grows as the form goes on. */}
                    <span
                      aria-hidden="true"
                      className={cx(
                        "absolute -top-0.5 left-0 h-0.5 bg-accent transition-[width] duration-500 ease-soft",
                        index <= step ? "w-full" : "w-0",
                      )}
                    />
                    <span className="tabular-nums">{index + 1}</span>
                    {name}
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <h2 id={HEADING_ID} tabIndex={-1} className="mt-6 scroll-mt-20 text-xl font-semibold outline-none">
            <span className="sr-only">{t.stepPosition(step + 1, STEP_COUNT)}. </span>
            {steps[step]}
          </h2>

          <div key={step} className={cx("mt-5", forward ? "step-forward" : "step-back")}>
            {step === 0 ? <StepTrip {...stepProps} pack={pack} /> : null}
            {step === 1 ? <StepBudget {...stepProps} errors={errors} /> : null}
            {step === 2 ? <StepPlaces {...stepProps} pack={pack} interests={interests} /> : null}
          </div>

          <div className="mt-8 flex gap-3">
            {step > 0 ? (
              <Button variant="secondary" onClick={() => goTo(step - 1)}>
                {t.back}
              </Button>
            ) : null}
            <Button type="submit" className="flex-1 sm:flex-none sm:px-8">
              {step === LAST_STEP ? t.submit : t.next}
            </Button>
          </div>
        </form>
        <TripSummary draft={draft} pack={packState.status === "ready" ? packState.pack : null} />
      </div>
    </Page>
  );
}
