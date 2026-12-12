// The build preset, for Node (vite.config): import { microFederation } from "@js-stack/micro/vite".
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { federation, type ModuleFederationOptions } from "@module-federation/vite";
import { transformWithOxc } from "vite";

/** The JavaScript target the preset builds for: Chromium 68, the engine of older webOS and Tizen TVs. */
export const TV_TARGET = "chrome68";

/**
 * Packages shared as singletons by default, when the app depends on them: one copy for the host
 * and every mini app. A trailing `*` matches a scope.
 */
export const DEFAULT_SINGLETONS = [
  "solid-js",
  "@solidjs/web",
  "@solidjs/universal",
  "@solidtv/solid",
  "@solidtv/renderer",
  "@tvui-kit/*",
];

type SharedConfig = Exclude<NonNullable<ModuleFederationOptions["shared"]>, string[]>;

/** Options of {@link sharedSingletons}. */
export interface SharedSingletonsOptions {
  /** The folder of the app's package.json. Default: the current directory. */
  root?: string;
  /** Package names or `@scope/*` patterns to share as singletons. Default {@link DEFAULT_SINGLETONS}. */
  singletons?: string[];
}

/**
 * The `shared` config for the app's dependencies that match the singleton list: each one a
 * singleton whose `requiredVersion` is the range in package.json (for a `workspace:` range, `^`
 * and the installed version). The host's versions and the mini apps' ranges end up in each
 * `mf-manifest.json`, where the host's compat check reads them.
 */
export function sharedSingletons(options: SharedSingletonsOptions = {}): SharedConfig {
  const root = options.root ?? process.cwd();
  const patterns = options.singletons ?? DEFAULT_SINGLETONS;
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

/**
 * Built-ins that Solid 2 and the federation runtime call and Chromium 68 lacks, as a classic
 * script for the page's `<head>`: `globalThis` (Chromium 71), `queueMicrotask` (71),
 * `Array.prototype.flat` and `flatMap` (69), `Object.fromEntries` (73). Each is defined only when
 * missing. The preset puts it first in the host's index.html; a mini app runs on the host's page.
 */
export const LEGACY_POLYFILLS = `(function (g) {
  if (typeof globalThis === "undefined") g.globalThis = g;
  if (typeof g.queueMicrotask !== "function")
    g.queueMicrotask = function (cb) {
      Promise.resolve().then(cb).catch(function (e) { setTimeout(function () { throw e; }); });
    };
  function def(o, k, v) { if (!o[k]) Object.defineProperty(o, k, { value: v, configurable: true, writable: true }); }
  function flat(a, d) {
    return a.reduce(function (r, x) { return r.concat(Array.isArray(x) && d > 0 ? flat(x, d - 1) : [x]); }, []);
  }
  def(Array.prototype, "flat", function (d) { return flat(this, d === undefined ? 1 : Number(d)); });
  def(Array.prototype, "flatMap", function (f, t) { return flat(this.map(f, t), 1); });
  def(Object, "fromEntries", function (it) {
    var o = {};
    Array.from(it, function (e) { o[e[0]] = e[1]; });
    return o;
  });
})(typeof self !== "undefined" ? self : window);`;

/** Options of {@link microFederation}: Module Federation's own, plus the preset's. */
export interface MicroFederationOptions extends ModuleFederationOptions {
  /** Package names or `@scope/*` patterns to share as singletons. Default {@link DEFAULT_SINGLETONS}. */
  singletons?: string[];
  /** The folder of the app's package.json. Default: the current directory. */
  root?: string;
  /** Vite's `build.target` when the config sets none. Default {@link TV_TARGET}; `false` leaves Vite's default. */
  buildTarget?: string | false;
  /** Put {@link LEGACY_POLYFILLS} first in index.html. Default `true` (a mini app's index.html too, for running it alone). */
  polyfills?: boolean;
}

/**
 * `@module-federation/vite` with the js-stack defaults: the app's singletons shared (see
 * {@link sharedSingletons}; entries in `shared` win), `mf-manifest.json` emitted, type generation
 * off, `remoteEntry.js` as the entry file name, and a build for Chromium 68 unless the Vite
 * config sets `build.target`. Use it for the host and for every mini app.
 *
 * ```js
 * // vite.config.js of a mini app
 * plugins: [microFederation({ name: "news", exposes: { "./entry": "./src/entry.tsx" } })]
 * // vite.config.js of the host
 * plugins: [microFederation({ name: "shell" })]
 * ```
 */
export function microFederation(options: MicroFederationOptions): any[] {
  const { singletons, root, buildTarget, polyfills, shared, ...mf } = options;
  const defaults = sharedSingletons({ root, singletons });
  const own = Array.isArray(shared) ? Object.fromEntries(shared.map((name) => [name, {}])) : shared;
  const target = buildTarget === undefined ? TV_TARGET : buildTarget;
  let resolvedTarget: unknown = target;
  const legacy = {
    name: "js-stack-micro:legacy",
    enforce: "post" as const,
    config(config: { build?: { target?: unknown } }) {
      if (target && !(config.build && config.build.target)) return { build: { target } };
    },
    configResolved(config: { build: { target: unknown } }) {
      resolvedTarget = config.build.target;
    },
    transformIndexHtml() {
      if (polyfills === false) return [];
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
    legacy,
  ];
}
