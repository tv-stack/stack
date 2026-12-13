---
name: stack-player
description: Work on @js-stack/player (packages/player) - createPlayer and its command queue, events and remote-key methods (toggle, seekBy), focus given back from the embed iframe, the YouTube provider (IFrame Player API, loadYouTubeApi, playerVars, error codes) and the TikTok provider (tiktok.com/player/v1 iframe, postMessage commands and events, error codes), the capability table, adding a provider or a framework binding. Use when changing or debugging any of these, or when asked how an app should play YouTube or TikTok videos with this package.
---

# @js-stack/player

Read `AGENTS.md` and `packages/player/README.md` first. The package is for any web page, not only
TVs: that is why its scope is `@js-stack`.

## Layout

| File             | What it holds                                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`   | The root entry: re-exports only, imports no provider.                                                         |
| `src/player.ts`  | `createPlayer` (options, queue until ready, state, time, events, focus return) and `resolveSource`.           |
| `src/types.ts`   | Types only: `PlayerOptions`, `Player`, `PlayerEvents`, `PlayerProvider`, `ProviderContext`, `ProviderPlayer`. |
| `src/errors.ts`  | `PlayerError`, `PlayerErrorCode`, `isPlayerError`.                                                            |
| `src/youtube.ts` | `@js-stack/player/youtube`: `youtube`, `loadYouTubeApi`, `YOUTUBE_API_URL`.                                   |
| `src/tiktok.ts`  | `@js-stack/player/tiktok`: `tiktok`, `TIKTOK_ORIGIN`.                                                         |

## Rules

- Official embed players only: the YouTube IFrame Player API and TikTok's `tiktok.com/player/v1`
  embed with its postMessage API (https://developers.tiktok.com/doc/embed-player). Never fetch,
  extract or download a stream, and never hide or remove what the platform's terms require.
- A provider is a `PlayerProvider` object in its own subpath. It imports only `./errors` and types;
  the core never imports a provider, and providers never import each other. Its remote script or
  iframe is created in `mount`, never at import time.
- The core calls a provider's commands only after the provider called `ctx.ready(iframe)`; the
  core queues earlier calls. A provider reports through the context only (`ready`, `state`,
  `time`, `muted`, `error`) and removes its iframe, listeners and timers in `destroy`.
- What a provider cannot do is `false` in its `capabilities` and a row of the README's provider
  table; the core skips such a call (`setVolume` on TikTok) instead of throwing.
- Messages from an embed are read only when `event.origin` is the provider's origin and
  `event.source` is its own iframe's window; commands are posted to that origin, never `"*"`.
- Provider error codes map to `PlayerErrorCode`; a new code fits an existing one, and a new
  `PlayerErrorCode` changes the README's error table.
- Browser code runs on Chromium 68 (`pnpm legacy`). The README says honestly what is not tested on
  TV hardware; keep it so.

## Tests

```bash
pnpm vitest run packages/player
```

See "Unit tests of @js-stack/player" in the `stack-testing` skill for the fakes.

The real players are checked by hand in a browser after `pnpm build`: a page served over
`http://localhost` that imports `packages/player/dist/{index,youtube,tiktok}.js`, creates one
player per provider with `autoplay` and `muted`, and logs the events; then `seek`, `unmute`,
`toggle`, a click into the iframe (focus must come back) and `destroy`. YouTube refuses pages
without a referrer (`file://`), so serve the page.

## Size

`scripts/size/plain-player-youtube.ts` and `plain-player-tiktok.ts` are the core with one
provider each. Neither may hold the other provider's module (`size-check.mjs`). See
`stack-opt-in-and-legacy`.

## A new provider or binding

- Another site: `src/<name>.ts` exporting a `PlayerProvider` on that site's official embed API, a
  `./<name>` entry in `exports`, a `plain-player-<name>.ts` size app and its leak rule, tests with
  a fake of the embed, a column in the README's provider table, and the AGENTS.md row.
- A framework binding (Solid): its own subpath (`./solid`) with the framework as an optional peer;
  it calls `createPlayer` on mount and `destroy` on cleanup. The core does not change for it.
