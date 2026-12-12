import { createInstance, getInstance, type ModuleFederation } from "@module-federation/runtime";
import { checkShared, type HostShared, type RemoteShared } from "./compat";
import { MicroCompatError, MicroError, compatMessage } from "./errors";
import type { Fallback, LoadAppArgs, MicroPlugin, MiniAppConfig, MiniAppEntry, Unmount } from "./types";

/** The parts of a Module Federation instance the host uses. */
export type Federation = Pick<ModuleFederation, "loadRemote" | "registerRemotes" | "registerPlugins" | "options">;

/** How the host treats a mini app that needs newer shared dependencies: refuse it, warn and load it, or skip the check. */
export type CompatMode = "error" | "warn" | "off";

/** Options of {@link createMicroHost}. */
export interface MicroHostOptions {
  /**
   * The Module Federation instance to load through, or a function that returns it (read at first
   * use). Default: the instance the build plugin created (`getInstance()`), else a new one named
   * `name`.
   */
  federation?: Federation | (() => Federation);
  /** Name of the instance created when there is none. Default `"host"`. */
  name?: string;
  /** Mini apps to register now. */
  apps?: MiniAppConfig[];
  /** Plugins: host hooks and Module Federation runtime hooks (see {@link MicroPlugin}). */
  plugins?: MicroPlugin[];
  /**
   * The versions of the shared dependencies the host provides, by package name. Default: read
   * from the federation instance (`shared` of the host's build config). Set it to override.
   */
  shared?: Record<string, string | HostShared>;
  /** What to do with a mini app that needs newer shared dependencies. Default `"error"`. */
  compat?: CompatMode;
  /** The entry to use when a mini app has no `fallback` of its own and fails to load. */
  fallback?: Fallback;
  /** Called with every load or mount error, also when a fallback then takes over. */
  onError?: (error: MicroError) => void;
}

/** A mounted mini app. */
export interface MountedMiniApp {
  /** The entry that was mounted (a fallback's entry when the mini app failed). */
  entry: MiniAppEntry;
  /** Removes the mini app from its target. Safe to call twice. */
  unmount: Unmount;
}

/** Loads, checks and mounts mini apps. Made by {@link createMicroHost}. */
export interface MicroHost {
  /** The Module Federation instance it loads through. */
  readonly federation: Federation;
  /** Registers mini apps. Registering a name again replaces it (and drops what was loaded of it). */
  register(apps: MiniAppConfig | MiniAppConfig[]): void;
  /**
   * Points a registered mini app at another manifest (another version). The next `load` or
   * `mount` fetches it; what is mounted now stays until it is unmounted.
   */
  update(name: string, manifest: string): void;
  /** The registered mini app with this name. */
  get(name: string): MiniAppConfig | undefined;
  /** Every registered mini app, in registration order. */
  apps(): MiniAppConfig[];
  /** Adds plugins (their federation hooks are registered on the instance at once). */
  use(...plugins: MicroPlugin[]): void;
  /** The shared dependencies the host provides, by name, as the compat check sees them. */
  shared(): Record<string, HostShared>;
  /**
   * Loads a mini app's entry: checks its shared dependencies, fetches its code and returns the
   * entry. A loaded entry is kept until `update` or `register` replaces it. On failure, the
   * plugins' `loadAppError`, the app's `fallback` and the host's `fallback` are tried in that
   * order; if none gives an entry it rejects with a {@link MicroError}.
   */
  load(name: string): Promise<MiniAppEntry>;
  /** Loads a mini app and calls its `mount` with the target and props. */
  mount<P extends Record<string, unknown>>(name: string, target: unknown, props?: P): Promise<MountedMiniApp>;
}

const DEFAULT_EXPOSE = "./entry";

/**
 * Creates the host side of mini apps.
 *
 * ```ts
 * const host = createMicroHost({
 *   apps: [{ name: "news", manifest: "https://cdn.example.com/news/1.4.0/mf-manifest.json" }],
 *   fallback: (error) => ({ mount: (el) => showError(el, error) }),
 * });
 * const app = await host.mount("news", document.getElementById("slot"));
 * app.unmount();
 * ```
 */
export function createMicroHost(options: MicroHostOptions = {}): MicroHost {
  const configs = new Map<string, MiniAppConfig>();
  // The manifest each name is registered with in the federation instance.
  const registered = new Map<string, string>();
  const loading = new Map<string, Promise<MiniAppEntry>>();
  // Compat failures by remote name: the federation runtime rethrows hook errors, this keeps the typed one.
  const refused = new Map<string, MicroCompatError>();
  const plugins: MicroPlugin[] = [];
  let federation: Federation | undefined;

  const compat: MicroPlugin = {
    name: "js-stack-micro:compat",
    loadRemoteSnapshot(args) {
      const mode = options.compat ?? "error";
      const name = args.moduleInfo.name;
      if (mode === "off" || !args.manifestJson) return args;
      const issues = checkShared(host.shared(), args.manifestJson.shared as RemoteShared[]);
      if (issues.length === 0) return args;
      if (mode === "warn") {
        console.warn(compatMessage(name, issues));
        return args;
      }
      const error = new MicroCompatError(name, issues);
      refused.set(name, error);
      throw error;
    },
  };

  function fed(): Federation {
    if (federation) return federation;
    const given = typeof options.federation === "function" ? options.federation() : options.federation;
    federation = given ?? getInstance() ?? createInstance({ name: options.name ?? "host", remotes: [], shared: {} });
    if (!federation) throw new MicroError("NO_FEDERATION", "No Module Federation instance to load mini apps with.");
    federation.registerPlugins([compat, ...plugins]);
    return federation;
  }

  function registerRemote(name: string, manifest: string) {
    if (registered.get(name) === manifest) return;
    const force = registered.has(name);
    registered.set(name, manifest);
    refused.delete(name);
    fed().registerRemotes([{ name, entry: manifest }], { force });
  }

  function asEntry(name: string, mod: unknown): MiniAppEntry {
    const m = mod as { default?: MiniAppEntry } & MiniAppEntry;
    const entry = m && (m.mount || m.component) ? m : m && m.default;
    if (!entry || (!entry.mount && !entry.component)) {
      throw new MicroError(
        "INVALID_ENTRY",
        `Mini app "${name}" exposes no mini app entry (no mount and no component).`,
        name,
      );
    }
    return entry;
  }

  function toMicroError(name: string, error: unknown): MicroError {
    const typed = refused.get(name);
    if (typed) {
      // The federation runtime prefixes the message of errors thrown in its hooks; keep ours clean.
      typed.message = compatMessage(name, typed.issues);
      return typed;
    }
    if (error instanceof MicroError) return error;
    const reason = error instanceof Error ? error.message : String(error);
    return new MicroError("LOAD_FAILED", `Mini app "${name}" failed to load: ${reason}`, name, error);
  }

  async function recover(args: LoadAppArgs, error: MicroError, own?: Fallback): Promise<MiniAppEntry> {
    if (options.onError) options.onError(error);
    for (const plugin of plugins) {
      const entry = plugin.loadAppError && (await plugin.loadAppError({ ...args, error }));
      if (entry) return entry;
    }
    const fallback = own || options.fallback;
    const entry = fallback && (await fallback(error));
    if (entry) return entry;
    throw error;
  }

  async function loadNow(config: MiniAppConfig): Promise<MiniAppEntry> {
    let args: LoadAppArgs = { name: config.name, manifest: config.manifest, expose: config.expose ?? DEFAULT_EXPOSE };
    try {
      for (const plugin of plugins) {
        const next = plugin.beforeLoadApp && (await plugin.beforeLoadApp(args));
        if (next) args = next;
      }
      registerRemote(args.name, args.manifest);
      const id = `${args.name}/${args.expose.replace(/^\.\//, "")}`;
      const entry = asEntry(args.name, await fed().loadRemote(id));
      for (const plugin of plugins) if (plugin.afterLoadApp) await plugin.afterLoadApp({ ...args, entry });
      return entry;
    } catch (error) {
      throw toMicroError(config.name, error);
    }
  }

  const host: MicroHost = {
    get federation() {
      return fed();
    },
    register(apps) {
      for (const app of Array.isArray(apps) ? apps : [apps]) {
        configs.set(app.name, app);
        loading.delete(app.name);
      }
    },
    update(name, manifest) {
      const config = configs.get(name);
      if (!config) throw new MicroError("NOT_REGISTERED", `Mini app "${name}" is not registered.`, name);
      configs.set(name, { ...config, manifest });
      loading.delete(name);
    },
    get: (name) => configs.get(name),
    apps: () => Array.from(configs.values()),
    use(...more) {
      for (const plugin of more) if (plugins.indexOf(plugin) < 0) plugins.push(plugin);
      if (federation) federation.registerPlugins(more);
    },
    shared() {
      const out: Record<string, HostShared> = {};
      const fromFederation = fed().options.shared || {};
      for (const name of Object.keys(fromFederation)) {
        const own = fromFederation[name].filter((s) => s.version);
        const pick = own.find((s) => s.from === fed().options.name) || own[0];
        if (pick && pick.version)
          out[name] = { version: pick.version, singleton: pick.shareConfig && pick.shareConfig.singleton };
      }
      const given = options.shared || {};
      for (const name of Object.keys(given)) {
        const v = given[name];
        out[name] = typeof v === "string" ? { version: v, singleton: out[name] && out[name].singleton } : v;
      }
      return out;
    },
    load(name) {
      const config = configs.get(name);
      if (!config) {
        return recover(
          { name, manifest: "", expose: DEFAULT_EXPOSE },
          new MicroError("NOT_REGISTERED", `Mini app "${name}" is not registered.`, name),
        );
      }
      let pending = loading.get(name);
      if (!pending) {
        pending = loadNow(config);
        loading.set(name, pending);
        // A failed load is not kept: the next call tries again (the fallback is not cached either).
        pending.catch(() => loading.get(name) === pending && loading.delete(name));
      }
      const args = { name, manifest: config.manifest, expose: config.expose ?? DEFAULT_EXPOSE };
      return pending.catch((error: MicroError) => recover(args, error, config.fallback));
    },
    async mount(name, target, props) {
      const entry = await host.load(name);
      if (!entry.mount) {
        throw new MicroError(
          "INVALID_ENTRY",
          `Mini app "${name}" has no mount function; render its component instead.`,
          name,
        );
      }
      let undo: Unmount | void;
      try {
        undo = await entry.mount(target, { props: props || ({} as never), name });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        const failed = new MicroError("MOUNT_FAILED", `Mini app "${name}" failed to mount: ${reason}`, name, error);
        if (options.onError) options.onError(failed);
        throw failed;
      }
      let done = false;
      return {
        entry,
        unmount() {
          if (done) return;
          done = true;
          if (undo) undo();
        },
      };
    },
  };

  if (options.plugins) host.use(...options.plugins);
  if (options.apps) host.register(options.apps);
  return host;
}
