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
const list = readJson<{ examples: { file: string }[] }>(join(root, "src", "project", "examples.json"));

interface Watch {
  problems: string[];
  outside: string[];
}

const test = base.extend<{ watch: Watch }>({
  watch: async ({ page, baseURL }, use) => {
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
});

async function open(page: Page): Promise<void> {
  await page.goto("./");
  await expect(page.getByTestId("version")).toHaveText(
    `Flukt ${manifest.flukt.version} (${manifest.flukt.revision})`,
  );
  await expect(page.getByRole("button", { name: "Run" })).toBeEnabled();
}

/** The modifier of shortcuts as the page sees its platform: Cmd on a Mac, else Ctrl. Playwright's
 *  WebKit reports a Mac even on Windows, so Playwright's own ControlOrMeta would miss there. */
async function shortcut(page: Page, key: string): Promise<void> {
  const mac = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.userAgent));
  await page.keyboard.press(`${mac ? "Meta" : "Control"}+${key}`);
}

/** Replaces the editor's text, as typing it would. The text must be one line: Playwright's
 *  insertText makes Monaco insert text of several lines twice in Firefox, and Firefox ignores
 *  the data of a paste event made by a script. */
async function replaceText(page: Page, text: string): Promise<void> {
  expect(text, "replaceText takes one line").not.toContain("\n");
  await page.getByTestId("editor").locator(".view-lines").click();
  await shortcut(page, "A");
  await page.keyboard.press("Delete");
  await page.keyboard.insertText(text);
}

/** A configuration on one line: without its comment lines, written as plain JSON. */
function oneLine(jsonc: string): unknown {
  return JSON.parse(jsonc.replace(/^\s*\/\/.*$/gm, ""));
}

const status = (page: Page) => page.getByTestId("status");

test("the page carries its security policy, and starts Flukt", async ({ page, watch }) => {
  void watch;
  await open(page);
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  expect(policy).toContain("default-src 'self'");
  await expect(status(page)).toContainText("Ready");
});

for (const example of list.examples) {
  test(`${example.file} opens, runs to its end and plots`, async ({ page, watch }) => {
    void watch;
    await open(page);
    await page.getByTestId("example").selectOption(example.file);
    await expect(page.locator(".top .file")).toHaveText(example.file);
    await page.getByRole("button", { name: "Run" }).click();
    await expect(status(page)).toContainText("Finished", { timeout: 45_000 });
    const chart = page.getByTestId("chart");
    await expect(chart.locator("canvas")).toBeVisible();
    expect(Number(await chart.getAttribute("data-rows"))).toBeGreaterThan(10);
    await expect(page.getByTestId("events").locator("tbody tr").first()).toBeVisible();
  });
}

test("Ctrl+Enter in the editor runs, and the chart's columns can be changed", async ({ page, watch }) => {
  void watch;
  await open(page);
  await page.getByTestId("editor").locator(".view-lines").click();
  await shortcut(page, "Enter");
  await expect(status(page)).toContainText("Finished");
  const y = page.getByLabel("y axis", { exact: true });
  await expect(y).toHaveValue("geo.altitude");
  await y.selectOption("geo.speed");
  await expect(page.locator(".u-legend")).toContainText("geo.speed");
});

test("a mistake in the configuration says why it cannot run", async ({ page, watch }) => {
  void watch;
  await open(page);
  await replaceText(page, '{"format_version": 1, "setup": {"vehicle": {"mas": 1}}}');
  await expect(status(page)).toContainText("Cannot run:");
  await expect(status(page)).toContainText("mass");
});

test("Stop ends a long run, and the next run goes on as usual", async ({ page, watch }) => {
  void watch;
  await open(page);
  await page.getByTestId("example").selectOption("satellite_orbit.jsonc");
  await expect(page.locator(".top .file")).toHaveText("satellite_orbit.jsonc");
  // A thousand days instead of one.
  const day = readFileSync(join(vendor, "examples", "satellite_orbit.jsonc"), "utf8");
  expect(day).toContain('"time >= 86400"');
  await replaceText(page, JSON.stringify(oneLine(day.replace('"time >= 86400"', '"time >= 86400000"'))));
  await expect(page.locator(".top .file")).toContainText("(changed)");

  await page.getByRole("button", { name: "Run" }).click();
  await expect(status(page)).toContainText("Running:");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(status(page)).toContainText("Stopped at");
  await expect(page.getByRole("button", { name: "Run" })).toBeEnabled();
  expect(Number(await page.getByTestId("chart").getAttribute("data-rows"))).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Run" }).click();
  await expect(status(page)).toContainText("Running:");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(status(page)).toContainText("Stopped at");
});
