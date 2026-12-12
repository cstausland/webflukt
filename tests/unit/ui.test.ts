// The page's helpers: variables as parts and groups, the units offered, and live runs.

import { beforeAll, expect, test } from "vitest";
import type { MainModule } from "../../vendor/flukt/flukt.js";
import type { CheckResult, RunResult } from "../../src/engine/types";
import { nothingToRun, runStatus } from "../../src/ui/status";
import { columnOf, LiveRun, ownRecordedNames, whyUnrecorded } from "../../src/ui/series";
import { unitChoices, unitsWithChoices } from "../../src/ui/units";
import { grouped, partsOf } from "../../src/ui/variables";
import { loadFlukt } from "./flukt";

let flukt: MainModule;
beforeAll(async () => {
  ({ flukt } = await loadFlukt());
});

test("vectors, quaternions and matrices are listed as their parts, named as recorders name them", () => {
  const info = (name: string, shape: "scalar" | "vector" | "quaternion" | "matrix") =>
    ({ name, shape, origin: "computed", unit: "m", description: "D" }) as const;
  expect(partsOf(info("state.velocity", "vector")).map((p) => p.name)).toEqual([
    "state.velocity.x", "state.velocity.y", "state.velocity.z",
  ]);
  expect(partsOf(info("state.attitude", "quaternion")).map((p) => p.name)).toEqual([
    "state.attitude.w", "state.attitude.x", "state.attitude.y", "state.attitude.z",
  ]);
  expect(partsOf(info("frame.c", "matrix"))).toHaveLength(9);
  expect(partsOf(info("frame.c", "matrix"))[1]).toMatchObject({ name: "frame.c.xy", description: "D (xy)" });
  const groups = grouped([info("time", "scalar"), info("time.day", "scalar"), info("boost", "scalar"), info("geo.altitude", "scalar")]);
  expect(groups.map((g) => [g.name, g.parts.map((p) => p.name)])).toEqual([
    ["", ["boost"]],
    ["geo", ["geo.altitude"]],
    ["time", ["time", "time.day"]],
  ]);
});

test("every unit offered for a recorded unit is one Flukt converts it to", () => {
  for (const unit of unitsWithChoices) {
    for (const choice of unitChoices(unit)) {
      expect(() => flukt.convert(1, unit, choice), `${unit} to ${choice}`).not.toThrow();
    }
  }
  expect(flukt.convert(1, "rad", "deg")).toBeCloseTo(180 / Math.PI, 12);
  expect(unitChoices("furlong")).toEqual(["furlong"]);
});

test("a live run grows with the rows of each slice, and columns come from the app's recording first", () => {
  const chunk = (from: number, n: number) => ({
    columns: ["time", "geo.altitude"],
    units: ["s", "m"],
    rows: n,
    data: {
      time: Float64Array.from({ length: n }, (_, i) => from + i),
      "geo.altitude": Float64Array.from({ length: n }, (_, i) => 10 * (from + i)),
    },
  });
  const live = new LiveRun("webflukt");
  live.append({ webflukt: chunk(0, 3) });
  const early = live.snapshot();
  for (let k = 0; k < 200; ++k) live.append({ webflukt: chunk(3 + 5 * k, 5), track: chunk(3 + 5 * k, 5) });
  const late = live.snapshot();
  expect(Array.from(early.recordings.webflukt!.data.time!)).toEqual([0, 1, 2]);
  expect(late.recordings.webflukt!.rows).toBe(1003);
  expect(Array.from(late.recordings.webflukt!.data["geo.altitude"]!.subarray(0, 4))).toEqual([0, 10, 20, 30]);
  expect(late.recordings.webflukt!.data.time![1002]).toBe(1002);
  expect(columnOf(late, "geo.altitude")?.data.length).toBe(1003);
  expect(columnOf(late, "no.such")).toBeNull();
  expect([...ownRecordedNames(late)]).toEqual(["time", "geo.altitude"]);
});

test("Flukt's reason that an output cannot be recorded reads without the output's name", () => {
  expect(whyUnrecorded("phase 'main': geo.latitude is needed by an output or condition, but a flat Earth has no latitude or longitude")).toBe(
    "in phase 'main', a flat Earth has no latitude or longitude",
  );
  expect(whyUnrecorded("phase 'rail': thrust.propellant_flow is needed by an output or condition, but it is not set.")).toBe(
    "in phase 'rail', it is not set",
  );
  expect(whyUnrecorded("something else.")).toBe("something else");
});

test("the status says when there is nothing to run, and forgets a failed start once the check passes", () => {
  const invalid = { status: "invalid", message: "not valid JSON", place: null } as unknown as RunResult;
  const failing: CheckResult = { ok: false, error: "no vehicle", place: {} };
  const passing: CheckResult = { ok: true, variables: [] };
  // Without a configuration, nothing of an earlier one is shown.
  expect(runStatus("ready", "", null, invalid, failing, false)).toEqual({ text: nothingToRun, tone: "plain" });
  expect(runStatus("ready", "", null, invalid, failing, true).text).toBe("Cannot run: no vehicle");
  expect(runStatus("ready", "", null, invalid, null, true).text).toBe("Cannot run: not valid JSON");
  expect(runStatus("ready", "", null, invalid, passing, true).text).toMatch(/^Ready/);
});
