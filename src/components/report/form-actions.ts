/** What the buttons of the report page do: the draft in the form and the report queue, together. */
import { offlineAi } from "@/components/offline-ai/offline-ai";
import { EventCandidateSchema, type EventCandidate } from "@/domain/contracts";
import { DEMO_MODE } from "./demo-mode";
import { CANDIDATES_MAX } from "./draft-errors";
import { blankCandidate, extractCandidates, fromKeywords, type Extraction } from "./extract-candidates";
import { clearForm, currentForm, setForm, type Review } from "./form-store";
import { isBrowserOnline, reportApi, reportQueue } from "./queue";
import type { DraftContent } from "./report-queue";
import { canEdit, type QueuedReport } from "./report-state";

export const EMPTY_CONTENT: DraftContent = { poiId: "", text: "", candidates: [], demo: DEMO_MODE };

const EDITED: Review = { source: "edited", notes: [], resolved: [] };

/** The draft in the form, if it still is one. */
export function formDraft(): QueuedReport | null {
  const { draftId } = currentForm();
  return reportQueue.getSnapshot().reports.find((r) => r.id === draftId && r.state === "draft") ?? null;
}

export function changeForm(patch: Partial<DraftContent>): void {
  const draft = formDraft();
  if (draft !== null) {
    reportQueue.updateDraft(draft.id, patch);
  } else {
    setForm({ draftId: reportQueue.createDraft({ ...EMPTY_CONTENT, ...patch }), review: null });
  }
}

/** Fills the candidates of the draft. Nothing changes if the draft left the form while it was being read. */
export async function analyseForm(signal: AbortSignal): Promise<"done" | "gone"> {
  const draft = formDraft();
  if (draft === null) return "gone";
  const request = { poiId: draft.poiId, text: draft.text.trim() };
  const result = await extractCandidates({ offlineAi, api: reportApi, isOnline: isBrowserOnline }, request, signal);
  if (formDraft()?.id !== draft.id) return "gone";
  applyExtraction(draft.id, result);
  return "done";
}

/** No model and no server: keyword hints are not asked for either. */
export function reviewByHand(): void {
  const draft = formDraft();
  if (draft === null) return;
  applyExtraction(draft.id, { source: "manual", candidates: [blankCandidate("other", draft.text)], resolved: [], notes: [] });
}

function applyExtraction(draftId: string, { candidates, ...review }: Extraction): void {
  reportQueue.updateDraft(draftId, { candidates });
  setForm({ draftId, review });
}

export function changeCandidate(index: number, patch: Partial<EventCandidate>): void {
  const draft = formDraft();
  if (draft === null) return;
  reportQueue.updateDraft(draft.id, { candidates: draft.candidates.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
}

export function removeCandidate(index: number): void {
  const draft = formDraft();
  if (draft === null) return;
  reportQueue.updateDraft(draft.id, { candidates: draft.candidates.filter((_, i) => i !== index) });
}

/** The type is a hint from the words that no event covers yet, otherwise "other". */
export function addCandidate(): void {
  const draft = formDraft();
  if (draft === null || draft.candidates.length >= CANDIDATES_MAX) return;
  const used = new Set(draft.candidates.map((c) => c.type));
  const hint = fromKeywords(draft.text).candidates.find((c) => !used.has(c.type));
  reportQueue.updateDraft(draft.id, { candidates: [...draft.candidates, hint ?? blankCandidate("other", draft.text)] });
}

export function areCandidatesValid(candidates: readonly EventCandidate[]): boolean {
  return candidates.every((c) => EventCandidateSchema.safeParse(c).success);
}

export async function confirmForm(): Promise<boolean> {
  const draft = formDraft();
  if (draft === null || !(await reportQueue.confirm(draft.id))) return false;
  if (currentForm().draftId === draft.id) clearForm();
  return true;
}

export async function discardForm(): Promise<void> {
  const draft = formDraft();
  clearForm();
  if (draft !== null) await reportQueue.discard(draft.id);
}

/** Opens a draft from the list, or takes a report back for editing. What was in the form stays in the list. */
export async function openInForm(report: QueuedReport): Promise<void> {
  const id = report.state === "draft" ? report.id : canEdit(report) ? await reportQueue.edit(report.id) : null;
  if (id === null) return;
  const previous = formDraft();
  setForm({ draftId: id, review: report.createdAt === null && report.candidates.length === 0 ? null : EDITED });
  if (previous !== null && previous.id !== id && previous.text.trim() === "") await reportQueue.discard(previous.id);
}
