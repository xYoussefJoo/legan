import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "out");
const target = path.resolve(root, "..", "backend", "Legan.Api", "wwwroot");

const required = ["index.html", "_next", "legacy", "guide/index.html", "signup/index.html"];
const missing = required.filter((entry) => !existsSync(path.join(out, entry)));
if (missing.length) {
  console.error(
    `out/ is incomplete (${missing.join(", ")}) - run \`npm run build\` first.`,
  );
  process.exit(1);
}
if (!existsSync(target)) {
  console.error(`deployment target not found: ${target}`);
  process.exit(1);
}

// wwwroot is entirely build output; remove stale chunks before copying so the
// .NET app never serves a mixture of two builds.
for (const entry of readdirSync(target)) {
  rmSync(path.join(target, entry), { recursive: true, force: true });
}
for (const entry of readdirSync(out)) {
  cpSync(path.join(out, entry), path.join(target, entry), { recursive: true });
}

console.log(`Deployed static export: ${out} -> ${target}`);
