---
name: stack-api
description: Work on @js-stack/api (packages/api) - fetchApi and createApiClient (config, URL and params, JSON bodies, response types), timeouts and AbortSignal, ApiError kinds, createAuth in @js-stack/api/auth (token header, one shared refresh on 401, retry once, onAuthError), the Solid hooks in @js-stack/api/solid (useFetchData, useMutateData, apiQueryKey on @tanstack/solid-query 6), and adding another framework integration. Use when changing or debugging any of these, or when asked how an app should call its HTTP API with this package.
---

# @js-stack/api

Read `AGENTS.md` and `packages/api/README.md` first. The package is for any JavaScript project,
not only TVs: that is why its scope is `@js-stack`.

## Layout

| File                 | What it holds                                                              |
| -------------------- | -------------------------------------------------------------------------- |
| `src/index.ts`       | The root entry: re-exports only, imports no subpath.                       |
| `src/fetch-api.ts`   | `fetchApi`, `createApiClient`, `buildUrl`, `DEFAULT_TIMEOUT`.              |
| `src/errors.ts`      | `ApiError` (generic over its body), `ApiErrorKind`, `isApiError`.          |
| `src/types.ts`       | Types only: `ApiConfig`, `ApiOptions`, `ApiClient`, `ApiAuth`, `ApiFetch`. |
| `src/auth.ts`        | `@js-stack/api/auth`: `createAuth`.                                        |
| `src/solid.ts`       | `@js-stack/api/solid`: `useFetchData`, `useMutateData`, `apiQueryKey`, ... |
| `test/fake-fetch.ts` | `fakeFetch(route)`: a fetch that records requests and honours the signal.  |

## Rules

- The root entry and `./auth` import nothing but their own modules: no framework, no `node:*`, no
  dependency. They use only `fetch`, `AbortController`, `Response`, timers and
  `encodeURIComponent`, so they run in browsers (Chromium 68 and later), Node 18+, Deno, Bun and
  workers.
- A framework is an optional peer, used only by its own subpath (`./solid`: `solid-js`,
  `@tanstack/solid-query`). A new integration (another framework) is a new subpath with its own
  size app, `OPT_IN` entry, tests and README section; it calls a client with the signal its
  library gives and keys by `apiQueryKey`. The core does not change for it.
- Every failure rejects with an `ApiError` of one of the five kinds. A new failure fits a kind; a
  new kind changes `ApiErrorKind`, the README's table and the docs pages.
- Every path of a request clears its timer and removes its listener on the caller's signal (the
  `finally` in `send`). Tests check `vi.getTimerCount()` and `removeEventListener`.
- The kind of an abort comes from why the request's own controller aborted (`timeout` or the
  caller's signal), never from the error `fetch` throws.
- `fetch` is called without a `this` (`const doFetch = options.fetch || fetch`), so a detached
  `window.fetch` works.
- Auth wraps the request through `ApiAuth.run(send)`: the root entry knows only that interface.
  In `createAuth`, one refresh promise is shared; a request started while it runs waits for it; a
  401 for a token that was already replaced retries without a refresh; each request is sent again
  at most once; a request started synchronously by `refreshToken` is never refreshed (it would
  wait for itself).
- `onError` of a client sees only the final error (not a 401 that a refresh recovered), and never
  kind `abort`.

## Tests

```bash
pnpm vitest run packages/api
```

- `test/fetch-api.test.ts`: URL building, bodies, response types, each error kind, timeouts with
  fake timers, the caller's signal, `onError`.
- `test/auth.test.ts`: concurrent 401s and one refresh, waiting during a refresh, retry once,
  refresh failure and `onAuthError`, the refresh request not refreshed, other schemes. Hold the
  refresh open with a promise you release, to send requests while it is in flight.
- `test/solid.test.ts`: hooks in `createRoot` with a `QueryClient` passed as `queryClient`
  (retries off); change a signal, `flush()`, then `vi.waitFor`. Cancel with
  `queryClient.cancelQueries` and check the request's signal.
- `test/node.test.ts`: the core and auth on Node's own `fetch` against a local `node:http` server.

## Size

`scripts/size/plain-api.ts` is the base (`plain-api` in the baseline); `api-auth.ts` and
`api-solid.ts` are measured over it (`// vs: plain-api`). `@tanstack/*` and `solid-js` are
external. `plain-api` must hold nothing of micro or hot-update, and the TV plain apps nothing of
api. See `stack-opt-in-and-legacy`.

## Versions

`@tanstack/solid-query` 6 is the version for Solid 2. It is pinned exactly in devDependencies (the
tested version) and a caret range in peerDependencies. A change to it runs every check and updates
the README's install line and limits.
