// The app in browsers, against the built site (design note, section 9.3). Every test also fails
// on an error in the console, on content the security policy blocks, and on any request to
// another address than the site's own.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";

const root = join(import.meta.dirname, "..", "..");
const vendor = join(root, "vendor", "flukt");
const readJson = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
const manifest = readJson<{ flukt: { version: string; revision: string }; examples: Record<string, string[]>; files: Record<string, string> }>(
  join(vendor, "flukt.json"),
);
const list = readJson<{ examples: { file: string; title: string; x: string; y: string }[] }>(join(root, "src", "project", "examples.json"));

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

/** The tab of the file Run runs. */
const mainTab = (page: Page) => page.locator(".file-tabs .main");

/** Opens the app, on its first example or on `example`, and waits for Flukt and the project. */
async function open(page: Page, example?: string): Promise<void> {
  await page.goto("./");
  await expect(page.getByTestId("version")).toHaveText(
    `Flukt ${manifest.flukt.version} (${manifest.flukt.revision})`,
  );
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  await expect(mainTab(page)).toContainText(list.examples[0]!.file);
  if (example) {
    await page.getByTestId("project").selectOption(`example:${example}`);
    await expect(mainTab(page)).toContainText(example);
  }
}

/** The text of the option chosen in the project list. */
const projectChosen = (page: Page) => page.getByTestId("project").locator("option:checked");

/** Chooses an action of a menu. */
async function menu(page: Page, testId: string, item: string): Promise<void> {
  await page.getByTestId(testId).locator("summary").click();
  await page.getByTestId(testId).getByRole("menuitem", { name: item }).click();
}

/** Answers the next dialog the page opens (confirm or prompt), with `text` for a prompt. */
function answer(page: Page, text?: string): void {
  page.once("dialog", (d) => void (text === undefined ? d.accept() : d.accept(text)));
}

/** Adds text at the end of the editor's first line. */
async function appendToFirstLine(page: Page, text: string): Promise<void> {
  await page.getByTestId("editor").locator(".view-line").first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(text);
}

const editorText = (page: Page) => page.getByTestId("editor").locator(".view-lines");

async function run(page: Page, number = 1): Promise<void> {
  await page.getByRole("button", { name: "Run", exact: true }).click();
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
  // Near the top: the middle of a long file's lines may be below the editor's visible part.
  await page.getByTestId("editor").click({ position: { x: 120, y: 12 } });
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
  // The page names its icon; without one, Chrome asks for /favicon.ico at the root of the domain,
  // which is not the site's, and logs the 404 as an error.
  const icon = await page.locator('link[rel="icon"]').getAttribute("href");
  expect((await page.request.get(new URL(icon!, page.url()).href)).ok()).toBe(true);
  // Flukt's mark beside the name, loaded from the site's own folder.
  const mark = page.locator("header.top h1 img.mark");
  await expect(mark).toBeVisible();
  expect(await mark.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.getByRole("heading", { level: 1, name: "WebFlukt", exact: true })).toBeVisible();
});

for (const example of list.examples) {
  test(`${example.file} opens, runs to its end and plots`, async ({ page }) => {
    await open(page, example.file);
    await run(page);
    const plot = chart(page).locator(".chart");
    await expect(plot.locator("canvas")).toBeVisible();
    expect(Number(await plot.getAttribute("data-rows"))).toBeGreaterThan(10);
    const name = (n: string) => n.replace(/\./g, "\\.");
    await expect(plot).toHaveAttribute("aria-label", new RegExp(`^${name(example.y)}( \\[[^\\]]*\\])? against ${name(example.x)}( \\[|$)`));
    // The events are one line under the run bar until opened.
    await expect(page.locator(".log-body")).toBeHidden();
    await page.locator(".log summary").click();
    await expect(page.getByTestId("events").locator("tbody tr").first()).toBeVisible();
  });
}

test("Ctrl+Enter in the editor runs; ticking an output the run did not record runs again and plots it", async ({ page }) => {
  await open(page);
  await page.getByTestId("editor").click({ position: { x: 120, y: 12 } });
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
  // The first run is among the earlier runs, and not drawn until it is ticked.
  const plot = chart(page).locator(".chart");
  await expect(plot).toHaveAttribute("data-series", "3");
  const earlier = page.getByTestId("earlier-runs");
  await expect(earlier.locator("summary")).toHaveText("Earlier runs (1)");
  await earlier.locator("summary").click();
  const first = earlier.getByRole("menuitemcheckbox", { name: /^#1: finished at / });
  await expect(first).toHaveAttribute("aria-checked", "false");
  await first.click();
  // Ticked, it is drawn faintly: the two outputs it recorded. The menu stays open.
  await expect(first).toHaveAttribute("aria-checked", "true");
  await expect(plot).toHaveAttribute("data-series", "5");
  await earlier.getByRole("menuitem", { name: "Delete the earlier runs" }).click();
  await expect(earlier).toHaveCount(0);
  await expect(plot).toHaveAttribute("data-series", "3");
  await expect(page.locator(".run-chip.current")).toContainText("#2");
});

test("the keyboard moves past the editor and through the menus", async ({ page }) => {
  await open(page);
  const width = page.getByRole("separator", { name: "Width of the configuration" });
  const editor = page.getByTestId("editor").locator(".monaco-editor");
  // Tabbed into, the editor says how to leave it, and Tab moves on without changing the text.
  await page.getByRole("button", { name: "Hide the Configuration panel" }).focus();
  await page.keyboard.press("Tab");
  await expect(editor).toHaveClass(/\bfocused\b/);
  await expect(page.locator(".editor-hint")).toContainText("Esc, then Tab");
  const before = await editorText(page).textContent();
  await page.keyboard.press("Tab");
  await expect(width).toBeFocused();
  await expect(page.locator(".editor-hint")).toBeHidden();
  // Once another key is pressed, Tab indents; Escape, then Tab, leaves.
  await page.keyboard.press("Shift+Tab");
  await expect(editor).toHaveClass(/\bfocused\b/);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(editor).toHaveClass(/\bfocused\b/);
  await expect(editorText(page)).not.toHaveText(before!);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(width).toBeFocused();
  // The arrow keys move through a menu's items; Escape closes it.
  const files = page.getByTestId("file-menu");
  await files.locator("summary").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect(files.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(files.getByRole("menuitem").last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(files.locator("summary")).toBeFocused();
  await expect(files).not.toHaveAttribute("open");
});

test("an output the model lists but this configuration cannot record does not stop it running", async ({ page }) => {
  await open(page);
  await run(page);
  // A flat Earth has no latitude, though the model lists geo.latitude among its outputs.
  await tick(page, "geo.latitude");
  await expect(page.locator(".run-chip.current")).toContainText("#2");
  await expect(status(page)).toContainText("Finished");
  await expect(chart(page).getByTestId("unrecorded")).toHaveText(
    "geo.latitude cannot be recorded in this configuration: in phase 'main', a flat Earth has no latitude or longitude.",
  );
  // Another output, which it can record, runs again once and is plotted.
  await tick(page, "aero.dynamic_pressure");
  await expect(page.locator(".run-chip.current")).toContainText("#3");
  await expect(chart(page).locator(".chart")).toHaveAttribute("aria-label", /aero\.dynamic_pressure/);
  // Copying the plotted outputs into the configuration leaves it out, so the configuration runs.
  await page.getByRole("button", { name: "Copy the plotted outputs into the configuration" }).click();
  await run(page, 4);
});

test("another x axis and other units change the chart; a second chart plots on its own", async ({ page }) => {
  await open(page);
  await run(page);
  const plot = chart(page).locator(".chart");
  await expect(plot).toHaveAttribute("aria-label", "geo.altitude [m] against launch.downrange [m]");
  await chart(page).getByLabel("Unit of geo.altitude").selectOption("ft");
  await expect(plot).toHaveAttribute("aria-label", "geo.altitude [ft] against launch.downrange [m]");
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
  // A line that has just come into view is at the editor's lower edge: bring it nearer the middle.
  const area = (await editor.boundingBox())!;
  for (let i = 0; i < 10; ++i) {
    const box = await line.boundingBox();
    if (box && box.y < area.y + area.height * 0.6) break;
    await page.mouse.wheel(0, 60);
  }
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

  // Dragging the bar above the events up makes them taller, once they are open.
  await expect(page.getByRole("separator", { name: "Height of the events" })).toHaveCount(0);
  await page.locator(".log summary").click();
  const log = await logHeight();
  await drag("Height of the events", 0, -60);
  near(await logHeight(), log + 60);
  await page.getByRole("separator", { name: "Height of the events" }).press("ArrowDown");
  near(await logHeight(), log + 36);

  // The sizes are kept for the next visit, and the events stay open.
  const sizes = [await width("Outputs"), await width("Configuration"), await logHeight()];
  await page.waitForTimeout(600);
  await page.reload();
  await expect(mainTab(page)).toBeVisible();
  near(await width("Outputs"), sizes[0]!);
  near(await width("Configuration"), sizes[1]!);
  near(await logHeight(), sizes[2]!);
});

test("the configuration and the outputs fold away to strips that bring them back, and the charts take the room", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page);
  await run(page);
  const region = (name: string) => page.getByRole("region", { name, exact: true });
  const plotWidth = async () => (await chart(page).locator(".chart canvas").boundingBox())!.width;
  const before = await plotWidth();

  await page.getByRole("button", { name: "Hide the Configuration panel" }).click();
  await expect(region("Configuration")).toBeHidden();
  // The focus goes to the strip left in the panel's place.
  await expect(page.getByRole("button", { name: "Show the Configuration panel" })).toBeFocused();
  await page.getByRole("button", { name: "Hide the Outputs panel" }).click();
  await expect(region("Outputs")).toBeHidden();
  await expect(page.getByRole("separator", { name: "Width of the configuration" })).toHaveCount(0);
  // The plot grows with its chart, after a run as well as before one.
  await expect.poll(plotWidth).toBeGreaterThan(before + 600);

  // The editor keeps its text while folded.
  await page.getByRole("button", { name: "Show the Configuration panel" }).press("Enter");
  await expect(region("Configuration")).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide the Configuration panel" })).toBeFocused();
  await expect(editorText(page)).toContainText("format_version");
  await page.getByRole("button", { name: "Hide the Configuration panel" }).click();

  // Folded panels stay folded for the next visit.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByTestId("version")).toContainText("Flukt");
  await expect(region("Configuration")).toBeHidden();
  await expect(region("Outputs")).toBeHidden();
  await page.getByRole("button", { name: "Show the Outputs panel" }).click();
  await expect(region("Outputs")).toBeVisible();
  await expect(region("Configuration")).toBeHidden();
});

test("in a window under 1200 px wide, a first visit starts with the outputs folded, and the chart has the room", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await open(page);
  const outputs = page.getByRole("region", { name: "Outputs", exact: true });
  await expect(outputs).toBeHidden();
  await run(page);
  expect((await chart(page).locator(".chart canvas").boundingBox())!.width).toBeGreaterThan(450);
  // Brought back, it stays for the next visit.
  await page.getByRole("button", { name: "Show the Outputs panel" }).click();
  await expect(outputs).toBeVisible();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByTestId("version")).toContainText("Flukt");
  await expect(outputs).toBeVisible();
});

test("on a phone, one panel at a time: Run shows the charts, the status the events, and the ⋯ menu the licences", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await open(page);
  const tabs = page.getByRole("navigation", { name: "Panels" }).getByRole("button");
  const tab = (name: string) => tabs.filter({ hasText: name });
  await expect(tabs).toHaveText(["Configuration", "Outputs", "Charts", "Events"]);
  // The bars around the panel are small, and nothing is wider than the screen.
  expect((await page.locator(".top").boundingBox())!.height).toBeLessThan(60);
  expect((await page.locator(".work").boundingBox())!.height).toBeGreaterThan(450);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Nothing folds on a phone.
  await expect(page.getByRole("button", { name: "Hide the Configuration panel" })).toHaveCount(0);

  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(status(page)).toContainText("Finished", { timeout: 45_000 });
  await expect(tab("Charts")).toHaveAttribute("aria-pressed", "true");
  await expect(chart(page).locator(".chart canvas")).toBeVisible();
  expect((await chart(page).locator(".chart").boundingBox())!.height).toBeGreaterThan(300);

  // The status is one line; it opens the whole message with the events.
  await status(page).click();
  await expect(tab("Events")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Events" })).toContainText("Finished at");
  await expect(page.getByTestId("events").locator("tbody tr").first()).toBeVisible();

  // The licences and Flukt's version are in the ⋯ menu.
  await page.getByTestId("more-menu").locator("summary").click();
  await expect(page.getByRole("menuitem", { name: "Licences" })).toBeVisible();
  await expect(page.getByTestId("version")).toBeVisible();
  await page.keyboard.press("Escape");

  // A configuration that cannot run stays in view.
  await tab("Configuration").click();
  await replaceText(page, '{ "format_version": 1, "setup": { "stop": "geo.altitud < 0" } }');
  await expect(status(page)).toContainText("Cannot run:");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(status(page)).toContainText("Cannot run:");
  // What does not happen needs a moment to not happen.
  await page.waitForTimeout(1000);
  await expect(tab("Configuration")).toHaveAttribute("aria-pressed", "true");
});

test("Stop ends a long run, and the next run goes on as usual", async ({ page }) => {
  await open(page, "satellite_orbit.jsonc");
  // A thousand days instead of one.
  const day = readFileSync(join(vendor, "examples", "satellite_orbit.jsonc"), "utf8");
  expect(day).toContain('"time >= 86400"');
  await replaceText(page, oneLine(day.replace('"time >= 86400"', '"time >= 86400000"')));
  await expect(projectChosen(page)).toContainText("(changed)");

  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(status(page)).toContainText("Running:");
  // The chart grows while the run goes on.
  await expect(chart(page).locator(".chart canvas")).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(status(page)).toContainText("Stopped at");
  await expect(page.getByRole("button", { name: "Run", exact: true })).toBeEnabled();
  expect(Number(await chart(page).locator(".chart").getAttribute("data-rows"))).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(status(page)).toContainText("Running:");
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(status(page)).toContainText("Stopped at");
});

// ---- Projects (design note, section 5).

const first = list.examples[0]!.file;
const second = list.examples[1]!.file;
const fileTabs = (page: Page) => page.getByRole("tablist", { name: "Files" }).getByRole("tab");
const notice = (page: Page) => page.getByTestId("notice");
const ownProjects = (page: Page) => page.getByTestId("project").locator("optgroup[label='Your projects'] option");

test("changes are kept in the browser, after a reload and another project; Reset brings back Flukt's version", async ({ page }) => {
  await open(page);
  await appendToFirstLine(page, " (mine)");
  await expect(editorText(page)).toContainText("(mine)");
  await expect(projectChosen(page)).toContainText("(changed)");
  // Changes are kept shortly after typing stops.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(mainTab(page)).toContainText(first);
  await expect(editorText(page)).toContainText("(mine)");

  await page.getByTestId("project").selectOption(`example:${second}`);
  await expect(mainTab(page)).toContainText(second);
  await expect(editorText(page)).not.toContainText("(mine)");
  await expect(page.getByTestId("project").locator(`option[value="example:${first}"]`)).toContainText("(changed)");
  await page.getByTestId("project").selectOption(`example:${first}`);
  await expect(editorText(page)).toContainText("(mine)");

  answer(page);
  await menu(page, "project-menu", "Reset to Flukt's version…");
  await expect(editorText(page)).not.toContainText("(mine)");
  await expect(projectChosen(page)).not.toContainText("(changed)");
});

test("a project's files are tabs, each checked against the schema of its kind", async ({ page }) => {
  await open(page, "f16_circle.jsonc");
  await expect(fileTabs(page)).toHaveCount(manifest.examples["f16_circle.jsonc"]!.length);
  await expect(fileTabs(page).first()).toHaveAccessibleName("f16_circle.jsonc");
  await page.getByRole("tab", { name: "vehicle.jsonc" }).click();
  await expect(page.getByTestId("editor")).toHaveAttribute("data-path", "vehicles/f16/vehicle.jsonc");
  await expect(editorText(page)).toContainText('"kind": "vehicle"');
  // Flukt's own vehicle file has nothing to mark, its "$schema" included.
  await page.waitForTimeout(1500);
  await expect(page.locator(".squiggly-warning, .squiggly-error")).toHaveCount(0);
  // A property the vehicle schema does not know is marked.
  await page.getByTestId("editor").locator(".view-line", { hasText: '"kind": "vehicle"' }).click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(' "colour": 3,');
  await expect(page.locator(".squiggly-warning")).toHaveCount(1);
  // The arrow keys move between the tabs.
  await page.getByRole("tab", { name: "vehicle.jsonc" }).press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "f16.jsonc" })).toBeFocused();
  await expect(page.getByTestId("editor")).toHaveAttribute("data-path", "f16.jsonc");
});

test("files are made, added, dropped, renamed and deleted, and Run can run another configuration", async ({ page }) => {
  await open(page, "f16_circle.jsonc");
  answer(page, "notes/plan.txt");
  await menu(page, "file-menu", "New file…");
  await expect(page.getByRole("tab", { name: "plan.txt" })).toHaveAttribute("aria-selected", "true");
  answer(page, "notes/ideas.txt");
  await menu(page, "file-menu", "Rename plan.txt…");
  await expect(page.getByRole("tab", { name: "ideas.txt" })).toHaveAttribute("aria-selected", "true");
  answer(page);
  await menu(page, "file-menu", "Delete ideas.txt…");
  await expect(page.getByRole("tab", { name: "ideas.txt" })).toHaveCount(0);

  // Added with the file picker: a text file opens in the editor, others are described.
  await page.getByTestId("add-files").setInputFiles([
    { name: "extra.csv", mimeType: "text/csv", buffer: Buffer.from("t,x\n0,1\n") },
    { name: "kernel.bsp", mimeType: "application/octet-stream", buffer: Buffer.from([0x44, 0x41, 0x46, 0, 1, 2]) },
  ]);
  await expect(notice(page)).toContainText("Added extra.csv, kernel.bsp.");
  await page.getByRole("tab", { name: "kernel.bsp" }).click();
  await expect(page.getByTestId("file-info")).toContainText("kernel.bsp is not a text file (6 bytes)");
  await page.getByRole("tab", { name: "extra.csv" }).click();
  await expect(editorText(page)).toContainText("t,x");

  // Dropped onto the page: loose files join the project.
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(["a,b\n"], "dropped.csv", { type: "text/csv" }));
    for (const type of ["dragenter", "dragover", "drop"]) {
      document.body.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    }
  });
  await expect(notice(page)).toContainText("Added dropped.csv.");
  await expect(page.getByRole("tab", { name: "dropped.csv" })).toHaveAttribute("aria-selected", "true");

  // f16.jsonc on its own flies the vehicle's other profile.
  await page.getByRole("tab", { name: "f16.jsonc" }).click();
  await menu(page, "file-menu", "Run f16.jsonc");
  await expect(mainTab(page)).toHaveAttribute("data-path", "f16.jsonc");
  await run(page);
});

test("without its configuration a project has nothing to run, and one added is what Run runs", async ({ page }) => {
  await open(page);
  const files = manifest.examples[first]!;
  const content = (path: string) => readFileSync(join(vendor, "examples", path));
  // The configuration goes: its data files are left, and they are not something to run.
  answer(page);
  await menu(page, "file-menu", `Delete ${first}…`);
  await expect(page.getByRole("tab", { name: first })).toHaveCount(0);
  await expect(mainTab(page)).toHaveCount(0);
  await expect(status(page)).toHaveText(/^Nothing to run/);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(notice(page)).toContainText("Nothing to run");
  // A configuration added is what Run runs, with no word of the files before it.
  await page.getByTestId("add-files").setInputFiles([
    { name: "my_rocket.jsonc", mimeType: "application/json", buffer: content(first) },
  ]);
  await expect(notice(page)).toContainText("Added my_rocket.jsonc. Run runs my_rocket.jsonc.");
  await expect(mainTab(page)).toHaveAttribute("data-path", "my_rocket.jsonc");
  await expect(status(page)).toHaveText(/^Ready/);
  await run(page);

  // A new project starts without files, and its files come from outside.
  await page.getByTestId("new-project").click();
  await expect(projectChosen(page)).toHaveText("New project");
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByTestId("file-info")).toContainText("This project has no files yet.");
  await expect(status(page)).toHaveText(/^Nothing to run/);
  await page.getByTestId("add-files").setInputFiles(
    files.map((path) => ({ name: path.split("/").pop()!, mimeType: "text/plain", buffer: content(path) })),
  );
  await expect(mainTab(page)).toHaveAttribute("data-path", first);
  // Added at the top, the data files are not where the configuration names them.
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(status(page)).toContainText("Cannot run");
  // The menu has it too, as on phones, where there is no room for the button.
  await menu(page, "project-menu", "New project");
  await expect(projectChosen(page)).toHaveText("New project (2)");
  await expect(ownProjects(page)).toHaveText(["New project", "New project (2)"]);
});

test("a copy of an example is a project of one's own, to rename and delete", async ({ page }) => {
  await open(page);
  answer(page, "My rocket");
  await menu(page, "project-menu", "Make a copy…");
  await expect(projectChosen(page)).toHaveText("My rocket");
  await expect(ownProjects(page)).toHaveText(["My rocket"]);
  answer(page, "Rocket two");
  await menu(page, "project-menu", "Rename…");
  await expect(projectChosen(page)).toHaveText("Rocket two");
  await page.waitForTimeout(800);
  await page.reload();
  await expect(projectChosen(page)).toHaveText("Rocket two");
  await expect(mainTab(page)).toContainText(first);

  answer(page);
  await menu(page, "project-menu", "Delete…");
  await expect(notice(page)).toContainText('Deleted "Rocket two".');
  await expect(projectChosen(page)).toHaveText(list.examples[0]!.title);
  await expect(ownProjects(page)).toHaveCount(0);
});

test("a project saved as a zip file opens again as a project of its own, and runs", async ({ page }) => {
  await open(page, "f16_circle.jsonc");
  const count = manifest.examples["f16_circle.jsonc"]!.length;
  const [download] = await Promise.all([page.waitForEvent("download"), menu(page, "project-menu", "Save as a zip file")]);
  // Playwright's WebKit on Linux gives a download underscores for its spaces; the others, and
  // Safari, keep the name as the page gives it.
  expect(download.suggestedFilename().replace(/_/g, " ")).toBe("NASA F-16 circling the North Pole.zip");
  await page.getByTestId("open-zip").setInputFiles({
    name: download.suggestedFilename(),
    mimeType: "application/zip",
    buffer: readFileSync(await download.path()),
  });
  await expect(notice(page)).toContainText(
    `Opened ${count} files as the project "NASA F-16 circling the North Pole". Run runs f16_circle.jsonc.`,
  );
  await expect(ownProjects(page)).toHaveText(["NASA F-16 circling the North Pole"]);
  await expect(fileTabs(page)).toHaveCount(count);
  await run(page);
});

test("a folder opens as a project, with the configuration to run found among its files", async ({ page }, info) => {
  // A copy written now: Playwright's WebKit on Windows cannot read picked files whose times fall on
  // a whole second, as copies made by scripts/update-flukt.ts may.
  const folder = info.outputPath("examples");
  for (const path of Object.keys(manifest.files).filter((p) => p.startsWith("examples/"))) {
    const to = join(folder, path.slice("examples/".length));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, readFileSync(join(vendor, path)));
  }
  await open(page);
  await page.getByTestId("open-folder").setInputFiles(folder);
  await expect(notice(page)).toContainText('as the project "examples". Run runs controlled_rocket.jsonc.');
  await expect(fileTabs(page)).toHaveCount(new Set(Object.values(manifest.examples).flat()).size);
  await run(page);
});

test("a share link opens the project, with its charts, in another browser", async ({ page, browser }) => {
  await open(page);
  await appendToFirstLine(page, " (shared)");
  await tick(page, "aero.mach");
  await menu(page, "project-menu", "Share a link…");
  const link = await page.getByTestId("share-link").inputValue();
  expect(link).toMatch(/\/webflukt\/#project=[\w-]+$/);
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("share-link")).toHaveCount(0);

  const other = await browser.newContext();
  try {
    const reader = await other.newPage();
    await reader.goto(link);
    await expect(reader.getByTestId("notice")).toContainText(`Opened the shared project "${list.examples[0]!.title}"`);
    await expect(reader.getByTestId("editor").locator(".view-lines")).toContainText("(shared)");
    await expect(chart(reader).locator(".series-chip")).toHaveText([/geo\.altitude/, /aero\.mach/]);
    expect(new URL(reader.url()).hash).toBe("");
    // The same link again opens the project it made.
    await reader.goto(link);
    await expect(reader.getByTestId("notice")).toContainText("This link's project is here already");
    await expect(reader.getByTestId("project").locator("optgroup[label='Your projects'] option")).toHaveCount(1);
  } finally {
    await other.close();
  }
});

test("the licences page names Flukt's parts and the packages, each with its licence", async ({ page }) => {
  await open(page);
  const [licences] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("link", { name: "Licences" }).click()]);
  await expect(licences).toHaveTitle("WebFlukt licences");
  for (const name of ["WebFlukt", "Flukt", "nlohmann/json", "Lua", "ERFA", "react", "monaco-editor", "uplot", "fflate"]) {
    await expect(licences.getByRole("heading", { level: 3, name: new RegExp(`^${name} `) })).toBeVisible();
  }
  for (const name of ["de440s.bsp", "moon_pa_de440_200625.bpc", "finals2000A.all"]) {
    await expect(licences.getByRole("heading", { level: 3, name: new RegExp(`^${name.replace(/\./g, "\\.")} copied `) })).toBeVisible();
  }
});

// ---- Data files (design note, section 6).

const catalogue = readJson<{ files: { name: string; hosted: { copied: string } | null }[] }>(
  join(root, "src", "project", "datafiles.json"),
);
const copied = (name: string) => catalogue.files.find((f) => f.name === name)!.hosted!.copied;

/** The lunar orbit example with JPL's ephemerides and the Moon's orientation from JPL. */
function lunarWithJpl(): string {
  const config = JSON.parse(readFileSync(join(vendor, "examples", "lunar_orbit.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "")) as {
    run: Record<string, unknown>;
  };
  config.run.ephemerides = "de440s.bsp";
  config.run.orientation = { mode: "full", file: "moon_pa_de440_200625.bpc" };
  return JSON.stringify(config);
}

test("hosted data files a configuration names come from the site, and from the browser's cache after a reload", async ({ page, browserName }) => {
  // WebKit fetches and checks the 45 MB twice (see below), which can take a minute.
  test.slow(browserName === "webkit");
  const fetched: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/data/")) fetched.push(new URL(r.url()).pathname);
  });
  await open(page, "lunar_orbit.jsonc");
  await replaceText(page, lunarWithJpl());
  const bar = page.getByTestId("data-files");
  for (const name of ["de440s.bsp", "moon_pa_de440_200625.bpc"]) {
    await expect(bar.getByRole("listitem").filter({ hasText: name })).toContainText(`✓ WebFlukt's copy of ${copied(name)}`, { timeout: 45_000 });
  }
  await run(page);
  expect(fetched.sort()).toEqual(["/webflukt/data/de440s.bsp", "/webflukt/data/moon_pa_de440_200625.bpc"]);

  await page.waitForTimeout(800);
  await page.reload();
  await expect(bar.getByRole("listitem")).toHaveCount(2);
  // Playwright's WebKit forgets its cache on a reload in the temporary profiles that tests use, so
  // it fetches the files again, which takes as long as the first time; with a profile that lasts,
  // as Safari's does, it keeps the files as the other browsers do.
  await expect(bar.getByRole("listitem").filter({ hasText: "de440s.bsp" })).toContainText("✓ WebFlukt's copy", { timeout: 45_000 });
  await run(page);
  if (browserName !== "webkit") expect(fetched).toHaveLength(2);
});

test("a data file WebFlukt does not host: the app says where to get it", async ({ page }) => {
  await open(page);
  await replaceText(page, '{ "format_version": 1, "setup": { "models": { "atmosphere": { "type": "nrlmsise00", "space_weather": "SW-All.csv" } } } }');
  const item = page.getByTestId("data-files").getByRole("listitem");
  await expect(item).toContainText("SW-All.csv is not in the project, and WebFlukt does not host it. Get it from celestrak.org");
  await expect(item.getByRole("link", { name: "celestrak.org" })).toHaveAttribute("href", "https://celestrak.org/SpaceData/SW-All.csv");
});
