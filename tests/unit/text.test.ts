// The app's recorder in a configuration's text, and the places of errors in it.

import { expect, test } from "vitest";
import { copyRecorderInto, freeRecorderName, parseConfiguration, withAppRecorder } from "../../src/engine/recorder";
import { pointerSegments, rangeOf } from "../../src/ui/places";

const text = `// A comment
{
  "format_version": 1,
  "setup": {
    // The world
    "models": { "gravity": { "type": "constant" } },
    "record": { "track": { "variables": ["time"] } }
  },
  "phases": [ { "name": "up", "at_start": { "vehicle.mass": 3 } } ]
}
`;

test("the app's recorder is added to a copy, beside the configuration's own", () => {
  const added = withAppRecorder(text, ["time", "geo.altitude"]);
  expect(added?.recorder).toBe("webflukt");
  expect(added?.config).toMatchObject({
    setup: { record: { track: { variables: ["time"] }, webflukt: { variables: ["time", "geo.altitude"] } } },
  });
  expect(withAppRecorder("{}", ["time"])?.config).toEqual({ setup: { record: { webflukt: { variables: ["time"] } } } });
  // Not over one of the configuration's own.
  expect(freeRecorderName({ setup: { record: { webflukt: {}, webflukt_2: {} } } })).toBe("webflukt_3");
  // Text that is not JSON with comments is left to Flukt to report.
  expect(withAppRecorder('{"a": 1,}', ["time"])).toBeNull();
  expect(parseConfiguration("[1]")).toBeNull();
});

test("copying the recorder into the text keeps its comments", () => {
  const copied = copyRecorderInto(text, ["time", "geo.altitude"], "webflukt");
  expect(copied).toContain("// A comment");
  expect(copied).toContain("// The world");
  expect(parseConfiguration(copied)).toMatchObject({
    setup: { record: { track: { variables: ["time"] }, webflukt: { variables: ["time", "geo.altitude"] } } },
  });
});

test("an error's place becomes a range in the text", () => {
  expect(pointerSegments("/phases/0/at_start/vehicle.mass")).toEqual(["phases", "0", "at_start", "vehicle.mass"]);
  expect(pointerSegments("/a~1b/c~0d")).toEqual(["a/b", "c~d"]);
  // The key of the property the pointer names.
  expect(rangeOf(text, { pointer: "/setup/models/gravity/type" })).toEqual({
    startLine: 6, startColumn: 30, endLine: 6, endColumn: 36,
  });
  expect(rangeOf(text, { pointer: "/phases/0/at_start/vehicle.mass" })?.startLine).toBe(9);
  // An element of an array.
  expect(rangeOf(text, { pointer: "/setup/record/track/variables/0" })).toEqual({
    startLine: 7, startColumn: 42, endLine: 7, endColumn: 48,
  });
  // As far as the text holds it.
  expect(rangeOf(text, { pointer: "/setup/models/drag/cd" })?.startLine).toBe(6);
  // A line and a column.
  expect(rangeOf(text, { line: 3, column: 12 })).toEqual({ startLine: 3, startColumn: 12, endLine: 3, endColumn: 13 });
  expect(rangeOf(text, { pointer: "" })).toBeNull();
  expect(rangeOf(text, {})).toBeNull();
});
