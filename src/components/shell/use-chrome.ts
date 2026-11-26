"use client";

import { useEffect } from "react";

/**
 * How a full-screen scene wants the app header: `float` lays it over the scene, `bare` also hides it on a
 * phone because the screen draws its own top line. Attributes on <html>, read by the header's classes.
 */
export function useChrome(mode: "float" | "bare"): void {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.float = "";
    if (mode === "bare") root.dataset.bare = "";
    return () => {
      delete root.dataset.float;
      delete root.dataset.bare;
    };
  }, [mode]);
}
