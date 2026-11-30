// Variables as the Outputs panel lists them: vectors, quaternions and matrices as their parts,
// grouped by the first part of their names.

import type { VariableInfo } from "../engine/types";

/** One plottable value: a scalar variable, or one part of a larger one. */
export interface Part {
  name: string;
  unit: string;
  description: string;
  origin: VariableInfo["origin"];
}

const partNames: Record<VariableInfo["shape"], string[]> = {
  scalar: [],
  vector: ["x", "y", "z"],
  quaternion: ["w", "x", "y", "z"],
  matrix: ["xx", "xy", "xz", "yx", "yy", "yz", "zx", "zy", "zz"],
};

/** The plottable parts of a variable, named as recorders name their columns. */
export function partsOf(v: VariableInfo): Part[] {
  const names = partNames[v.shape];
  if (names.length === 0) return [{ name: v.name, unit: v.unit, description: v.description, origin: v.origin }];
  return names.map((p) => ({
    name: `${v.name}.${p}`,
    unit: v.unit,
    description: v.description ? `${v.description} (${p})` : `(${p})`,
    origin: v.origin,
  }));
}

/** The group of a variable: the part of its name before the first dot, or "" for none. */
export function groupOf(name: string): string {
  const dot = name.indexOf(".");
  return dot < 0 ? "" : name.slice(0, dot);
}

export interface Group {
  name: string;
  parts: Part[];
}

/** The parts of the variables, in groups ordered by name, the configuration's own first. A name
 *  without a dot goes with the names it begins, if there are any: "time" with "time.day". */
export function grouped(variables: VariableInfo[]): Group[] {
  const prefixes = new Set(variables.map((v) => groupOf(v.name)));
  const groups = new Map<string, Part[]>();
  for (const v of variables) {
    const g = prefixes.has(v.name) ? v.name : groupOf(v.name);
    const list = groups.get(g) ?? [];
    list.push(...partsOf(v));
    groups.set(g, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
    .map(([name, parts]) => ({ name, parts }));
}

/** Every part of the variables, by name. */
export function partIndex(variables: VariableInfo[]): Map<string, Part> {
  const index = new Map<string, Part>();
  for (const v of variables) for (const p of partsOf(v)) index.set(p.name, p);
  return index;
}
