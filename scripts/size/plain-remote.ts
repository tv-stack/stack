// vs: plain-remote
// A mini app's entry: defineMiniApp and nothing of the host side.
import { defineMiniApp } from "@js-stack/micro/remote";

export default defineMiniApp({
  meta: { name: "news", version: "1.0.0" },
  mount: (el) => void ((el as HTMLElement).textContent = "news"),
});
