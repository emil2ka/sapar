"use client";

import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Page } from "@/components/ui/page";
import { downloadMessages } from "@/i18n/download";
import { useMessages } from "@/i18n/use-locale";

/** For example https://github.com/crubn/saparhack/releases/latest/download/SAPAR.apk. Empty = not published. */
const APK_URL = process.env.NEXT_PUBLIC_APK_URL ?? "";

export function Downloads() {
  const t = useMessages(downloadMessages);
  return (
    <Page title={t.title}>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col items-start gap-3 p-5">
          <h2 className="text-lg font-medium">{t.androidTitle}</h2>
          <p className="flex-1 text-mute">{t.androidText}</p>
          {APK_URL ? (
            <a href={APK_URL} className={buttonClass("primary")}>
              {t.get}
            </a>
          ) : (
            <p className="text-sm text-warn">{t.notPublished}</p>
          )}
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
