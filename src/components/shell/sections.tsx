"use client";

import Link from "next/link";
import { AboutSections } from "@/components/landing/landing";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { Page } from "@/components/ui/page";
import { sectionMessages } from "@/i18n/sections";
import { shellMessages } from "@/i18n/shell";
import { useMessages } from "@/i18n/use-locale";
import { LocaleSwitch } from "./locale-switch";
import { SECONDARY_NAV } from "./nav-items";

// Placeholders until E4, E6 and E7 replace them. They say plainly what is not connected yet.

export function TripPlaceholder() {
  const t = useMessages(sectionMessages);
  return (
    <Page title={t.tripTitle}>
      <EmptyState icon="car" text={t.tripEmpty} action={{ href: "/plan", label: t.startPlan }} />
    </Page>
  );
}

export function OfflinePlaceholder() {
  const t = useMessages(sectionMessages);
  return (
    <Page title={t.offlineTitle}>
      <EmptyState icon="download" text={t.offlineEmpty} />
    </Page>
  );
}

export function ReportPlaceholder() {
  const t = useMessages(sectionMessages);
  return (
    <Page title={t.reportTitle}>
      <EmptyState icon="report" text={t.reportEmpty} />
    </Page>
  );
}

export function RelayPlaceholder() {
  const t = useMessages(sectionMessages);
  return (
    <Page title={t.relayTitle}>
      <EmptyState icon="relay" text={t.relayEmpty} />
    </Page>
  );
}

export function MoreMenu() {
  const t = useMessages(sectionMessages);
  const shell = useMessages(shellMessages);
  return (
    <Page title={t.moreTitle}>
      <Card className="p-0">
        <ul className="divide-y divide-line">
          {SECONDARY_NAV.map((item) => (
            <li key={item.key}>
              <Link href={item.href} className="flex min-h-14 items-center gap-3 px-4 hover:bg-raised">
                <Icon name={item.icon} className="size-5 text-mute" />
                <span className="flex-1">{shell[item.key]}</span>
                <Icon name="chevron" className="size-5 text-mute" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <div className="mt-6 flex items-center justify-between gap-4">
        <span className="text-mute">{shell.language}</span>
        <LocaleSwitch />
      </div>
      <AboutSections />
    </Page>
  );
}
