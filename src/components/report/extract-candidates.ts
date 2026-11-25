/**
 * Report text → event candidates for the preview. Order: the model on the phone if it is ready, then the
 * server if there is a network, then keyword hints, then a person alone. Any failure goes one level
 * down and is named, so the screen can say what happened. Nothing is published here.
 */
import { suggestTypes } from "@/components/offline-ai/keywords";
import type { OfflineAi } from "@/components/offline-ai/port";
import { DESCRIPTION_MAX, describeFromReport, MODEL_EVENTS_MAX, modelInput, parseModelOutput } from "@/components/offline-ai/report-output";
import type { EventCandidate } from "@/domain/contracts";
import type { EventType } from "@/domain/types";
import type { ReportApi } from "./report-api";

export type ExtractionSource = "device" | "server" | "keywords" | "manual";

export type ExtractionNote =
  | "device_failed"
  | "device_malformed"
  /** The model read only the beginning of a long report. */
  | "device_cut"
  | "numbers_dropped"
  | "offline"
  | "server_unreachable"
  | "server_not_configured"
  | "server_limited"
  | "server_failed"
  | "cancelled";

export type Extraction = {
  source: ExtractionSource;
  candidates: EventCandidate[];
  /** The model understood "already solved". The shared contract cannot carry that yet, so these are not sent. */
  resolved: EventCandidate[];
  notes: ExtractionNote[];
};

export type ExtractionDeps = {
  offlineAi: Pick<OfflineAi, "status" | "extract">;
  api: Pick<ReportApi, "extract">;
  isOnline: () => boolean;
};

const DEVICE_TIMEOUT_MS = 20_000;

export async function extractCandidates(
  deps: ExtractionDeps,
  request: { poiId: string; text: string },
  signal?: AbortSignal,
): Promise<Extraction> {
  const notes: ExtractionNote[] = [];

  const onDevice = await fromDevice(deps.offlineAi, request.text, notes, signal);
  if (onDevice !== null) return onDevice;

  if (!signal?.aborted) {
    if (deps.isOnline()) {
      const outcome = await deps.api.extract(request, signal);
      if (outcome.kind === "ok") return { source: "server", candidates: outcome.candidates, resolved: [], notes };
      if (outcome.reason !== "cancelled") {
        notes.push(
          outcome.reason === "not_configured"
            ? "server_not_configured"
            : outcome.reason === "rate_limited"
              ? "server_limited"
              : outcome.reason === "network"
                ? "server_unreachable"
                : "server_failed",
        );
      }
    } else {
      notes.push("offline");
    }
  }
  if (signal?.aborted) notes.push("cancelled");
  return { ...fromKeywords(request.text), notes };
}

async function fromDevice(
  ai: ExtractionDeps["offlineAi"],
  text: string,
  notes: ExtractionNote[],
  signal?: AbortSignal,
): Promise<Extraction | null> {
  const status = await ai.status().catch(() => null);
  if (status?.state !== "ready" || signal?.aborted) return null;

  const input = modelInput(text);
  let raw: string;
  try {
    raw = await withLimit(ai.extract(input), DEVICE_TIMEOUT_MS, signal);
  } catch {
    if (!signal?.aborted) notes.push("device_failed");
    return null;
  }
  const output = parseModelOutput(raw, input);
  if (!output.ok) {
    notes.push("device_malformed");
    return null;
  }
  if (input.length < text.replace(/\s+/gu, " ").trim().length) notes.push("device_cut");
  if (output.events.some((event) => event.droppedNumbers.length > 0)) notes.push("numbers_dropped");
  return {
    source: "device",
    candidates: output.events.filter((e) => e.polarity === "present").map((e) => e.candidate),
    resolved: output.events.filter((e) => e.polarity === "resolved").map((e) => e.candidate),
    notes,
  };
}

/** Keyword hints give types only; everything else is the neutral default for the person to change. */
export function fromKeywords(text: string): Pick<Extraction, "source" | "candidates" | "resolved"> {
  const candidates = suggestTypes(text).slice(0, MODEL_EVENTS_MAX).map((type) => blankCandidate(type, text));
  return { source: candidates.length > 0 ? "keywords" : "manual", candidates, resolved: [] };
}

export function blankCandidate(type: EventType, text: string): EventCandidate {
  const description = text.trim() === "" ? "" : describeFromReport(type, text).slice(0, DESCRIPTION_MAX);
  return { type, severity: "warning", description, waitMinutes: null, priceKzt: null };
}

function withLimit<T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error("stopped"));
    const timer = setTimeout(stop, ms);
    signal?.addEventListener("abort", stop, { once: true });
    const clear = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    };
    work.then(
      (value) => {
        clear();
        resolve(value);
      },
      (error: unknown) => {
        clear();
        reject(error instanceof Error ? error : new Error("failed"));
      },
    );
  });
}
