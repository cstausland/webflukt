// Where an error is in the text: from the place Flukt gives with it (a JSON pointer, or a line
// and a column), as a range for the editor to mark.

import { parseTree, type Node } from "jsonc-parser";
import type { ErrorPlace } from "../engine/types";

/** A range of text, with lines and columns counted from 1, as Monaco counts them. */
export interface TextRange {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

/** The segments of a JSON pointer (RFC 6901). */
export function pointerSegments(pointer: string): string[] {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function position(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let i = 0; i < offset && i < text.length; ++i) {
    if (text[i] === "\n") {
      ++line;
      start = i + 1;
    }
  }
  return { line, column: offset - start + 1 };
}

function rangeOfNode(text: string, node: Node): TextRange {
  const start = position(text, node.offset);
  // A long value is marked on its first line only.
  const end = position(text, node.offset + node.length);
  return end.line === start.line
    ? { startLine: start.line, startColumn: start.column, endLine: end.line, endColumn: end.column }
    : { startLine: start.line, startColumn: start.column, endLine: start.line, endColumn: start.column + 1 };
}

/**
 * The node a pointer names, as far as the text holds it: the key of a property (short, and where
 * the eye looks), or an element of an array. Null for the whole configuration.
 */
export function nodeAt(root: Node, pointer: string): Node | null {
  let node: Node | undefined = root;
  let marked: Node | null = null;
  for (const segment of pointerSegments(pointer)) {
    if (node?.type === "object") {
      const property: Node | undefined = node.children?.find((p) => p.children?.[0]?.value === segment);
      if (!property) break;
      marked = property.children?.[0] ?? null;
      node = property.children?.[1];
    } else if (node?.type === "array" && /^\d+$/.test(segment)) {
      const element: Node | undefined = node.children?.[Number(segment)];
      if (!element) break;
      marked = element;
      node = element;
    } else {
      break;
    }
  }
  return marked;
}

/** Where to mark an error in the text, or null if it has no place there. */
export function rangeOf(text: string, place: ErrorPlace): TextRange | null {
  if (place.line !== undefined && place.column !== undefined) {
    const line = Math.max(1, place.line);
    const column = Math.max(1, place.column);
    return { startLine: line, startColumn: column, endLine: line, endColumn: column + 1 };
  }
  if (place.pointer === undefined || place.pointer === "") return null;
  const root = parseTree(text, [], { allowTrailingComma: false, disallowComments: false });
  if (!root) return null;
  const node = nodeAt(root, place.pointer);
  return node ? rangeOfNode(text, node) : null;
}
