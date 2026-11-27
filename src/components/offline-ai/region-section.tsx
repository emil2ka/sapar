"use client";

import { useEffect, useState } from "react";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/loading";
import { useOnline } from "@/components/report/use-online";
import { formatPackDate, type OfflineAiText } from "@/i18n/offline-ai";
import { useLocale } from "@/i18n/use-locale";
import { Facts } from "./facts";
import { detectPlatform, isNativePlatform, type Platform } from "./platform";

/** A short status. Download, verification and removal of the pack arrive with storage (N4). */
export function RegionSection({ t }: { t: OfflineAiText }) {
  const locale = useLocale();
  const online = useOnline();
  const { state, retry } = useRegionPack();
  const [platform, setPlatform] = useState<Platform | null>(null);

  useEffect(() => {
    let active = true;
    void detectPlatform().then((value) => {
      if (active) setPlatform(value);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section aria-labelledby="offline-region" className="space-y-4">
      <h2 id="offline-region" className="text-xl font-semibold">
        {t.regionTitle}
      </h2>
      <div role="status">
        {state.status === "loading" ? <Loading label={t.regionLoading} rows={2} className="min-h-40" /> : null}
        {state.status === "error" ? (
          <div className="space-y-3">
            <p className="text-danger">{t.regionError}</p>
            {online ? null : <p>{t.regionOffline}</p>}
          </div>
        ) : null}
      </div>
      {state.status === "error" ? (
        <Button variant="secondary" onClick={retry}>
          {t.retry}
        </Button>
      ) : null}
      {state.status === "ready" ? (
        <>
          <p className="font-medium">{t.regionReady}</p>
          <Facts
            rows={[
              [t.regionVersion, state.pack.version],
              [t.regionDate, formatPackDate(state.pack.generatedAt, locale)],
              [t.regionPlaces, String(state.pack.pois.length)],
              [t.regionRoads, String(state.pack.edges.length)],
            ]}
          />
        </>
      ) : null}
      {platform === null ? null : (
        <p className="max-w-prose text-mute">{isNativePlatform(platform) ? t.regionInApp : t.regionOnSite}</p>
      )}
    </section>
  );
}
