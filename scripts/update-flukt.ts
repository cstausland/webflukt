// Copies Flukt's built files into vendor/flukt/ and makes the reference results of native Flukt.
//
//   npm run update-flukt -- <Flukt folder> [--web <folder>] [--native <flukt executable>]
//
// <Flukt folder> is a checkout of Flukt, built for WebAssembly (cmake --preset emscripten) and
// natively. By default the module comes from <Flukt>/build/emscripten/web and the native program
// from <Flukt>/build/clang/apps/flukt(.exe). Both must come from the same clean Git revision.
//
// It writes, replacing what was there:
// - vendor/flukt/: flukt.js, flukt.wasm and flukt.d.ts; the schemas, written by the native
//   program; the examples of src/project/examples.json with every file they read, and the whole
//   folder of each vehicle they fly (with its check cases); licences/, Flukt's licence and those
//   of the code from others in its WebAssembly build; flukt.json, which records Flukt's version
//   and revision, the Emscripten version, each example's files and every file's SHA-256.
// - tests/reference/: for each example, its recordings from the native program.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const vendor = join(root, "vendor", "flukt");
const references = join(root, "tests", "reference");

interface ExampleList {
  examples: { file: string; title: string; x: string; y: string }[];
}

interface Recording {
  name: string;
  columns: string[];
  units: string[];
  data: Record<string, number[]>;
}

interface Resolved {
  included_files?: string[];
  provenance: { files?: { file: string }[]; vehicle?: { file: string } | null };
}

function fail(message: string): never {
  console.error(`update-flukt: ${message}`);
  process.exit(1);
}

function parseArguments(args: string[]) {
  let flukt: string | undefined;
  let web: string | undefined;
  let native: string | undefined;
  for (let i = 0; i < args.length; ++i) {
    const a = args[i] ?? "";
    if (a === "--web" || a === "--native") {
      const value = args[++i];
      if (value === undefined) fail(`${a} needs a value`);
      if (a === "--web") web = resolve(value);
      else native = resolve(value);
    } else if (a.startsWith("--")) {
      fail(`unknown option ${a}`);
    } else if (flukt === undefined) {
      flukt = resolve(a);
    } else {
      fail(`one Flukt folder only, not also ${a}`);
    }
  }
  if (flukt === undefined) {
    fail("usage: npm run update-flukt -- <Flukt folder> [--web <folder>] [--native <flukt executable>]");
  }
  const exe = process.platform === "win32" ? "flukt.exe" : "flukt";
  return {
    flukt,
    web: web ?? join(flukt, "build", "emscripten", "web"),
    native: native ?? join(flukt, "build", "clang", "apps", exe),
  };
}

const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

/** Every file under a folder, as paths relative to it with forward slashes. */
function filesUnder(folder: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(folder, { recursive: true })) {
    const path = join(folder, entry.toString());
    if (statSync(path).isFile()) out.push(relative(folder, path).split(sep).join("/"));
  }
  return out.sort();
}

/** The Emscripten version of the build, from the toolchain file its CMake cache names. */
function emscriptenVersion(web: string): string {
  const cache = join(dirname(web), "CMakeCache.txt");
  if (!existsSync(cache)) return "unknown";
  const toolchain = /^CMAKE_TOOLCHAIN_FILE:FILEPATH=(.*)$/m.exec(readFileSync(cache, "utf8"))?.[1];
  if (!toolchain) return "unknown";
  // <emsdk>/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake
  const file = join(dirname(dirname(dirname(dirname(toolchain.trim())))), "emscripten-version.txt");
  return existsSync(file) ? readFileSync(file, "utf8").trim().replace(/^"|"$/g, "") : "unknown";
}

/**
 * The folders of Flukt's third_party/ whose code or data the WebAssembly build contains. The
 * others are left out of it: doctest (Flukt's tests) and fmi (the FMU export).
 */
const thirdPartyInBuild = ["json", "lua", "erfa", "nrlmsise00", "geomag", "naif"];

/**
 * Flukt's licence and those of the code and data from others in its WebAssembly build, for the
 * licences page: the texts in vendor/flukt/licences/, described in licences.json from the table
 * in Flukt's third_party/README.md.
 */
function writeLicences(): void {
  const out = join(vendor, "licences");
  mkdirSync(out, { recursive: true });
  cpSync(join(flukt, "LICENSE"), join(out, "flukt.txt"));
  const table = readFileSync(join(flukt, "third_party", "README.md"), "utf8");
  const components = thirdPartyInBuild.map((folder) => {
    const row = table.split("\n").find((line) => line.startsWith(`| \`${folder}\` |`));
    if (!row) fail(`third_party/README.md has no row for ${folder}`);
    const cells = row.split(" | ").map((c) => c.replace(/^\|\s*|\s*\|$/g, "").trim());
    // Folder, library, version, source, licence, left out. A row of Flukt 0.1.0 (nrlmsise00)
    // lacks the version, which its library cell gives instead.
    if (cells.length === 5) cells.splice(2, 0, "");
    const [, name, version = "", source, licence] = cells;
    if (cells.length !== 6 || !name || !source || !licence) fail(`third_party/README.md's row for ${folder} is not complete`);
    const text = readdirSync(join(flukt, "third_party", folder)).find((f) => /^licen[cs]e/i.test(f));
    if (text) cpSync(join(flukt, "third_party", folder, text), join(out, `${folder}.txt`));
    return { folder, name, version, source, licence, file: text ? `${folder}.txt` : null };
  });
  const licences = {
    $comment: "Written by scripts/update-flukt.ts from Flukt's third_party/README.md; do not edit.",
    flukt: { licence: "MIT", file: "flukt.txt" },
    components,
  };
  writeFileSync(join(out, "licences.json"), `${JSON.stringify(licences, null, 2)}\n`);
}

const { flukt, web, native } = parseArguments(process.argv.slice(2));
const examplesDir = join(flukt, "examples");
for (const path of [examplesDir, native, join(web, "flukt.js"), join(web, "flukt.wasm"), join(web, "flukt.d.ts")]) {
  if (!existsSync(path)) fail(`${path} is missing; build Flukt first (natively and with cmake --preset emscripten)`);
}

// The module and the native program must be the same Flukt, from a clean revision.
type Factory = (options?: unknown) => Promise<{ version(): string; gitRevision(): string }>;
const createFlukt = ((await import(pathToFileURL(join(web, "flukt.js")).href)) as { default: Factory }).default;
const module = await createFlukt();
const version = module.version();
const revision = module.gitRevision();
const nativeVersion = execFileSync(native, ["version"], { encoding: "utf8" }).trim();
if (nativeVersion !== `${version} (${revision})`) {
  fail(`the module is Flukt ${version} (${revision}) but the native program is ${nativeVersion}; build both from the same revision`);
}
if (revision === "unknown" || revision.endsWith("-modified")) {
  fail(`Flukt's revision is ${revision}; commit Flukt's changes and build again`);
}

const list = JSON.parse(readFileSync(join(root, "src", "project", "examples.json"), "utf8")) as ExampleList;
const work = mkdtempSync(join(tmpdir(), "webflukt-update-"));
const exampleFiles: Record<string, string[]> = {};
const vendored = new Set<string>();
const results: Record<string, Recording[]> = {};

try {
  for (const { file } of list.examples) {
    const name = basename(file).replace(/\.jsonc?$/, "");
    const out = join(work, name);
    try {
      execFileSync(native, ["run", file, "--out", out, "--all", "--format", "json"], {
        cwd: examplesDir, stdio: ["ignore", "ignore", "pipe"],
      });
    } catch (e) {
      fail(`native Flukt could not run ${file}: ${(e as { stderr?: Buffer }).stderr?.toString().trim() ?? String(e)}`);
    }
    const resolved = JSON.parse(readFileSync(join(out, `${name}.resolved.json`), "utf8")) as Resolved;
    const needed = new Set<string>([file]);
    for (const f of resolved.included_files ?? []) needed.add(f);
    for (const f of resolved.provenance.files ?? []) needed.add(f.file);
    // A vehicle's whole folder, so that its check cases and their references come too.
    const vehicle = resolved.provenance.vehicle?.file;
    if (vehicle) {
      const folder = dirname(vehicle);
      for (const f of filesUnder(join(examplesDir, folder))) needed.add(`${folder}/${f}`);
    }
    for (const f of needed) {
      if (!existsSync(join(examplesDir, f))) fail(`${file} reads ${f}, which is not in ${examplesDir}`);
      vendored.add(f);
    }
    exampleFiles[file] = [...needed].sort();

    const recordings: Recording[] = [];
    for (const output of readdirSync(out).sort()) {
      if (output === `${name}.resolved.json` || output === `${name}.releases.json`) continue;
      if (!output.endsWith(".json")) fail(`${file} writes ${output}; only JSON recordings can be references`);
      // The file has the units by column name; the module gives them as a list, in column order.
      const r = JSON.parse(readFileSync(join(out, output), "utf8")) as Omit<Recording, "units"> & {
        units: Record<string, string>;
      };
      const units = r.columns.map((c) => r.units[c] ?? "");
      recordings.push({ name: r.name, columns: r.columns, units, data: r.data });
    }
    if (recordings.length === 0) fail(`${file} records nothing`);
    results[file] = recordings;
  }

  // vendor/flukt, from scratch.
  rmSync(vendor, { recursive: true, force: true });
  mkdirSync(join(vendor, "schema"), { recursive: true });
  // Emscripten on Windows ends some lines of flukt.js (its wrapper around the module, outside any
  // string) and all of flukt.d.ts with CR LF. They are kept with LF, as Git keeps them, so that
  // the SHA-256 in flukt.json is that of the file in every checkout.
  cpSync(join(web, "flukt.wasm"), join(vendor, "flukt.wasm"));
  for (const f of ["flukt.js", "flukt.d.ts"]) {
    writeFileSync(join(vendor, f), readFileSync(join(web, f), "utf8").replace(/\r\n/g, "\n"));
  }
  const schemas: [string, string[]][] = [
    ["flukt.schema.json", []],
    ["flukt-vehicle.schema.json", ["--vehicle"]],
    ["flukt-group.schema.json", ["--group"]],
  ];
  for (const [f, option] of schemas) {
    execFileSync(native, ["schema", ...option, join(vendor, "schema", f)], { stdio: "ignore" });
  }
  for (const f of [...vendored].sort()) {
    mkdirSync(dirname(join(vendor, "examples", f)), { recursive: true });
    cpSync(join(examplesDir, f), join(vendor, "examples", f));
  }
  writeLicences();
  const files: Record<string, string> = {};
  for (const f of filesUnder(vendor)) files[f] = sha256(join(vendor, f));
  const manifest = {
    $comment: "Written by scripts/update-flukt.ts; do not edit.",
    flukt: { version, revision },
    emscripten: emscriptenVersion(web),
    examples: exampleFiles,
    files,
  };
  writeFileSync(join(vendor, "flukt.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  // tests/reference, from scratch: one file per example, the recordings on one line each.
  rmSync(references, { recursive: true, force: true });
  mkdirSync(references, { recursive: true });
  for (const [file, recordings] of Object.entries(results)) {
    const lines = recordings.map((r) => `    ${JSON.stringify(r)}`).join(",\n");
    const text = `{\n  "flukt": ${JSON.stringify({ version, revision })},\n  "example": ${JSON.stringify(file)},\n  "recordings": [\n${lines}\n  ]\n}\n`;
    writeFileSync(join(references, basename(file).replace(/\.jsonc?$/, ".json")), text);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`Flukt ${version} (${revision}), Emscripten ${emscriptenVersion(web)}`);
console.log(`vendor/flukt: ${Object.keys(exampleFiles).length} examples, ${vendored.size} example files`);
console.log(`tests/reference: ${Object.keys(results).length} examples`);
