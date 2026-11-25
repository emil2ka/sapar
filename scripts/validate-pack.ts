/**
 * Validates a built region pack on disk (BACKEND.md B02). Exit code 1 on any issue.
 *
 *   pnpm pack:validate            # public/packs/almaty
 *   pnpm pack:validate <dir>
 */
import path from "node:path";
import { checkPackDir } from "./pack-files";

const dir = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "../public/packs/almaty"));

checkPackDir(dir)
  .then(({ pack, issues, sizes }) => {
    if (issues.length > 0) {
      console.error(`${issues.length} issue(s) in ${dir}:\n${issues.join("\n")}`);
      process.exit(1);
    }
    const routable = pack.pois.filter((p) => p.access === "car").length;
    console.log(
      `OK ${pack.regionId} ${pack.version}: ${pack.pois.length} POIs (${routable} car-routable), ${pack.edges.length} edges, ` +
        `${(sizes.total / 1024).toFixed(0)} KiB total`,
    );
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
