"use client";

import { useState } from "react";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { useNow } from "@/components/report/use-now";
import { useReportQueue } from "@/components/report/use-report-queue";
import { Button } from "@/components/ui/button";
import { Page } from "@/components/ui/page";
import { relayMessages } from "@/i18n/relay";
import { useMessages } from "@/i18n/use-locale";
import { ChoiceGroup } from "./choice-group";
import { ReceivePanel } from "./receive-panel";
import { ReceivedList } from "./received-list";
import { SendPanel } from "./send-panel";
import { useRelayState } from "./use-relay";

export function RelayScreen() {
  const t = useMessages(relayMessages);
  const view = useRelayState();
  const { reports } = useReportQueue();
  const { state, retry } = useRegionPack();
  const now = useNow();
  const [mode, setMode] = useState<"send" | "receive">("send");
  const pack = state.status === "ready" ? state.pack : null;

  return (
    <Page title={t.title}>
      <p className="max-w-prose leading-relaxed text-mute">{t.intro}</p>
      <div className="mt-5 max-w-prose space-y-1 border-l-2 border-warn pl-3 text-sm">
        <p className="font-medium">{t.unsignedTitle}</p>
        <p>{t.unsignedText}</p>
        {view.persistent ? null : <p className="text-mute">{t.memoryNote}</p>}
      </div>

      <div className="mt-8 grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-8">
          <ChoiceGroup
            name="relay-mode"
            legend={t.mode}
            value={mode}
            options={[
              { value: "send", label: t.modeSend },
              { value: "receive", label: t.modeReceive },
            ]}
            onChange={setMode}
          />
          {mode === "send" ? (
            <SendPanel t={t} reports={reports} view={view} pack={pack} now={now} />
          ) : pack !== null ? (
            <ReceivePanel t={t} reports={reports} pack={pack} />
          ) : state.status === "error" ? (
            <div className="space-y-3">
              <p role="alert" className="text-danger">
                {t.packError}
              </p>
              <Button variant="secondary" onClick={retry}>
                {t.retry}
              </Button>
            </div>
          ) : (
            <p role="status" className="text-mute">
              {t.packLoading}
            </p>
          )}
        </div>
        <ReceivedList t={t} view={view} pack={pack} now={now} />
      </div>
    </Page>
  );
}
