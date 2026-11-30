// The app in browsers, against the built site (design note, section 9.3). Every test also fails
// on an error in the console, on content the security policy blocks, and on any request to
// another address than the site's own.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";

const root = join(import.meta.dirname, "..", "..");
const vendor = join(root, "vendor", "flukt");
const readJson = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
const manifest = readJson<{ flukt: { version: string; revision: string } }>(join(vendor, "flukt.json"));
const list = readJson<{ examples: { file: string; y: string }[] }>(join(root, "src", "project", "examples.json"));

interface Watch {
  problems: string[];
  outside: string[];
}

const test = base.extend<{ watch: Watch }>({
  watch: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL ?? "").origin;
      const watch: Watch = { problems: [], outside: [] };
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => {
          console.error(`blocked by the security policy: ${e.violatedDirective} ${e.blockedURI}`);
        });
      });
      page.on("console", (m) => {
        if (m.type() === "error") watch.problems.push(`console: ${m.text()}`);
      });
      page.on("pageerror", (e) => watch.problems.push(`page: ${e.message}`));
      page.on("request", (r) => {
        const url = r.url();
        if (!url.startsWith(origin) && !url.startsWith("data:") && !url.startsWith("blob:")) watch.outside.push(url);
      });
      await use(watch);
      expect(watch.problems, "errors in the page").toEqual([]);
      expect(watch.outside, "requests to other addresses").toEqual([]);
    },
    { auto: true },
  ],
});

async function open(page: Page, example?: string): Promise<void> {
  await page.goto("./");
  await expect(page.getByTestId("version")).toHaveText(
    `Flukt ${manifest.flukt.version} (${manifest.flukt.revision})`,
  );
  await expect(page.getByRole("button", { name: "Run" })).toBeEnabled();
  if (example) {
    await page.getByTestId("example").selectOption(example);
    await expect(page.locator(".top .file")).toHaveText(example);
  }
}

async function run(page: Page, number = 1): Promise<void> {
  await page.getByRole("button", { name: "Run" }).click();
  await expect(status(page)).toContainText("Finished", { timeout: 45_000 });
  await expect(page.locator(".run-chip.current")).toContainText(`#${number}`);
}

/** The modifier of shortcuts as the page sees its platform: Cmd on a Mac, else Ctrl. Playwright's
 *  WebKit reports a Mac even on Windows, so Playwright's own ControlOrMeta would miss there. */
async function shortcut(page: Page, key: string): Promise<void> {
  const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.userAgent));
  await page.keyboard.press(`${mac ? "Meta" : "Control"}+${key}`);
}

/** Replaces the editor's text, as typing it would, line by line. Each line is inserted whole:
 *  Playwright's insertText makes Monaco insert text of several lines twice in Firefox. */
async function replaceText(page: Page, ...lines: string[]): Promise<void> {
  await page.getByTestId("editor").locator(".view-lines").click();
  await shortcut(page, "A");
  await page.keyboard.press("Delete");
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press("Enter");
    await page.keyboard.insertText(line);
  }
}

/** A configuration on one line: without its comment lines, written as plain JSON. */
function oneLine(jsonc: string): string {
  return JSON.stringify(JSON.parse(jsonc.replace(/^\s*\/\/.*$/gm, "")));
}

const status = (page: Page) => page.getByTestId("status");
const chart = (page: Page, n = 1) => page.getByRole("region", { name: `Chart ${n}` });

/** Ticks an output in the Outputs panel, found with its filter. */
async function tick(page: Page, name: string): Promise<void> {
  await page.getByLabel("Filter outputs").fill(name);
  await page.getByTestId("outputs").getByRole("checkbox", { name: new RegExp(`^${name.replace(/\./g, "\\.")}\\b`) }).check();
  await page.getByLabel("Filter outputs").fill("");
}

test("the page carries its security policy, and starts Flukt", async ({ page }) => {
  await open(page);
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  expect(policy).toContain("default-src 'self'");
  await expect(status(page)).toContainText("Ready");
});

for (const example of list.examples) {
  test(`${example.file} opens, runs to its end and plots`, async ({ page }) => {
    await open(page, example.file);
    await run(page);
    const plot = chart(page).locator(".chart");
    await expect(plot.locator("canvas")).toBeVisible();
    expect(Number(await plot.getAttribute("data-rows"))).toBeGreaterThan(10);
    await expect(plot).toHaveAttribute("aria-label", new RegExp(`^${example.y.replace(/\./g, "\\.")}`));
    await expect(page.getByTestId("events").locator("tbody tr").first()).toBeVisible();
  });
}

test("Ctrl+Enter in the editor runs; ticking an output the run did not record runs again and plots it", async ({ page }) => {
  await open(page);
  await page.getByTestId("editor").locator(".view-lines").click();
  await shortcut(page, "Enter");
  await expect(status(page)).toContainText("Finished");
  // The example's own recorder records aero.mach, so ticking it plots it at once.
  await tick(page, "aero.mach");
  await expect(chart(page).locator(".chart")).toHaveAttribute("aria-label", /aero\.mach/);
  await expect(page.locator(".run-chip.current")).toContainText("#1");
  // It does not record the dynamic pressure: ticking it runs again.
  await tick(page, "aero.dynamic_pressure");
  await expect(page.locator(".run-chip.current")).toContainText("#2");
  await expect(chart(page).locator(".series-chip")).toHaveText([/geo\.altitude/, /aero\.mach/, /aero\.dynamic_pressure/]);
  await expect(chart(page).locator(".chart")).toHaveAttribute("aria-label", /aero\.dynamic_pressure/);
  // The first run stays in the list, and can be pinned as a baseline.
  const first = page.locator(".run-chip", { hasText: "#1" });
  await first.getByRole("button", { name: "Pin" }).click();
  await expect(first.getByRole("button")).toHaveAttribute("aria-pressed", "true");
});

test("another x axis and other units change the chart; a second chart plots on its own", async ({ page }) => {
  await open(page);
  await run(page);
  const plot = chart(page).locator(".chart");
  await expect(plot).toHaveAttribute("aria-label", "geo.altitude [m] against time [s]");
  await chart(page).getByLabel("Unit of geo.altitude").selectOption("ft");
  await expect(plot).toHaveAttribute("aria-label", "geo.altitude [ft] against time [s]");
  await chart(page).getByLabel("Chart 1 x axis").selectOption("state.velocity.x");
  await expect(page.locator(".run-chip.current")).toContainText("#2");
  await expect(plot).toHaveAttribute("aria-label", "geo.altitude [ft] against state.velocity.x [m/s]");
  await expect(plot.locator("canvas")).toBeVisible();

  await page.getByRole("button", { name: "+ Chart" }).click();
  await expect(chart(page, 2)).toHaveClass(/chosen/);
  await tick(page, "geo.speed");
  await expect(chart(page, 2).locator(".series-chip")).toHaveText([/geo\.speed/]);
  await expect(chart(page, 1).locator(".series-chip")).toHaveText([/geo\.altitude/]);
});

test("a mistake is marked on its line, and the status says why it cannot run", async ({ page }) => {
  await open(page);
  // Change "geo.altitude" in the stop condition to "geo.altitud", as a person would: select the
  // word with a double click and type over it.
  const line = page.getByTestId("editor").locator(".view-line", { hasText: '"stop": "geo.altitude < 0"' });
  // Monaco draws only the lines in view: scroll down to the line.
  const editor = page.getByTestId("editor");
  await editor.hover();
  for (let i = 0; i < 30 && (await line.count()) === 0; ++i) await page.mouse.wheel(0, 200);
  await expect(line).toBeVisible();
  const word = await line.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf("altitude") ?? -1;
      if (at >= 0) {
        const range = document.createRange();
        range.setStart(node, at + 2);
        range.setEnd(node, at + 5);
        const r = range.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
    }
    return null;
  });
  expect(word).not.toBeNull();
  await page.mouse.dblclick(word!.x, word!.y);
  await page.keyboard.insertText("altitud");
  const changed = editor.locator(".view-line", { hasText: '"stop": "geo.altitud < 0"' });
  await expect(changed).toBeVisible();
  await expect(status(page)).toContainText("Cannot run:");
  await expect(status(page)).toContainText("geo.altitud");
  // Flukt's mark is on the line of the mistake.
  const mark = page.locator(".squiggly-error").first();
  await expect(mark).toBeVisible();
  const [markBox, lineBox] = [await mark.boundingBox(), await changed.boundingBox()];
  expect(Math.abs(markBox!.y + markBox!.height / 2 - (lineBox!.y + lineBox!.height / 2))).toBeLessThan(lineBox!.height);
});

test("variable names are completed inside strings", async ({ page }) => {
  await open(page);
  await replaceText(page, '{ "setup": { "stop": "geo.alti');
  await page.keyboard.press("Control+Space");
  await expect(page.locator(".suggest-widget .monaco-list-row").first()).toContainText("geo.altitude");
});

test("a recording downloads as CSV and JSON with the same values", async ({ page }) => {
  await open(page);
  await run(page);
  const fetch = async (label: string) => {
    await page.locator(".menu summary", { hasText: "Download" }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: label }).click()]);
    return readFileSync(await download.path(), "utf8");
  };
  const json = JSON.parse(await fetch("webflukt as JSON")) as { columns: string[]; data: Record<string, number[]> };
  const csv = (await fetch("webflukt as CSV")).split("\n").filter((l) => l && !l.startsWith("#"));
  const [header, ...rows] = csv;
  expect(header!.split(",")).toEqual(json.columns);
  expect(rows.length).toBe(json.data.time!.length);
  expect(rows.map((r) => Number(r.split(",")[1]))).toEqual(json.data[json.columns[1]!]);
  expect(Number(await chart(page).locator(".chart").getAttribute("data-rows"))).toBe(rows.length);
});

test("the panels are resized by dragging the bars between them, or with the arrow keys", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page);
  const width = async (name: string) => (await page.getByRole("region", { name, exact: true }).boundingBox())!.width;
  const logHeight = async () => (await page.locator(".log-body").boundingBox())!.height;
  const drag = async (label: string, dx: number, dy: number) => {
    const box = (await page.getByRole("separator", { name: label }).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 5 });
    await page.mouse.up();
  };
  const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(3);

  const outputs = await width("Outputs");
  await drag("Width of the outputs", 100, 0);
  near(await width("Outputs"), outputs + 100);
  await page.getByRole("separator", { name: "Width of the outputs" }).press("ArrowLeft");
  near(await width("Outputs"), outputs + 76);

  const editor = await width("Configuration");
  await drag("Width of the configuration", -80, 0);
  near(await width("Configuration"), editor - 80);

  // Dragging the bar above the events up makes them taller.
  const log = await logHeight();
  await drag("Height of the events", 0, -60);
  near(await logHeight(), log + 60);
  await page.getByRole("separator", { name: "Height of the events" }).press("ArrowDown");
  near(await logHeight(), log + 36);
});

test("Stop ends a long run, and the next run goes on as usual", async ({ page }) => {
  await open(page, "satellite_orbit.jsonc");
  // A thousand days instead of one.
  const day = readFileSync(join(vendor, "examples", "satellite_orbit.jsonc"), "utf8");
  expect(day).toContain('"time >= 86400"');
  await replaceText(page, oneLine(day.replace('"time >= 86400"', '"time >= 86400000"')));
  await expect(page.locator(".top .file")).toContainText("(changed)");

  await page.getByRole("button", { name: "Run" }).click();
  await expect(status(page)).toContainText("Running:");
  // The chart grows while the run goes on.
  await expect(chart(page).locator(".chart canvas")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(status(page)).toContainText("Stopped at");
  await expect(page.getByRole("button", { name: "Run" })).toBeEnabled();
  expect(Number(await chart(page).locator(".chart").getAttribute("data-rows"))).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Run" }).click();
  await expect(status(page)).toContainText("Running:");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(status(page)).toContainText("Stopped at");
});
