"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import { LocaleSwitch } from "@/components/shell/locale-switch";
import { Button } from "@/components/ui/button";
import { phoneMessages } from "@/i18n/phone";
import { useMessages } from "@/i18n/use-locale";

/**
 * The app in a phone-sized window on a computer. An iframe, not scaled CSS: the page inside gets a
 * real 390 px viewport, so this is the true phone layout and shares the same local data.
 */
export function PhoneView() {
  const t = useMessages(phoneMessages);
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);

  const openFullScreen = () => {
    const inside = frame.current?.contentWindow?.location;
    router.push(inside ? `${inside.pathname}${inside.search}` : "/");
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-10 px-4 py-6 md:flex-row md:gap-16">
      <div className="max-w-sm">
        <h1 className="text-2xl font-semibold text-balance">{t.title}</h1>
        <p className="mt-3 leading-relaxed text-mute">{t.text}</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={openFullScreen}>
            {t.fullScreen}
          </Button>
          <LocaleSwitch />
        </div>
      </div>
      <div className="shrink-0 rounded-[44px] border-[10px] border-raised bg-ground">
        <iframe
          ref={frame}
          src="/"
          title={t.frame}
          allow="camera; geolocation; microphone; clipboard-write"
          className="block h-[min(844px,calc(100dvh-5rem))] w-[min(390px,calc(100vw-3.5rem))] rounded-[34px] bg-ground"
        />
      </div>
    </main>
  );
}
