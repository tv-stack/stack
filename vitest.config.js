import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    // Client builds of solid-js; the default node condition picks its server (non-reactive) build.
    conditions: ["browser", "development"],
    // The workspace packages run from source: `@tv-stack/<pkg>` -> `packages/<pkg>/src/index.ts`,
    // a subpath `@tv-stack/<pkg>/<sub>` -> `packages/<pkg>/src/<sub>.ts`.
    alias: [
      { find: /^@tv-stack\/([^/]+)$/, replacement: src("packages/$1/src/index.ts") },
      { find: /^@tv-stack\/([^/]+)\/(.+)$/, replacement: src("packages/$1/src/$2.ts") },
    ],
  },
  ssr: { resolve: { conditions: ["browser", "development"] } },
  test: {
    include: ["packages/*/{src,test}/**/*.test.ts"],
    server: { deps: { inline: [/solid-js/] } },
  },
});
