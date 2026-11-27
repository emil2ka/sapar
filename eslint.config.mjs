import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Native projects and other sessions' worktrees.
    "android/**",
    "ios/**",
    // Vercel build output (README, «Выложить сайт»).
    ".vercel/**",
    // APK, IPA and the on-device model copied in for a deploy (scripts/model-site.mjs).
    "public/files/**",
    ".claude/**",
  ]),
]);

export default eslintConfig;
