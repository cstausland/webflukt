// Flukt's data files in a project: which ones its configurations name, and which of those
// WebFlukt hosts (design note, section 6). The catalogue is written by scripts/update-data.ts.

import { visit } from "jsonc-parser";
import catalogue from "./datafiles.json";
import { folderOf, isJson, resolvePath, type Files } from "./files";

export interface DataFile {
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

export const dataFiles: DataFile[] = catalogue.files;

const byName = new Map(dataFiles.map((f) => [f.name, f]));

/** A data file a configuration names but the project lacks: the file, and the path Flukt looks
 *  for it under (the name read from the folder of the file that names it). */
export interface DataNeed {
  file: DataFile;
  path: string;
}

/**
 * The data files the project's JSON files name, by their names alone as with "flukt download",
 * that the project does not have. Natively Flukt looks for such a file next to the configuration
 * and then in the data folder (FLUKT_DATA); here the app gives it where Flukt looks first.
 */
export function dataNeeds(files: Files): DataNeed[] {
  const needs = new Map<string, DataNeed>();
  for (const [path, content] of Object.entries(files)) {
    if (typeof content !== "string" || !isJson(path)) continue;
    // A quick look first: most files name none.
    if (!dataFiles.some((f) => content.includes(f.name))) continue;
    visit(
      content,
      {
        onLiteralValue(value: unknown) {
          const file = typeof value === "string" ? byName.get(value) : undefined;
          if (!file) return;
          const where = resolvePath(folderOf(path), file.name);
          if (where && !(where in files) && !needs.has(where)) needs.set(where, { file, path: where });
        },
      },
      { allowTrailingComma: false, disallowComments: false },
    );
  }
  return [...needs.values()];
}
