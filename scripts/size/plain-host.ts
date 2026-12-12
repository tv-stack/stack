// A host that loads and mounts one mini app: the base the other apps are measured against. It
// must hold no module of an opt-in subpath (solid, remote, vite) and nothing of hot-update.
import { createMicroHost } from "@tv-stack/micro";

const host = createMicroHost({
  apps: [{ name: "news", manifest: "https://cdn.example.com/news/mf-manifest.json" }],
  fallback: (error) => ({ mount: (el) => void ((el as HTMLElement).textContent = error.message) }),
});
host.mount("news", document.body);
