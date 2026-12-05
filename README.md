# WebFlukt

WebFlukt is [Flukt](https://github.com/cstausland/flukt) in the browser. You edit a Flukt configuration, run it with Flukt compiled to WebAssembly, choose the variables to look at and see them plotted. Change a number, run again and compare. Everything runs on your own computer; nothing you type or run is sent anywhere.

WebFlukt is a working name.

**Status:** parts 1, 2 and 3 of the plan in [docs/design.md](docs/design.md) are built: the editor with Flukt's schemas, completion of variable names and errors marked where they are; the examples; Run and Stop; the Outputs panel; several charts with any x axis, units, earlier runs and events; downloads; projects of several files kept in the browser, zip files, folders and share links ([docs/share-links.md](docs/share-links.md)); Flukt's data files, hosted or added by the user; and the licences page. Part 4 has put it on GitHub Pages: version 0.2.2, with Flukt 0.2.0, is at https://cstausland.github.io/webflukt/. Where it does less than the design, [docs/simplifications.md](docs/simplifications.md) says so.

**Licence:** MIT ([LICENSE](LICENSE)). The Flukt logo and icon in `public/` (`favicon.svg`, `flukt-mark.svg`) are Flukt's, copied from its `brand/` folder; they are not covered by this licence ([Flukt's brand/README.md](https://github.com/cstausland/flukt/blob/main/brand/README.md)).

## Publishing

The site is published at https://cstausland.github.io/webflukt/ by `.github/workflows/pages.yml`, from a version tag or a start by hand (design note, section 10). Once, before the first deployment:

1. Make the repository public (Settings > General > Danger Zone).
2. Settings > Pages > Build and deployment > Source: **GitHub Actions**.
3. Settings > Environments > `github-pages` > Deployment branches and tags: add a rule for tags `v*`.

Then push the tag of the version in `package.json`, such as `git tag v0.1.0` and `git push origin v0.1.0`. While the repository variable `PREVIEW` is not `false`, the site is the unannounced preview: it carries a "Preview" label and asks search engines to leave it out. To end the preview, set `PREVIEW` to `false` (Settings > Secrets and variables > Actions > Variables) and run the workflow again by hand without the preview box.

Before each release, refresh the IERS file with `npm run update-data -- <Flukt folder> eop`.

## Working on it

It needs Node.js 24 or later. After `npm ci`, with `<Flukt folder>` a checkout of [Flukt](https://github.com/cstausland/flukt):

| Command | What it does |
|---|---|
| `npm run dev` | The app at http://localhost:5173/webflukt/, reloading as files change |
| `npm run check` | TypeScript and ESLint |
| `npm test` | The unit tests in Node.js: the examples against native Flukt, the engine, the vehicle check cases |
| `npm run build` | The site, in `dist/` |
| `npm run preview` | `dist/` as GitHub Pages will serve it, at http://localhost:4173/webflukt/ |
| `npm run e2e` | The browser tests against the preview, in Chromium, Firefox and WebKit (`npx playwright install` first; `-- --project=chromium` for one) |
| `npm run update-data -- <Flukt folder> [eop]` | The data files WebFlukt hosts into `public/data/`, fetched by Flukt's `flukt download`, and their catalogue `src/project/datafiles.json`; `eop` refreshes only the IERS file, as each release should |
| `npm run update-flukt -- <Flukt folder>` | Flukt's module, schemas, examples and licences into `vendor/flukt/`, and native Flukt's reference results into `tests/reference/`, from a Flukt checkout built natively and for WebAssembly at a clean revision |

The layout:

| Folder | What it holds |
|---|---|
| `src/engine/` | The worker that runs Flukt, and the typed interface to it |
| `src/ui/` | The editor, the chart and the rest of the page |
| `src/project/` | Projects: the examples, files, the browser's store, zip files and share links |
| `vendor/flukt/` | Flukt's built files and examples, with `flukt.json` recording their version and SHA-256 |
| `public/` | The site's icon and Flukt's mark, from Flukt's `brand/` folder |
| `public/data/` | The data files the site hosts: JPL's ephemerides and Moon orientation, the IERS's Earth orientation |
| `scripts/` | `update-flukt.ts`, `update-data.ts`, and `licences.ts`, which makes the licences page |
| `tests/unit/`, `tests/e2e/`, `tests/reference/` | Unit tests, browser tests, native Flukt's results |
