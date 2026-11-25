// Lets CLI scripts import src/server/* outside Next.js: `server-only` (resolved by Next itself)
// becomes the empty test stub. Same idea as the vitest alias in vitest.config.ts.
import { registerHooks } from "node:module";

const STUB = new URL("../tests/stubs/server-only.ts", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: STUB, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
