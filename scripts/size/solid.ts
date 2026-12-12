// The Solid helper on top of the plain host.
import { createMicroHost } from "@tv-stack/micro";
import { MiniApp } from "@tv-stack/micro/solid";
import { createRoot } from "solid-js";

const host = createMicroHost({ apps: [{ name: "news", manifest: "https://cdn.example.com/news/mf-manifest.json" }] });
createRoot(() => MiniApp({ host, name: "news" }));
