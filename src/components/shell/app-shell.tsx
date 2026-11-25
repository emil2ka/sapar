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
import { BOTTOM_NAV, SIDEBAR_NAV, isCurrent } from "./nav-items";

export function AppShell({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const t = useMessages(shellMessages);
  const pathname = usePathname();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // The phone window frames the whole app, so it has no shell of its own.
  if (pathname === "/phone") return <>{children}</>;

  return (
    <>
      <NativeBridge />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
      >
        {t.skip}
      </a>
      <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <Sidebar />
        <div className="flex min-h-dvh min-w-0 flex-col">
          <TopBar />
          <main
            id="content"
            tabIndex={-1}
            className="min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] outline-none lg:pb-0"
          >
            {children}
          </main>
        </div>
      </div>
      <BottomNav />
    </>
  );
}

function Wordmark() {
  const t = useMessages(shellMessages);
  return (
    <Link href="/" aria-label={t.home} className="text-lg font-semibold tracking-[0.18em] text-ink">
      SAPAR
    </Link>
  );
}

function TopBar() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ground pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex h-14 items-center justify-between gap-3 px-4">
        <Wordmark />
        <div className="flex items-center gap-2">
          <ConnectionBadge />
          <LocaleSwitch />
        </div>
      </div>
    </header>
  );
}

function Sidebar() {
  const t = useMessages(shellMessages);
  const phone = useMessages(phoneMessages);
  const pathname = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-ground px-4 py-6 lg:flex">
      <div className="px-3">
        <Wordmark />
      </div>
      <nav aria-label={t.navLabel} className="mt-8 flex flex-col gap-1">
        {SIDEBAR_NAV.map((item) => {
          const current = isCurrent(pathname, item);
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={current ? "page" : undefined}
              className={cx(
                "flex min-h-11 items-center gap-3 rounded-control px-3",
                current ? "bg-raised font-medium text-ink" : "text-mute hover:bg-surface hover:text-ink",
              )}
            >
              <Icon name={item.icon} className={cx("size-5", current && "text-accent")} />
              {t[item.key]}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col items-start gap-3 px-3">
        <ConnectionBadge />
        <Link href="/phone" className="text-sm text-mute underline underline-offset-4 hover:text-ink">
          {phone.enter}
        </Link>
        <LocaleSwitch />
      </div>
    </aside>
  );
}

function BottomNav() {
  const t = useMessages(shellMessages);
  const pathname = usePathname();
  return (
    <nav
      aria-label={t.navLabel}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ground pb-[env(safe-area-inset-bottom)] lg:hidden"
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
                  current ? "font-medium text-ink" : "text-mute",
                )}
              >
                <Icon name={item.icon} className={cx("size-6", current && "text-accent")} />
                {t[item.key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
