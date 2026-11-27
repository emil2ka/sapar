"use client";

import Link from "next/link";
import { AboutSections } from "@/components/landing/landing";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { Page } from "@/components/ui/page";
import { sectionMessages } from "@/i18n/sections";
import { shellMessages } from "@/i18n/shell";
import { useMessages } from "@/i18n/use-locale";
import { LocaleSwitch } from "./locale-switch";
import { SkyChoices } from "./sky-switch";
import { SECONDARY_NAV } from "./nav-items";
import { useInApp } from "./use-in-app";

export function MoreMenu() {
  const t = useMessages(sectionMessages);
  const shell = useMessages(shellMessages);
  const inApp = useInApp();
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
          {inApp === false ? (
            <li>
              <Link href="/download" className="flex min-h-14 items-center gap-3 px-4 hover:bg-raised">
                <Icon name="download" className="size-5 text-mute" />
                <span className="flex-1">{shell.downloadApp}</span>
                <Icon name="chevron" className="size-5 text-mute" />
              </Link>
            </li>
          ) : null}
        </ul>
      </Card>
      <div className="mt-6 flex items-center justify-between gap-4">
        <span className="text-mute">{shell.language}</span>
        <LocaleSwitch />
      </div>
      <div className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">{shell.sky}</h2>
        <SkyChoices />
      </div>
      <AboutSections />
    </Page>
  );
}
