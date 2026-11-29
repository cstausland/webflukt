import { defineConfig, devices } from "@playwright/test";

// The browser tests run against the built site, as GitHub Pages serves it: `npm run build`, then
// `npm run e2e`, which starts `npm run preview` at http://localhost:4173/webflukt/. With BASE_URL
// set they run against that address instead, such as the real site.
const local = "http://localhost:4173/webflukt/";
const baseURL = process.env.BASE_URL ?? local;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : { command: "npm run preview", url: local, reuseExistingServer: !process.env.CI },
});
