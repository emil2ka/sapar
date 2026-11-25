/** Codes of the queue → words. Pure: the caller passes the messages of the current language. */
import type { ReportText } from "@/i18n/report";
import type { ReportIssue, ReportState } from "./report-state";

export function stateLabel(state: ReportState, t: ReportText): string {
  const labels: Record<ReportState, string> = {
    draft: t.stateDraft,
    queued: t.stateQueued,
    sending: t.stateSending,
    needs_confirmation: t.stateNeedsConfirmation,
    synced: t.stateSynced,
    failed: t.stateFailed,
  };
  return labels[state];
}

/** null: the line about the next attempt already says it. */
export function issueLabel(issue: ReportIssue, t: ReportText): string | null {
  const labels: Record<ReportIssue, string | null> = {
    network: t.issueNetwork,
    rate_limited: null,
    server: t.issueServer,
    invalid: t.issueInvalid,
    conflict: t.issueConflict,
    unknown_place: t.issuePlace,
    expired: t.issueExpired,
    too_many_attempts: t.issueAttempts,
  };
  return labels[issue];
}

/** Why the server refused, in our words and then in its own. The server's words are data, shown as text. */
export function refusalLines(report: { issue: ReportIssue | null; message: string | null }, t: ReportText): string[] {
  if (report.issue !== "invalid" && report.issue !== "conflict" && report.issue !== "unknown_place") return [];
  const own = issueLabel(report.issue, t);
  return [...(own === null ? [] : [own]), ...(report.message === null ? [] : [t.serverSays(report.message)])];
}
