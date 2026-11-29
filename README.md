# WebFlukt

WebFlukt is [Flukt](https://github.com/cstausland/FRIBS2) in the browser. You edit a Flukt configuration, run it with Flukt compiled to WebAssembly, choose the variables to look at and see them plotted. Change a number, run again and compare. Everything runs on your own computer; nothing you type or run is sent anywhere.

WebFlukt is a working name.

**Status:** part 1 of the plan in [docs/design.md](docs/design.md) is built: the editor with Flukt's schema and examples, Run and Stop, the status and the events, and one chart of recorded columns. Parts 2 to 4 (the Outputs panel and more charts, projects, going public) are to come. It will be published on GitHub Pages when Flukt goes public. Where it does less than the design, [docs/simplifications.md](docs/simplifications.md) says so.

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
