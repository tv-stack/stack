---
name: stack-testing
description: How to test tv-stack - Vitest from source, @tv-stack/micro tests on a real Module Federation instance with fake mini apps (fake-remote.ts), Solid helper tests with createRoot and createEffect, and the browser check of the built example (scripts/example-check.mjs). Use when writing or fixing tests, or deciding what a change needs tested.
---

# Testing

```bash
pnpm test                                            # every test (Vitest, from source: no build needed)
pnpm vitest run packages/micro/test/compat.test.ts   # one file
pnpm typecheck                                       # types, tests included
pnpm build && pnpm example:check                     # the built example in headless Chrome
```

`vitest.config.js` maps `@tv-stack/<pkg>` and `@tv-stack/<pkg>/<sub>` to `src`, and uses Solid's
client build (`browser` condition), so tests need no build.

## Unit tests of @tv-stack/micro

Tests import the package by its public names (`@tv-stack/micro`, `@tv-stack/micro/remote`,
`@tv-stack/micro/solid`), not relative paths.

Mini apps are faked, the federation runtime is real: `fakeRemotes({ name: FakeRemote })` in
`packages/micro/test/fake-remote.ts` returns `{ plugin, urls, requests }`. Its plugin answers the
runtime's `fetch` for each mini app's `mf-manifest.json` and its `loadEntry` with a container whose
`./entry` is `module`. `FakeRemote`:

- `module`: what `./entry` resolves to (`{ default: entry }` or the entry); `failingModule(msg)`
  throws when the runtime runs it.
- `shared`: the manifest's shared list (for the compat check).
- `down: true`: the manifest request fails with HTTP 500.

Each call makes fresh URLs (the runtime caches entries by URL for the whole process). Build the
host on `createInstance({ name: <unique>, shared: { ... } })` and pass `fake.plugin` in `plugins`;
`setup()` in `packages/micro/test/host.test.ts` does this.

What each change needs:

- Host API, fallback order, plugin hooks: `packages/micro/test/host.test.ts`. Assert the error
  `code`, `app`, and the exact message when the message is the point.
- Compat rules: `packages/micro/test/compat.test.ts` for `checkShared`/`satisfies`, plus a
  `host.test.ts` case when the behavior of a load changes (refused before the code loads: the
  module's `get` is never called).
- Solid helper: `packages/micro/test/solid.test.ts`. Render `MiniApp` in `createRoot` and record its
  value with `createEffect(() => view(), { effect, error })`; wait with `vi.waitFor`. Errors reach
  the effect's `error`.

The runtime logs its own warnings to stderr in failing-load tests; that is expected.

## The example check

`scripts/example-check.mjs` serves `examples/hello` and `examples/host` with `vite preview`
(ports 5181 and 5180), opens the host in headless Chrome (`CHROME_PATH`, else the usual install
paths; CI uses the runner's `google-chrome`) and checks: the component renders and reacts, the
shared singletons come from the host only, `host.mount`/`unmount`, the fallback, and a compat
refusal (the manifest is rewritten to need `solid-js ^2.9.0`) with no mini app code fetched. Add a
check there when you change what the example shows.
