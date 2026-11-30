// The order and labels of the file tabs above the editor.

/** The order of the tabs: the file Run runs, then the others, those nearer the top first. */
export function tabOrder(paths: string[], main: string): string[] {
  const depth = (p: string) => p.split("/").length;
  return [...paths].sort((a, b) =>
    a === main ? -1 : b === main ? 1 : depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0),
  );
}

/** Each file's label: its name, with as many of its folders as tell it from the others. */
export function tabLabels(paths: string[]): Map<string, string> {
  const labels = new Map<string, string>();
  const split = paths.map((p) => p.split("/"));
  const ending = (parts: string[], n: number) => parts.slice(-n).join("/");
  for (const parts of split) {
    let n = 1;
    while (n < parts.length && split.some((q) => q !== parts && ending(q, n) === ending(parts, n))) ++n;
    labels.set(parts.join("/"), ending(parts, n));
  }
  return labels;
}
