# tv-stack

Shared packages for TV apps (webOS, Tizen and other TV web engines, Chromium 68 and newer), in
one pnpm workspace. Published under the `@tv-stack` scope.

| Package                                       | What it is                                                                                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@tv-stack/micro`](packages/micro/README.md) | Mini apps on Module Federation: a host loads separately deployed mini apps from their manifest, checks their shared dependencies, mounts them, falls back when one fails, and passes the federation runtime's hooks to plugins. |

## Try the example

```bash
pnpm install
pnpm dev
```

`pnpm dev` builds `@tv-stack/micro` and starts two Vite dev servers:

- http://localhost:5181: the **hello** mini app (`examples/hello`), which serves its
  `mf-manifest.json` and exposes `./entry`.
- http://localhost:5180: the **shell** host (`examples/host`), which registers `hello` by that
  manifest URL at runtime and shows it twice: inside its Solid tree with `MiniApp`, and with
  `host.mount` into a plain element. Its "missing" button loads a mini app that does not exist, to
  show the fallback.

The host takes another manifest URL from `VITE_HELLO_MANIFEST`.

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
