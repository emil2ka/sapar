"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, ViewTransition, type ReactNode } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { SceneLayer } from "@/components/scene/scene-layer";
import { startReportQueue } from "@/components/report/queue";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { phoneMessages } from "@/i18n/phone";
import { shellMessages } from "@/i18n/shell";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { ConnectionBadge } from "./connection-badge";
import { LocaleSwitch } from "./locale-switch";
import { Logo } from "./logo";
import { SkyButton } from "./sky-switch";
import { NativeBridge } from "./native-bridge";
import { useScrolled } from "./use-scrolled";
import { BOTTOM_NAV, HEADER_NAV, isCurrent } from "./nav-items";

/**
 * How a page arrives (globals.css, "Moving between sections"): towards the tab that was chosen, a soft
 * cross-fade from any other link. Browser back and forward use the cross-fade too.
 */
const PAGE_MOTION = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-fade" };

/** Tabs to the right of the current one slide in from the right, and the other way round. */
function direction(from: number, to: number): string[] | undefined {
  if (from === -1 || from === to) return undefined;
  return [to > from ? "nav-forward" : "nav-back"];
}

export function AppShell({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const t = useMessages(shellMessages);
  const pathname = usePathname();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Reports stored on the device go out from any page, not only from the report screen.
  useEffect(() => startReportQueue(), []);

  // The phone window frames the whole app, so it has no shell of its own.
  if (pathname === "/phone") return <>{children}</>;

  return (
    <>
      <NativeBridge />
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-full focus:bg-accent focus:px-5 focus:py-2 focus:text-on-accent"
      >
        {t.skip}
      </a>
      <SceneLayer />
      <div className="relative flex min-h-dvh flex-col">
        <Header />
        <main
          id="content"
          tabIndex={-1}
          className="min-w-0 flex-1 pb-[calc(6rem+env(safe-area-inset-bottom))] outline-none lg:pb-0"
        >
          <ViewTransition key={pathname} enter={PAGE_MOTION} exit={PAGE_MOTION} default="none">
            <div>{children}</div>
          </ViewTransition>
        </main>
      </div>
      <BottomNav />
    </>
  );
}

/**
 * Over a scene (SceneBackdrop sets data-sky) the header is transparent and takes the colour of the sky. Once
 * the page scrolls it turns into frosted glass, so the text passing under it never mixes with the logo and
 * the buttons. Full-screen scenes set data-float: the header lies over them and scrolls away. A screen that
 * draws its own top line sets data-bare: the header steps aside on a phone.
 */
function Header() {
  const t = useMessages(shellMessages);
  const phone = useMessages(phoneMessages);
  const pathname = usePathname();
  const scrolled = useScrolled();
  return (
    <header
      style={{ viewTransitionName: "site-header" }}
      className={cx(
        "sticky top-0 z-30 bg-ground pt-[env(safe-area-inset-top)] text-ink transition-[background-color,box-shadow] duration-300",
        "before:pointer-events-none before:absolute before:inset-0 before:-z-10",
        scrolled
          ? "before:backdrop-blur-xl [[data-sky]_&]:bg-ground/75 [[data-sky]_&]:shadow-[0_1px_0_rgb(255_255_255/0.08)]"
          : "before:backdrop-blur-lg before:[mask-image:linear-gradient(to_bottom,black_45%,transparent)] [[data-sky]_&]:on-scene [[data-sky]_&]:bg-transparent [[data-sky]_&]:bg-linear-to-b [[data-sky]_&]:from-ground/90 [[data-sky]_&]:via-ground/55 [[data-sky]_&]:to-transparent",
        "[[data-float]_&]:absolute [[data-float]_&]:inset-x-0 [[data-float]_&]:bg-none",
        "max-lg:[[data-bare]_&]:hidden",
      )}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6 lg:h-20 lg:px-12">
        <div className="flex items-center gap-8 xl:gap-10">
          <Link href="/" aria-label={t.home} className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>
          <nav aria-label={t.navLabel} className="hidden items-center gap-6 lg:flex xl:gap-8">
            {HEADER_NAV.map((item, i) => {
              const current = isCurrent(pathname, item);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  transitionTypes={direction(HEADER_NAV.findIndex((one) => isCurrent(pathname, one)), i)}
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
          <SkyButton />
          <LocaleSwitch />
        </div>
      </div>
    </header>
  );
}

/**
 * Floating glass capsule; the lens under the current section slides when it changes. The tabs sit inside a
 * small inset, so the lens of the first and last tab stays within the rounded ends.
 */
function BottomNav() {
  const t = useMessages(shellMessages);
  const pathname = usePathname();
  const index = BOTTOM_NAV.findIndex((item) => isCurrent(pathname, item));
  return (
    <>
      {/* What scrolls below the tab bar fades into the ground instead of showing between the bar and the edge. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-[calc(5.5rem+env(safe-area-inset-bottom))] bg-linear-to-t from-ground/85 via-ground/40 to-transparent lg:hidden"
      />
      <nav
        ref={glassRef}
        data-glass="bar"
        aria-label={t.navLabel}
        style={{ viewTransitionName: "tab-bar" }}
        className="glass fixed inset-x-3 bottom-[calc(0.875rem+env(safe-area-inset-bottom))] z-30 mx-auto h-[4.25rem] max-w-md rounded-[2.125rem] lg:hidden"
      >
        <div className="absolute inset-[0.4375rem]">
          {index === -1 ? null : (
            <span
              ref={glassRef}
              data-glass="lens"
              aria-hidden="true"
              style={{ transform: `translateX(${index * 100}%)` }}
              className="glass absolute inset-y-0 left-0 w-1/5 rounded-full transition-transform duration-500 ease-[cubic-bezier(.3,1.35,.45,1)]"
            />
          )}
          <ul className="relative grid h-full grid-cols-5">
            {BOTTOM_NAV.map((item, i) => {
              const current = i === index;
              return (
                <li key={item.key} className="min-w-0">
                  <Link
                    href={item.href}
                    transitionTypes={direction(index, i)}
                    aria-current={current ? "page" : undefined}
                    className={cx(
                      "press flex h-full flex-col items-center justify-center gap-0.5 rounded-full text-[0.6875rem] leading-tight min-[380px]:text-xs",
                      current ? "font-semibold text-on-primary" : "text-ink",
                    )}
                  >
                    <Icon name={item.icon} className={cx("size-[1.375rem]", current && "tab-pop")} />
                    {t[item.key]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </nav>
    </>
  );
}
