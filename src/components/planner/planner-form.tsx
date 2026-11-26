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

const HEADING_ID = "plan-step-title";
const LAST_STEP = STEP_COUNT - 1;

export function PlannerForm({ interests }: { interests: readonly Interest[] }) {
  const t = useMessages(plannerMessages);
  const router = useRouter();
  const { draft } = usePlannerState();
  const { state: packState, retry } = useRegionPack();
  const places = useMemo(() => (packState.status === "ready" ? placeOptions(packState.pack) : null), [packState]);

  const [step, setStep] = useState(0);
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
      <form ref={glassRef} data-glass="sheet" noValidate onSubmit={handleSubmit} className="glass max-w-2xl rounded-[2rem] p-5 sm:p-7">
        <nav aria-label={t.stepsLabel}>
          <ol className="grid grid-cols-3 gap-2">
            {steps.map((name, index) => (
              <li key={name}>
                <button
                  type="button"
                  aria-current={index === step ? "step" : undefined}
                  onClick={() => goTo(index)}
                  className={cx(
                    "flex min-h-11 w-full items-center gap-2 border-t-2 text-left text-sm",
                    index === step ? "border-accent font-medium text-ink" : "border-line text-mute hover:text-ink",
                  )}
                >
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

        <div className="mt-5">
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
    </Page>
  );
}
