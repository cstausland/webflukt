# WebFlukt

WebFlukt is [Flukt](https://github.com/cstausland/FRIBS2) in the browser. You edit a Flukt configuration, run it with Flukt compiled to WebAssembly, choose the variables to look at and see them plotted. Change a number, run again and compare. Everything runs on your own computer; nothing you type or run is sent anywhere.

WebFlukt is a working name.

**Status:** parts 1 and 2 of the plan in [docs/design.md](docs/design.md) are built: the editor with Flukt's schema, completion of variable names and errors marked where they are; the examples; Run and Stop; the Outputs panel; several charts with any x axis, units, earlier runs and events; and downloads. Parts 3 and 4 (projects, going public) are to come. It will be published on GitHub Pages when Flukt goes public. Where it does less than the design, [docs/simplifications.md](docs/simplifications.md) says so.

**Licence:** MIT ([LICENSE](LICENSE)).

## Working on it

It needs Node.js 24 or later. After `npm ci`:

| Command | What it does |
|---|---|
| `npm run dev` | The app at http://localhost:5173/webflukt/, reloading as files change |
| `npm run check` | TypeScript and ESLint |
| `npm test` | The unit tests in Node.js: the examples against native Flukt, the engine, the vehicle check cases |
| `npm run build` | The site, in `dist/` |
| `npm run preview` | `dist/` as GitHub Pages will serve it, at http://localhost:4173/webflukt/ |
| `npm run e2e` | The browser tests against the preview, in Chromium, Firefox and WebKit (`npx playwright install` first; `-- --project=chromium` for one) |
| `npm run update-flukt -- ../FRIBS2` | Flukt's module, schemas and examples into `vendor/flukt/`, and native Flukt's reference results into `tests/reference/`, from a Flukt checkout built natively and for WebAssembly at a clean revision |

The layout:

| Folder | What it holds |
|---|---|
| `src/engine/` | The worker that runs Flukt, and the typed interface to it |
| `src/ui/` | The editor, the chart and the rest of the page |
| `src/project/` | The examples |
| `vendor/flukt/` | Flukt's built files and examples, with `flukt.json` recording their version and SHA-256 |
| `scripts/` | `update-flukt.ts` |
| `tests/unit/`, `tests/e2e/`, `tests/reference/` | Unit tests, browser tests, native Flukt's results |
