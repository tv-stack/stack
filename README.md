# tv-stack

Shared packages for TV apps (webOS, Tizen and other TV web engines, Chromium 68 and newer), in
one pnpm workspace. Published under the `@tv-stack` scope.

Docs: https://tv-stack.github.io/micro/ and https://tv-stack.github.io/hot-update/ (English), and
https://tv-stack.github.io/vi/micro/ and https://tv-stack.github.io/vi/hot-update/ (Vietnamese).

| Package                                                 | What it is                                                                                                                                                                                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@tv-stack/micro`](packages/micro/README.md)           | Mini apps on Module Federation: a host loads separately deployed mini apps from their manifest, checks their shared dependencies, mounts them, falls back when one fails, and passes the federation runtime's hooks to plugins.                      |
| [`@tv-stack/hot-update`](packages/hot-update/README.md) | Updates mini apps without a store release: signed releases from a static CDN, kept in IndexedDB, every chunk verified before it runs, applied on the next launch, rolled back when a version does not start; with a CLI to build and sign releases.  |
| [`@tv-stack/renderer`](packages/renderer/README.md)     | A WebGL1 renderer for TV apps (step 0): a retained node tree drawn on demand by a small program per kind of quad, image and text atlases under a byte budget, rows and columns, and opt-in animation, virtual lists, an fps overlay and Solid 2 JSX. |
| [`@tv-stack/focus`](packages/focus/README.md)           | A focus engine in plain TypeScript: groups (row, column, grid, spatial), scopes, focus history, a spatial fallback and remote keys as typed actions; every move says which rule decided it.                                                          |

## Try the example

```bash
pnpm install
pnpm dev
```

`pnpm dev` builds the packages, publishes the hello mini app's example releases
(`examples/host/scripts/release.mjs`) and starts the servers:

- http://localhost:5180: the **shell** host (`examples/host`). It shows the hello mini app twice:
  inside its Solid tree with `MiniApp`, and with `host.mount` into a plain element; its "missing"
  button loads a mini app that does not exist, to show the fallback. hello comes through
  `@tv-stack/hot-update`: the built-in copy (1.0.0) on the first start, then 2.0.0 from the example
  CDN after a reload. `?channel=beta` gets 3.0.0, which never reports ready and is rolled back
  after its timeout (`?readyTimeout=<ms>`, default 5000); `?channel=next` needs a store update;
  `?channel=kill` turns the kill switch on. Clear the site's data to start over as a new TV.
- http://localhost:5182: the example CDN (`examples/host/cdn/`, made by the release script).
- http://localhost:5181: the **hello** mini app (`examples/hello`), which serves its
  `mf-manifest.json` and exposes `./entry`. The host loads it from there, without hot-update, with
  `?direct` (or from `VITE_HELLO_MANIFEST`).

## Develop

Node 22.12 or later and pnpm 10. From the repo root:

```bash
pnpm install --frozen-lockfile
pnpm build            # every package and the examples
pnpm typecheck
pnpm test             # Vitest, from source
pnpm size             # bundle-size check (after build)
pnpm legacy           # Chromium 68 check of the built JavaScript (after build)
pnpm example:check    # the built example in headless Chrome (after build)
pnpm format:check
```

CI runs all of them on every pull request. See [AGENTS.md](AGENTS.md) for the repository's rules
and layout.
