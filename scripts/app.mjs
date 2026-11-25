/**
 * One command for a computer: production build, server, and the app in a phone-sized window.
 *   npm run app              build, start, open http://localhost:3000/phone
 *   npm run app -- --no-open the same without opening a browser
 * PORT changes the port.
 */
import { spawn, spawnSync } from "node:child_process";

const NEXT = "node_modules/next/dist/bin/next";
const port = process.env.PORT ?? "3000";
const url = `http://localhost:${port}/phone`;

const build = spawnSync(process.execPath, [NEXT, "build"], { stdio: "inherit" });
if (build.status !== 0) process.exit(build.status ?? 1);

const server = spawn(process.execPath, [NEXT, "start", "-p", port], { stdio: "inherit" });
server.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));

if (await isUp(url)) {
  console.log(`\n  SAPAR: ${url}\n  Full screen: http://localhost:${port}\n`);
  if (!process.argv.includes("--no-open")) openBrowser(url);
}

async function isUp(target) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if ((await fetch(target)).ok) return true;
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function openBrowser(target) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [target]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", target]]
        : ["xdg-open", [target]];
  // Opening is a convenience: without a browser the printed address still works.
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}
