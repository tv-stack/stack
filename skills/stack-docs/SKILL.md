---
name: stack-docs
description: Change the docs website of the tv-stack packages (https://tv-stack.github.io/stack/, built in the tv-stack/tv-stack.github.io repository from Markdown in docs/en/stack and docs/vi/stack) so it matches the code and the package READMEs, in English and Vietnamese, and check it (translations, links, no horizontal scroll). Use when a PR here changes an API, option, default, error code, status, CLI command or limit, when a package is added, or when asked to fix or extend the docs pages.
---

# The docs website

Read `AGENTS.md` (Docs) first. The package READMEs (`packages/<name>/README.md`) are the short
form of the docs and live here; the website is the long form and lives in another repository:

| What                    | Where                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------- |
| The site                | https://tv-stack.github.io/stack/ (Vietnamese: https://tv-stack.github.io/vi/stack/)  |
| Its repository          | `tv-stack/tv-stack.github.io` (the org's homepage; Pages serves its `main` branch)    |
| English pages           | `docs/en/stack/index.md`, `docs/en/stack/micro/*.md`, `docs/en/stack/hot-update/*.md` |
| Vietnamese pages        | `docs/vi/stack/...`, the same files                                                   |
| Build, layout, renderer | `src/build.mjs`, `src/docs.mjs`, `src/markdown.mjs`, `src/docs.css`                   |

`docs/<lang>/<path>.md` is the page `/<path>` (English) or `/vi/<path>`; `index.md` is its
folder's page. That repository's README says how pages are written (frontmatter, links, the
diagram blocks); read it before editing.

## Which page holds what

micro (`/stack/micro/`): `index` (what it adds, when to use it, sizes), `install`, `host`
(`createMicroHost` options, the host object, fallbacks, `MiniApp`), `mini-app`, `build-preset`,
`plugin-hooks`, `compat`, `errors`, `old-engines`, `limits`.

hot-update (`/stack/hot-update/`): `index` (what it does, install, sizes), `how-it-works`,
`shell` (`createHotUpdate` options, the `HotUpdate` object), `mini-app-build`, `releases` (the
CLI, the release folder, `@tv-stack/hot-update/node`), `keys`, `channels` (rollout, kill switch,
what needs a store update), `launch`, `verification`, `signatures`, `storage`, `platforms`,
`store-policies`, `old-engines`, `statuses` (statuses and error codes), `limits`.

## Change the docs with the code

1. Change the README here in the code's PR, as `AGENTS.md` asks.
2. In a clone of the site, on a branch named `<user>/<topic>` from the latest `origin/main`:

   ```bash
   gh repo clone tv-stack/tv-stack.github.io
   cd tv-stack.github.io
   ```

   Edit the English page and its Vietnamese twin (same path under `docs/vi/`, same `order`). Keep
   code, API names and option names in English; translate the prose.

3. Write links as English site paths (`/stack/hot-update/shell#options`); a heading that other
   pages link to has a fixed id (`## Options {#options}`), so the link works in both languages.
4. Build and check, then commit the sources and the built pages together:

   ```bash
   node src/build.mjs          # writes the pages; fails on a missing translation or a broken link or #id
   node src/build.mjs --check  # what that repository's CI runs
   node src/serve.mjs          # http://localhost:4400/stack/
   ```

5. Open the pull request there and link it from the code's PR (and back).

## Rules for the pages

- Nothing scrolls sideways at any width: code blocks wrap, tables become stacked rows below 640px.
  Do not add wide fixed-width content (ASCII diagrams, wide images, `white-space: nowrap`); draw a
  diagram with the HTML blocks the existing pages use (`<div class="figure"><div class="lanes">`,
  `<ol class="steps">`).
- Every English page has its Vietnamese page; the build fails otherwise.
- Say only what the code does today; a command written on a page must be one that was run.
- Do not name other UI libraries or products to compare with them.
