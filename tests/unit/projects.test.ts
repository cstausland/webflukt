// Projects: paths, text and bytes, the guess of the file Run runs, zip files, share links, the
// store in memory, the file tabs and the licences page.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { collectLicences, dependencyFolders, licencesPage } from "../../scripts/licences.ts";
import {
  cleanPath, contentOf, gather, guessMain, jsonKind, limits, resolvePath, sameFiles, schemaReference, type Files,
} from "../../src/project/files";
import { freeName, safeFileName, type StoredProject } from "../../src/project/project";
import { linkPrefix, maxLinkLength, shareHash, sharedIn } from "../../src/project/share";
import { MemoryStore } from "../../src/project/store";
import { isZip, unzipFiles, zipProject } from "../../src/project/zip";
import { tabLabels, tabOrder } from "../../src/ui/tabs";

const root = join(import.meta.dirname, "..", "..");
const vendor = join(root, "vendor", "flukt");
const manifest = JSON.parse(readFileSync(join(vendor, "flukt.json"), "utf8")) as { examples: Record<string, string[]> };

/** An example's files, as the app opens them. */
function exampleFiles(file: string): Files {
  const files: Files = {};
  for (const path of manifest.examples[file]!) files[path] = readFileSync(join(vendor, "examples", path), "utf8");
  return files;
}

const bytes = (...values: number[]) => new Uint8Array(values);

test("paths are kept relative, with forward slashes, and never leave the project", () => {
  expect(cleanPath("data\\motor.csv")).toBe("data/motor.csv");
  expect(cleanPath("./a//b/./c.jsonc")).toBe("a/b/c.jsonc");
  expect(cleanPath("/top.jsonc")).toBe("top.jsonc");
  expect(cleanPath("../x.csv")).toBeNull();
  expect(cleanPath("a/../../x.csv")).toBeNull();
  expect(cleanPath("C:/x.csv")).toBeNull();
  expect(cleanPath("")).toBeNull();
  expect(cleanPath("bad\u0001name")).toBeNull();
  expect(resolvePath("vehicles/f16/checks", "../vehicle.jsonc")).toBe("vehicles/f16/vehicle.jsonc");
  expect(resolvePath("", "f16.jsonc")).toBe("f16.jsonc");
  expect(resolvePath("a", "../../x")).toBeNull();
});

test("UTF-8 files are text; others are kept as bytes", () => {
  expect(contentOf(new TextEncoder().encode("Høyde, m"))).toBe("Høyde, m");
  expect(contentOf(bytes(0x44, 0x41, 0x46, 0x00, 0x01))).toBeInstanceOf(Uint8Array);
  expect(contentOf(bytes(0xff, 0xfe, 0x41))).toBeInstanceOf(Uint8Array);
  expect(sameFiles({ a: "x", b: bytes(1, 2) }, { b: bytes(1, 2), a: "x" })).toBe(true);
  expect(sameFiles({ a: "x", b: bytes(1, 2) }, { a: "x", b: bytes(1, 3) })).toBe(false);
  expect(sameFiles({ a: "x" }, { a: "x", b: "y" })).toBe(false);
});

test("a JSON file's kind and $schema pick the editor's schema", () => {
  const vehicle = readFileSync(join(vendor, "examples", "vehicles", "f16", "vehicle.jsonc"), "utf8");
  expect(jsonKind(vehicle)).toBe("vehicle");
  expect(schemaReference(vehicle)).toBe("../../../schema/flukt-vehicle.schema.json");
  expect(jsonKind(readFileSync(join(vendor, "examples", "f16.jsonc"), "utf8"))).toBe("configuration");
  expect(jsonKind('{ "kind": "group", "format_version": 1 }')).toBe("group");
  expect(jsonKind('{ "setup": { "models": { "a": { "kind": "vehicle" } } } }')).toBe("configuration");
  expect(schemaReference("{ }")).toBeNull();
});

test("the file Run runs is guessed as the example's own file for every example", () => {
  for (const file of Object.keys(manifest.examples)) {
    expect(guessMain(exampleFiles(file)), file).toBe(file);
  }
  // Only a configuration runs of itself: never a data file, a script, a vehicle or a file that is
  // not a configuration yet, such as the example's data files once its configuration is deleted.
  const flat = exampleFiles("flat_earth_rocket.jsonc");
  delete flat["flat_earth_rocket.jsonc"];
  expect(guessMain(flat)).toBeNull();
  expect(guessMain({ "b.csv": "1", "a.jsonc": "{" })).toBeNull();
  expect(guessMain({ "b.csv": "1", "a.lua": "" })).toBeNull();
  expect(guessMain({ "v.jsonc": '{ "kind": "vehicle", "format_version": 1 }' })).toBeNull();
  expect(guessMain({ "b.csv": "1", "z.jsonc": '{ "format_version": 1 }' })).toBe("z.jsonc");
  expect(guessMain({})).toBeNull();
});

test("files from a folder lose the folder they were all in, and hidden ones", () => {
  const encode = (s: string) => new TextEncoder().encode(s);
  const g = gather([
    { path: "rocket/main.jsonc", bytes: encode("{}") },
    { path: "rocket/data/motor.csv", bytes: encode("t,F") },
    { path: "rocket/.git/config", bytes: encode("x") },
    { path: "rocket/data/.DS_Store", bytes: bytes(0, 1) },
    { path: "rocket/../escape.txt", bytes: encode("x") },
  ]);
  expect(g.folder).toBe("rocket");
  expect(Object.keys(g.files).sort()).toEqual(["data/motor.csv", "main.jsonc"]);
  expect(g.skipped).toEqual(["rocket/../escape.txt: not a path inside the project"]);
  // Files at the top keep their paths.
  expect(gather([{ path: "a.jsonc", bytes: encode("{}") }]).folder).toBeNull();
  const big = gather([{ path: "big.bin", bytes: new Uint8Array(limits.fileSize + 1) }]);
  expect(big.files).toEqual({});
  expect(big.skipped[0]).toMatch(/^big\.bin: larger than/);
});

test("a project saved as a zip file comes back with the same files", () => {
  const files: Files = { ...exampleFiles("f16_circle.jsonc"), "data/ephemeris.bsp": bytes(0x44, 0x41, 0x46, 0, 255) };
  const zip = zipProject("My F-16: circling", files);
  expect(isZip("x.zip", zip)).toBe(true);
  expect(isZip("x.jsonc", zip)).toBe(false);
  const entries = unzipFiles(zip);
  expect(entries.every((e) => e.path.startsWith("My F-16- circling/"))).toBe(true);
  const back = gather(entries);
  expect(back.folder).toBe("My F-16- circling");
  expect(sameFiles(back.files, files)).toBe(true);
  expect(() => unzipFiles(bytes(1, 2, 3, 4))).toThrow(/not a zip file/);
});

test("a share link holds a project's files and charts, and every example fits in one", () => {
  const files = exampleFiles("f16_circle.jsonc") as Record<string, string>;
  const view = { charts: [{ x: "time", ys: ["body.roll", "geo.altitude"] }], units: { "geo.altitude": "ft" } };
  const hash = shareHash({ name: "Circling", main: "f16_circle.jsonc", files, view });
  expect(hash.startsWith(linkPrefix)).toBe(true);
  expect(hash).toMatch(/^[\w=-]+$/);
  expect(sharedIn(`#${hash}`)).toEqual({ name: "Circling", main: "f16_circle.jsonc", files, view });
  for (const file of Object.keys(manifest.examples)) {
    const h = shareHash({ name: file, main: file, files: exampleFiles(file) as Record<string, string>, view: null });
    expect(h.length, file).toBeLessThan(maxLinkLength);
  }
  // Other hashes are not links; damaged links say so.
  expect(sharedIn("")).toBeNull();
  expect(sharedIn("#top")).toBeNull();
  expect(() => sharedIn(`#${hash.slice(0, hash.length / 2)}`)).toThrow(/damaged or cut short/);
});

test("a share link's project is checked: paths stay inside it and the file Run runs is there", async () => {
  const { deflateSync, strToU8 } = await import("fflate");
  const link = (payload: unknown) =>
    `#${linkPrefix}${Buffer.from(deflateSync(strToU8(JSON.stringify(payload)))).toString("base64url")}`;
  expect(() => sharedIn(link({ webflukt: 1, name: "x", main: "a.jsonc", files: { "../a.jsonc": "{}" } }))).toThrow(/cannot be read/);
  expect(() => sharedIn(link({ webflukt: 1, name: "x", main: "b.jsonc", files: { "a.jsonc": "{}" } }))).toThrow(/lacks the file/);
  expect(() => sharedIn(link({ webflukt: 2, name: "x", main: "a.jsonc", files: { "a.jsonc": "{}" } }))).toThrow(/newer WebFlukt/);
  expect(() => sharedIn(link([1, 2]))).toThrow(/holds no project/);
  const odd = sharedIn(link({ webflukt: 1, name: " ", main: "./a.jsonc", files: { "a.jsonc": "{}" }, charts: [{ x: 1 }, { x: "time", ys: ["a"] }] }));
  expect(odd).toEqual({ name: "Shared project", main: "a.jsonc", files: { "a.jsonc": "{}" }, view: { charts: [{ x: "time", ys: ["a"] }], units: {} } });
});

test("names: free ones for new projects, and safe ones for files", () => {
  expect(freeName("Rocket", ["Rocket", "Rocket (2)"])).toBe("Rocket (3)");
  expect(freeName("Rocket", [])).toBe("Rocket");
  expect(safeFileName('a/b:c*?"<>|d')).toBe("a-b-c-d");
  expect(safeFileName(" .. ")).toBe("project");
});

test("the store in memory keeps projects apart from what the page holds", async () => {
  const store = new MemoryStore();
  const p: StoredProject = { id: "a", name: "A", main: "m.jsonc", modified: 1, view: null, files: { "m.jsonc": "{}" } };
  await store.save(p);
  p.files["m.jsonc"] = "changed";
  expect((await store.load("a"))?.files["m.jsonc"]).toBe("{}");
  expect(await store.list()).toEqual([{ id: "a", name: "A", main: "m.jsonc", modified: 1, view: null }]);
  await store.remove("a");
  expect(await store.load("a")).toBeNull();
});

test("file tabs: the file Run runs first, then the nearer ones; names as long as needed", () => {
  const paths = ["vehicles/f16/data/f16_aero.jsonc", "f16.jsonc", "vehicles/f16/vehicle.jsonc", "f16_circle.jsonc", "a/drag.csv", "b/drag.csv"];
  expect(tabOrder(paths, "f16_circle.jsonc")).toEqual([
    "f16_circle.jsonc", "f16.jsonc", "a/drag.csv", "b/drag.csv", "vehicles/f16/vehicle.jsonc", "vehicles/f16/data/f16_aero.jsonc",
  ]);
  const labels = tabLabels(paths);
  expect(labels.get("vehicles/f16/vehicle.jsonc")).toBe("vehicle.jsonc");
  expect(labels.get("a/drag.csv")).toBe("a/drag.csv");
  expect(labels.get("b/drag.csv")).toBe("b/drag.csv");
});

test("the licences page has every package the app is built from, and Flukt's parts, each with its text", () => {
  const licences = collectLicences(root);
  const names = licences.packages.map((p) => p.name);
  for (const name of ["react", "react-dom", "scheduler", "monaco-editor", "uplot", "jsonc-parser", "fflate"]) {
    expect(names).toContain(name);
  }
  expect(new Set(names)).toEqual(new Set(dependencyFolders(root).keys()));
  for (const p of licences.packages) expect(p.text, p.name).toBeTruthy();
  expect(licences.packages.find((p) => p.name === "monaco-editor")?.notices).toContain("THIRD-PARTY SOFTWARE NOTICES");
  expect(licences.flukt.text).toContain("MIT License");
  expect(licences.inFlukt.map((c) => c.name)).toEqual(expect.arrayContaining(["nlohmann/json", "Lua", "ERFA"]));
  for (const c of licences.inFlukt) expect(c.licence, c.name).toBeTruthy();
  const page = licencesPage(licences);
  expect(page).toContain("<title>WebFlukt licences</title>");
  expect(page).toContain("default-src 'none'");
  expect(page).not.toMatch(/<script/i);
  // The Flukt logo is Flukt's, outside its MIT licence.
  expect(page).toContain("brand/README.md");
  // Texts are escaped: a licence's "<" never starts a tag.
  expect(licencesPage({ ...licences, packages: [{ name: "x", version: "1", licence: "MIT", source: "s", text: "<b>" }] })).toContain("&lt;b&gt;");
});
