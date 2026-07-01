import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { TreasuryError } from "../src/errors.js";
import { readJsonFile, writeJsonFile } from "../src/node/index.js";

const dir = resolve(tmpdir(), `treasury-node-test-${process.pid}`);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("node persistence", () => {
  it("writes then reads JSON atomically, creating parent dirs", () => {
    const path = resolve(dir, "nested", "report.json");
    const value = { total: 42, models: ["gpt-5-mini"] };
    writeJsonFile(path, value);
    expect(readJsonFile<typeof value>(path)).toEqual(value);
  });

  it("throws INVALID_INPUT on malformed JSON", () => {
    const path = resolve(dir, "bad.json");
    writeJsonFile(path, {});
    // Corrupt the file into invalid JSON via the raw fs API.
    writeFileSync(path, "{ not json", "utf8");
    expect(() => readJsonFile(path)).toThrow(TreasuryError);
  });
});
