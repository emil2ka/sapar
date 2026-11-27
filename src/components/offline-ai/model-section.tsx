"use client";

import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/report/confirm-action";
import {
  EXPECTED_MODEL_MB,
  formatMegabytes,
  GEMMA_NOTICE,
  GEMMA_POLICY_URL,
  GEMMA_TERMS_URL,
  type OfflineAiText,
} from "@/i18n/offline-ai";
import type { DownloadProgress, OfflineAiView } from "./controller";
import { useOnline } from "@/components/report/use-online";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { Facts } from "./facts";
import { TryAi } from "./try-ai";
import { offlineAiController } from "./offline-ai";
import type { OfflineAiState, OfflineAiStatus, UnsupportedReason } from "./port";
import { useOfflineAi } from "./use-offline-ai";

const BYTES_PER_MB = 1024 * 1024;

export function ModelSection({ t }: { t: OfflineAiText }) {
  const view = useOfflineAi();
  return (
    <section aria-labelledby="offline-ai" className="space-y-4">
      <h2 id="offline-ai" className="text-xl font-semibold">
        {t.aiTitle}
      </h2>
      <p className="max-w-prose leading-relaxed">{t.aiIntro}</p>
      <ModelState t={t} view={view} />
      <TryAi t={t} />
      <p className="max-w-prose text-mute">{t.aiWithout}</p>
      <License t={t} />
    </section>
  );
}

function ModelState({ t, view }: { t: OfflineAiText; view: OfflineAiView }) {
  const { status, error } = view;
  if (status === null) {
    return (
      <div className="space-y-3">
        <p role="status" className={error === null ? "text-mute" : "text-danger"}>
          {error === null ? t.aiChecking : t.aiStatusError}
        </p>
        {error === null ? null : (
          <Button variant="secondary" onClick={() => void offlineAiController.refresh()}>
            {t.retry}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Headline t={t} status={status} />
      <Facts rows={factRows(status, t)} />
      <p role="status" className={status.state === "failed" || error !== null ? "text-danger" : undefined}>
        {statusLine(view, status, t)}
      </p>
      <Actions t={t} view={view} status={status} />
    </div>
  );
}

/** The answer to "does the AI work here?", large, before any detail. */
function Headline({ t, status }: { t: OfflineAiText; status: OfflineAiStatus }) {
  const online = useOnline();
  const ready = status.state === "ready";
  const [title, text] =
    status.state === "ready"
      ? [t.headReady, online ? t.headReadyOnline : t.headReadyOffline]
      : status.state === "absent"
        ? [t.headAbsent, status.delivery === "bundled" ? t.notBundled : t.headAbsentText(formatMegabytes(EXPECTED_MODEL_MB))]
        : status.state === "downloading"
          ? [t.headDownloading, t.downloadHint]
          : status.state === "failed"
            ? [t.headFailed, t.errorLoad]
            : [t.headUnsupported, reasonText(status.reason, t)];
  return (
    <div className={cx("flex items-start gap-3 rounded-card border p-4", ready ? "border-accent bg-accent/10" : "border-line")}>
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-full", ready ? "bg-accent text-on-accent" : "bg-ink/10 text-mute")}>
        <Icon name={ready ? "check" : "spark"} className="size-5" />
      </span>
      <span className="min-w-0">
        <span className="block text-lg font-semibold">{title}</span>
        <span className="mt-0.5 block text-mute">{text}</span>
      </span>
    </div>
  );
}

function factRows(status: OfflineAiStatus, t: OfflineAiText): (readonly [string, string])[] {
  const rows: (readonly [string, string])[] = [[t.aiState, stateLabel(status.state, t)]];
  // Only what was measured: a website or the web engine cannot see the phone's memory.
  if (status.ramMb !== null) rows.push([t.ram, formatMegabytes(status.ramMb)]);
  if (status.freeMb !== null) rows.push([t.free, formatMegabytes(status.freeMb)]);
  if (status.state !== "unsupported") rows.push([t.size, t.sizeExpected(formatMegabytes(EXPECTED_MODEL_MB))]);
  return rows;
}

function stateLabel(state: OfflineAiState, t: OfflineAiText): string {
  const labels: Record<OfflineAiState, string> = {
    unsupported: t.stateUnsupported,
    absent: t.stateAbsent,
    downloading: t.stateDownloading,
    ready: t.stateReady,
    failed: t.stateFailed,
  };
  return labels[state];
}

function reasonText(reason: UnsupportedReason | undefined, t: OfflineAiText): string {
  switch (reason) {
    case "website":
      return t.reasonWebsite;
    case "iphone":
      return t.reasonIphone;
    case "plugin_missing":
      return t.reasonPlugin;
    case "device":
      return t.reasonDevice;
    case "webgpu":
      return t.reasonWebGpu;
    case undefined:
      return t.reasonUnknown;
  }
}

function statusLine(view: OfflineAiView, status: OfflineAiStatus, t: OfflineAiText): string | null {
  if (view.busy === "removing") return t.removing;
  if (view.error === "download") return t.errorDownload;
  if (view.error === "remove") return t.errorRemove;
  switch (status.state) {
    // The headline already says these.
    case "unsupported":
    case "ready":
    case "absent":
    case "downloading":
      return null;
    case "failed":
      return status.delivery === "bundled" ? null : t.errorDownload;
  }
}

function Actions({ t, view, status }: { t: OfflineAiText; view: OfflineAiView; status: OfflineAiStatus }) {
  const loading = view.progress !== null || status.state === "downloading";
  if (loading) return <Progress t={t} progress={view.progress} />;
  // A model that only comes inside the app has nothing to download or delete here.
  if (status.delivery === "bundled") return null;

  const remove = (
    <ConfirmAction
      label={t.remove}
      question={t.removeQuestion}
      confirmLabel={t.removeConfirm}
      keepLabel={t.keep}
      disabled={view.busy !== null}
      onConfirm={() => void offlineAiController.remove()}
    />
  );
  switch (status.state) {
    case "absent":
    case "failed":
      return (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button disabled={view.busy !== null} onClick={() => void offlineAiController.download()}>
              {status.state === "absent" ? t.download : t.downloadAgain}
            </Button>
            {status.state === "failed" ? remove : null}
          </div>
          <p className="text-sm text-mute">{t.downloadHint}</p>
        </div>
      );
    case "ready":
      return <div className="flex flex-wrap gap-2">{remove}</div>;
    case "unsupported":
    case "downloading":
      return null;
  }
}

function Progress({ t, progress }: { t: OfflineAiText; progress: DownloadProgress | null }) {
  const size = (bytes: number) => formatMegabytes(bytes / BYTES_PER_MB);
  const known = progress !== null && progress.total > 0;
  return (
    <div className="space-y-2">
      <progress
        aria-label={t.progressLabel}
        className="h-2 w-full accent-accent"
        // Without a value the bar says "working", not "0 %".
        {...(known ? { max: progress.total, value: Math.min(progress.done, progress.total) } : {})}
      />
      {progress === null ? null : (
        <p className="text-sm text-mute tabular-nums">
          {known
            ? t.progress(size(progress.done), size(progress.total), Math.min(100, Math.floor((progress.done / progress.total) * 100)))
            : t.progressUnknown(size(progress.done))}
        </p>
      )}
    </div>
  );
}

function License({ t }: { t: OfflineAiText }) {
  const link = "underline underline-offset-4 hover:text-ink";
  return (
    <div className="max-w-prose space-y-2 border-t border-line pt-4 text-sm text-mute">
      <h3 className="text-ink">{t.licenseTitle}</h3>
      <p>{t.licenseBase}</p>
      <p lang="en">{GEMMA_NOTICE}</p>
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        <li>
          <a href={GEMMA_TERMS_URL} target="_blank" rel="noreferrer" className={link}>
            {t.licenseTerms}
          </a>
        </li>
        <li>
          <a href={GEMMA_POLICY_URL} target="_blank" rel="noreferrer" className={link}>
            {t.licensePolicy}
          </a>
        </li>
      </ul>
    </div>
  );
}
