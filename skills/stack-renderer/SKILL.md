---
name: stack-renderer
description: Work on @tv-stack/renderer (a WebGL1 renderer for TV apps - node tree with dirty flags, frame loop on demand, quads drawn by a small program per kind, image and text atlases, Row/Column layout, image fit and events, onLayout, animation, virtual lists and grids, the fps overlay, the Solid 2 binding, the opt-in WebGL2 and WebGPU backends) and @tv-stack/focus (the focus engine), and run the renderer benchmark (examples/renderer-bench) against @solidtv/renderer. Use when changing either package, when a frame drops or a texture goes missing, or when asked for renderer numbers.
---

# Renderer and focus

Read `AGENTS.md`, then `packages/renderer/README.md` and `packages/focus/README.md`. The goal of
the renderer is a steady 60 fps on TV hardware: every change is judged by what it costs per frame
on a slow CPU, and by the benchmark.

## How a frame works (`packages/renderer/src/renderer.ts`)

- Nothing changed, nothing happens: `renderFrame` returns before any GL call when no node is
  dirty (`root.flags`), the draw order is valid (`displayDirty`), and no upload or text waits.
  Something that should redraw must `mark()` a node or call `invalidateDisplay`/`requestFrame`.
- A frame that ran but changed nothing on the screen is not drawn (`shown`): `writeQuad`,
  `shiftSlot` and `release` call `see()` with the quad's old and new bounds plus its layer's
  offset; `rebuild` hashes the on-screen slots of the new order; a change of a layer's (rounded)
  offset counts. On a TV every presented frame costs (below), so keep new changes going through
  `see()` or setting `shown`.
- Order: tickers (animations) → uploads of decoded images (within `uploadBudget` ms, at least
  one) → `runLayout` (dirty containers only, deepest first) → `update` (world transforms down the
  dirty paths; `writeNode` for nodes whose look changed; `shiftNode` for nodes that only moved,
  which adds the move to the positions of their quads; a layer that only moved updates its
  offset and stops there) → atlas `trim` → `rebuild` (only when the
  draw order changed) → `flushVertices` (`bufferSubData` of merged dirty slot ranges) → one
  `drawElements` per batch.
- A node's quads live in fixed **slots** of one `Float32Array` (4 vertices × 14 floats). Each slot
  has a program (`PROGRAM_*` in `gl.ts`, chosen in `writeNode`: a fill or image with a radius or
  border is `SHAPE`/`SHAPE_IMAGE`, without one `FILL`/`IMAGE`; `TEXT`; `SHADOW`) and a layer. A
  new program for a slot rebuilds the draw order. The index buffer gives the draw order.
- `rebuild` batches by program, texture (one per batch, unit 0), clip and layer: a quad joins the
  latest batch with its key unless a batch after it overlaps the quad (same layer, by bounds;
  quads of other layers never pass each other), looking back 32 batches. Empty quads are left
  out. The bounds each quad had then are kept (`orderBounds`): a quad that grows out of them
  (`outgrown`) is checked against the quads it was batched past (`orderIndex`, `slotBatch`), and
  only an overlap rebuilds the order, so a focus scale animation does not rebuild every frame.
- Dirty flags (`src/node.ts`): `TRANSFORM`, `ALPHA`, `VISUAL`, `TEXT`, `SIZE`, `LAYOUT`, and
  `CHILD` up the path to the root. A setter that changes the look marks `VISUAL`; a size change
  marks the parent's layout. Changing what is drawn at all (alpha to or from 0, hidden, insert,
  remove) invalidates the draw order.
- **Layers** (`layer: true`, the virtual list's content): quads under a layer are written in its
  space and carry its index in `params.w`; the vertex shader adds `u_offset[layer]` (a uniform per
  program: `GLBackend` uploads the offsets to a program when they changed since it last had them). `wx`/`wy` are positions in the nearest layer's space (`screenRect()`
  adds the layer's `ox`/`oy`). Quads in a layer are not culled; their missing textures wait in
  `needy` and are checked every 4th frame of a move. 63 layers at most (`MAX_LAYERS` in `gl.ts`).
- Images: `createImageDecoder` (`src/images.ts`) runs a worker made from the text of
  `workerMain` (so that function must use nothing from outside it) that loads with
  XMLHttpRequest, decodes and resizes with `createImageBitmap`, and transfers the bitmap back.
  Resizing on the main thread stalled frames in Chrome; keep it in the worker. Chromium 69
  (Tizen 5.5) takes the resize options and ignores them: the worker checks the bitmap's size and
  scales it on an `OffscreenCanvas` when it is wrong. Keep that check. The worker also reads
  whether the file is opaque (`opaqueFile`: JPEG, PNG without alpha or `tRNS`, passed to the
  worker as an argument); `writeNode` drops the fill under an opaque image at full alpha.
- Image sharpness: the image quad's UVs put its first and last pixel centres on the first and
  last texel centres, so at its own size an image maps texel on pixel (an inset of half a texel
  at both ends, as there was before, blurs every poster). A node drawn bigger than its image
  (`ws > 1`, a focused card) is put in `settling` when written; the first frame that does not
  write it again asks for the image at the drawn size (a variant: `variantKey`,
  `variantUsers`, `Pending.variant`), drawn on whole pixels. `dropVariant` frees it as soon as
  the node's size changes; `TextureCache.add(..., shortLived)` puts it where a page has room, else
  on its own small page, never on a new 2048 page. Check sharpness with the variance of the
  Laplacian of a poster in a canvas capture (a good downscale of the bench's posters is about
  135-150).
- Preloading: `renderer.preload(src, w, h)` puts the image's key (`imageKeyFor`: the same key a
  node of that size uses) in `preloadQueue`; `pumpPreloads` sends at most 2 to the decoder, none
  while a node's image decodes (`nodeDecodes`) and none before the first frame (it cost 120 ms of
  first frame on the TV). A `Pending` knows whether a node asked for it (`forNode`) and how many
  preloads hold it (`holders`); a preload-only one no one holds is dropped on arrival.
  `uploadReady` uploads one of `readyPreloads` a frame, after the nodes' images, only once nothing
  has animated for `PRELOAD_QUIET` (200 ms): an upload can stall the TV's GPU. A preloaded upload
  touches no node, so it draws no frame. `./virtual`'s `preload`/`preloadItem` preload the made
  items too (a made item in a rail far down asks only once within `preloadMargin`) and cancel
  what leaves the range. Measure it with the second pass (`tizen --warm`).
- Image fit (`fit`: `fill`, `contain`, `cover`): the decoder gets the fit (`decodeFile` in
  `images.ts`, shared by the worker and the main thread; the worker gets it, `opaqueFile` and
  `imageSize` as text, so they use nothing from outside) and reads the file's size from its bytes
  (`imageSize`: PNG, JPEG, GIF, WebP). `contain` is decoded at its own shape inside the box,
  `cover` cropped (`createImageBitmap`'s crop) to the box's shape; the key gets `|1`/`|2`.
  `writeNode` works the same from the texture's shape, so `resizeImages: false` and the `<img>`
  fallback fit by quad and UVs. A contained image does not hide the fill and takes no border.
- Events: `onLoad`/`onError` are queued in `writeNode` once per `src` (`DrawState.event`; a failed
  decode touches its users so they write again and see `Pending.failed`), `onLayout` nodes are
  queued in `update` when their own flags have `TRANSFORM` or `SIZE`; `sendEvents` calls them after
  the frame, before `onFrame` listeners (`onLayout` only when the box string changed).
- Layout places a child with `node.place(x, y)` (`_lx`/`_ly`); the world transform adds the
  child's own `_x`/`_y`, so an offset in a row or column moves only that child. Anything that
  computes a position from the tree (`liveRect` in `solid.ts`) adds `_lx`/`_ly`.
- `./virtual`: lines of `lanes` items; a fixed `itemSize` places by arithmetic, a function or
  measured items by `starts` (prefix sums, rebuilt when a size changes; binary search for the
  line at an offset). `place()` syncs the path of an animated scroll (only the landing of a jump),
  keeps the top line put when sizes before it change, and `settle()` drops what was passed. With
  `reuse`, nodes that leave go to `pool` and the next items take them; the pool keeps up to
  `lanes * (2 * margin + 1)` nodes in the content. Measure a change with the grid page (below).
- Tweens end once what is left moves less than a quarter pixel (`unit` in `animation.ts`).
- The fragment shaders (`FRAGMENTS` in `gl.ts`, after `HEAD`) are the cost on a TV: on the 2020
  Samsung (Mali) a full-screen layer of a plain texture or color costs well under 2 ms, one with
  the rounded-rect distance about 5 ms. They run in `mediump` (texture coordinates `highp`); the
  distance is computed from the quad's center (`v_p`, `v_hs`). Keep the distance out of the
  programs of quads without a radius, border or shadow, and no texture choice by branch. Time a
  shader change on a TV (below), not on a desktop.
- A TV presents a WebGL canvas that changes every frame at about 50 fps whatever the drawing
  costs (a bare `clear` at 960x540 too): frames are lost by presenting more often, not only by
  drawing slowly. Count drawn frames (the bench's `counters.draws` per `requestAnimationFrame`)
  when comparing on a TV.
- Transforms are translate plus uniform scale only, so clips stay scissor rectangles. Do not add
  rotation without a plan for clips, culling and batching bounds (a rotated quad's box), the
  `shiftNode` fast path and the vertex format (a 15th float per vertex, or a packed one).
- Textures are described on the CPU (image URL and size, text line and font), so a lost context
  is rebuilt from the tree: the renderer listens to `webglcontextlost` / `webglcontextrestored`
  on its canvas and calls `backend.init()` on restore. The WebGPU backend sends those events
  itself (from `device.lost`, once it has a new device or fell back) and forwards them from the
  replacement canvas, so the core has no loss code per API.

## Backends (`gl.ts` `Backend`, `webgl2.ts`, `webgpu.ts`, `gpu.ts`, `instances.ts`)

- The renderer draws through `Backend` (`gl.ts`): textures, `uploadVertices` (the quads in slot
  order, dirty slot ranges), `uploadIndices` (the draw order, with every quad), `setOffsets`,
  `draw(batches)`, `init`. `GLBackend` (WebGL1) is the root entry's; `RendererOptions.backend`
  is a factory that returns another one or `null` (then WebGL1). Texture handles are the
  backend's own objects typed as `WebGLTexture`; the renderer only passes them back.
- The core seam costs the plain app bytes (the `backend` option, `stats.backend`, the `canvas`
  getter: 42 bytes gzipped): keep it that small; anything a backend can do itself stays in its subpath.
- WebGL2 and WebGPU draw **instances**: `Instances` keeps one record of 24 words per quad in draw
  order (from the index buffer: slot = index / 4), copied bit for bit from vertices 0 and 3 and
  the 4 corner colors, and rewrites only the records of dirty slots. WebGL2 reads them in the
  vertex shader with `texelFetch` from an RGBA32UI texture (256 per row) and draws a batch with
  one `drawArraysInstanced(TRIANGLE_STRIP, 0, 4, n)` after setting `u_base`; WebGPU binds them as
  an instance-step vertex buffer and draws with `firstInstance`. The vertex shaders pick a corner
  by vertex index; a quad's 4 vertices in strip order are the same triangles as the index buffer's.
- WebGL2's fragment shaders are `FRAGMENTS`/`HEAD` rewritten to GLSL ES 3.00 (text from the red
  channel of an R8 page); WebGPU's are the same math in WGSL (`SHADER` in `webgpu.ts`). A change
  to a shader changes all three: then run `backends` (below).
- WebGPU: one render pass a frame, the whole canvas (it ignores `damage`); the batches are
  recorded as render bundles (`record`, one per run of batches with the same clip) when the draw
  order, the vertex buffer or the canvas size changes, and replayed with `executeBundles` (the
  bench counts their draws when executed); the canvas texture is
  `getPreferredCanvasFormat()`, `alphaMode: "opaque"`. A lost device is asked for again; with
  none, `Switching` makes the fallback on a new canvas put in the old one's place (a canvas that
  had WebGPU cannot have WebGL) and the renderer's `canvas` follows. WebGPU starts
  asynchronously: `requestWebGPU()` / `pickBackend()` before `createRenderer`.
- Same picture: WebGL2 is pixel for pixel WebGL1's. WebGPU differs by 1 in one channel on a few
  hundred gradient pixels: WebGL in Chrome draws the canvas bottom row first (ANGLE) and WebGPU
  top first, so a pixel's interpolated color can land on the other side of half a step;
  `backends --flip` draws WebGPU upside down and gets 0 differing pixels.

## Rules

- No allocation in the per-frame paths (`update`, `shiftNode`, `collect`, `rebuild`,
  `flushVertices`): no closures, `concat`, `filter`, template strings per node per frame.
  `writeNode` may allocate (it runs when a look changes).
- The texture caches never evict what was drawn in the last 2 frames (`keepFrames`); they go over
  the budget instead and say so (`over`). Keep that rule and its test in `atlas.test.ts`.
- Text is drawn by Canvas2D into an alpha atlas, one entry per line (font, size, line). A new
  line past the upload budget waits for the next frame (`deferredText`), except on the first
  frame.
- Opt-in parts stay subpaths: the root never imports `animation`, `virtual`, `stats`, `solid`,
  `webgl2`, `webgpu`, `gpu` or `instances`,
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
`tizen run`. The launcher runs both renderers (each first in turn, by a count in the TV's
`localStorage`); each POSTs its result to the collector on port 5191, which writes
`results/tv-<app>.json`. `--runs <n>` starts the app n times and writes the median of each number
with every run (`runs`); use 5 when comparing: one run moves p50 by ±0.3 ms, and even medians of 5
move it by 0.1-0.2 ms between sessions (it falls between the idle 16.7 ms and the drawn ~20 ms
frames). `--warm` (`BENCH_WARM`, the pages' `?warm`) runs the script twice per page and writes
the second pass to `results/tv-<app>-warm.json`; its launches report a first frame about 100 ms
later, so take the first frame from a run without it. The TV needs Developer Mode with the computer's IP;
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
`requestAnimationFrame` with `Page.addScriptToEvaluateOnNewDocument`, or record a frame's
`useProgram`/`bindTexture`/`scissor`/`drawElements` calls and replay them several times a frame
(with one program swapped or left out) to time the scene's GPU cost: the frame time grows by
the scene's cost per extra replay. `readPixels` does not wait for the GPU there. Pick a local port nothing else listens on
(a desktop Chrome with remote debugging often holds 9222/9333).

### The virtual grid (`grid.html`)

`src/grid/main.ts` is a grid of 1000 posters (6 per line) moved by `@tv-stack/focus`, with every
card made in one layer (`?mode=all`) or with `./virtual` and `reuse` (`?mode=virtual`); `?count=`
changes the size. `scripts/grid.mjs` runs both in headless Chrome and writes
`results/grid.{json,md}` (JS heap after GC, nodes, quads drawn, textures, first
frame, frame gaps and the renderer's work per frame while focus moves down 40 lines and back):

```bash
pnpm build
pnpm --filter example-renderer-bench grid -- --throttle 1,4,6 --runs 3
```

### Comparing the backends

```bash
pnpm build
pnpm --filter example-renderer-bench backends -- --out /tmp/backends            # pixel diff vs WebGL1
pnpm --filter example-renderer-bench backends -- --out /tmp/backends --flip     # WebGPU drawn upside down
pnpm --filter example-renderer-bench bench -- --apps tvstack,tvstack-webgl2,tvstack-webgpu --out backends
pnpm --filter example-renderer-bench tizen -- <TV_IP> --backends webgl,webgl2 --runs 5
```

`scripts/backends.mjs` captures each backend (`tvstack.html?backend=`) at the capture states
(hero, rail, down; `?virtual=0` too) by copying each drawn frame onto a 2D canvas in the frame's
own task, and diffs them against WebGL1 (exit 1 on a difference or a page that fell back).
`bench.mjs --out <name>` writes `results/<name>.{json,md}`; the apps take turns within each run.
`tizen.mjs --backends` makes the launcher run only our page once per backend
(`results/tv-tvstack-<backend>.json`, with `backend`, the one that drew, and `apis`, what the TV
has). `src/bench.ts` counts WebGPU draws, textures and uploads by wrapping its prototypes.

Headless Chrome on a desktop is not a TV: CPU throttling slows JavaScript but not the GPU, and
the GPU is the machine's own. Report it as such, and get TV numbers before deciding on
performance alone.
