// Monaco, the editor of VS Code, set up for Flukt's files: its workers come from this site, and
// Flukt's JSON schemas check and complete what is typed. Comments are allowed, trailing commas
// are not, as in Flukt.

import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import configurationSchema from "../../vendor/flukt/schema/flukt.schema.json";

(globalThis as { MonacoEnvironment?: monaco.Environment }).MonacoEnvironment = {
  getWorker: (_id: string, label: string) => (label === "json" ? new JsonWorker() : new EditorWorker()),
};

monaco.json.jsonDefaults.setDiagnosticsOptions({
  validate: true,
  allowComments: true,
  trailingCommas: "error",
  // The schemas are given here; nothing is fetched from elsewhere.
  enableSchemaRequest: false,
  schemas: [
    {
      uri: "webflukt://schema/flukt.schema.json",
      fileMatch: ["*"],
      schema: configurationSchema,
    },
  ],
});

/** The editor's address of a project file. */
export function fileUri(path: string): monaco.Uri {
  return monaco.Uri.from({ scheme: "file", path: `/project/${path}` });
}

export { monaco };
