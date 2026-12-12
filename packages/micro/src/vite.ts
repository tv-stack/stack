// The build preset, for Node (vite.config): import { microFederation } from "@js-stack/micro/vite".
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { federation, type ModuleFederationOptions } from "@module-federation/vite";
import { transformWithOxc } from "vite";

/** The JavaScript target of the TV preset: Chromium 68, the engine of older webOS and Tizen TVs. */
export const TV_TARGET = "chrome68";

/**
 * Packages shared as singletons by default, when the app depends on them: one copy for the host
 * and every mini app. Framework runtimes only. A trailing `*` matches a scope.
 */
export const DEFAULT_SINGLETONS = ["solid-js", "@solidjs/*", "react", "react-dom", "vue"];

/** Singletons the TV preset adds to {@link DEFAULT_SINGLETONS}: the Solid TV renderer and its UI kit. */
export const TV_SINGLETONS = ["@solidtv/solid", "@solidtv/renderer", "@tvui-kit/*"];

/**
 * A preset of defaults for a kind of app. `"tv"`: build for Chromium 68 ({@link TV_TARGET}), put
 * the legacy polyfills (`@js-stack/micro/polyfills`) first in index.html, and share
 * {@link TV_SINGLETONS} too.
 */
export type MicroPreset = "tv";

type SharedConfig = Exclude<NonNullable<ModuleFederationOptions["shared"]>, string[]>;

/** Options of {@link sharedSingletons}. */
export interface SharedSingletonsOptions {
  /** The folder of the app's package.json. Default: the current directory. */
  root?: string;
  /**
   * Package names or `@scope/*` patterns to share as singletons. Default {@link DEFAULT_SINGLETONS},
   * and {@link TV_SINGLETONS} with `preset: "tv"`.
   */
  singletons?: string[];
  /** A preset of defaults ({@link MicroPreset}); only its singletons matter here. Default none. */
  preset?: MicroPreset;
}

function singletonList(preset: MicroPreset | undefined, singletons: string[] | undefined): string[] {
  if (singletons) return singletons;
  return preset === "tv" ? DEFAULT_SINGLETONS.concat(TV_SINGLETONS) : DEFAULT_SINGLETONS;
}

/**
 * The `shared` config for the app's dependencies that match the singleton list: each one a
 * singleton whose `requiredVersion` is the range in package.json (for a `workspace:` range, `^`
 * and the installed version). The host's versions and the mini apps' ranges end up in each
 * `mf-manifest.json`, where the host's compat check reads them.
 */
export function sharedSingletons(options: SharedSingletonsOptions = {}): SharedConfig {
  const root = options.root ?? process.cwd();
  const patterns = singletonList(options.preset, options.singletons);
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const deps: Record<string, string> = { ...pkg.peerDependencies, ...pkg.dependencies };
  const require = createRequire(join(root, "package.json"));
  const out: SharedConfig = {};
  for (const name of Object.keys(deps).sort()) {
    if (!patterns.some((p) => (p.endsWith("*") ? name.startsWith(p.slice(0, -1)) : name === p))) continue;
    let range: string | undefined = deps[name];
    if (!/^[\^~><=\d*x]/.test(range)) range = installed(require, name);
    // An explicit shareKey (the name itself) stops @module-federation/vite from also sharing its
    // built-in list of the package's subpaths in dev, which for solid-js are Solid 1 subpaths that
    // Solid 2 no longer has (solid-js/web, solid-js/jsx-dev-runtime, ...).
    out[name] = { singleton: true, shareKey: name, ...(range ? { requiredVersion: range } : {}) };
  }
  return out;
}

function installed(require: NodeJS.Require, name: string): string | undefined {
  try {
    return "^" + JSON.parse(readFileSync(require.resolve(name + "/package.json"), "utf8")).version;
  } catch {
    return undefined;
  }
}

/** Options of {@link microFederation}: Module Federation's own, plus the preset's. */
export interface MicroFederationOptions extends ModuleFederationOptions {
  /**
   * A preset of defaults ({@link MicroPreset}). `"tv"` sets `buildTarget`, `polyfills` and
   * `singletons` for TV engines; an option set here wins over the preset. Default none.
   */
  preset?: MicroPreset;
  /**
   * Package names or `@scope/*` patterns to share as singletons. Default {@link DEFAULT_SINGLETONS},
   * plus {@link TV_SINGLETONS} with `preset: "tv"`.
   */
  singletons?: string[];
  /** The folder of the app's package.json. Default: the current directory. */
  root?: string;
  /**
   * Vite's `build.target` when the config sets none. `false` leaves Vite's default. Default `false`,
   * and {@link TV_TARGET} with `preset: "tv"`.
   */
  buildTarget?: string | false;
  /**
   * Put the legacy polyfills (`LEGACY_POLYFILLS` of `@js-stack/micro/polyfills`) first in
   * index.html (a mini app's index.html too, for running it alone). Default `false`, and `true`
   * with `preset: "tv"`.
   */
  polyfills?: boolean;
}

/**
 * `@module-federation/vite` with the js-stack defaults: the app's framework singletons shared (see
 * {@link sharedSingletons}; entries in `shared` win), `mf-manifest.json` emitted, type generation
 * off, and `remoteEntry.js` as the entry file name. Use it for the host and for every mini app.
 * `preset: "tv"` also builds for Chromium 68 and adds the legacy polyfills and the TV singletons.
 *
 * ```js
 * // vite.config.js of a mini app
 * plugins: [microFederation({ name: "news", exposes: { "./entry": "./src/entry.tsx" } })]
 * // vite.config.js of the host
 * plugins: [microFederation({ name: "shell" })]
 * // a host for TVs
 * plugins: [microFederation({ name: "shell", preset: "tv" })]
 * ```
 */
export function microFederation(options: MicroFederationOptions): any[] {
  const { preset, singletons, root, buildTarget, polyfills, shared, ...mf } = options;
  const tv = preset === "tv";
  const defaults = sharedSingletons({ root, singletons: singletonList(preset, singletons) });
  const own = Array.isArray(shared) ? Object.fromEntries(shared.map((name) => [name, {}])) : shared;
  const target = buildTarget !== undefined ? buildTarget : tv ? TV_TARGET : false;
  const withPolyfills = polyfills !== undefined ? polyfills : tv;
  let resolvedTarget: unknown = target;
  const build = {
    name: "js-stack-micro:build",
    enforce: "post" as const,
    config(config: { build?: { target?: unknown } }) {
      if (target && !(config.build && config.build.target)) return { build: { target } };
    },
    configResolved(config: { build: { target: unknown } }) {
      resolvedTarget = config.build.target;
    },
    async transformIndexHtml() {
      if (!withPolyfills) return [];
      // Loaded only when asked for, so a config without the polyfills never reads them.
      const { LEGACY_POLYFILLS } = await import("./polyfills");
      return [{ tag: "script", children: LEGACY_POLYFILLS, injectTo: "head-prepend" as const }];
    },
    // The federation plugin emits some scripts (the host's bootstrap) as plain assets, which Vite
    // does not lower to build.target: lower them here.
    async generateBundle(
      _: unknown,
      bundle: Record<string, { type: string; fileName: string; source?: string | Uint8Array }>,
    ) {
      if (!resolvedTarget || resolvedTarget === "esnext") return;
      const targets = Array.isArray(resolvedTarget) ? resolvedTarget : [resolvedTarget as string];
      for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !/\.m?js$/.test(file.fileName) || file.source === undefined) continue;
        const code = typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source);
        const out = await transformWithOxc(code, file.fileName, { lang: "js", target: targets });
        file.source = out.code;
      }
    },
  };
  return [
    ...federation({
      filename: "remoteEntry.js",
      manifest: true,
      dts: false,
      ...mf,
      shared: { ...defaults, ...own },
    }),
    build,
  ];
}
