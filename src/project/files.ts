// The files of a project: their paths, whether they are text, their kinds, and which one runs
// (design note, section 5).

import { parse, type ParseError } from "jsonc-parser";

/** A file's content: text, or bytes when it is not UTF-8 text. */
export type FileContent = string | Uint8Array;
export type Files = Record<string, FileContent>;

/**
 * A path as projects keep it: relative, with forward slashes, and without empty, "." or ".."
 * parts. Null if the path cannot be one, such as "../x" or "C:/x".
 */
export function cleanPath(path: string): string | null {
  const parts = path.replace(/\\/g, "/").split("/").filter((p) => p !== "" && p !== ".");
  // eslint-disable-next-line no-control-regex
  const bad = (p: string) => p === ".." || /^[A-Za-z]:$/.test(p) || /[\u0000-\u001f]/.test(p);
  if (parts.length === 0 || parts.some(bad)) return null;
  return parts.join("/");
}

/** The folder of a path, "" at the top. */
export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** The last part of a path. */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** `relative` read from `folder`, as Flukt reads the paths a file names. Null if it leaves the
 *  project. */
export function resolvePath(folder: string, relative: string): string | null {
  const parts = folder ? folder.split("/") : [];
  for (const p of relative.replace(/\\/g, "/").split("/")) {
    if (p === "" || p === ".") continue;
    if (p !== "..") parts.push(p);
    else if (parts.pop() === undefined) return null;
  }
  return parts.length > 0 ? parts.join("/") : null;
}

const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();

/** The content of a file read as bytes: its text if it is UTF-8 without NUL characters, else the
 *  bytes themselves. */
export function contentOf(bytes: Uint8Array): FileContent {
  if (bytes.includes(0)) return bytes;
  try {
    return decoder.decode(bytes);
  } catch {
    return bytes;
  }
}

export function bytesOf(content: FileContent): Uint8Array {
  return typeof content === "string" ? encoder.encode(content) : content;
}

export function sizeOf(content: FileContent): number {
  return typeof content === "string" ? encoder.encode(content).length : content.length;
}

/** The text files of a project, which are what Flukt in the browser can read. */
export function textFiles(files: Files): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, content] of Object.entries(files)) if (typeof content === "string") out[path] = content;
  return out;
}

export function sameContent(a: FileContent | undefined, b: FileContent | undefined): boolean {
  if (typeof a === "string" || typeof b === "string" || a === undefined || b === undefined) return a === b;
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function sameFiles(a: Files, b: Files): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && sameContent(a[k], b[k]));
}

export const isJson = (path: string) => /\.jsonc?$/i.test(path);

/** The editor's language for a file. */
export function languageOf(path: string): "json" | "lua" | "plaintext" {
  if (isJson(path)) return "json";
  if (/\.lua$/i.test(path)) return "lua";
  return "plaintext";
}

/** A JSON file's top-level object, read as Flukt reads it (comments allowed), or null. */
function objectOf(text: string): Record<string, unknown> | null {
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: false, disallowComments: false });
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Which of Flukt's schemas a JSON file follows: vehicle and group files say so with "kind". */
export type JsonKind = "configuration" | "vehicle" | "group";

export function jsonKind(text: string): JsonKind {
  // A quick look first: most files have no "kind" at all.
  if (!/"kind"/.test(text)) return "configuration";
  const kind = objectOf(text)?.kind;
  return kind === "vehicle" || kind === "group" ? kind : "configuration";
}

/** The "$schema" a JSON file names for editors, if it names one. */
export function schemaReference(text: string): string | null {
  if (!/"\$schema"/.test(text)) return null;
  const reference = objectOf(text)?.$schema;
  return typeof reference === "string" ? reference : null;
}

/** The paths a configuration includes, as written. */
function includesOf(config: Record<string, unknown>): string[] {
  const include = config.include;
  if (typeof include === "string") return [include];
  return Array.isArray(include) ? include.filter((i): i is string => typeof i === "string") : [];
}

/**
 * The file that Run runs, guessed for files from elsewhere or left without it: a configuration (a
 * JSON file with "format_version" and no "kind") that no other configuration includes, the one
 * nearest the top, then the first by name. Null without a configuration: a data file, a script, a
 * vehicle or a file that is not one yet runs only when the user chooses it.
 */
export function guessMain(files: Files): string | null {
  const paths = Object.keys(files).sort();
  const configs: { path: string; config: Record<string, unknown> }[] = [];
  for (const path of paths) {
    const content = files[path];
    if (!isJson(path) || typeof content !== "string") continue;
    const config = objectOf(content);
    if (config && "format_version" in config && !("kind" in config)) configs.push({ path, config });
  }
  const included = new Set<string>();
  for (const { path, config } of configs) {
    for (const i of includesOf(config)) {
      const target = resolvePath(folderOf(path), i);
      if (target) included.add(target);
    }
  }
  const depth = (p: string) => p.split("/").length;
  const runnable = configs
    .map((c) => c.path)
    .filter((p) => !included.has(p))
    .sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
  return runnable[0] ?? configs[0]?.path ?? null;
}

/** What a folder or zip file may bring into a project. */
export const limits = {
  files: 2000,
  /** Bytes. */
  fileSize: 64 * 1024 * 1024,
  total: 256 * 1024 * 1024,
};

/** Whether a path is left out of projects made from folders and zip files: hidden files and
 *  folders (".git", ".DS_Store"), the Mac's "__MACOSX" and Node's "node_modules". */
export function leftOut(path: string): boolean {
  return path.split("/").some((p) => p.startsWith(".") || p === "__MACOSX" || p === "node_modules");
}

/** A file read from a folder or a zip file. */
export interface FileEntry {
  path: string;
  bytes: Uint8Array;
}

export interface Gathered {
  files: Files;
  /** The folder all the files were in, which is taken off their paths, if there was one. */
  folder: string | null;
  /** Paths left out, and why. */
  skipped: string[];
}

/**
 * The files of a folder or zip file for a project. When every file is in one folder, that folder
 * is taken off the paths. Hidden files are left out, and so is what is beyond the limits.
 */
export function gather(entries: FileEntry[]): Gathered {
  const skipped: string[] = [];
  const kept: FileEntry[] = [];
  let total = 0;
  for (const e of entries) {
    const path = cleanPath(e.path);
    if (!path) {
      skipped.push(`${e.path}: not a path inside the project`);
    } else if (leftOut(path)) {
      // Hidden files are not worth a mention.
    } else if (e.bytes.length > limits.fileSize) {
      skipped.push(`${path}: larger than ${limits.fileSize / 1024 / 1024} MB`);
    } else if (kept.length >= limits.files) {
      skipped.push(`${path}: more than ${limits.files} files`);
    } else if (total + e.bytes.length > limits.total) {
      skipped.push(`${path}: more than ${limits.total / 1024 / 1024} MB in all`);
    } else {
      kept.push({ path, bytes: e.bytes });
      total += e.bytes.length;
    }
  }
  const first = kept[0]?.path.split("/")[0];
  const folder =
    first !== undefined && kept.every((e) => e.path.startsWith(`${first}/`)) ? first : null;
  const files: Files = {};
  for (const e of kept) files[folder ? e.path.slice(folder.length + 1) : e.path] = contentOf(e.bytes);
  return { files, folder, skipped };
}
