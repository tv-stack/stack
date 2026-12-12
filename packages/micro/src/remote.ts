// The mini app side: import { defineMiniApp } from "@tv-stack/micro/remote". Expose the result as
// `./entry` in the mini app's build (see @tv-stack/micro/vite) and the host can load and mount it.
import type { MiniAppEntry } from "./types";

export type { MiniAppEntry, MiniAppMeta, MountContext, Unmount } from "./types";

/**
 * Declares a mini app's entry: its `meta`, and a `mount` function, a `component`, or both. It
 * returns the entry as is; its job is the type check. Export it as the module's default export.
 *
 * ```ts
 * export default defineMiniApp({
 *   meta: { name: "news", version: "1.4.0", title: "News" },
 *   mount(target, { props }) {
 *     const dispose = render(() => <News {...props} />, target as HTMLElement);
 *     return dispose;
 *   },
 *   component: News,
 * });
 * ```
 */
export function defineMiniApp<P = Record<string, unknown>, C = unknown>(entry: MiniAppEntry<P, C>): MiniAppEntry<P, C> {
  return entry;
}
