"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo } from "react";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { Page } from "@/components/ui/page";
import type { POI } from "@/domain/types";
import { reportMessages } from "@/i18n/report";
import { useMessages } from "@/i18n/use-locale";
import { changeForm, formDraft } from "./form-actions";
import { useForm } from "./form-store";
import { QueueList } from "./queue-list";
import { ReportForm } from "./report-form";
import { useReportQueue } from "./use-report-queue";

const FORM_ID = "report-form";
const byName = new Intl.Collator("ru");

/** `/report?poi=<id>` opens the form with the place chosen. */
export function ReportScreen() {
  const t = useMessages(reportMessages);
  const queue = useReportQueue();
  const form = useForm();
  const { state: pack, retry } = useRegionPack();
  const wanted = useSearchParams().get("poi");

  const places = useMemo<POI[] | null>(
    () => (pack.status === "ready" ? pack.pack.pois.toSorted((a, b) => byName.compare(a.name, b.name)) : null),
    [pack],
  );

  useEffect(() => {
    if (wanted === null || !places?.some((poi) => poi.id === wanted)) return;
    // A report that is already being written keeps its place.
    if ((formDraft()?.text ?? "").trim() === "") changeForm({ poiId: wanted });
  }, [wanted, places]);

  const nameOf = (poiId: string) => places?.find((poi) => poi.id === poiId)?.name ?? null;

  return (
    <Page title={t.title}>
      <p className="max-w-prose leading-relaxed text-mute">{t.intro}</p>
      <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div id={FORM_ID} tabIndex={-1} className="min-w-0 scroll-my-24 outline-none">
          <ReportForm
            t={t}
            queue={queue}
            places={places}
            placesError={pack.status === "error"}
            onRetryPlaces={retry}
          />
        </div>
        <QueueList
          t={t}
          queue={queue}
          hiddenId={form.draftId}
          nameOf={nameOf}
          onOpened={() => document.getElementById(FORM_ID)?.focus()}
        />
      </div>
    </Page>
  );
}

/** Static HTML of the page: the address with the chosen place is known only in the browser. */
export function ReportFallback() {
  const t = useMessages(reportMessages);
  return (
    <Page title={t.title}>
      <p className="text-mute">{t.loading}</p>
    </Page>
  );
}
