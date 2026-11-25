"use client";

import { Page } from "@/components/ui/page";
import { offlineAiMessages } from "@/i18n/offline-ai";
import { useMessages } from "@/i18n/use-locale";
import { ModelSection } from "./model-section";
import { RegionSection } from "./region-section";

export function OfflineScreen() {
  const t = useMessages(offlineAiMessages);
  return (
    <Page title={t.title}>
      <div className="grid max-w-2xl gap-12">
        <RegionSection t={t} />
        <ModelSection t={t} />
      </div>
    </Page>
  );
}
