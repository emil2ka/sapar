"use client";

import { useEffect } from "react";

/**
 * Android only. Capacitor's own back-button default never leaves the app, so: go back while there is
 * history, otherwise send the app to the background. In a browser nothing is loaded.
 */
export function NativeBridge() {
  useEffect(() => {
    if (!("Capacitor" in window)) return;
    let disposed = false;
    let removeListener: (() => void) | undefined;

    const connect = async () => {
      const [{ Capacitor }, { App }] = await Promise.all([import("@capacitor/core"), import("@capacitor/app")]);
      if (!Capacitor.isNativePlatform()) return;
      const handle = await App.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack) window.history.back();
        else void App.minimizeApp();
      });
      if (disposed) void handle.remove();
      else removeListener = () => void handle.remove();
    };
    void connect();

    return () => {
      disposed = true;
      removeListener?.();
    };
  }, []);

  return null;
}
