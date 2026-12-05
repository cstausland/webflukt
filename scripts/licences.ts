// The licences page, licences.html: WebFlukt's own licence, Flukt's and those of the code and
// data from others in Flukt (vendor/flukt/licences/, from scripts/update-flukt.ts), the terms of
// the data files the site hosts (src/project/datafiles.json, from scripts/update-data.ts), and the
// licences of the packages the app is built from (node_modules). vite.config.ts makes the page.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export interface Licence {
  name: string;
  version: string;
  licence: string;
  source: string;
  /** The licence's text, where it has one of its own. */
  text: string | null;
  /** Further notices that come with it, such as those of code inside a package. */
  notices?: string;
  /** The citation it asks for, if any. */
  citation?: string;
}

export interface Licences {
  webflukt: Licence;
  flukt: Licence;
  /** The code and data from others in Flukt. */
  inFlukt: Licence[];
  /** The data files the site hosts. */
  data: Licence[];
  /** The packages from npm in the app, by name. */
  packages: Licence[];
}

interface PackageJson {
  name: string;
  version: string;
  license?: string;
  repository?: string | { url?: string };
  homepage?: string;
  dependencies?: Record<string, string>;
}

/**
 * The citations that the code and data from others in Flukt ask for, by their folder in Flukt's
 * third_party. Flukt's list names IGRF's but does not give it. This is the reference that IAGA's
 * and NOAA's IGRF pages give (checked 2 December 2026); neither gives one of IGRF-14's own.
 */
const citations: Record<string, string> = {
  geomag:
    "Alken, P., Thébault, E., Beggan, C. D., et al. (2021). International Geomagnetic Reference Field: the thirteenth generation. Earth, Planets and Space 73, 49 (https://doi.org/10.1186/s40623-020-01288-x); and the IGRF-14 release, IAGA Working Group V-MOD, 2024 (https://www.ncei.noaa.gov/products/international-geomagnetic-reference-field)",
};

const readJson = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;

/** A folder's licence text: its LICENSE, LICENCE or COPYING file. */
function licenceIn(folder: string): string | null {
  const file = readdirSync(folder).find((f) => /^(licen[cs]e|copying)(\.(md|txt|mit))?$/i.test(f));
  return file ? readFileSync(join(folder, file), "utf8").replace(/\r\n/g, "\n").trim() : null;
}

function sourceOf(p: PackageJson): string {
  const url = typeof p.repository === "string" ? p.repository : p.repository?.url;
  if (!url) return p.homepage ?? `https://www.npmjs.com/package/${p.name}`;
  return url
    .replace(/^git\+/, "")
    .replace(/\.git$/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^github:/, "https://github.com/");
}

/** The folder of an installed package, as Node.js finds it from `from`. */
function packageFolder(root: string, name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dir === root || dirname(dir) === dir) break;
  }
  throw new Error(`the package ${name} is not installed; run npm install`);
}

/** The packages the app depends on, and those they depend on in turn. */
export function dependencyFolders(root: string): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (folder: string) => {
    const p = readJson<PackageJson>(join(folder, "package.json"));
    for (const name of Object.keys(p.dependencies ?? {})) {
      if (found.has(name)) continue;
      const dir = packageFolder(root, name, folder);
      found.set(name, dir);
      visit(dir);
    }
  };
  visit(root);
  return found;
}

export function collectLicences(root: string): Licences {
  const own = readJson<PackageJson>(join(root, "package.json"));
  const fluktFolder = join(root, "vendor", "flukt");
  const manifest = readJson<{ flukt: { version: string; revision: string } }>(join(fluktFolder, "flukt.json"));
  const list = readJson<{
    flukt: { licence: string; file: string };
    components: { folder: string; name: string; version: string; source: string; licence: string; file: string | null }[];
  }>(join(fluktFolder, "licences", "licences.json"));
  const text = (file: string | null) =>
    file ? readFileSync(join(fluktFolder, "licences", file), "utf8").replace(/\r\n/g, "\n").trim() : null;

  const packages = [...dependencyFolders(root)]
    .map(([name, folder]): Licence => {
      const p = readJson<PackageJson>(join(folder, "package.json"));
      const notices = join(folder, "ThirdPartyNotices.txt");
      return {
        name,
        version: p.version,
        licence: p.license ?? "see its text",
        source: sourceOf(p),
        text: licenceIn(folder),
        ...(existsSync(notices) ? { notices: readFileSync(notices, "utf8").replace(/\r\n/g, "\n").trim() } : {}),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const catalogue = readJson<{
    files: { name: string; description: string; url: string; hosted: { publisher: string; terms: string; copied: string } | null }[];
  }>(join(root, "src", "project", "datafiles.json"));
  const data = catalogue.files.flatMap((f): Licence[] =>
    f.hosted
      ? [{ name: f.name, version: `copied ${f.hosted.copied}`, licence: `${f.description}. ${f.hosted.publisher}`, source: f.url, text: f.hosted.terms }]
      : [],
  );

  return {
    data,
    webflukt: {
      name: "WebFlukt",
      version: own.version,
      licence: own.license ?? "MIT",
      source: "https://github.com/cstausland/webflukt",
      text: licenceIn(root),
    },
    flukt: {
      name: "Flukt",
      version: `${manifest.flukt.version} (${manifest.flukt.revision})`,
      licence: list.flukt.licence,
      // Flukt's public repository.
      source: "https://github.com/cstausland/flukt",
      text: text(list.flukt.file),
    },
    inFlukt: list.components.map((c) => ({
      name: c.name.replace(/`/g, ""),
      version: c.version,
      licence: c.licence,
      source: c.source.replace(/`/g, ""),
      text: text(c.file),
      ...(citations[c.folder] ? { citation: citations[c.folder] } : {}),
    })),
    packages,
  };
}

const escape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The addresses in a text as links. */
function linked(s: string): string {
  return escape(s).replace(/https?:\/\/[^\s;,)]+/g, (url) => `<a href="${url}">${url}</a>`);
}

let counter = 0;

function entry(l: Licence): string {
  const id = `l${++counter}`;
  return `<section id="${id}">
<h3>${escape(l.name)}${l.version ? ` <span class="version">${escape(l.version)}</span>` : ""}</h3>
<p><span class="licence">${escape(l.licence)}</span> · ${linked(l.source)}</p>
${l.citation ? `<p class="citation">Cite: ${linked(l.citation)}</p>` : ""}
${l.text ? `<pre tabindex="0">${escape(l.text)}</pre>` : ""}
${l.notices ? `<details><summary>Notices of the code from others inside ${escape(l.name)}</summary><pre tabindex="0">${escape(l.notices)}</pre></details>` : ""}
</section>`;
}

/** The licences page, a page of its own without scripts. */
export function licencesPage(l: Licences, options: { noIndex?: boolean } = {}): string {
  counter = 0;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
${options.noIndex ? '<meta name="robots" content="noindex, nofollow">\n' : ""}<title>WebFlukt licences</title>
<style>
:root { color-scheme: light dark; --bg: #fff; --text: #1d2330; --muted: #5b6475; --line: #d9dde4; --panel: #f6f7f9; --accent: #1f5fbf;
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
@media (prefers-color-scheme: dark) { :root { --bg: #15181e; --text: #e4e7ec; --muted: #9aa3b2; --line: #313744; --panel: #1c2028; --accent: #8ab8ff; } }
body { margin: 0; background: var(--bg); color: var(--text); }
main { max-width: 52rem; margin: 0 auto; padding: 1.5rem 16px 3rem; }
h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
h2 { font-size: 1.25rem; margin: 2.2rem 0 0.4rem; border-bottom: 1px solid var(--line); padding-bottom: 0.3rem; }
h3 { font-size: 1.05rem; margin: 1.4rem 0 0.2rem; }
.version, .licence { color: var(--muted); font-weight: normal; }
a { color: var(--accent); overflow-wrap: anywhere; }
p { margin: 0.3rem 0; }
pre { background: var(--panel); border: 1px solid var(--line); border-radius: 4px; padding: 0.6rem 0.8rem; font-size: 12.5px;
  white-space: pre-wrap; overflow-wrap: anywhere; max-height: 24rem; overflow: auto; }
summary { cursor: pointer; color: var(--muted); }
</style>
</head>
<body>
<main>
<h1>Licences</h1>
<p>WebFlukt is free software under the ${escape(l.webflukt.licence)} licence. It runs Flukt, compiled to WebAssembly, which holds code and data from others, and it is built from the packages listed below. This page gives each one's licence.</p>
<h2>WebFlukt</h2>
${entry(l.webflukt)}
<h2>Flukt</h2>
${entry(l.flukt)}
<p>The Flukt logo and icon that WebFlukt shows are Flukt's. Flukt's licence does not cover its name and logo: they may be used unaltered to refer to Flukt (<a href="https://github.com/cstausland/flukt/blob/main/brand/README.md">brand/README.md</a> in Flukt).</p>
<p>Flukt in WebFlukt holds this code and data from others:</p>
${l.inFlukt.map(entry).join("\n")}
<h2>Data files</h2>
<p>The site hosts copies of these data files for Flukt. The app fetches one only when a configuration names it.</p>
${l.data.map(entry).join("\n")}
<h2>Packages</h2>
<p>The app is built from these packages, and those they need.</p>
${l.packages.map(entry).join("\n")}
</main>
</body>
</html>
`;
}
