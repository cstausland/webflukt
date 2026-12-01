// Copies the data files WebFlukt hosts into public/data/, and writes the catalogue of Flukt's data
// files, src/project/datafiles.json (design note, section 6).
//
//   npm run update-data -- <Flukt folder> [<name>...] [--native <flukt executable>]
//
// Flukt's own "flukt download" lists the files Flukt can use and fetches them from their
// publishers, checking that they can be read. Of those, WebFlukt hosts the ones of `hosted`
// below, unmodified (design question 8). Without names, it fetches all of them; with names, such
// as "eop", only those, keeping the others as they are. The rest are listed in the catalogue
// with where to get them, and the user adds them to a project.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataFolder = join(root, "public", "data");
const catalogueFile = join(root, "src", "project", "datafiles.json");

/** What WebFlukt hosts, by the name "flukt download" gives it, with its publisher and terms. */
const hosted: Record<string, { publisher: string; terms: string }> = {
  de440s: {
    publisher: "NASA/JPL, as NAIF distributes it",
    terms:
      "An unmodified copy of NAIF's file. NAIF allows copies of the kernels it distributes as long as they are not modified (https://naif.jpl.nasa.gov/naif/rules.html).",
  },
  moon: {
    publisher: "NASA/JPL, as NAIF distributes it",
    terms:
      "An unmodified copy of NAIF's file. NAIF allows copies of the kernels it distributes as long as they are not modified (https://naif.jpl.nasa.gov/naif/rules.html).",
  },
  eop: {
    publisher: "IERS Rapid Service/Prediction Centre (US Naval Observatory), as the IERS distributes it",
    terms:
      "A copy taken when this version of WebFlukt was made; its predictions age until the next. A work of the US Government; the IERS publishes no terms of use for it.",
  },
};

export interface CatalogueEntry {
  /** The name "flukt download" gives it. */
  key: string;
  /** The file's name, as configurations name it. */
  name: string;
  description: string;
  /** Where its publisher has it. */
  url: string;
  /** For the files WebFlukt hosts: its copy. */
  hosted: { publisher: string; terms: string; size: number; sha256: string; copied: string } | null;
}

function fail(message: string): never {
  console.error(`update-data: ${message}`);
  process.exit(1);
}

function parseArguments(args: string[]) {
  let flukt: string | undefined;
  let native: string | undefined;
  const names: string[] = [];
  for (let i = 0; i < args.length; ++i) {
    const a = args[i] ?? "";
    if (a === "--native") {
      native = args[++i];
      if (native === undefined) fail("--native needs a value");
    } else if (a.startsWith("--")) {
      fail(`unknown option ${a}`);
    } else if (flukt === undefined) {
      flukt = resolve(a);
    } else {
      names.push(a);
    }
  }
  if (flukt === undefined) fail("usage: npm run update-data -- <Flukt folder> [<name>...] [--native <flukt executable>]");
  const exe = process.platform === "win32" ? "flukt.exe" : "flukt";
  return { native: native ? resolve(native) : join(flukt, "build", "clang", "apps", exe), names };
}

/** The data files "flukt download" lists: name, description and address. */
function fluktCatalogue(native: string): { key: string; description: string; url: string }[] {
  const lines = execFileSync(native, ["download"], { encoding: "utf8" }).split(/\r?\n/);
  const out: { key: string; description: string; url: string }[] = [];
  for (let i = 0; i + 1 < lines.length; ++i) {
    const entry = /^ {2}(\S+)\s+(.+)$/.exec(lines[i] ?? "");
    const url = /^\s+(https?:\/\/\S+)$/.exec(lines[i + 1] ?? "");
    if (entry && url) out.push({ key: entry[1]!, description: entry[2]!.trim(), url: url[1]! });
  }
  if (out.length === 0) fail(`"${native} download" listed no data files`);
  return out;
}

const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const nameOf = (url: string) => decodeURIComponent(url.slice(url.lastIndexOf("/") + 1));

const { native, names } = parseArguments(process.argv.slice(2));
if (!existsSync(native)) fail(`${native} is missing; build Flukt natively first`);
const listed = fluktCatalogue(native);
for (const key of Object.keys(hosted)) {
  if (!listed.some((l) => l.key === key)) fail(`"flukt download" no longer lists ${key}`);
}
const fetchNow = names.length > 0 ? names : Object.keys(hosted);
for (const key of fetchNow) if (!(key in hosted)) fail(`${key} is not one of the files WebFlukt hosts (${Object.keys(hosted).join(", ")})`);

const before = existsSync(catalogueFile)
  ? (JSON.parse(readFileSync(catalogueFile, "utf8")) as { files: CatalogueEntry[] }).files
  : [];
const today = new Date().toISOString().slice(0, 10);
const work = mkdtempSync(join(tmpdir(), "webflukt-data-"));
try {
  // Flukt fetches the files and checks that it can read them.
  execFileSync(native, ["download", ...fetchNow, "--to", work], { stdio: "inherit" });
  mkdirSync(dataFolder, { recursive: true });
  for (const key of fetchNow) {
    const name = nameOf(listed.find((l) => l.key === key)!.url);
    copyFileSync(join(work, name), join(dataFolder, name));
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

const files: CatalogueEntry[] = listed.map(({ key, description, url }) => {
  const name = nameOf(url);
  const terms = hosted[key];
  const path = join(dataFolder, name);
  if (!terms || !existsSync(path)) return { key, name, description, url, hosted: null };
  const copied = fetchNow.includes(key) ? today : (before.find((b) => b.key === key)?.hosted?.copied ?? today);
  return { key, name, description, url, hosted: { ...terms, size: statSync(path).size, sha256: sha256(path), copied } };
});
const catalogue = {
  $comment: "Written by scripts/update-data.ts from \"flukt download\"; do not edit.",
  files,
};
writeFileSync(catalogueFile, `${JSON.stringify(catalogue, null, 2)}\n`);
for (const f of files) {
  console.log(`${f.name.padEnd(36)} ${f.hosted ? `hosted, ${(f.hosted.size / 1e6).toFixed(1)} MB, copied ${f.hosted.copied}` : "not hosted"}`);
}
