// The examples from Flukt, with the files each one reads (vendor/flukt, made by
// scripts/update-flukt.ts). Each file is a chunk of its own, fetched when an example opens.

import type { Project } from "../engine/types";
import manifest from "../../vendor/flukt/flukt.json";
import list from "./examples.json";

export interface Example {
  file: string;
  title: string;
  /** The columns plotted first. */
  x: string;
  y: string;
}

export const examples: Example[] = list.examples;

const prefix = "../../vendor/flukt/examples/";
const sources = import.meta.glob<string>("../../vendor/flukt/examples/**/*", {
  query: "?raw",
  import: "default",
});

/** The example's main file and every file it reads, by the paths the configuration uses. */
export async function loadExample(file: string): Promise<Project> {
  const paths = (manifest.examples as Record<string, string[] | undefined>)[file];
  if (!paths) throw new Error(`there is no example ${file}`);
  const entries = await Promise.all(
    paths.map(async (path) => {
      const load = sources[prefix + path];
      if (!load) throw new Error(`the example file ${path} is missing from the build`);
      return [path, await load()] as const;
    }),
  );
  return { main: file, files: Object.fromEntries(entries) };
}

/** The "description" at the top of a configuration, if it has one. */
export function descriptionOf(text: string): string {
  return /"description"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text)?.[1] ?? "";
}
