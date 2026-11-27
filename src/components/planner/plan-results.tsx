"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Page } from "@/components/ui/page";
import { createTrip } from "@/domain/planner";
import type { Profile, RegionPack } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import { plannerMessages, type PlannerText } from "@/i18n/planner";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { usePlannerState, type PlanRequest } from "@/stores/planner";
import { FailureView, failureTitle } from "./failure-view";
import { sharedFailure } from "./failure";
import { PlanCard, ProfileCard } from "./plan-card";
import { formatTripDate } from "./plan-view";
import { placeName } from "./places";
import { RouteMapSlot, type MappedPlan } from "./route-map-slot";
import { newTripId, tripStore, tripStorePersists } from "./trip-store";
import { usePlanResults, type ProfileResult } from "./use-plan-results";

export function PlanResults() {
  const t = useMessages(plannerMessages);
  const { request, restored } = usePlannerState();
  const { state: packState, retry } = useRegionPack();

  return (
    <Page title={t.resultsTitle} panel={false}>
      {restored && request === null ? (
        <EmptyState icon="route" text={t.noRequest} action={{ href: "/plan", label: t.toForm }} />
      ) : packState.status === "error" ? (
        <RetryPanel t={t} text={t.packError} onRetry={retry} />
      ) : request === null || packState.status === "loading" ? (
        <Progress text={t.packLoading} />
      ) : (
        // A new request starts with a clean choose/save state.
        <RequestResults key={request.now} t={t} request={request} pack={packState.pack} />
      )}
    </Page>
  );
}

type RequestResultsProps = { t: PlannerText; request: PlanRequest; pack: RegionPack };

function RequestResults({ t, request, pack }: RequestResultsProps) {
  const { state, retry } = usePlanResults(request, pack);
  const nameOf = (poiId: string) => placeName(pack, poiId);

  return (
    <div className="space-y-6">
      <RequestSummary t={t} request={request} nameOf={nameOf} />
      {/* One live region for the whole run, so the change from "computing" to "ready" is announced. */}
      <p role="status" className={state.status === "computing" ? "text-mute" : "sr-only"}>
        {state.status === "computing" ? t.computing : null}
        {state.status === "ready" ? t.ready(mappedPlans(state.entries).length) : null}
      </p>
      {state.status === "failed" ? <RetryPanel t={t} text={t.computeFailed} onRetry={retry} /> : null}
      {state.status === "ready" ? (
        <Comparison t={t} request={request} pack={pack} entries={state.entries} nameOf={nameOf} />
      ) : null}
    </div>
  );
}

type NameOf = (poiId: string) => string;

/** Profiles that really have a plan of their own. */
function mappedPlans(entries: readonly ProfileResult[]): MappedPlan[] {
  return entries.flatMap(({ profile, result }) =>
    result.ok && result.plans.length > 0 ? [{ profile, plan: result.plans[0] }] : [],
  );
}

function RequestSummary({ t, request, nameOf }: { t: PlannerText; request: PlanRequest; nameOf: NameOf }) {
  const locale = useLocale();
  const { input } = request;
  return (
    <Card className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between">
      <div className="space-y-1">
        <p>
          {nameOf(input.startId)} → {nameOf(input.endId)}, {formatTripDate(input.startDate, 1, locale)}, {t.days(input.days)},{" "}
          {t.people(input.people)}
        </p>
        <p className="text-mute">{t.summaryBudget(formatKzt(input.budgetKzt), formatKzt(input.reserveKzt))}</p>
        <p className="text-sm text-mute">{t.estimatesNote}</p>
      </div>
      <Link href="/plan" className={buttonClass("secondary", "shrink-0")}>
        {t.edit}
      </Link>
    </Card>
  );
}

type ComparisonProps = RequestResultsProps & { entries: ProfileResult[]; nameOf: NameOf };

function Comparison({ t, request, pack, entries, nameOf }: ComparisonProps) {
  const router = useRouter();
  const [saving, setSaving] = useState<Profile | null>(null);
  const [failed, setFailed] = useState<Profile | null>(null);

  const plans = mappedPlans(entries);
  const failures = entries.flatMap(({ result }) => (result.ok ? [] : [result]));
  const shared = failures.length === entries.length ? sharedFailure(failures) : null;

  async function choose({ profile, plan }: MappedPlan) {
    setSaving(profile);
    setFailed(null);
    // The plan was searched with this profile's weights; the trip keeps them for later replans.
    const trip = createTrip(newTripId(), { ...request.input, profile }, plan, new Date().toISOString());
    try {
      await tripStore.save(trip);
    } catch {
      setSaving(null);
      setFailed(profile);
      return;
    }
    setSaving(null);
    router.push(`/trip?id=${encodeURIComponent(trip.id)}`);
  }

  if (shared) {
    return (
      <section aria-labelledby="plan-failure">
        <Card className="max-w-2xl space-y-3 p-6">
          <h2 id="plan-failure" className="text-lg font-semibold">
            {failureTitle(t, shared.code)}
          </h2>
          <FailureView t={t} failure={shared} nameOf={nameOf} />
        </Card>
      </section>
    );
  }

  return (
    <>
      {plans.length > 0 ? <RouteMapSlot pack={pack} plans={plans} startDate={request.input.startDate} /> : null}
      <div className="@container">
        <div className="grid gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
          {entries.map(({ profile, result }, index) => {
            const title = t[`profile_${profile}`];
            const about = t[`about_${profile}`];
            if (!result.ok) {
              return (
                <ProfileCard key={profile} title={title} about={about} index={index}>
                  <div className="space-y-2">
                    <h3 className="font-medium">{failureTitle(t, result.code)}</h3>
                    <FailureView t={t} failure={result} nameOf={nameOf} />
                  </div>
                </ProfileCard>
              );
            }
            const plan = result.plans[0];
            if (plan === undefined) {
              return (
                <ProfileCard key={profile} title={title} about={about} index={index}>
                  <div className="space-y-2">
                    <h3 className="font-medium">{t.noDistinctTitle}</h3>
                    <p className="text-mute">{t.noDistinctText}</p>
                  </div>
                </ProfileCard>
              );
            }
            return (
              <PlanCard
                key={profile}
                t={t}
                profile={profile}
                plan={plan}
                input={request.input}
                pack={pack}
                nameOf={nameOf}
                onChoose={() => void choose({ profile, plan })}
                saving={saving === profile}
                disabled={saving !== null}
                saveFailed={failed === profile}
                index={index}
              />
            );
          })}
        </div>
      </div>
      {plans.length > 0 && !tripStorePersists ? <p className="text-sm text-mute">{t.notPersisted}</p> : null}
    </>
  );
}

function Progress({ text }: { text: string }) {
  return (
    <p role="status" className="text-mute">
      {text}
    </p>
  );
}

function RetryPanel({ t, text, onRetry }: { t: PlannerText; text: string; onRetry: () => void }) {
  return (
    <Card role="alert" className="flex max-w-2xl flex-col items-start gap-4 p-6">
      <p>{text}</p>
      <Button variant="secondary" onClick={onRetry}>
        {t.retry}
      </Button>
    </Card>
  );
}
