// Flukt's files in vendor/flukt are exactly those scripts/update-flukt.ts copied: every file
// listed in flukt.json with its SHA-256, and nothing else.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { expect, test } from "vitest";
import examples from "../../src/project/examples.json";
import { manifest, vendor } from "./flukt";

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { recursive: true })
    .map((entry) => join(folder, entry.toString()))
    .filter((path) => statSync(path).isFile())
    .map((path) => relative(folder, path).split(sep).join("/"))
    .filter((path) => path !== "flukt.json")
    .sort();
}

test("every vendored file has the SHA-256 that flukt.json records, and there are no others", () => {
  expect(filesUnder(vendor)).toEqual(Object.keys(manifest.files).sort());
  for (const [path, sha256] of Object.entries(manifest.files)) {
    const actual = createHash("sha256").update(readFileSync(join(vendor, path))).digest("hex");
    expect(actual, path).toBe(sha256);
  }
});

test("the vendored examples are those the app offers", () => {
  expect(Object.keys(manifest.examples).sort()).toEqual(examples.examples.map((e) => e.file).sort());
});
