"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { phoneMessages } from "@/i18n/phone";
import { shellMessages } from "@/i18n/shell";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { ConnectionBadge } from "./connection-badge";
import { LocaleSwitch } from "./locale-switch";
import { NativeBridge } from "./native-bridge";
import { BOTTOM_NAV, HEADER_NAV, isCurrent, isImmersive } from "./nav-items";

export function AppShell({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const t = useMessages(shellMessages);
  const pathname = usePathname();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // The phone window frames the whole app, so it has no shell of its own.
  if (pathname === "/phone") return <>{children}</>;
  const immersive = isImmersive(pathname);

  return (
    <>
      <NativeBridge />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-full focus:bg-accent focus:px-5 focus:py-2 focus:text-on-accent"
      >
        {t.skip}
      </a>
      <div className="relative flex min-h-dvh flex-col">
        <Header immersive={immersive} />
        <main
          id="content"
          tabIndex={-1}
          className="min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] outline-none lg:pb-0"
        >
          {children}
        </main>
      </div>
      <BottomNav />
    </>
  );
}

function Header({ immersive }: { immersive: boolean }) {
  const t = useMessages(shellMessages);
  const phone = useMessages(phoneMessages);
  const pathname = usePathname();
  return (
    <header
      className={cx(
        "z-30 pt-[env(safe-area-inset-top)] text-ink",
        // Over a scene the shade keeps white text readable on any sky.
        immersive ? "absolute inset-x-0 top-0 bg-linear-to-b from-black/45 to-transparent" : "sticky top-0 bg-ground",
      )}
    >
      <div className="mx-auto flex h-16 items-center justify-between gap-4 px-6 lg:h-20 lg:px-12">
        <div className="flex items-center gap-8 xl:gap-10">
          <Link href="/" aria-label={t.home} className="text-base font-medium tracking-[0.3em]">
            SAPAR
          </Link>
          <nav aria-label={t.navLabel} className="hidden items-center gap-6 lg:flex xl:gap-8">
            {HEADER_NAV.map((item) => {
              const current = isCurrent(pathname, item);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={current ? "page" : undefined}
                  className={cx(
                    "inline-flex min-h-11 items-center underline-offset-8 decoration-2 hover:underline",
                    current ? "font-medium underline" : "opacity-85 hover:opacity-100",
                  )}
                >
                  {t[item.key]}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <ConnectionBadge />
          <Link href="/phone" className="hidden text-sm opacity-75 hover:opacity-100 xl:inline">
            {phone.enter}
          </Link>
          <LocaleSwitch />
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  const t = useMessages(shellMessages);
  const pathname = usePathname();
  return (
    <nav
      aria-label={t.navLabel}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {BOTTOM_NAV.map((item) => {
          const current = isCurrent(pathname, item);
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cx(
                  "flex h-[4.5rem] flex-col items-center justify-center gap-1 text-xs",
                  current ? "font-semibold text-accent" : "text-mute",
                )}
              >
                <Icon name={item.icon} className="size-6" />
                {t[item.key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
