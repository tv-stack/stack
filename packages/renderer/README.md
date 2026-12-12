# @tv-stack/renderer

A renderer for TV apps: a retained tree of nodes drawn with WebGL1, on demand, by one shader. It
is built for a steady 60 fps on TV hardware (webOS, Tizen and other Chromium 68+ engines):

- **No work when nothing changed.** A frame runs only when a node is dirty; a frame that finds
  nothing dirty makes no GL call.
- **Few GL calls.** Rounded boxes, borders, shadows, solid and gradient fills, images and text
  lines are all quads of one shader in one vertex buffer. Draw calls break only on a clip
  (scissor) change or when more than 8 atlas pages are needed at once: the benchmark's home
  screen is 1 draw call per frame.
- **Only what changed is uploaded.** Each quad has a fixed slot in the buffer; a frame uploads the
  slots that changed (`bufferSubData` of merged ranges). A node that only moved gets its quads
  shifted, not rewritten, and a **layer** (a scrolling page or rail) moves everything in it with
  one shader uniform: no quad of it is touched.
- **Bounded textures.** Images go to shelf-packed atlas pages (big ones to their own page), text
  lines to alpha atlas pages; both under a byte budget with LRU eviction that never evicts what
  was drawn in the last 2 frames. Uploads are spread over frames under a time budget. Images are
  loaded, decoded and resized to the size they are drawn in a Web Worker: the main thread only
  uploads them.

**Status: step 0 (a spike)** to measure whether this design holds 60 fps where it matters. See
[Benchmark](#benchmark). Not published yet.

## Install

```bash
pnpm add @tv-stack/renderer
# For the Solid binding:
pnpm add solid-js @solidjs/universal @tv-stack/focus
```

## Usage

```ts
import { createRenderer } from "@tv-stack/renderer";

const renderer = createRenderer({ target: document.body }); // a 1920x1080 stage
const card = renderer.createNode({
  x: 64,
  y: 64,
  w: 240,
  h: 360,
  radius: 12,
  color: 0x202030ff,
  src: "/img/poster.png",
  shadow: { color: 0x000000aa, blur: 24, y: 8 },
});
card.insert(renderer.createNode({ y: 372, w: 240, text: "Title", fontSize: 28, maxLines: 1 }));
renderer.root.insert(card);

card.x = 128; // marks the node dirty; the next frame shifts its quads
```

Colors are `0xRRGGBBAA` numbers or `#rrggbb` / `#rrggbbaa` strings.

### `createRenderer(options)`

| Option              | Default         | What it does                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canvas`            | a new canvas    | The canvas to draw on.                                                                                                                                                                                                                                                                                                                                            |
| `target`            | `document.body` | Where a new canvas goes.                                                                                                                                                                                                                                                                                                                                          |
| `width`, `height`   | 1920, 1080      | The stage: the coordinate space of the nodes.                                                                                                                                                                                                                                                                                                                     |
| `ratio`             | 1               | Canvas pixels per stage pixel (0.6667 draws a 1920 stage on a 1280x720 canvas).                                                                                                                                                                                                                                                                                   |
| `clearColor`        | opaque black    | Background.                                                                                                                                                                                                                                                                                                                                                       |
| `imageBudget`       | 96 MB           | Bytes of image textures to keep before evicting the least recently drawn.                                                                                                                                                                                                                                                                                         |
| `textBudget`        | 16 MB           | Bytes of text textures (one byte per texel).                                                                                                                                                                                                                                                                                                                      |
| `atlasSize`         | 2048            | Size of an atlas page (lowered to the GPU's limit).                                                                                                                                                                                                                                                                                                               |
| `uploadBudget`      | 4               | Milliseconds per frame for texture uploads and text rasterising; at least one upload per frame.                                                                                                                                                                                                                                                                   |
| `preloadMargin`     | 540             | Images this far outside the screen (stage pixels) are loaded ahead.                                                                                                                                                                                                                                                                                               |
| `resizeImages`      | `true`          | Decodes images at their drawn size, so an atlas holds no more pixels than the screen shows. `false` keeps the file's size and lets the GPU scale it.                                                                                                                                                                                                              |
| `imageWorker`       | `true`          | Loads, decodes and resizes images in a Web Worker (from a `blob:` URL). Falls back to the main thread where a worker cannot start (a CSP without `worker-src blob:`) or lacks `createImageBitmap`. Resizing on the main thread stalls frames in Chrome (10 dropped frames per run at 6x in the benchmark): without the worker, think about `resizeImages: false`. |
| `damage`            | `false`         | Redraws only the changed part of the screen (needs a preserved drawing buffer: a copy on some GPUs).                                                                                                                                                                                                                                                              |
| `webgl2`            | `false`         | Tries a WebGL2 context first (32-bit indices without an extension).                                                                                                                                                                                                                                                                                               |
| `contextAttributes` |                 | Extra context attributes.                                                                                                                                                                                                                                                                                                                                         |

The renderer: `root`, `canvas`, `width`, `height`, `ratio`, `stats` (below), `createNode(props)`,
`requestFrame()`, `addTicker(tick)` (runs before each frame while it returns `true`),
`onFrame(listener)`, `flush()` (draw now), `measureText(text, style)` (sync), `destroy()`.

### Nodes

Every property is a setter that marks what it changes; `node.set(props)` sets several.

| Property                                                                              | What it is                                                                                         |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `x`, `y`, `w`/`width`, `h`/`height`                                                   | Box in the parent's space.                                                                         |
| `scale`, `pivotX`, `pivotY`                                                           | Uniform scale around the pivot (default the center). No rotation: clips stay scissor rectangles.   |
| `alpha`, `hidden`                                                                     | Opacity (multiplied into the children); `hidden` skips the node and its children.                  |
| `clip`                                                                                | Children are clipped to the box.                                                                   |
| `color`, `colorEnd`, `gradient`                                                       | Fill, or a `vertical`/`horizontal` gradient; the text color of a text node; the tint of an image.  |
| `radius`, `border: { width, color }`, `shadow: { color, blur, spread, x, y }`         | Rounded corners, an inside border, a blurred shadow.                                               |
| `src`                                                                                 | Image URL, drawn over the fill, decoded at the box size (see `resizeImages`).                      |
| `text`, `fontSize`, `fontFamily`, `fontWeight`, `lineHeight`, `maxLines`, `textAlign` | Text (wraps at `w` when set; the last line ends with an ellipsis past `maxLines`).                 |
| `layout`, `gap`, `padding`, `justify`, `align`                                        | `row` or `column` layout of the children.                                                          |
| `grow`, `absolute`                                                                    | A child's share of the free space; outside the layout.                                             |
| `itemSize`                                                                            | Every child has this size along the row or column: placed by index, without measuring (fast path). |
| `layer`                                                                               | A translate layer (below).                                                                         |

Tree: `insert(child, before?)`, `remove(child)`, `clear()`. A text node's size comes from its text
(`measure()` is sync). `screenRect()` gives the node's box on the stage.

### Layers

`layer: true` makes a node a translate layer. Its children's quads are written in the layer's own
space, and the vertex shader adds the layer's offset: moving the layer (its `x`/`y`, or a parent
that moves it) changes one uniform and touches none of its quads. Use it on what scrolls: a page
that scrolls up and down, a rail's content (the virtual list's content is a layer by itself).

- The quads of a layer are not culled against the screen (they move without being visited), so
  keep what is in a layer bounded: a virtual list, a page of a few rails. Images and text in it
  still load only when they come within `preloadMargin` of the screen.
- Offsets are whole canvas pixels, so text stays sharp while it scrolls.
- 63 layers can be active at once (the GPU's uniform space); a layer past that acts as a plain
  node. Layers nest.
- A clip inside a moving layer rebuilds the draw order while it moves (its scissor moves).

### Layout

`layout: "row" | "column"` lays out the children: `padding`, `gap`, `justify` (`start`, `center`,
`end`, `space-between`, `space-around`, `space-evenly`), `align` (`start`, `center`, `end`,
`stretch`) and the children's `grow`. A container without `w` or `h` takes its content's size.
Only dirty containers are laid out again, deepest first.

### Stats

`renderer.stats` after each drawn frame: `frames`, `idle` (requests that found nothing to do),
`drawCalls`, `quads`, `uploadBytes`, `textureBytes` (`imageBytes` + `textBytes`),
`pendingUploads`, `frameMs` and its parts (`uploadMs`, `layoutMs`, `updateMs`, `drawMs`),
`written` (nodes rewritten or shifted), `rebuilt` (the draw order was rebuilt), `contextLosses`,
`imageWorker` (images are decoded in a worker).

## Opt-in parts

Each is a subpath; an app that does not import one does not ship it (`pnpm size` checks it).

### `@tv-stack/renderer/animation`

```ts
import { createAnimator, easings } from "@tv-stack/renderer/animation";

const animator = createAnimator(renderer);
animator.tween(card, { scale: 1.08 }, { duration: 150, easing: easings.easeOut });
animator.spring(row, { x: -480 }, { stiffness: 170, damping: 26 });
```

Tweens (`duration` and `delay` in ms, `easing`) and springs (`stiffness`, `damping`, `mass`,
`precision`; a new target keeps the velocity) on `x`, `y`, `scale` and `alpha`. They run on the
renderer's frame loop: none running, no frames. Each returns `{ finished, stop() }`; the animator
also has `stop(node, prop?)`, `target(node, prop)` and `running` (a count).

### `@tv-stack/renderer/virtual`

```ts
import { createVirtualList } from "@tv-stack/renderer/virtual";

const rail = createVirtualList({
  parent: railNode,
  count: 20,
  itemSize: 240,
  gap: 24,
  viewport: 1920,
  animator,
  create: (i) => makeCard(i),
  mounted: (i, node) => {}, // register focus here
  destroy: (i, node) => {},
});
rail.scrollTo(5); // animates the content's translate only
```

Only the items on screen (plus `margin` items, default 2) exist; while a scroll animates, the
items along its path exist until it ends. Options: `direction` (`row`, `column`), `padding`,
`align` (`start` at `offset`, `edge`, `center`), `duration` (250), `easing`. The list: `content`,
`item(i)`, `range()`, `scrollTo(i, animate?)`, `scroll()`, `setCount(n)`, `destroy()`.

### `@tv-stack/renderer/stats`

`createStatsOverlay(renderer, { x, y, interval })` draws a box on top of the scene with the fps
of drawn frames, the worst gap between frames, the work per frame (ms), draw calls, quads and
texture MB. Frames are drawn only when something changes, so an idle screen shows no fps: read it
while moving.

### `@tv-stack/renderer/solid`

A Solid 2 universal renderer with `view` and `text` elements whose props are the node
properties, plus focus props backed by `@tv-stack/focus`:

```tsx
/** @jsxImportSource @tv-stack/renderer/solid */
import { createFocusEngine } from "@tv-stack/focus";
import { render } from "@tv-stack/renderer/solid";

const focus = createFocusEngine();
render(
  () => (
    <view focusGroup={{ topology: "row", memory: true }}>
      <view focusable autofocus w={240} h={360} radius={12} color="#202030" onFocusChange={(on) => setFocused(on)}>
        <text y={372} fontSize={28}>
          Title
        </text>
      </view>
    </view>
  ),
  renderer,
  focus,
);
document.addEventListener("keydown", (e) => focus.handleKey(e));
```

Compile JSX with `@solidjs/compiler` (`generate: "universal"`, `moduleName:
"@tv-stack/renderer/solid"`); JSX types come from `@tv-stack/renderer/solid/jsx-runtime`
(`jsxImportSource`). Focus props: `focusable`, `focusGroup`, `focusOrder`, `autofocus`,
`onAction`, `onFocusChange`, `onWithinChange`, `focusRef`. A `style` object sets several
properties. `renderInto(code, node)` renders under any node (the virtual list's items),
`registerFocus`/`unregisterFocus`/`focusNodeOf` connect nodes made outside the tree.

## Benchmark

`examples/renderer-bench` draws the same OTT home screen (top nav, a hero with buttons, 6 rails of
20 cards with an image and a title, a focused card scaled with a border and shadow) with this
renderer and with `@solidtv/renderer` 2.1.0 + `@solidtv/solid` 2.0.0-1, and runs the same key
script on both: 19 Rights along a rail, 19 fast Lefts, 5 Downs through the rails, 19 fast Rights,
6 fast Ups and 6 fast Downs.

### Results

Headless Chrome 158.0.8127.109, darwin arm64, GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version). Canvas 1920x1080, median of 3 runs.

| Renderer                             | CPU | fps avg | fps 1% low | dropped | frame p95 (ms) | rAF work avg / p95 (ms) | key handler avg / max (ms) | draw calls / frame (max) | textures (MB) | JS heap (MB) | first frame (ms) |
| ------------------------------------ | --- | ------- | ---------- | ------- | -------------- | ----------------------- | -------------------------- | ------------------------ | ------------- | ------------ | ---------------- |
| @tv-stack/renderer                   | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.28 / 0.70             | 0.48 / 2.7                 | 1.0 (1)                  | 40.4          | 3.1          | 46               |
| @tv-stack/renderer                   | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.12 / 0.70             | 0.22 / 2.6                 | 1.0 (1)                  | 40.4          | 3.1          | 120              |
| @tv-stack/renderer                   | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.18 / 1.20             | 0.31 / 3.0                 | 1.0 (1)                  | 40.4          | 3.1          | 176              |
| @tv-stack/renderer, no virtual rails | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.25 / 0.50             | 0.21 / 2.2                 | 1.0 (1)                  | 40.4          | 3.2          | 43               |
| @tv-stack/renderer, no virtual rails | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.14 / 0.90             | 0.09 / 1.6                 | 1.0 (1)                  | 40.4          | 3.2          | 128              |
| @tv-stack/renderer, no virtual rails | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.16 / 1.00             | 0.10 / 2.2                 | 1.0 (1)                  | 40.4          | 3.2          | 156              |
| @solidtv/renderer                    | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.30 / 0.70             | 0.21 / 2.0                 | 42.4 (66)                | 58.3          | 4.2          | 80               |
| @solidtv/renderer                    | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.09 / 0.40             | 0.07 / 1.4                 | 42.4 (66)                | 58.3          | 4.2          | 158              |
| @solidtv/renderer                    | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.13 / 0.70             | 0.11 / 1.7                 | 42.4 (66)                | 58.3          | 4.2          | 228              |

| App     | JavaScript (min) | gzip     | by chunk (gzip)                                                              |
| ------- | ---------------- | -------- | ---------------------------------------------------------------------------- |
| tvstack | 107.3 KB         | 41.6 KB  | tvstack 2.4, data 3.7, tvstack-renderer 16.9, solid 15.7, tvstack-focus 2.8  |
| solidtv | 305.9 KB         | 101.3 KB | solidtv 2.0, data 3.7, solidtv-solid 16.2, solid 15.7, solidtv-renderer 63.7 |

Main thread at 4x, tvstack (busy 250 of 10300 ms, median of 231 / 235 / 248 / 250 / 256 / 260 / 277): (program) 35.9%, tvstack-renderer 28.3%, texSubImage2D 9.6%, bench harness and scene data 7.2%, (garbage collector) 3.1%, requestAnimationFrame 2.6%, fillText 2.1%, solid 2%

Main thread at 4x, tvstack-all (busy 243 of 10292 ms, median of 218 / 230 / 232 / 243 / 249 / 250 / 267): (program) 42.5%, tvstack-renderer 23.7%, texSubImage2D 9.8%, bench harness and scene data 5.4%, requestAnimationFrame 4.1%, tvstack-focus 2.9%, (garbage collector) 2.1%, clear 2%

Main thread at 4x, solidtv (busy 241 of 10286 ms, median of 231 / 233 / 234 / 241 / 253 / 255 / 261): (program) 38.9%, solidtv-renderer 30.5%, bench harness and scene data 7.3%, solidtv-solid 4.8%, texImage2D 3%, bindTexture 1.9%, solid 1.9%, requestAnimationFrame 1.7%

How to read it (December 2026, after step 0's two fixes):

- **60 fps held for every variant at 1x, 4x and 6x CPU throttling** on this machine: 0 dropped
  frames, frame p95 16.7-16.8 ms (one vsync). The page's own `requestAnimationFrame` loop is
  what is timed, so a stall anywhere on the main thread or in the compositor shows up as a
  dropped frame.
- **Texture memory: 40.4 MB against 58.3 MB.** Posters are fetched, decoded and resized to their
  drawn size in a Web Worker (`createImageBitmap` with resize options, else an `OffscreenCanvas`),
  so `resizeImages` is on by default without the 50-70 ms decode stalls it caused on the main
  thread in step 0 (where it was off, and textures took 88 MB).
- **Main-thread busy time: at parity, within this machine's noise.** Over the 10 s run at 4x,
  the median of 7 interleaved profiles is 250 ms for ours and 241 ms for @solidtv/renderer (243 ms
  without virtual rails); step 0 was 344 against 246. The runs spread over 230-280 ms for both, so
  the difference is smaller than the noise. What brought it down: images off the main
  thread, and translate layers (a scrolled page or rail moves by a uniform offset, so its children
  are not visited or written again). What is left of ours: `texSubImage2D` of text (about 14 ms:
  titles are Canvas2D text uploaded to an atlas, where @solidtv draws SDF text with no upload) and
  rebuilds of the draw order when a virtual rail mounts or unmounts items. Tried and dropped
  because they cost more: `willReadFrequently` text canvases, alpha-only text pages, RGBA text
  pages and a pool of text canvases.
- **Also:** 1 draw call per frame against 42 (up to 66), first frame 25-30% sooner, 3.1 MB of
  JavaScript heap against 4.2, and 41 KB gzip for the whole app against 101 KB.
- **What this does not show:** a desktop GPU (Apple M2 through ANGLE Metal) with a throttled
  CPU is not a TV. Throttling slows JavaScript, not the GPU, the GPU process, or image decoding
  threads. A TV's GPU is much slower: see On a TV below.

### On a TV

Samsung UA43TU8000 (2020), Tizen 5.5, Chromium 69, GPU Mali (`Mali-TDVX`), 1920x1080, the packaged
app (`results/tv-<app>.json`), one run each:

| Renderer           | fps avg | fps 1% low | dropped | frame p50 / p95 / max (ms) | rAF work avg / p95 (ms) | draw calls | textures (MB) | first frame (ms) |
| ------------------ | ------- | ---------- | ------- | -------------------------- | ----------------------- | ---------- | ------------- | ---------------- |
| @tv-stack/renderer | 48.5    | 20.1       | 105     | 19.5 / 40.2 / 63.4         | 1.44 / 5.3              | 1          | 40.4          | 456              |
| @solidtv/renderer  | 53.0    | 21.8       | 51      | 18.6 / 28.6 / 53.7         | 1.60 / 5.3              | 42.3 (66)  | 58.3          | 1105             |

- **The TV is bound by its GPU, not its CPU.** The renderer's JavaScript is 1.4-1.6 ms per frame
  for both. Frames where nothing is drawn are a steady 16.9 ms; a frame that draws the whole
  1080p screen takes about 20 ms on this GPU even with a shader that only samples a texture, so
  both renderers miss some vsyncs while the rails scroll.
- **What the TV found, and what was fixed.** The first run on the TV gave 33.8 fps (321 dropped)
  against 56.7: (1) Chromium 69 takes `createImageBitmap`'s resize options and ignores them, so
  posters were kept at their file size (88 MB); the worker now checks the bitmap's size and
  scales it on an `OffscreenCanvas` (40.4 MB, 38.0 fps). (2) The fragment shader ran in highp and
  computed the rounded-rect distance for every pixel; in mediump (texture coordinates stay highp)
  and with that distance only for quads with a radius, a border or a shadow, a full-screen frame
  went from 32 ms to 20 ms (42.2 fps, then 48.5 fps).
- **What is left:** 4.5 fps and a longer p95 (40 against 29 ms) on the frames that scroll a rail.
  Not looked into yet: the cost of the 8-way texture choice in the shader, and the order of the
  draw (one draw call for everything, against @solidtv's batches by shader).
- Textures 40.4 MB against 58.3 MB, and the first frame in less than half the time.

### Run it

```bash
pnpm build
pnpm --filter example-renderer-bench bench -- --throttle 1,4,6 --runs 3
```

It writes `examples/renderer-bench/results/results.{md,json}`. `CHROME_PATH` picks the browser.

### Run it on a TV

**Samsung Tizen TV (packaged app).** `scripts/tizen.mjs` builds the benchmark as a Tizen web app
(`.wgt`: the pages, posters and fonts inside it, one classic script per page), signs it, installs
it with `sdb`, starts it and collects the results:

1. On the TV: open Apps, type `12345` on the remote, turn Developer Mode on, enter this computer's
   LAN address as the Host PC IP, then restart the TV (hold the power button until it restarts).
   The TV and the computer must be on the same network.
2. On the computer: Tizen Studio with the TV extension and a Samsung certificate profile
   (Certificate Manager) made for this TV: its distributor certificate must list the TV's DUID,
   which the script checks before it installs (without it the TV refuses with "Check certificate
   error").
3. Run, with the TV's address:

   ```bash
   pnpm build
   pnpm --filter example-renderer-bench tizen -- 192.168.1.20
   ```

   It runs `sdb connect <TV>:26101`, `tizen package -t wgt -s <active profile>`, `tizen install`
   and `tizen run`, then listens on port 5191. The app's launcher starts "Run both" by itself
   (ours, then @solidtv/renderer, 5 s apart; `--manual` to pick with the remote instead). Do not
   touch the remote during a run. Each result shows on the TV, comes back to the launcher (Up,
   Down, Enter; Back to leave), and is POSTed to the computer, which prints it and writes
   `examples/renderer-bench/results/tv-<app>.json` (with the TV's user agent).

   Options: `--profile <name>`, `--profiles <profiles.xml>` (where that profile is listed; by
   default the Tizen CLI's file, else the VS Code Tizen extension's), `--host <this computer's
address>`, `--port <collector>`, `--package-only` (no TV: just
   `dist-tizen/RendererBench.wgt`). `TIZEN_CLI` and `SDB` point at
   the tools when they are not in `~/tizen-studio`. When `sdb connect` fails, Developer Mode is
   off or has another Host PC IP.

**Any TV browser, or webOS.** `pnpm --filter example-renderer-bench dev` serves the pages on the
LAN (port 5190): open `http://<computer>:5190/` (the launcher), or
`http://<computer>:5190/tvstack.html?run&fps` and `solidtv.html?run&fps` directly. Add
`&report=http://<computer>:5191/results` to have results POSTed to a collector.

**Reading the screen:**

- The result box (bottom left, after a run): fps average and 1% low, dropped frames, frame time
  p50/p95/max, the renderer's JavaScript per frame (`rAF work`), draw calls, texture MB, first
  frame. 60 fps with 0 dropped frames and a p95 of 16.7 ms is a steady 60 Hz.
- `?fps` (both pages, top right): the browser's frame rate (all `requestAnimationFrame`
  callbacks) and the worst frame gap of the last second.
- `?stats` (ours): the renderer's overlay. `fps` counts drawn frames; `gap` is the worst time
  between two drawn frames (above 17 ms is a dropped frame at 60 Hz); `work` is the JavaScript
  and GL call time of the last frame; then draw calls, quads and texture MB. Hold an arrow key:
  fps should stay at 60 and `gap` under 17.

## Old TV engines

The build lowers syntax to Chromium 68, and the code calls no newer built-in (`pnpm legacy`).
WebGL1 only, with `OES_element_index_uint` for more than 16383 quads (or WebGL2 with `webgl2`).
Text uses Canvas2D (`fillText`, `measureText`). Images are loaded with `XMLHttpRequest` (which
also reads the `file:` URLs of a packaged TV app; `fetch` does not) and decoded with
`createImageBitmap` in a Web Worker made from a `blob:` URL, resized there to the node's size
(when an engine refuses the resize options or ignores them, as Chromium 69 on Tizen 5.5 does: on
an `OffscreenCanvas` where there is one, else at the image's own size). The fragment shader runs
in `mediump` (texture coordinates in `highp` where the GPU has it): TV GPUs run `highp` at half
speed. Without a worker, the same runs on the main thread's event loop, and an
`<img>` with `decode()` where `createImageBitmap` is missing. `renderer.stats.imageWorker` says
which one runs.

## Limits (step 0)

- Translate and uniform scale only: no rotation, no non-uniform scale.
- Text is Canvas2D rasterised per line: no MSDF, so text scaled up is blurry until it is drawn
  again at the new size, and a new line costs a raster and an upload.
- No instancing: 4 vertices of 14 floats per quad. The ANGLE/WebGL2 instanced fast path is not
  done.
- Clips are scissor rectangles: a clip inside a scaled node is clipped to its box, not to
  rounded corners.
- No effects (blur of what is behind, masks, shaders per node).
- The numbers above are from a desktop GPU with a throttled CPU; TV numbers are still to be
  taken.
