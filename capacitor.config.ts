import type { CapacitorConfig } from "@capacitor/cli";

/** The APK and the iOS app pack the static export (`pnpm build:static` → `out/`), so they open without a network. */
const config: CapacitorConfig = {
  appId: "kz.sapar.app",
  appName: "SAPAR",
  webDir: "out",
  backgroundColor: "#191019",
  // Tailwind 4 and Next 16 need Chrome 111; older WebViews get a plain page asking to update.
  server: { errorPath: "unsupported.html" },
  android: { minWebViewVersion: 111 },
  plugins: {
    // The layout declares viewport-fit=cover and pads itself with env(safe-area-inset-*).
    SystemBars: { insetsHandling: "native", initialViewportFitValueHint: "cover", style: "DARK" },
  },
};

export default config;
