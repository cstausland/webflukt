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

export default defineConfig({
  // The site lives at https://cstausland.github.io/webflukt/, so it is built for that sub-path,
  // and previewed at http://localhost:4173/webflukt/.
  base: "/webflukt/",
  plugins: [react(), securityPolicy()],
  worker: { format: "es" },
  build: {
    target: "es2022",
    // Monaco is large; the warning would only repeat that.
    chunkSizeWarningLimit: 4096,
  },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    testTimeout: 120_000,
  },
});
