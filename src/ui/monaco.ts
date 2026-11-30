// Monaco, the editor of VS Code, set up for Flukt's files: its workers come from this site, and
// Flukt's JSON schemas check and complete what is typed. Comments are allowed, trailing commas
// are not, as in Flukt. Variable names inside strings, which the schemas cannot know, are
// completed and explained from Flukt's variables (design note, section 4.1).

import { getLocation } from "jsonc-parser";
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import groupSchema from "../../vendor/flukt/schema/flukt-group.schema.json";
import vehicleSchema from "../../vendor/flukt/schema/flukt-vehicle.schema.json";
import configurationSchema from "../../vendor/flukt/schema/flukt.schema.json";
import type { JsonKind } from "../project/files";
import type { Part } from "./variables";

(globalThis as { MonacoEnvironment?: monaco.Environment }).MonacoEnvironment = {
  getWorker: (_id: string, label: string) => (label === "json" ? new JsonWorker() : new EditorWorker()),
};

const schemas: Record<JsonKind, object> = {
  configuration: configurationSchema,
  vehicle: vehicleSchema,
  group: groupSchema,
};
const schemaFiles: Record<JsonKind, string> = {
  configuration: "flukt.schema.json",
  vehicle: "flukt-vehicle.schema.json",
  group: "flukt-group.schema.json",
};

let schemaKey = "";

/** A JSON file of the project in the editor: its address (fileUri), its kind, and the "$schema"
 *  it names, if any. */
export interface SchemaUse {
  uri: string;
  kind: JsonKind;
  reference: string | null;
}

/**
 * Which of Flukt's schemas checks each JSON file of the project, by the file's kind: vehicle and
 * group files say so with "kind", and the rest are configurations or parts of one.
 *
 * Monaco checks a file that names a "$schema" against that schema alone, and fetches nothing
 * here. So the file's schema is also given under the address its "$schema" names, such as
 * "../../../schema/flukt-vehicle.schema.json" read from where the file is.
 */
export function setSchemaUses(uses: SchemaUse[]): void {
  const key = JSON.stringify(uses);
  if (key === schemaKey) return;
  schemaKey = key;
  const named = new Map<string, JsonKind>();
  for (const use of uses) {
    if (use.reference === null) continue;
    try {
      named.set(new URL(use.reference, use.uri).href, use.kind);
    } catch {
      // Not an address; Monaco says so.
    }
  }
  monaco.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: true,
    trailingCommas: "error",
    // The schemas are given here; nothing is fetched from elsewhere.
    enableSchemaRequest: false,
    schemas: [
      ...(Object.keys(schemas) as JsonKind[]).map((kind) => ({
        uri: `webflukt://schema/${schemaFiles[kind]}`,
        fileMatch: uses.filter((u) => u.kind === kind).map((u) => u.uri),
        schema: schemas[kind],
      })),
      ...[...named].map(([uri, kind]) => ({ uri, schema: schemas[kind] })),
    ],
  });
}

setSchemaUses([]);

/** The variables the editor completes and explains: Flukt's built-in ones and the model's. */
let vocabulary = new Map<string, Part>();

export function setVocabulary(parts: Map<string, Part>): void {
  vocabulary = parts;
}

const nameCharacter = /[A-Za-z0-9_.]/;

/** The name around a column of a line (columns from 1), with where it starts and ends. */
function nameAt(line: string, column: number): { name: string; start: number; end: number } {
  let start = column - 1;
  while (start > 0 && nameCharacter.test(line[start - 1]!)) --start;
  let end = column - 1;
  while (end < line.length && nameCharacter.test(line[end]!)) ++end;
  return { name: line.slice(start, end), start: start + 1, end: end + 1 };
}

/** Whether a position is inside a string of the configuration: a value, or with `keys` a key. */
function inString(model: monaco.editor.ITextModel, position: monaco.Position, keys: boolean): boolean {
  const location = getLocation(model.getValue(), model.getOffsetAt(position));
  const node = location.previousNode;
  return node?.type === "string" && (keys || !location.isAtPropertyKey);
}

function describe(part: Part): string {
  return part.unit ? `${part.name} [${part.unit}]` : part.name;
}

monaco.languages.registerCompletionItemProvider("json", {
  triggerCharacters: ['"', "."],
  provideCompletionItems(model, position) {
    if (!inString(model, position, false)) return { suggestions: [] };
    const { start, end } = nameAt(model.getLineContent(position.lineNumber), position.column);
    const range = new monaco.Range(position.lineNumber, start, position.lineNumber, end);
    const suggestions = [...vocabulary.values()].map((p) => ({
      label: p.name,
      kind: monaco.languages.CompletionItemKind.Variable,
      detail: p.unit ? `[${p.unit}]` : "",
      documentation: p.description,
      insertText: p.name,
      range,
    }));
    return { suggestions };
  },
});

monaco.languages.registerHoverProvider("json", {
  provideHover(model, position) {
    if (!inString(model, position, true)) return null;
    const { name, start, end } = nameAt(model.getLineContent(position.lineNumber), position.column);
    const part = vocabulary.get(name);
    if (!part) return null;
    return {
      range: new monaco.Range(position.lineNumber, start, position.lineNumber, end),
      contents: [{ value: `**${describe(part)}**` }, { value: part.description || "No description." }],
    };
  },
});

/** The editor's address of a project's file. `scope` is new each time a project opens, so that
 *  the files of different projects, or of one opened twice, never share an editor model. */
export function fileUri(scope: number, path: string): monaco.Uri {
  return monaco.Uri.from({ scheme: "file", path: `/project-${scope}/${path}` });
}

/** Whether an editor model belongs to a scope of fileUri. */
export function inScope(uri: monaco.Uri, scope: number): boolean {
  return uri.scheme === "file" && uri.path.startsWith(`/project-${scope}/`);
}

export { monaco };
