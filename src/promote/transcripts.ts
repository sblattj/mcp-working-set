import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { CHUNK_BYTES, forEachLine } from "./lines.ts";
import type { ScanResult, TranscriptAdapter, UsageEvent } from "./types.ts";
import { parseTs } from "./util.ts";

const META = new Set(["search_tools", "call_tool"]);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Claude Code project transcripts: <root>/**\/*.jsonl */
export const claudeCodeAdapter: TranscriptAdapter = {
  type: "claude-code",
  async scan(root, serverName, aliases = {}): Promise<ScanResult> {
    const events: UsageEvent[] = [];
    const prefixes: Record<string, number> = {};
    const own = `mcp__${serverName}__`;
    let files: string[] = [];
    try {
      files = [...new Bun.Glob("**/*.jsonl").scanSync({ cwd: root, absolute: true })];
    } catch {
      return { events, prefixes };
    }
    const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
    for (const f of files.sort()) {
      const eventsBefore = events.length;
      const filePrefixes: Record<string, number> = {};
      const stem = basename(f).replace(/\.jsonl$/, "");
      const pending = new Map<string, number>(); // tool_use id -> index in events (this file only)
      const readLine = (line: Buffer, mtime: Date) => {
        // Checked on the raw bytes, so a line that cannot matter is never decoded or parsed. A
        // result only matters while a counted call in this file still waits for one.
        if (!line.includes('"tool_use"') && !(pending.size > 0 && line.includes('"tool_result"'))) return;
        let d: unknown;
        try {
          d = JSON.parse(line.toString("utf8"));
        } catch {
          return;
        }
        if (!isObj(d)) return;
        const content = isObj(d.message) ? d.message.content : undefined;
        if (!Array.isArray(content)) return;
        const ts = parseTs(d.timestamp, mtime)!;
        const session = typeof d.sessionId === "string" && d.sessionId ? d.sessionId : stem;
        for (const it of content) {
          if (!isObj(it)) continue;
          if (it.type === "tool_result") {
            const id = it.tool_use_id;
            if (typeof id !== "string") continue;
            const idx = pending.get(id);
            pending.delete(id);
            if (idx !== undefined && it.is_error === true) events[idx]!.ok = false;
            continue;
          }
          if (it.type !== "tool_use") continue;
          const nm = it.name;
          if (typeof nm !== "string" || !nm.startsWith("mcp__")) continue;
          const server = nm.split("__")[1] ?? "";
          filePrefixes[server] = (filePrefixes[server] ?? 0) + 1;
          let tool: string | undefined;
          if (nm.startsWith(own)) {
            tool = nm.slice(own.length);
          } else if (Object.hasOwn(aliases, server)) {
            // A call made through another registration of the same backend, e.g. a directly
            // registered server: mcp__<server>__<tool> counts as <backend>_<tool>.
            const rest = nm.slice(`mcp__${server}__`.length);
            if (rest) events.push({ tool: `${aliases[server]}_${rest}`, ts, session, ok: true });
            if (rest && typeof it.id === "string" && it.id) pending.set(it.id, events.length - 1);
            continue;
          } else {
            continue;
          }
          if (tool === "call_tool") {
            const name = isObj(it.input) ? it.input.name : undefined;
            tool = typeof name === "string" && name ? name : undefined;
          } else if (!tool || META.has(tool)) {
            tool = undefined;
          }
          if (!tool) continue;
          if (typeof it.id === "string" && it.id) pending.set(it.id, events.length);
          events.push({ tool, ts, session, ok: true });
        }
      };
      try {
        const { mtime } = await stat(f);
        forEachLine(f, (line) => readLine(line, mtime), chunk);
      } catch (err) {
        if (!(err as NodeJS.ErrnoException).code) throw err; // not a file error: a bug, do not hide it
        events.length = eventsBefore; // unreadable, maybe part way: count nothing from this file
        continue;
      }
      for (const [k, v] of Object.entries(filePrefixes)) prefixes[k] = (prefixes[k] ?? 0) + v;
    }
    return { events, prefixes };
  },
};

export const ADAPTERS: Record<string, TranscriptAdapter> = {
  [claudeCodeAdapter.type]: claudeCodeAdapter,
};
