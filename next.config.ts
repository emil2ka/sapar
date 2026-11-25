import type { NextConfig } from "next";

/** `pnpm build:apk` sets SAPAR_TARGET=apk: a static export that Capacitor packs into the APK. */
const isApk = process.env.SAPAR_TARGET === "apk";

const nextConfig: NextConfig = {
  // Cache Components is off on purpose: Next refuses to export with it ("PPR cannot be enabled in
  // export mode"), and the site must navigate exactly like the APK.
  // Pages are .tsx and API routes are .ts, so the APK build has no server code in it.
  ...(isApk ? { output: "export" as const, pageExtensions: ["tsx"] } : {}),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
