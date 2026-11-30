// The app's own recorder (design note, section 4.2). A recording holds only what a recorder
// records, so the app adds a recorder of the variables being plotted to the configuration it
// runs. The user's text is not changed; copyRecorderInto writes it in when asked.

import { applyEdits, modify, parse, type ParseError } from "jsonc-parser";

/** The name of the app's recorder, unless the configuration already has one by that name. */
export const appRecorderName = "webflukt";

type Json = Record<string, unknown>;

function isObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The configuration as an object, or null if the text is not valid JSON with comments. */
export function parseConfiguration(text: string): Json | null {
  const errors: ParseError[] = [];
  const value: unknown = parse(text, errors, { allowTrailingComma: false, disallowComments: false });
  return errors.length === 0 && isObject(value) ? value : null;
}

/** A recorder name the configuration's setup does not use yet. */
export function freeRecorderName(config: Json): string {
  const setup = config.setup;
  const record = isObject(setup) && isObject(setup.record) ? setup.record : {};
  let name = appRecorderName;
  for (let n = 2; name in record; ++n) name = `${appRecorderName}_${n}`;
  return name;
}

/**
 * The configuration with the app's recorder added to its setup: every step, the variables given,
 * in SI units. Without "every", a recorder samples at every step and changes nothing about the
 * steps. Returns null if the text is not valid JSON with comments.
 */
export function withAppRecorder(text: string, variables: string[]): { config: Json; recorder: string } | null {
  const config = parseConfiguration(text);
  if (!config) return null;
  const recorder = freeRecorderName(config);
  const setup = isObject(config.setup) ? { ...config.setup } : {};
  const record = isObject(setup.record) ? { ...setup.record } : {};
  record[recorder] = { variables };
  setup.record = record;
  return { config: { ...config, setup }, recorder };
}

/** The text with the recorder written into its setup, keeping its comments and layout. */
export function copyRecorderInto(text: string, variables: string[], name: string): string {
  const edits = modify(text, ["setup", "record", name], { variables }, {
    formattingOptions: { insertSpaces: true, tabSize: 2, eol: "\n" },
  });
  return applyEdits(text, edits);
}
