import { closeSync, openSync, readSync } from "node:fs";

/** Bytes asked for per read. The buffer only grows past this for a single line longer than it. */
export const CHUNK_BYTES = 256 * 1024;
const NEWLINE = 0x0a;

/**
 * Call `onLine` with the raw bytes of each "\n"-separated line of a file, holding one chunk (or
 * the longest line) in memory instead of the whole file. A newline byte never occurs inside a
 * multi-byte UTF-8 character, so decoding a line on its own gives the same text as decoding the
 * file and splitting it. The bytes are reused after `onLine` returns: decode, do not keep them.
 * Pass the same `chunk` for many files to reuse it.
 * Throws when the file cannot be opened or a read fails, possibly after some lines were delivered.
 */
export function forEachLine(path: string, onLine: (line: Buffer) => void, chunk: Buffer = Buffer.allocUnsafe(CHUNK_BYTES)): void {
  const fd = openSync(path, "r");
  try {
    let buf = chunk;
    let used = 0; // bytes of an unfinished line at the start of buf
    for (;;) {
      if (used === buf.length) {
        const bigger = Buffer.allocUnsafe(buf.length * 2);
        buf.copy(bigger, 0, 0, used);
        buf = bigger;
      }
      const n = readSync(fd, buf, used, buf.length - used, null);
      if (n === 0) break;
      const end = used + n;
      let start = 0;
      let nl = buf.subarray(0, end).indexOf(NEWLINE, used);
      while (nl !== -1) {
        onLine(buf.subarray(start, nl));
        start = nl + 1;
        nl = buf.subarray(0, end).indexOf(NEWLINE, start);
      }
      buf.copyWithin(0, start, end);
      used = end - start;
    }
    if (used > 0) onLine(buf.subarray(0, used));
  } finally {
    closeSync(fd);
  }
}
