// Projects as zip files: written with every file inside a folder named after the project, read
// back from any zip file (design note, section 5).

import { unzipSync, zipSync, type Zippable } from "fflate";
import { bytesOf, type FileEntry, type Files } from "./files";
import { safeFileName } from "./project";

/** A zip file of the project's files, in a folder named after the project. */
export function zipProject(name: string, files: Files): Uint8Array {
  const folder = safeFileName(name);
  const entries: Zippable = {};
  for (const path of Object.keys(files).sort()) entries[`${folder}/${path}`] = bytesOf(files[path]!);
  return zipSync(entries, { level: 6 });
}

/** The files of a zip file, by their paths inside it. Folders are left out. */
export function unzipFiles(data: Uint8Array): FileEntry[] {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data, { filter: (f) => !f.name.endsWith("/") });
  } catch (e) {
    throw new Error(`this is not a zip file that can be read (${e instanceof Error ? e.message : String(e)})`, { cause: e });
  }
  return Object.entries(entries).map(([path, bytes]) => ({ path, bytes }));
}

/** Whether a file is a zip file: by its name, and by its start, "PK\3\4" ("PK\5\6" if empty). */
export function isZip(name: string, bytes: Uint8Array): boolean {
  return /\.zip$/i.test(name) && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5);
}
