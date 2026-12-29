/**
 * Bundle the CLI and every dependency into one file, dist/mws.js (needs Bun, no node_modules).
 * Runs on `bun install` (the `prepare` script) and by hand with `bun run build`. Written to a
 * temporary name and renamed, so a process starting meanwhile never reads half a file.
 */
import { chmodSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const out = join(root, "dist", "mws.js");
const result = await Bun.build({ entrypoints: [join(root, "src", "cli.ts")], target: "bun" });
if (!result.success || result.outputs.length !== 1) {
  for (const log of result.logs) console.error(log);
  console.error(`build failed (${result.outputs.length} outputs, wanted 1)`);
  process.exit(1);
}
mkdirSync(join(root, "dist"), { recursive: true });
const tmp = `${out}.${process.pid}.tmp`;
const bytes = await Bun.write(tmp, result.outputs[0]!);
chmodSync(tmp, 0o755);
renameSync(tmp, out);
console.error(`wrote dist/mws.js (${bytes} bytes)`);
