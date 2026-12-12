import { defineConfig } from "vite";
import { microFederation } from "@tv-stack/micro/vite";
import { solidJsx } from "../../rolldown.shared.js";

// The host: no remotes at build time. It registers the mini app at runtime (src/main.tsx), from
// the URL in VITE_HELLO_MANIFEST or the hello example's dev server.
export default defineConfig({
  // solidJsx compiles the JSX; Vite's own transform keeps its hands off (and the federation plugin
  // then does not look for a React-style jsx-dev-runtime to share).
  oxc: { jsx: "preserve" },
  plugins: [solidJsx(), microFederation({ name: "shell" })],
  server: { port: 5180 },
  preview: { port: 5180 },
});
