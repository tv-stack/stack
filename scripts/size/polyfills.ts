// The legacy polyfills' source (a string for a classic script) on top of the plain host.
import { createMicroHost } from "@js-stack/micro";
import { LEGACY_POLYFILLS } from "@js-stack/micro/polyfills";

const script = document.createElement("script");
script.textContent = LEGACY_POLYFILLS;
document.head.prepend(script);
createMicroHost({ apps: [{ name: "news", manifest: "https://cdn.example.com/news/mf-manifest.json" }] });
