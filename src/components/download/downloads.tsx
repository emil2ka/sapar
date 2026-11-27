"use client";

import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Page } from "@/components/ui/page";
import { downloadMessages } from "@/i18n/download";
import { useMessages } from "@/i18n/use-locale";

// NEXT_PUBLIC_* is inlined at build time, so the names are written out in full. Empty = not published.
export const APK_URL = process.env.NEXT_PUBLIC_APK_URL ?? "";
export const IPA_URL = process.env.NEXT_PUBLIC_IPA_URL ?? "";

export function Downloads() {
  const t = useMessages(downloadMessages);
  return (
    <Page title={t.title}>
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="flex flex-col items-start gap-3 p-5">
          <h2 className="text-lg font-medium">{t.androidTitle}</h2>
          <p className="flex-1 text-mute">{t.androidText}</p>
          {APK_URL ? (
            <a href={APK_URL} download className={buttonClass("primary")}>
              {t.get}
            </a>
          ) : (
            <p className="text-sm text-warn">{t.notPublished}</p>
          )}
        </Card>
        <Card className="flex flex-col items-start gap-3 p-5">
          <h2 className="text-lg font-medium">{t.iphoneTitle}</h2>
          <p className="flex-1 text-mute">{t.iphoneText}</p>
          {IPA_URL ? (
            <a href={IPA_URL} download className={buttonClass("secondary")}>
              {t.getIpa}
            </a>
          ) : null}
        </Card>
        <Card className="flex flex-col items-start gap-3 p-5">
          <h2 className="text-lg font-medium">{t.webTitle}</h2>
          <p className="flex-1 text-mute">{t.webText}</p>
          <Link href="/" className={buttonClass("secondary")}>
            {t.open}
          </Link>
        </Card>
      </div>
    </Page>
  );
}
