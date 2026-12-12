import type { ModuleFederationRuntimePlugin } from "@module-federation/runtime";
import type { MicroError } from "./errors";

/** What a mini app says about itself. Only `name` is required; add your own fields. */
export interface MiniAppMeta {
  /** The mini app's name, usually its federation name. */
  name: string;
  /** The mini app's own version (its package version), for logs and update checks. */
  version?: string;
  /** A title the host can show (a menu entry, a loading screen). */
  title?: string;
  [key: string]: unknown;
}

/** What `mount` receives besides its target. */
export interface MountContext<P = Record<string, unknown>> {
  /** The props the host passed to `mount`. */
  props: P;
  /** The registered name of the mini app being mounted. */
  name: string;
}

/** Undoes a mount: removes what `mount` drew and stops its work. */
export type Unmount = () => void;

/**
 * What a mini app exposes (by convention as `./entry`, written with `defineMiniApp` from
 * `@tv-stack/micro/remote`). It needs `mount`, `component`, or both:
 *
 * - `mount(target, context)` draws into a target the host gives (a DOM element, a renderer node)
 *   and returns how to undo it. Any framework, or none.
 * - `component` is a component of the host's framework (with Solid, a Solid component that the
 *   `@tv-stack/micro/solid` helper renders inside the host's own tree).
 */
export interface MiniAppEntry<P = Record<string, unknown>, C = unknown> {
  meta?: MiniAppMeta;
  mount?: (target: unknown, context: MountContext<P>) => Unmount | void | Promise<Unmount | void>;
  component?: C;
}

/**
 * Builds a stand-in entry when a mini app fails to load or is refused: an error screen, an older
 * build kept in the host, or nothing (`undefined` keeps the error).
 */
export type Fallback = (error: MicroError) => MiniAppEntry | undefined | Promise<MiniAppEntry | undefined>;

/** A mini app the host can load. */
export interface MiniAppConfig {
  /** The mini app's federation name (`name` in its build config). Loads are by this name. */
  name: string;
  /** URL of its `mf-manifest.json` (recommended: it carries the shared versions the check reads) or `remoteEntry.js`. */
  manifest: string;
  /** The exposed module to load. Default `"./entry"`. */
  expose?: string;
  /** Used instead of the host's `fallback` for this mini app. */
  fallback?: Fallback;
}

/** What `beforeLoadApp` receives and may change: return a copy with another `manifest` to load from elsewhere. */
export interface LoadAppArgs {
  name: string;
  manifest: string;
  expose: string;
}

/**
 * A plugin of the micro host. It is also a Module Federation runtime plugin: every federation hook
 * it has (`beforeRequest`, `loadEntry`, `fetch`, `createScript`, `errorLoadRemote`,
 * `loadRemoteSnapshot`, ...) is registered on the federation instance as is. The hooks below are
 * the host's own, around a whole mini app load.
 */
export interface MicroPlugin extends ModuleFederationRuntimePlugin {
  name: string;
  /**
   * Runs before a mini app is loaded (also before its first load after `update`). Return the
   * args with another `manifest` to load that version instead; the host re-registers the remote.
   */
  beforeLoadApp?: (args: LoadAppArgs) => LoadAppArgs | void | Promise<LoadAppArgs | void>;
  /** Runs after a mini app loaded, with its entry. */
  afterLoadApp?: (args: LoadAppArgs & { entry: MiniAppEntry }) => void | Promise<void>;
  /**
   * Runs when a mini app failed to load or was refused, before the fallbacks. Return an entry to
   * use it instead (a cached older build, for example); the first plugin that does wins.
   */
  loadAppError?: (args: LoadAppArgs & { error: MicroError }) => MiniAppEntry | void | Promise<MiniAppEntry | void>;
}
