import type { MicroPlugin } from "@tv-stack/micro";

/** A mini app served by {@link fakeRemotes}: its manifest's shared list and the module it exposes. */
export interface FakeRemote {
  /** `shared` of its mf-manifest.json. */
  shared?: { name: string; version: string; requiredVersion: string | false; singleton: boolean }[];
  /** What `./entry` resolves to, or a function that throws to fail the load. */
  module?: unknown;
  /** Makes the manifest request fail (HTTP 500). */
  down?: boolean;
}

let next = 0;

/**
 * A federation runtime plugin that serves mini apps without a network: `fetch` answers their
 * mf-manifest.json, and `loadEntry` returns their container. Each call makes fresh URLs (the
 * runtime caches entries by URL across instances).
 */
export function fakeRemotes(remotes: Record<string, FakeRemote>) {
  const run = ++next;
  const urls: Record<string, string> = {};
  const byUrl: Record<string, { name: string; remote: FakeRemote }> = {};
  for (const name of Object.keys(remotes)) {
    urls[name] = `https://cdn.test/${run}/${name}/mf-manifest.json`;
    byUrl[urls[name]] = { name, remote: remotes[name] };
    // After the manifest, the runtime asks for the entry by its remoteEntry.js URL.
    byUrl[urls[name].replace(/mf-manifest\.json$/, "remoteEntry.js")] = byUrl[urls[name]];
  }
  const requests: string[] = [];
  const plugin: MicroPlugin = {
    name: `test:fake-remotes-${run}`,
    fetch(url) {
      const hit = byUrl[url];
      // Not one of ours: let the next plugin answer.
      if (!hit) return;
      requests.push(url);
      if (hit.remote.down) return Promise.resolve(new Response("down", { status: 500 }));
      return Promise.resolve(new Response(JSON.stringify(manifest(hit.name, url, hit.remote)), { status: 200 }));
    },
    async loadEntry({ remoteInfo }) {
      const hit = byUrl[remoteInfo.entry];
      if (!hit) return undefined;
      return {
        init: async () => undefined,
        get: async () => () => {
          const m = hit.remote.module;
          if (typeof m === "function" && (m as { fails?: boolean }).fails) (m as () => never)();
          return m;
        },
      } as never;
    },
  };
  return { plugin, urls, requests };
}

/** A module whose factory throws, to fail a load after the manifest. */
export function failingModule(message: string) {
  const f = () => {
    throw new Error(message);
  };
  return Object.assign(f, { fails: true });
}

function manifest(name: string, url: string, remote: FakeRemote) {
  return {
    id: name,
    name,
    metaData: {
      name,
      type: "app",
      buildInfo: { buildVersion: "1.0.0", buildName: name },
      remoteEntry: { name: "remoteEntry.js", path: "", type: "module" },
      types: { path: "", name: "" },
      globalName: name,
      pluginVersion: "1.26.0",
      publicPath: url.replace(/mf-manifest\.json$/, ""),
    },
    shared: (remote.shared || []).map((s) => ({
      id: `${name}:${s.name}`,
      assets: { js: { async: [], sync: [] }, css: { async: [], sync: [] } },
      hash: "",
      ...s,
    })),
    remotes: [],
    exposes: [
      {
        id: `${name}:entry`,
        name: "entry",
        path: "./entry",
        assets: { js: { async: [], sync: [] }, css: { async: [], sync: [] } },
      },
    ],
  };
}
