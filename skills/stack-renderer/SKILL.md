---
name: stack-renderer
description: Work on @tv-stack/renderer (a WebGL1 renderer for TV apps - node tree with dirty flags, frame loop on demand, quads in one shader, image and text atlases, Row/Column layout, animation, virtual lists, the fps overlay, the Solid 2 binding) and @tv-stack/focus (the focus engine), and run the renderer benchmark (examples/renderer-bench) against @solidtv/renderer. Use when changing either package, when a frame drops or a texture goes missing, or when asked for renderer numbers.
---

# Renderer and focus

Read `AGENTS.md`, then `packages/renderer/README.md` and `packages/focus/README.md`. The goal of
the renderer is a steady 60 fps on TV hardware: every change is judged by what it costs per frame
on a slow CPU, and by the benchmark.

## How a frame works (`packages/renderer/src/renderer.ts`)

- Nothing changed, nothing happens: `renderFrame` returns before any GL call when no node is
  dirty (`root.flags`), the draw order is valid (`displayDirty`), and no upload or text waits.
  Something that should redraw must `mark()` a node or call `invalidateDisplay`/`requestFrame`.
- Order: tickers (animations) → uploads of decoded images (within `uploadBudget` ms, at least
  one) → `runLayout` (dirty containers only, deepest first) → `update` (world transforms down the
  dirty paths; `writeNode` for nodes whose look changed; `shiftNode` for nodes that only moved,
  which adds the move to the positions of their quads; a layer that only moved updates its
  offset and stops there) → atlas `trim` → `rebuild` (only when the
  draw order changed) → `flushVertices` (`bufferSubData` of merged dirty slot ranges) → one
  `drawElements` per batch.
- A node's quads live in fixed **slots** of one `Float32Array` (4 vertices × 14 floats). The
  index buffer gives the draw order. A batch breaks only on a scissor change or when a texture
  unit already holds another page: each atlas page has a fixed unit, so vertex data never
  depends on batching.
- Dirty flags (`src/node.ts`): `TRANSFORM`, `ALPHA`, `VISUAL`, `TEXT`, `SIZE`, `LAYOUT`, and
  `CHILD` up the path to the root. A setter that changes the look marks `VISUAL`; a size change
  marks the parent's layout. Changing what is drawn at all (alpha to or from 0, hidden, insert,
  remove) invalidates the draw order.
- **Layers** (`layer: true`, the virtual list's content): quads under a layer are written in its
  space and carry its index in `params.w` (`layer * 256 + kind * 16 + unit`); the vertex shader
  adds `u_offset[layer]`. `wx`/`wy` are positions in the nearest layer's space (`screenRect()`
  adds the layer's `ox`/`oy`). Quads in a layer are not culled; their missing textures wait in
  `needy` and are checked every 4th frame of a move. 63 layers at most (`MAX_LAYERS` in `gl.ts`).
- Images: `createImageDecoder` (`src/images.ts`) runs a worker made from the text of
  `workerMain` (so that function must use nothing from outside it) that loads with
  XMLHttpRequest, decodes and resizes with `createImageBitmap`, and transfers the bitmap back.
  Resizing on the main thread stalled frames in Chrome; keep it in the worker. Chromium 69
  (Tizen 5.5) takes the resize options and ignores them: the worker checks the bitmap's size and
  scales it on an `OffscreenCanvas` when it is wrong. Keep that check.
- The fragment shader (`FRAGMENT` in `gl.ts`) is the cost on a TV: every pixel of the screen goes
  through it each drawn frame. It runs in `mediump` (texture coordinates `highp`) and computes the
  rounded-rect distance only for quads with a radius, a border or a shadow, in one branch with no
  early return (an early return was slower on Mali). Time a shader change on a TV (below), not
  on a desktop.
- Transforms are translate plus uniform scale only, so clips stay scissor rectangles. Do not add
  rotation without a plan for clips.
- Textures are described on the CPU (image URL and size, text line and font), so a lost context
  is rebuilt from the tree (`webglcontextrestored`).

## Rules

- No allocation in the per-frame paths (`update`, `shiftNode`, `collect`, `rebuild`,
  `flushVertices`): no closures, `concat`, `filter`, template strings per node per frame.
  `writeNode` may allocate (it runs when a look changes).
- The texture caches never evict what was drawn in the last 2 frames (`keepFrames`); they go over
  the budget instead and say so (`over`). Keep that rule and its test in `atlas.test.ts`.
- Text is drawn by Canvas2D into an alpha atlas, one entry per line (font, size, line). A new
  line past the upload budget waits for the next frame (`deferredText`), except on the first
  frame.
- Opt-in parts stay subpaths: the root never imports `animation`, `virtual`, `stats` or `solid`,
  and imports `@tv-stack/focus` nowhere but as a type in `solid`. Check with `pnpm size`.
- Chromium 68 rules apply (no class fields: `declare` and assign in the constructor).
- Do not read or copy the source of proprietary renderers. `@solidtv/*` is MIT: it may be read for
  reference, and adapted code is credited in a comment and in the README.

## Focus (`packages/focus/src/engine.ts`)

Each move returns the rule that decided it (`linear`, `grid`, `spatial`, `scope`, `edge`,
`initial`, `focus`, `removed`) and how the entered group picked its item (`history`, `nearest`,
`first`, `last`, `self`). A new behavior gets a rule name, a line in the README and a test.

## Tests

```bash
pnpm vitest run packages/renderer packages/focus
```

They run without WebGL (see the `stack-testing` skill). Drawing is checked in a browser with the
benchmark example.

## The benchmark (`examples/renderer-bench`)

The same OTT home screen twice: `src/tvstack/` (this renderer, Solid through
`@tv-stack/renderer/solid`) and `src/solidtv/` (`@solidtv/renderer` 2.1 with `@solidtv/solid`).
`src/bench.ts` is loaded first by both: it counts WebGL calls and texture bytes, times
`requestAnimationFrame` callbacks, and runs the key script (`window.__bench.run`).

```bash
pnpm build                                                    # packages and the example
pnpm --filter example-renderer-bench bench -- --throttle 1,4,6 --runs 3
pnpm --filter example-renderer-bench dev                      # http://localhost:5190
```

`scripts/bench.mjs` serves the build on port 5192, runs each app in a fresh headless Chrome
context per CPU throttling rate, takes medians, profiles one run at the first rate above 1, and
writes `results/results.json` and `results/results.md` (paste those tables into the README and
the PR). Options: `--throttle`, `--runs`, `--port`, `--apps tvstack,tvstack-all,solidtv`
(`tvstack-all` turns the virtual rails off). Build with `BENCH_PROFILE=1` for unminified function
names in the profile.

Pages take `?run` (run the script on load and show the result on screen), `?fps` (a DOM fps box,
both apps), `?stats` (the renderer's own overlay), `?damage` and `?virtual=0` (ours). On a TV,
open `http://<computer's LAN address>:5190/tvstack.html?run` from the dev server (it listens on
the LAN), in the TV's browser or a packaged app that loads that URL.

### On a Samsung Tizen TV

```bash
pnpm build
pnpm --filter example-renderer-bench tizen -- --package-only   # build and sign only
pnpm --filter example-renderer-bench tizen -- <TV_IP>          # also sdb connect, install, run, collect
```

`scripts/tizen.mjs` builds each page with `BENCH_TIZEN=<page>` (classic scripts: module scripts
may be refused from the app's `file:` URLs), writes `config.xml`, an icon and `bench-config.js`
(the collector's address, auto-run), signs with the active profile of
`~/tizen-studio-data/profile/profiles.xml`, installs with `tizen install` and starts the app with
`tizen run`. The launcher runs both renderers; each POSTs its result to the collector on port
5191, which writes `results/tv-<app>.json`. The TV needs Developer Mode with the computer's IP;
when `sdb connect` fails, report its output. A Samsung distributor certificate installs only on
the TVs whose DUIDs it lists: the script reads the TV's (`sdb shell 0 getduid`) and stops before
`tizen install` when the profile's certificate does not list it (pick another profile with
`--profile`; `--profiles` when only the VS Code Tizen extension's `profiles.xml` lists it, which
points the CLI's `profiles.path` at it for the signing step only). To check the packaged pages without a TV, open
`dist-tizen/index.html` in Chrome started with `--allow-file-access-from-files`.

To see inside a run on the TV (its tracing returns almost nothing; the Runtime domain works):
`sdb -s <TV>:26101 shell 0 was_kill tvstkbench.RendererBench`, then
`sdb -s <TV>:26101 shell 0 debug tvstkbench.RendererBench` (prints `port: <n>`), then
`sdb -s <TV>:26101 forward tcp:<free local port> tcp:<n>`; `http://127.0.0.1:<local>/json/list` gives
the page's WebSocket for the DevTools protocol. Sample `__renderer.stats` per
`requestAnimationFrame` with `Page.addScriptToEvaluateOnNewDocument`, or replay the last
`drawElements` with another program to time a shader. Pick a local port nothing else listens on
(a desktop Chrome with remote debugging often holds 9222/9333).

Headless Chrome on a desktop is not a TV: CPU throttling slows JavaScript but not the GPU, and
the GPU is the machine's own. Report it as such, and get TV numbers before deciding on
performance alone.
