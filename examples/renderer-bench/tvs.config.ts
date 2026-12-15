import { defineConfig } from "@tv-stack/cli";

// The bench as a desktop app (tvs build desktop, tvs run desktop): its unchanged src/ in a Tauri 2
// window. The window opens the home screen on @tv-stack/renderer (tvstack.html); the other pages
// are a Back key away (index.html).
export default defineConfig({
  id: "dev.tvstack.rendererbench",
  name: "Renderer Bench",
  version: "1.0.0",
  description: "The OTT home screen of @tv-stack/renderer, as a desktop app.",
  vendor: "tv-stack",
  web: { command: "node scripts/mixed-images.mjs && vite build", dir: "dist", entry: "tvstack.html" },
  desktop: {
    window: { width: 1280, height: 720, fullscreen: false },
    bundle: ["dmg", "nsis", "appimage", "deb"],
    // The dev server of the bench's own dev script.
    devCommand: "node scripts/mixed-images.mjs && vite --port 5190 --strictPort",
    devUrl: "http://localhost:5190",
  },
});
