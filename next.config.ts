import type { NextConfig } from "next";

/** `pnpm build:static` sets SAPAR_TARGET=apk: a static export that Capacitor packs into the APK. */
const isApk = process.env.SAPAR_TARGET === "apk";

const nextConfig: NextConfig = {
  // Cache Components is off on purpose: Next refuses to export with it ("PPR cannot be enabled in
  // export mode"), and the site must navigate exactly like the APK.
  // Pages are .tsx and API routes are .ts, so the APK build has no server code in it. Route types
  // (RouteContext) do not exist there either, hence the tsconfig without `src/app/api`.
  ...(isApk
    ? { output: "export" as const, pageExtensions: ["tsx"], typescript: { tsconfigPath: "tsconfig.static.json" } }
    : {}),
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
