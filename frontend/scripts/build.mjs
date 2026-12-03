import { existsSync, renameSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appApi = path.join(root, "app", "api");
const parked = path.join(root, ".build-api-proxy");

// Recover a proxy left parked by an interrupted build.
if (existsSync(parked)) {
  if (existsSync(appApi)) rmSync(parked, { recursive: true, force: true });
  else renameSync(parked, appApi);
}

// `next build` with output: "export" rejects Route Handlers. The /api route
// only exists for `next dev`, so park it for the duration of the static export.
try {
  if (existsSync(appApi)) renameSync(appApi, parked);
} catch (error) {
  console.error(
    "Could not park app/api for the static export. Stop `npm run dev` first " +
      "(Windows keeps that folder open), then run the build again.",
  );
  throw error;
}

// Stale dev type-check files reference the parked route; start the export clean.
try {
  rmSync(path.join(root, ".next"), { recursive: true, force: true });

  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  const result = spawnSync(process.execPath, [nextBin, "build"], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (existsSync(parked)) renameSync(parked, appApi);
}
