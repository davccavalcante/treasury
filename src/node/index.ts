/**
 * `@takk/treasury/node`: the only surface that touches `node:fs`. It persists
 * and reloads plain JSON artifacts (forecasts, plans, reports) with an atomic
 * write, so the offline simulator and the CLI never leave a half-written file.
 * The core stays node-free; import this module only when you actually want disk.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { TreasuryError } from "../errors.js";

/** Read and parse a JSON file, throwing INVALID_INPUT on malformed content. */
export function readJsonFile<T = unknown>(path: string): T {
  const raw = readFileSync(resolve(path), "utf8");
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new TreasuryError("INVALID_INPUT", `File "${path}" is not valid JSON.`);
  }
}

/**
 * Serialize `value` to `path` atomically: write to a sibling temp file, then
 * rename over the target, so a reader never observes a partial write.
 */
export function writeJsonFile(path: string, value: unknown): void {
  const target = resolve(path);
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(tmp, target);
}
