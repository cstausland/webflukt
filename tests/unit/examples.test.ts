// The examples the app offers give the same results in the app's engine as in native Flukt
// (design note, section 9.2). The references come from native `flukt run` at the same revision,
// made by scripts/update-flukt.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import type { MainModule } from "../../vendor/flukt/flukt.js";
import examples from "../../src/project/examples.json";
import { run } from "../../src/engine/runner";
import { exampleProject, hooks, loadFlukt, manifest, root } from "./flukt";

interface Reference {
  flukt: { version: string; revision: string };
  example: string;
  recordings: { name: string; columns: string[]; units: string[]; data: Record<string, number[]> }[];
}

// Each value must agree with native Flukt's to 1e-5 of the largest magnitude in its column: five
// significant figures of every quantity at every recorded moment. The arithmetic of the two builds
// is the same, but their mathematical functions (sin, exp, atan2 and the others) can differ in
// the last digit, and the adaptive integrators then choose slightly different steps. The worst
// case of the examples is 6.9e-6; see docs/simplifications.md.
const tolerance = 1e-5;

let flukt: MainModule;
beforeAll(async () => {
  ({ flukt } = await loadFlukt());
});

test("the module, the manifest and the references are the same Flukt", () => {
  expect(flukt.version()).toBe(manifest.flukt.version);
  expect(flukt.gitRevision()).toBe(manifest.flukt.revision);
});

describe.each(examples.examples.map((e) => e.file))("%s", (file) => {
  test("runs to its end with native Flukt's results", async () => {
    const name = file.replace(/\.jsonc?$/, "");
    const reference = JSON.parse(
      readFileSync(join(root, "tests", "reference", `${name}.json`), "utf8"),
    ) as Reference;
    expect(reference.flukt).toEqual(manifest.flukt);

    const result = await run(flukt, { project: exampleProject(file), record: [] }, hooks());
    expect(result.message).not.toBe("");
    expect(result.status, result.message).toBe("finished");
    expect(Object.keys(result.recordings).sort()).toEqual(reference.recordings.map((r) => r.name).sort());

    for (const ref of reference.recordings) {
      const got = result.recordings[ref.name]!;
      expect(got.columns, ref.name).toEqual(ref.columns);
      expect(got.units, ref.name).toEqual(ref.units);
      for (const column of ref.columns) {
        const want = ref.data[column]!;
        const have = got.data[column]!;
        expect(have.length, `${ref.name}.${column} rows`).toBe(want.length);
        const scale = want.reduce((m, w) => (Number.isFinite(w) ? Math.max(m, Math.abs(w)) : m), 0) || 1;
        const allowed = tolerance * scale;
        let worst = { excess: 0, row: -1 };
        for (let i = 0; i < want.length; ++i) {
          const w = want[i]!;
          const h = have[i]!;
          const excess = Object.is(w, h) || (Number.isNaN(w) && Number.isNaN(h)) ? 0 : Math.abs(h - w) / allowed;
          if (!(excess <= worst.excess)) worst = { excess, row: i };
        }
        expect(
          worst.excess,
          `${ref.name}.${column}: row ${worst.row} is ${have[worst.row]}, native Flukt gives ${want[worst.row]}`,
        ).toBeLessThanOrEqual(1);
      }
    }
  });

  // Design note, section 9.2: the recorder the app adds changes nothing about the flight.
  test("with the app's recorder, its own recordings are the same, bit for bit", async () => {
    const example = examples.examples.find((e) => e.file === file)!;
    const plain = await run(flukt, { project: exampleProject(file), record: [] }, hooks());
    // As the app does: time first, then the outputs on its charts.
    const record = [...new Set(["time", example.x, example.y, "geo.altitude", "state.velocity", "geo.speed"])];
    const recorded = await run(flukt, { project: exampleProject(file), record }, hooks());
    expect(recorded.status).toBe(plain.status);
    expect(recorded.appRecorder).toBe("webflukt");
    expect(recorded.time).toBe(plain.time);
    expect(recorded.statistics).toEqual(plain.statistics);
    for (const [name, recording] of Object.entries(plain.recordings)) {
      expect(recorded.recordings[name], name).toEqual(recording);
    }
    const app = recorded.recordings.webflukt!;
    expect(app.columns).toEqual(expect.arrayContaining(["time", "geo.altitude", "state.velocity.x", example.x, example.y]));
    // Every step, from the start to the end.
    expect(app.rows).toBeGreaterThanOrEqual(plain.statistics!.steps);
    expect(app.data.time![app.rows - 1]).toBe(plain.time);
  });
});
