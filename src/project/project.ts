// A project as the app keeps it: its files, and how the app last showed it (design note,
// section 5). The files stay plain Flukt files; what the app adds is kept beside them.

import type { Files } from "./files";

/** A chart as a project keeps it. */
export interface ChartView {
  x: string;
  ys: string[];
}

/** How the app showed a project: its charts and chosen units, and the file in the editor. */
export interface ProjectView {
  charts: ChartView[];
  units: Record<string, string>;
  file?: string;
}

/** What the list of projects shows of each. */
export interface ProjectInfo {
  id: string;
  name: string;
  /** For the copy of one of Flukt's examples: the example's file. */
  example?: string;
  /** For an example's copy: whether its files differ from Flukt's. */
  changed?: boolean;
  /** The file Run runs. */
  main: string;
  /** When it was last changed, in milliseconds since 1970. */
  modified: number;
  view: ProjectView | null;
}

export interface StoredProject extends ProjectInfo {
  files: Files;
}

/** A project's description without its files. */
export function infoOf(project: StoredProject): ProjectInfo {
  const info: ProjectInfo & { files?: Files } = { ...project };
  delete info.files;
  return info;
}

const examplePrefix = "example:";

/** The id of an example's copy. */
export const exampleId = (file: string) => `${examplePrefix}${file}`;

/** The example an id is the copy of, if it is one. */
export const exampleOf = (id: string): string | null =>
  id.startsWith(examplePrefix) ? id.slice(examplePrefix.length) : null;

/** A new id for a project of the user's own. */
export function newProjectId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** `name`, or with " (2)", " (3)" and so on when a project has it already. */
export function freeName(name: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  if (!names.has(name)) return name;
  for (let n = 2; ; ++n) if (!names.has(`${name} (${n})`)) return `${name} (${n})`;
}

/** A name as a file or folder may have it on any system. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[\s.]+|[\s.]+$/g, "");
  return safe || "project";
}
