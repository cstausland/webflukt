import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { collectLicences, dependencyFolders, licencesPage as makeLicencesPage } from "./scripts/licences.ts";

// The site's Content Security Policy. GitHub Pages cannot send headers, so the built page carries
// it in a <meta> tag (design note, section 9.3). It allows only what the site serves itself, and
// WebAssembly. Monaco sets styles from script, hence 'unsafe-inline' for styles.
export const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

/**
 * Whether this build is the unannounced preview at the real address (design note, section 9.5):
 * VITE_PREVIEW=true, as the Pages workflow sets it while the preview lasts. The pages then tell
 * search engines to leave them out, and the app shows a "Preview" label.
 */
const preview = process.env.VITE_PREVIEW === "true";
const noIndex = { tag: "meta", attrs: { name: "robots", content: "noindex, nofollow" }, injectTo: "head" } as const;

/** Puts the policy into the built page, and in a preview the request to search engines. The
 *  development server goes without them, since its hot reloading runs inline scripts. */
function securityPolicy(): Plugin {
  return {
    name: "webflukt-content-security-policy",
    apply: "build",
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content: contentSecurityPolicy },
          injectTo: "head-prepend",
        },
        ...(preview ? [noIndex] : []),
      ];
    },
  };
}

const root = fileURLToPath(new URL(".", import.meta.url));

/** The licences page, licences.html (scripts/licences.ts). The build also checks that every
 *  package in the app's code is on it. */
function licencesPage(): Plugin {
  let base = "/";
  const page = () => makeLicencesPage(collectLicences(root), { noIndex: preview });
  return {
    name: "webflukt-licences",
    configResolved(config) {
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?")[0] !== `${base}licences.html`) return next();
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(page());
      });
    },
    generateBundle(_options, bundle) {
      const listed = new Set(dependencyFolders(root).keys());
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of output.moduleIds) {
          const name = /[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(id)?.[1]?.replace("\\", "/");
          if (name && !listed.has(name)) this.error(`${name} is in the app but not on the licences page; add it to package.json's dependencies`);
        }
      }
      this.emitFile({ type: "asset", fileName: "licences.html", source: page() });
    },
  };
}

const unused = fileURLToPath(new URL("./src/ui/monaco-unused.ts", import.meta.url));

export default defineConfig({
  // The site lives at https://cstausland.github.io/webflukt/, so it is built for that sub-path,
  // and previewed at http://localhost:4173/webflukt/.
  base: "/webflukt/",
  plugins: [react(), securityPolicy(), licencesPage()],
  resolve: {
    // Monaco's language services for TypeScript, CSS and HTML, and the colouring of languages
    // other than JSON and Lua, are left out (src/ui/monaco-unused.ts).
    alias: [
      { find: /^.*\/languages\/features\/(css|html|typescript)\/register\.js$/, replacement: unused },
      { find: /^.*\/languages\/definitions\/(?!lua\/)[^/]+\/register\.js$/, replacement: unused },
    ],
  },
  worker: { format: "es" },
  build: {
    target: "es2022",
    // Monaco's core is one script of about 4.3 MB (1.1 MB compressed); the warning would only
    // repeat that.
    chunkSizeWarningLimit: 5120,
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    testTimeout: 120_000,
  },
});
