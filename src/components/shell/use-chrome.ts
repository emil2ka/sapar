"use client";

import { useLayoutEffect } from "react";
import { kick, restartGlass } from "@/components/glass/glass-registry";

/**
 * How a full-screen scene wants the app header: `float` lays it over the scene, `bare` also hides it on a
 * phone because the screen draws its own top line. Attributes on <html>, read by the header's classes and by
 * the glass, which is liquid (WebGL) only on these screens.
 */
export function useChrome(mode: "float" | "bare"): void {
  // Before the first paint: otherwise the header stands in the page for a frame, pushes it down, and jumps.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.float = "";
    if (mode === "bare") root.dataset.bare = "";
    // Liquid glass is drawn only on full-screen scenes (glass-registry.ts): it starts over with the page.
    restartGlass();
    return () => {
      delete root.dataset.float;
      delete root.dataset.bare;
      kick();
    };
  }, [mode]);
}
