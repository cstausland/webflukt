import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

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

/** Puts the policy into the built page. The development server goes without it, since its
 *  hot reloading runs inline scripts. */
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
      ];
    },
  };
}

const unused = fileURLToPath(new URL("./src/ui/monaco-unused.ts", import.meta.url));

export default defineConfig({
  // The site lives at https://cstausland.github.io/webflukt/, so it is built for that sub-path,
  // and previewed at http://localhost:4173/webflukt/.
  base: "/webflukt/",
  plugins: [react(), securityPolicy()],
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
