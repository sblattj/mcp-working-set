#!/usr/bin/env bun
// The `mws` command: the one-file bundle when it has been built, else the source. dist/ is not in
// git and Bun does not run a dependency's build script, so a git install starts from source.
import { existsSync } from "node:fs";

const bundle = new URL("../dist/mws.js", import.meta.url);
const { run } = await import(existsSync(bundle) ? bundle.href : new URL("../src/cli.ts", import.meta.url).href);
run();
