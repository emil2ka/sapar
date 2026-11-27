import { useSyncExternalStore } from "react";

const never = () => () => undefined;

function inApp(): boolean {
  const capacitor = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return capacitor?.isNativePlatform?.() === true;
}

/**
 * Inside the Android or iPhone app (the WebView injects Capacitor before the page), not on the website.
 * null until the page runs in a browser, so that a "download the app" button never flashes inside the app.
 */
export function useInApp(): boolean | null {
  return useSyncExternalStore(never, inApp, () => null);
}
