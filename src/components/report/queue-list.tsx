"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { formatDuration } from "@/i18n/format";
import type { Locale } from "@/i18n/messages";
import { clockOf, type ReportText } from "@/i18n/report";
import { useLocale } from "@/i18n/use-locale";
import { ConfirmAction } from "./confirm-action";
import { openInForm } from "./form-actions";
import { reportQueue } from "./queue";
import type { QueueView } from "./report-queue";
import { issueLabel, refusalLines, stateLabel } from "./report-labels";
import { canDiscard, canEdit, type QueuedReport, type ReportState } from "./report-state";
import { minutesBetween, useNow } from "./use-now";
import { useOnline } from "./use-online";

type QueueListProps = {
  t: ReportText;
  queue: QueueView;
  /** The draft in the form is not repeated here. */
  hiddenId: string | null;
  nameOf: (poiId: string) => string | null;
  onOpened: () => void;
};

export function QueueList({ t, queue, hiddenId, nameOf, onOpened }: QueueListProps) {
  const locale = useLocale();
  const online = useOnline();
  const now = useNow();
  const [storeFailed, setStoreFailed] = useState(false);
  const reports = queue.reports.filter((r) => r.id !== hiddenId && (r.state !== "draft" || r.text.trim() !== ""));

  const run = (work: Promise<unknown>) => {
    setStoreFailed(false);
    work.catch(() => setStoreFailed(true));
  };

  return (
    <section aria-labelledby="report-queue" className="min-w-0 space-y-4">
      <h2 id="report-queue" className="text-xl font-semibold">
        {t.queueTitle}
      </h2>
      {queue.persistent ? null : <p className="border-l-2 border-warn pl-3 text-sm">{t.memoryNote}</p>}
      <p role="status" className="text-danger empty:absolute">
        {storeFailed ? t.errorQueue : null}
      </p>
      {reports.length === 0 ? (
        <p className="text-mute">{t.queueEmpty}</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {reports.map((report) => {
            const place = nameOf(report.poiId);
            const aria = (action: string) => t.actionFor(action, place ?? t.unknownPlace);
            return (
              <li key={report.id} className="space-y-2 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p lang={place !== null && locale !== "ru" ? "ru" : undefined} className="min-w-0 font-medium break-words">
                    {place ?? t.unknownPlace}
                  </p>
                  <p aria-live="polite" className={cx("text-sm", STATE_TONE[report.state])}>
                    {stateLabel(report.state, t)}
                    {report.demo ? `, ${t.demoTag}` : null}
                  </p>
                </div>
                <p className="line-clamp-3 break-words whitespace-pre-line">{report.text}</p>
                {details(report, { t, locale, now, online, configured: queue.serverConfigured !== false }).map((line) => (
                  <p key={line} className="text-sm break-words text-mute">
                    {line}
                  </p>
                ))}
                <div className="flex flex-wrap gap-2">
                  {report.state === "queued" && report.nextAttemptAt !== null && online && queue.serverConfigured ? (
                    <Button
                      variant="secondary"
                      aria-label={aria(t.actionSendNow)}
                      onClick={() => run(reportQueue.retryNow(report.id))}
                    >
                      {t.actionSendNow}
                    </Button>
                  ) : null}
                  {report.state === "failed" && report.issue !== "expired" ? (
                    <Button variant="secondary" aria-label={aria(t.actionRetry)} onClick={() => run(reportQueue.retryNow(report.id))}>
                      {t.actionRetry}
                    </Button>
                  ) : null}
                  {report.state === "draft" || canEdit(report) ? (
                    <Button
                      variant="secondary"
                      aria-label={aria(openLabel(report, t))}
                      onClick={() => run(openInForm(report).then(onOpened))}
                    >
                      {openLabel(report, t)}
                    </Button>
                  ) : null}
                  {report.state === "synced" ? (
                    <Button variant="quiet" aria-label={aria(t.actionHide)} onClick={() => run(reportQueue.discard(report.id))}>
                      {t.actionHide}
                    </Button>
                  ) : canDiscard(report) ? (
                    <ConfirmAction
                      label={t.actionRemove}
                      ariaLabel={aria(t.actionRemove)}
                      question={report.lastAttemptAt === null ? t.confirmRemove : t.confirmRemoveSent}
                      confirmLabel={t.actionRemove}
                      keepLabel={t.keep}
                      onConfirm={() => run(reportQueue.discard(report.id))}
                    />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const STATE_TONE: Record<ReportState, string> = {
  draft: "text-mute",
  queued: "text-ink",
  sending: "text-ink",
  needs_confirmation: "text-warn",
  synced: "text-accent",
  failed: "text-danger",
};

function openLabel(report: QueuedReport, t: ReportText): string {
  if (report.state === "draft") return t.actionContinue;
  if (report.state === "queued") return t.actionEdit;
  return report.issue === "conflict" ? t.actionAsNew : t.actionFix;
}

/** What is happening and what happens next, in plain lines. */
function details(
  report: QueuedReport,
  { t, locale, now, online, configured }: { t: ReportText; locale: Locale; now: number; online: boolean; configured: boolean },
): string[] {
  const lines: string[] = [];
  if (report.createdAt !== null) {
    const age = minutesBetween(Date.parse(report.createdAt), now);
    lines.push(age === 0 ? t.writtenNow : t.writtenAgo(formatDuration(age, locale)));
  }
  if (report.state === "synced") lines.push(report.demo ? t.publishedDemo : t.published(report.publishedCount ?? 0));
  if (report.state === "needs_confirmation") lines.push(...refusalLines(report, t));
  else if (report.state !== "draft" && report.issue !== null) lines.push(issueLabel(report.issue, t) ?? "");
  if (report.state === "queued") {
    if (!configured) lines.push(t.waitingServer);
    else if (!online) lines.push(t.waitingNetwork);
    else if (report.nextAttemptAt === null) lines.push(t.waitingTurn);
    else if (report.issue === "rate_limited") lines.push(t.nextAttemptLimited(clockOf(report.nextAttemptAt)));
    else lines.push(t.nextAttempt(clockOf(report.nextAttemptAt)));
  }
  return lines.filter((line) => line !== "");
}
