# @tv-stack/renderer

A renderer for TV apps: a retained tree of nodes drawn with WebGL1, on demand (WebGL2 and
WebGPU are opt-in: [Backends](#backends-tv-stackrendererwebgl2-webgpu-gpu)). It is built for a steady 60 fps on TV hardware (webOS, Tizen and other Chromium 68+ engines):

- **No work when nothing changed.** A frame runs only when a node is dirty; a frame that finds
  nothing dirty makes no GL call, and neither does one whose changes are all off the screen (an
  image that arrives for a card further down): the screen keeps the last frame.
- **Cheap pixels, few GL calls.** Rounded boxes, borders, shadows, solid and gradient fills,
  images and text lines are quads in one vertex buffer, drawn by small programs that share one
  vertex shader: a plain fill or image only reads a color or a texel, and only quads with rounded
  corners, a border or a shadow compute the distance to their edge. Quads that do not overlap are
  batched by program and texture whatever their order in the tree (the cards of a rail, their
  titles), and a batch wholly off the screen (the rails a page scrolled away) is not drawn, so
  the benchmark's home screen is about 13 draw calls a frame. A fill under an opaque image of the
  same box (a placeholder color under a poster) is not drawn once the image is in.
- **Only what changed is uploaded.** Each quad has a fixed slot in the buffer; a frame uploads the
  slots that changed (`bufferSubData` of merged ranges). A node that only moved gets its quads
  shifted, not rewritten, and a **layer** (a scrolling page or rail) moves everything in it with
  one shader uniform: no quad of it is touched.
- **Bounded textures.** Images go to shelf-packed atlas pages (big ones to their own page), text
  lines to alpha atlas pages a quarter page tall (a screen's lines fill a few hundred rows); both
  under a byte budget with LRU eviction that never evicts what
  was drawn in the last 2 frames. The budget counts whole textures (an atlas page is 16 MB however
  full), so when a page is full a new image takes the place of the least recently drawn one of its
  size: one image goes for one, and the images of rows that just left stay for when they come back. Uploads are spread over frames under a time budget. Images are
  loaded, decoded and resized to the size they are drawn in a Web Worker: the main thread only
  uploads them.
- **Images ahead of time.** `renderer.preload` (and the virtual lists' `preload`) loads the
  images of what will come on screen at the lowest priority, in quiet moments, so scrolling to
  them uploads nothing.
- **Sharp images.** An image is drawn texel on pixel at the size it was resized to, so the GPU's
  filter does not soften it. A node drawn bigger than its image (a focused card scaled up) gets
  the image again at the size it is drawn, once that size stops changing, placed on whole
  pixels; it is freed as soon as the node changes size again, so it costs one decode and one
  upload per focus move, and the texture memory of one card.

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
| `imageBudget`       | 128 MB          | Bytes of image textures to keep (whole textures: a 2048 atlas page is 16 MB) before evicting the least recently drawn, of the new image's size first.                                                                                                                                                                                                             |
| `textBudget`        | 16 MB           | Bytes of text textures (one byte per texel).                                                                                                                                                                                                                                                                                                                      |
| `atlasSize`         | 2048            | Size of an atlas page (lowered to the GPU's limit).                                                                                                                                                                                                                                                                                                               |
| `uploadBudget`      | 4               | Milliseconds per frame for texture uploads and text rasterising; at least one upload per frame.                                                                                                                                                                                                                                                                   |
| `preloadMargin`     | 540             | Images this far outside the screen (stage pixels) are loaded ahead.                                                                                                                                                                                                                                                                                               |
| `resizeImages`      | `true`          | Decodes images at their drawn size, so an atlas holds no more pixels than the screen shows. `false` keeps the file's size and lets the GPU scale it.                                                                                                                                                                                                              |
| `imageWorker`       | `true`          | Loads, decodes and resizes images in a Web Worker (from a `blob:` URL). Falls back to the main thread where a worker cannot start (a CSP without `worker-src blob:`) or lacks `createImageBitmap`. Resizing on the main thread stalls frames in Chrome (10 dropped frames per run at 6x in the benchmark): without the worker, think about `resizeImages: false`. |
| `imageDecoder`      | built in        | Loads and decodes the images instead of the built-in decoder (then `imageWorker` is not read). See `@tv-stack/renderer/image-url`.                                                                                                                                                                                                                                |
| `damage`            | `false`         | Redraws only the changed part of the screen (needs a preserved drawing buffer: a copy on some GPUs).                                                                                                                                                                                                                                                              |
| `subpixel`          |                 | `subpixel` from [`/subpixel`](#tv-stackrenderersubpixel): draws everything at its exact place with antialiased edges. Without it, text goes on whole canvas pixels and straight edges are not antialiased.                                                                                                                                                        |
| `webgl2`            | `false`         | Tries a WebGL2 context first (32-bit indices without an extension), with the WebGL1 programs. For the WebGL2 backend, see `backend`.                                                                                                                                                                                                                              |
| `backend`           | WebGL1          | Another backend: `webgl2` from `/webgl2`, or what `requestWebGPU()` (`/webgpu`) or `pickBackend()` (`/gpu`) resolves to (`null`: WebGL1). Not read with `subpixel`, which draws with its own. See [Backends](#backends-tv-stackrendererwebgl2-webgpu-gpu).                                                                                                        |
| `contextAttributes` |                 | Extra context attributes.                                                                                                                                                                                                                                                                                                                                         |

The renderer: `root`, `canvas`, `width`, `height`, `ratio`, `stats` (below), `createNode(props)`,
`requestFrame()`, `addTicker(tick)` (runs before each frame while it returns `true`),
`onFrame(listener)`, `flush()` (draw now), `measureText(text, style)` (sync),
`preload(src, w, h, fit?)` (below), `destroy()`. The stage keeps its size, unless the app imports
[`/resize`](#tv-stackrendererresize).

**Preloading.** `renderer.preload(src, w, h, fit?)` loads an image before a node draws it, at the
size the node will have (`w` x `h` stage pixels, and the node's `fit`: the same texture the node
then uses), and returns a
function that cancels it. It has the lowest priority: at most 2 decodes at once and none while an
image a node waits for is decoding; at most one upload a frame, once nothing has animated for
200 ms, within `uploadBudget`. A cancelled preload is not decoded, or not uploaded; an uploaded one
stays in the atlas under `imageBudget` (LRU) like any other image. `stats.preloads` counts the
ones not uploaded yet. `./virtual` calls it for the items of a rail (`preload` below).

### Nodes

Every property is a setter that marks what it changes; `node.set(props)` sets several.

| Property                                                                              | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `x`, `y`, `w`/`width`, `h`/`height`                                                   | Box in the parent's space. In a row or column, `x` and `y` are added to where the line puts the node (below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `scale`, `pivotX`, `pivotY`                                                           | Uniform scale around the pivot (default the center). No rotation: clips stay scissor rectangles.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `alpha`, `hidden`                                                                     | Opacity (multiplied into the children); `hidden` skips the node and its children.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `clip`                                                                                | Children are clipped to the box.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `color`, `colorEnd`, `gradient`                                                       | Fill, or a `vertical`/`horizontal` gradient; the text color of a text node; the tint of an image.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `radius`, `border: { width, color }`, `shadow: { color, blur, spread, x, y }`         | Rounded corners, an inside border, a blurred shadow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src`                                                                                 | Image URL, drawn over the fill, decoded at the box size (see `resizeImages`). One that comes after its node took another `src` is not uploaded.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `texture`                                                                             | Live `DynamicTexture` (canvas, bitmap, video), drawn over the fill; takes precedence over `src`. Made with the opt-in `/dynamic-texture` (below).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `fit`                                                                                 | How the image fills the box: `fill` (default) stretches it, `contain` draws all of it at its own shape in the middle (the fill and border show around it), `cover` fills the box with the middle of the image.                                                                                                                                                                                                                                                                                                                                                                             |
| `onLoad(node, { width, height })`, `onError(node, error)`                             | The image is in and drawn (with the file's own size), or did not load: once per `src`, after the frame.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `onLayout(node, { x, y, w, h })`                                                      | After the frame in which the node's place in its parent (layout included) or its size changed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `text`, `fontSize`, `fontFamily`, `fontWeight`, `lineHeight`, `maxLines`, `textAlign` | Text (wraps at `w` when set; the last line ends with an ellipsis past `maxLines`). Each line puts the font's cap height in the middle of its `lineHeight`, so a one-line label is centered top to bottom in a box of that height; the layout (`renderer.measureText`) gives the line's `baseline` and the font's `capHeight`. A line is measured at the size it is drawn at (the font size times the pixel ratio) and scaled back, so a font whose spacing changes with its size (a system font) lays out as wide as its glyphs show; `resize` with a new ratio measures every text again. |
| `layout`, `gap`, `padding`, `justify`, `align`                                        | `row` or `column` layout of the children.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `grow`, `absolute`                                                                    | A child's share of the free space; outside the layout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `itemSize`                                                                            | Every child has this size along the row or column: placed by index, without measuring (fast path).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `layer`                                                                               | A translate layer (below).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Tree: `insert(child, before?)`, `remove(child)`, `clear()`. A node removed keeps its children and
properties and can be inserted again, here or under another parent: all of it is drawn again. A node with no clip or layer in it, taken out and put back in before the next frame (a card a rail reuses, moved to another place), keeps its quads, and keeps the draw order when nothing it overlaps is drawn between where it was and where it goes. A text node's size comes from its text
(`measure()` is sync). `screenRect()` gives the node's box on the stage.

**Images: fit, events.** With `fit: "contain"` or `"cover"` the worker reads the file's size from
its first bytes (PNG, JPEG, GIF, WebP; another format is stretched) and decodes it at the size the
box shows: `contain` at the largest size of its own shape inside the box, `cover` the middle part
with the box's shape (`createImageBitmap`'s crop), so the atlas holds no hidden pixels and the
image still maps texel on pixel. Without resizing (`resizeImages: false`, or an `<img>` where
`createImageBitmap` is missing) the same comes from the quad and its texture coordinates. A
contained image keeps the fill under it (it does not cover the box), and the border goes on the
fill. `onLoad` and `onError` are called after the frame that drew the image, or found it failed:
once per `src` (a new size of the same `src` is not a new load), also when another node had
loaded it. The size is the file's own (from its bytes; for another format, the decoded size).

**`onLayout`** is called after the frame, for the nodes that have one and whose `x`/`y` (with
where their row or column put them), `w` or `h` changed: once per change (a scale or a move of a
parent is not one), and after the node's first frame. A frame that only moves things on the GPU
(a layer) calls none.

### Layers

`layer: true` makes a node a translate layer. Its children's quads are written in the layer's own
space, and the vertex shader adds the layer's offset: moving the layer (its `x`/`y`, or a parent
that moves it) changes one uniform and touches none of its quads. Use it on what scrolls: a page
that scrolls up and down, a rail's content (the virtual list's content is a layer by itself).

- The quads of a layer are not culled against the screen (they move without being visited), so
  keep what is in a layer bounded: a virtual list, a page of a few rails. Images and text in it
  still load only when they come within `preloadMargin` of the screen.
- A layer that moves is drawn where it is, to a fraction of a canvas pixel, so a slow scroll (a
  glide slowing down, the end of an ease) moves by even steps instead of whole-pixel ones (1, 0, 1,
  0). Once it holds still for a frame it is drawn on whole canvas pixels, so its text is sharp (with
  [`subpixel`](#tv-stackrenderersubpixel) it stays where it is).
- 63 layers can be active at once (the GPU's uniform space); a layer past that acts as a plain
  node. Layers nest.
- A clip inside a layer (a rail's viewport on a page that scrolls) keeps its place in the draw
  order while the layer moves: only its scissor follows, worked out again in place each frame, as
  when the clip node itself moves or changes size. A clip outside layers that moves builds the
  draw order again, because what it culls changes.

### Layout

`layout: "row" | "column"` lays out the children: `padding`, `gap`, `justify` (`start`, `center`,
`end`, `space-between`, `space-around`, `space-evenly`), `align` (`start`, `center`, `end`,
`stretch`) and the children's `grow`. A container without `w` or `h` takes its content's size.
Only dirty containers are laid out again, deepest first.

A child's own `x` and `y` are an offset from where the line puts it, on both axes: a card with
`y: 8` in a row sits 8 lower, one with `x: 24` in a column 24 to the right, and its siblings do
not move (the line's place is kept apart, in `_lx`/`_ly`, set by `place(x, y)`). A child that
leaves the layout (`absolute`, another parent, `layout: null`) is placed by `x` and `y` alone.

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
`precision`; a new target keeps the velocity) on `x`, `y`, `scale` and `alpha`. A tween ends as
soon as what is left of it would move less than a quarter pixel (`scale` counted on the node's
size, `alpha` in 1/255 steps): those last frames would show nothing new. They run on the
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
  preload: 8, // the posters of 8 more items on each side load ahead
  preloadItem: (i) => renderer.preload(posters[i], 240, 360),
});
rail.scrollTo(5); // animates the content's translate only

// A grid of 1000 posters, 6 per line, whose nodes are reused as it scrolls.
const grid = createVirtualList({
  parent: page,
  count: 1000,
  direction: "column",
  lanes: 6,
  laneSize: 240,
  laneGap: 40,
  itemSize: 400,
  gap: 40,
  margin: 1,
  animator,
  create: (i) => makeCard(i),
  reuse: (node, i) => showCard(node, i), // the node of an item that left shows item i
  mounted: (i, node) => registerFocus(i, node),
  destroy: (i) => unregisterFocus(i),
});
const down = grid.neighbor(focused, "down"); // the item an arrow goes to (-1: none)
```

Only the lines on screen (plus `margin` lines, default 2) exist; while a scroll animates, the lines
along its path exist until it ends, and a jump makes only where it lands. Ranges are whole lines,
so a focus engine's `grid` group of the made items (registered with `order: i`) steps by `lanes`
like the full grid: with `margin: 1` or more, the item an arrow goes to is always made before
focus moves (the test moves focus down a 1000-item grid and back with `@tv-stack/focus`).

| Option                                              | What it does                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `count`, `create(i)`                                | The number of items, and the node of a new one (the list places it).                                                                                                                                                                                                                                                                                                                    |
| `itemSize`                                          | Size along the list: a number, a function of the index (with `lanes`, a line's size is its first item's), or left out to measure each made item (its `w` or `h` after its own layout; the largest of a line) with `estimatedSize` (100) for the lines not made yet. The line at the top of the screen stays put when lines before it are measured; `remeasure()` reads the sizes again. |
| `lanes`, `laneSize`, `laneGap`                      | Items side by side across the list (a grid): item `i` is in line `floor(i / lanes)`, lane `i % lanes`, placed `laneSize + laneGap` apart. Default 1.                                                                                                                                                                                                                                    |
| `reuse(node, i)`                                    | Recycling: the node of an item that left is handed to the next item that comes, kept in the content with its quads (nodes left over stay, off the screen, up to a line more than the margins). Without it, every item is a new node.                                                                                                                                                    |
| `mounted(i, node)`, `destroy(i, node)`              | An item came (register its focus here), or left (before its node is reused, or after it is removed).                                                                                                                                                                                                                                                                                    |
| `direction`, `gap`, `padding`, `viewport`, `margin` | `row` (default) or `column`; space between lines; before the first and after the last; the visible length (default the parent's); lines kept beyond the screen on each side (2).                                                                                                                                                                                                        |
| `align`, `offset`, `animator`, `duration`, `easing` | Where `scrollTo` puts an item: `start` at `offset`, `edge`, `center`; the scroll's animation (250 ms; without an animator it jumps).                                                                                                                                                                                                                                                    |
| `preload`, `preloadItem(i)`                         | Preloading (below).                                                                                                                                                                                                                                                                                                                                                                     |

The list: `content`, `item(i)`, `range()`, `scrollTo(i, animate?)`, `scroll()`, `setCount(n)`,
`neighbor(i, direction)` (the item an arrow key goes to: a line along the list, a lane across; down
from a line above a shorter last line goes to its last item), `remeasure()`, `destroy()`.

With `preload` (items, default 0) and `preloadItem(i)`, the list calls `preloadItem` for the made
items and `preload` more on each side, and calls the cancel function it returns when an item
leaves that range. The made items are included because a made item far from the screen (a rail
further down the page) asks for its image only once it comes within `preloadMargin`.

**Measured** with `examples/renderer-bench/grid.html` (1000 posters, 6 per line, `@tv-stack/focus`
moving down 40 lines and back), every card made in one layer against `./virtual` with `reuse`:

| Grid              | CPU | JS heap MB (up / after the run) | Nodes in the tree | Quads drawn | Textures MB | First frame ms | Frame gap p50 / p95 / max ms | Gaps > 25 ms | Renderer work p50 / p95 / max ms |
| ----------------- | --- | ------------------------------- | ----------------- | ----------- | ----------- | -------------- | ---------------------------- | ------------ | -------------------------------- |
| every card made   | 1x  | 4.2 / 4.8                       | 3003 (1000 cards) | 1258        | 52.4        | 43             | 16.7 / 16.7 / 16.8           | 0            | 0.20 / 0.90 / 5.00               |
| ./virtual (reuse) | 1x  | 1.9 / 2.6                       | 129 (42 cards)    | 84          | 52.4        | 22             | 16.7 / 16.8 / 16.8           | 0            | 0.10 / 0.60 / 3.40               |
| every card made   | 4x  | 4.2 / 4.8                       | 3003 (1000 cards) | 1258        | 52.4        | 141            | 16.7 / 16.8 / 16.8           | 0            | 0.40 / 2.70 / 18.50              |
| ./virtual (reuse) | 4x  | 1.9 / 2.6                       | 129 (42 cards)    | 84          | 52.4        | 73             | 16.7 / 16.8 / 16.8           | 0            | 0.10 / 1.40 / 3.30               |
| every card made   | 6x  | 4.3 / 4.8                       | 3003 (1000 cards) | 1258        | 52.4        | 207            | 16.7 / 16.7 / 16.8           | 0            | 0.30 / 3.80 / 27.80              |
| ./virtual (reuse) | 6x  | 1.9 / 2.6                       | 129 (42 cards)    | 84          | 52.4        | 95             | 16.7 / 16.7 / 16.8           | 0            | 0.10 / 1.40 / 3.50               |

Headless Chrome on a desktop (a GPU that is not a TV's, CPU throttled). With `./virtual` the
grid holds 42 cards instead of 1000 (129 nodes against 3003), less than half the JavaScript heap
(1.9 MB against 4.2), 84 quads drawn a frame against 1258 (a layer's quads are not culled: every
made card is drawn), a first frame about twice as fast, and the renderer's work per frame at 4x
and 6x CPU 1.4 ms at p95 and 3.5 ms at worst against 2.7-3.8 and 18.5-27.8 ms. Textures are the
same: images load only near the screen either way. Run it with
`pnpm --filter example-renderer-bench grid` (`results/grid.md`).

### `@tv-stack/renderer/stats`

`createStatsOverlay(renderer, { x, y, interval })` draws a box on top of the scene with the fps
of drawn frames, the worst gap between frames, the work per frame (ms), draw calls, quads and
texture MB. Frames are drawn only when something changes, so an idle screen shows no fps: read it
while moving.

### `@tv-stack/renderer/image-url`

```ts
import { createImageUrlDecoder } from "@tv-stack/renderer/image-url";

const renderer = createRenderer({
  imageDecoder: createImageUrlDecoder((src, w, h) => `${src}?width=${w}&height=${h}`),
});
```

`createImageUrlDecoder(imageUrl, worker = true)` is the built-in decoder loading each image from
`imageUrl(src, w, h)`, where `w` x `h` is the size it is decoded at in canvas pixels: the node's
size, or the bigger size of a node drawn scaled up (a focused card); 0 with `resizeImages: false`.
For a server that resizes: the TV then downloads and decodes no more pixels than it draws, and the
textures are the same size as without it. The picture is the server's resize, not the browser's:
use it with a resize as sharp as the browser's. `worker` is what `imageWorker` would be. It adds
35 bytes gzip to an app that imports it, and nothing to one that does not.

### `@tv-stack/renderer/dynamic-texture`

`createDynamicTexture(source?)` (or `new DynamicTexture(source?)`) creates a live WebGL1 texture
backed directly by a local pixel source (`HTMLCanvasElement`, `OffscreenCanvas`, `ImageBitmap`,
`HTMLVideoElement` or `HTMLImageElement`) without URL loading or image probing. Bind it to any node
with `node.texture = tex` (or `<view texture={tex} />` in `@tv-stack/renderer/solid`):

```ts
import { createRenderer } from "@tv-stack/renderer";
import { createDynamicTexture } from "@tv-stack/renderer/dynamic-texture";

const renderer = createRenderer({ target: document.body });
const canvas = document.createElement("canvas");
canvas.width = 1280;
canvas.height = 720;

const tex = createDynamicTexture(canvas);
const preview = renderer.createNode({ x: 80, y: 60, w: 960, h: 540, texture: tex, fit: "contain", radius: 8 });
renderer.root.insert(preview);

// Every frame (30-60 fps): redraw the source canvas and mark the texture dirty.
tex.update(); // or tex.invalidate(), or tex.update(nextBitmap)
```

- **Zero draw-order rebuilds at 30-60 fps.** When `tex.update()` / `tex.invalidate()` runs and the
  source dimensions did not change, the renderer uploads pixels in place via `texSubImage2D`
  without rewriting quads, uploading vertices, or rebuilding the draw order. When dimensions change,
  storage is reallocated via WebGL1 `texImage2D` and the bound nodes' UVs and `fit` geometry update
  automatically.
- **WebGL1 NPOT-safe.** Dynamic textures use `LINEAR` filtering and `CLAMP_TO_EDGE` wrapping with
  no mipmaps, so arbitrary non-power-of-two sizes work on WebGL1 / legacy TV engines.
- **Unready and `null` sources.** Setting `source` to `null` deletes the GPU texture and clears the
  quad. Unready sources (a `<video>` with `readyState < 2`, or a 0x0 canvas) are skipped safely
  without GL errors until ready.
- **Automatic GPU cleanup and context restore.** One `DynamicTexture` may be shared across multiple
  nodes (one upload, batched draw calls). Its WebGL texture is deleted automatically in the
  next frame after the last bound node leaves the tree (a node put back before that frame keeps
  it), when `tex.source` becomes `null`, or when `tex.destroy()` (which also sets
  its nodes' `texture` to `null`) or `renderer.destroy()` is called; re-inserting a node or recovering from `webglcontextlost`
  recreates and re-uploads from `tex.source`.
- **One renderer at a time.** A WebGL texture belongs to one context, so drawing a `DynamicTexture`
  in a second renderer while a node of the first still has it throws in the second one's frame.
  Create one for each renderer, or let the first draw a frame without it (or destroy it) first.
- **Size.** About 1.5 KB gzip to an app that imports it. In every other app only the `texture` property
  of a node and the question what it draws are left. The property takes what `createDynamicTexture`
  makes: anything else (a canvas) is a type error.

### `@tv-stack/renderer/resize`

```ts
import { resize } from "@tv-stack/renderer/resize";

addEventListener("resize", () => resize(renderer, innerWidth, innerHeight, devicePixelRatio));
```

`resize(renderer, width, height, ratio?)` gives the stage another size (`width`, `height`) and pixel
ratio (`ratio`, the current one when omitted) at run time: the canvas, the WebGL viewport and `root`
follow, `renderer.width`, `renderer.height` and `renderer.ratio` are the new ones, and no WebGL texture
is lost. When `ratio` changes, quads, layer offsets, text and images are drawn again at the new pixel
ratio; when only the size changes, `root` lays out again and nodes that come into view load and draw.
It does nothing when the size is the same or the renderer is destroyed. About 300 bytes gzip; with
`/dynamic-texture` too, about 1.8 KB for both.

### `@tv-stack/renderer/subpixel`

```ts
import { createRenderer } from "@tv-stack/renderer";
import { subpixel } from "@tv-stack/renderer/subpixel";

const renderer = createRenderer({ subpixel });
```

For video and motion graphics, where something moves by a fraction of a pixel per frame. Without it,
text at scale 1 moves by whole pixels and the straight edges of boxes and images have no
antialiasing, so slow motion goes 0, 1, 0, 0, 1. With it, text, boxes, images, borders, shadows, clips
and layers are drawn where they are, to a fraction of a canvas pixel, and an edge between two pixels
covers each by its share. On a TV app, leave it off: motion there is fast, and its shaders cost more.

Everything at 0.3 px a frame, how far each frame's step is from 0.3 px (RMS, in the pixels drawn;
`pnpm subpixel:check`):

| What moves              | Without | With  |
| ----------------------- | ------- | ----- |
| Text                    | 0.46 px | 0.006 |
| Box                     | 0.46 px | 0.002 |
| Image                   | 0.23 px | 0.002 |
| Box, radius 8           | 0.16 px | 0.002 |
| Image, radius 8         | 0.06 px | 0.002 |
| A clip over a still box | 0.45 px | 0.002 |

- **Text at rest.** The rule is the place, not the motion: text is always drawn exactly where it is. On
  a whole canvas pixel that is texel on pixel, the same pixels as without the option, so a title that
  comes to rest at whole coordinates ends sharp. Nothing is snapped when motion starts or stops, so
  there is no jump. The renderer does not know whether something moves, so each frame depends only on
  the scene: frame N is the same reached by playing or drawn first.
- **Centered text.** Centering would leave half pixels that only come from how wide the words are, so
  the option takes them out: `textAlign` places each line as if it were an even number of pixels
  wide, and a text without its own `w` or `h` gets an even size (up to a pixel more), so in the middle of
  an even box it is on whole pixels. When the box moves or grows, the text follows exactly.
- **Text that rests between pixels** (`x: 100.5`, an odd box, a scale) is softer: at half a pixel both
  ways, the worst case, it keeps about half of its sharpness (the squared differences between
  neighboring pixels). Round where it rests.
- **Seams.** Boxes and images that share an edge between two pixels show nothing of what is under
  them, opaque or not, also across clips and layers. Where four half-transparent boxes meet, one
  pixel can be off by 3%. Boxes with rounded corners are not joined. A box exactly over another one of
  the same size lets a little of the lower one show in the antialiased edge pixels.
- **Cost.** 300 cards (a box, an image, a text) all moving, on a laptop (Chrome, 1920x1080): 1.3 ms of
  JavaScript a frame against 0.8 ms, 2.3 ms against 1.5 ms with the GPU's work. One card of 300 moving:
  0.06 ms against 0.02 ms, and 0.8 ms against 0.6 ms. About 3 KB gzip to an app that imports it.
- An animation of `/animation` ends when a quarter pixel is left, which is then one step. For exact
  frames, set the places yourself for each frame and call `flush()`.

### Backends: `@tv-stack/renderer/webgl2`, `/webgpu`, `/gpu`

The root entry draws with WebGL1. Three subpaths add the newer APIs where the device has them,
with WebGL1 as the last resort:

```ts
import { activeBackend, createGpuRenderer } from "@tv-stack/renderer/gpu";

// WebGPU (navigator.gpu, an adapter and a device), else WebGL2, else WebGL1.
const renderer = await createGpuRenderer({ width: 1920, height: 1080 });
activeBackend(renderer)!.name; // "webgpu", "webgl2" or "webgl"
```

Or one backend alone (an app pays only for the one it imports):

```ts
import { createRenderer } from "@tv-stack/renderer";
import { webgl2 } from "@tv-stack/renderer/webgl2";
import { requestWebGPU } from "@tv-stack/renderer/webgpu";

createRenderer({ backend: webgl2 }); // WebGL1 where there is no WebGL2
// WebGPU starts asynchronously: ask for it first. null without navigator.gpu, an adapter or a device.
createRenderer({ backend: (await requestWebGPU({ fallback: webgl2 })) || webgl2 });
```

| Export                                               | What it does                                                                                                                                                                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webgl2` (`./webgl2`)                                | The WebGL2 backend. Without a WebGL2 context it gives the WebGL1 one; where WebGL2 is there but its shaders do not build, it warns in the console and gives the WebGL1 one (named `"webgl"`).                                |
| `requestWebGPU(options?)` (`./webgpu`)               | Resolves to a backend, or `null` without `navigator.gpu`, an adapter or a device. Options: `powerPreference` (default `"high-performance"`), `fallback` (the backend used when the device is lost for good; default WebGL1). |
| `pickBackend(backends?, powerPreference?)` (`./gpu`) | Resolves to the first of `backends` (default `["webgpu", "webgl2", "webgl"]`) the device has; WebGL1 is the last resort whether listed or not.                                                                               |
| `createGpuRenderer(options?)` (`./gpu`)              | `pickBackend(options.backends, options.powerPreference)`, then `createRenderer` with it. An app's own `backend` is used as it is.                                                                                            |
| `activeBackend(renderer)` (`./gpu`)                  | `{ name, canvas }`: the API drawing now and the canvas the picture is on; `null` once the renderer is destroyed.                                                                                                             |

`backend` takes a class (the renderer makes it with `new`, on its canvas) that implements the
exported `Backend` type.

What each one does with its API, beyond the WebGL1 backend (the same batches; what is wholly off
the screen is skipped, by WebGPU only when a whole bundle is, so it makes a few more draw calls):

- **WebGL2**: the quads are **instances**. One record of 24 words per quad, in draw order, in an
  RGBA32UI texture the vertex shader reads with `texelFetch`; a batch is one
  `drawArraysInstanced` of a 4-vertex strip after one `u_base` uniform. A moved or changed quad
  uploads 96 bytes instead of 224 (4 vertices), and there is no index buffer. The canvas size and
  the 64 layer offsets are one **uniform block** shared by every program. Atlas pages are immutable
  (**`texStorage2D`**; text pages are `R8`).
- **WebGPU**: **one render pass** a frame; the instance records are an instance-step vertex buffer
  written with `queue.writeBuffer` only where quads changed. The draws are recorded in **render
  bundles** when the draw order changes (one per run of batches with the same clip and layer), and
  each frame replays them, so a frame that moves layers (and the clips in them) encodes a handful of
  scissors and `executeBundles`. Images and text lines go to their page with
  **`copyExternalImageToTexture`**. It draws the whole canvas each frame: `damage` is not used.

`/dynamic-texture` and `/resize` work on every backend (on WebGPU a source of another size gets a
new texture).

**Context and device loss.** WebGL backends rebuild on `webglcontextrestored` as before. A lost
WebGPU device is asked for again; where there is none, the backend draws with its `fallback` on a
new canvas put in the old one's place in the page, with its size, id, classes and style (a canvas
that had WebGPU cannot have WebGL). `renderer.canvas` stays the canvas the renderer was given (a
resize of it is followed), `activeBackend(renderer).canvas` is the one in the page. The renderer
hears of every loss the same way: the backend sends `webglcontextlost` and
`webglcontextrestored` to the canvas the renderer was given, so an app listening there keeps working.

**Same picture.** `pnpm --filter example-renderer-bench backends -- --out <dir>` captures the
benchmark's home screen (3 focus states, with and without virtual rails) and mixed scene (4 places
down the page) drawn by each backend, and compares them with WebGL1 pixel by pixel:

| State                                   | WebGL2 vs WebGL1 | WebGPU vs WebGL1 | WebGPU upside down (`--flip`) |
| --------------------------------------- | ---------------- | ---------------- | ----------------------------- |
| home: hero ("Play" focused)             | 3,103 pixels     | 784 pixels       | 0 pixels                      |
| home: rail (third card focused)         | 267 pixels       | 47 pixels        | 0 pixels                      |
| home: down (fourth rail, page scrolled) | 1,844 pixels     | 53 pixels        | 0 pixels                      |
| mixed: top, 6 and 22 Downs away         | 0 pixels         | 0 pixels         | 0 pixels                      |
| mixed: 14 Downs away                    | 0 pixels         | 0 pixels         | 98 pixels                     |

Of 2,073,600 pixels, and every one that differs is one step (of 255) off in a channel, which the eye
does not see. WebGPU's on the home screen come from the direction the canvas is drawn in: WebGL in
Chrome draws the bottom row first and flips it (ANGLE), so a gradient's interpolated color can land
on the other side of half a step; drawn upside down too (`--flip`), they are gone.

**Cost.** `pnpm size`, gzipped, on top of the plain renderer: `./webgl2` +2.9 KB, `./webgpu`
+3.8 KB, `./gpu` (both) +5.8 KB. The `backend` option adds 10 bytes gzipped to an app that imports
none of them.

**Measured.** On the benchmark's mixed scene in desktop Chrome (Apple M2, CPU at 1x, 4x and 6x) every
backend holds 60 fps, and WebGL1 uses the least CPU: at 4x the main thread is busy 2.0 s of 55 s with
WebGL1, 2.1 s with WebGL2 and 2.6 s with WebGPU. So neither is a reason to leave the default there. WebGL2
has not been measured on a TV. Tables: `examples/renderer-bench/README.md`.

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
`focusRef` is called once the focus nodes inside the node are registered too (a group's ref sees
its items); `focusEngine()` returns the engine given to `render`.

### `@tv-stack/renderer/solid/nav`

`Row`, `Column` and `Grid` for the Solid binding: a focus group with a selected index, an
`onSelectedChanged` callback and scrolling that keeps the focused item in view, so an app does not
wire focus and scrolling by hand. The binding never imports it (`pnpm size`: `renderer-solid-nav`).

```tsx
/** @jsxImportSource @tv-stack/renderer/solid */
import { Column, Grid, Row } from "@tv-stack/renderer/solid/nav";

<Column h={1080} animator={animator} scroll="edge">
  {/* Virtual: only the cards near the screen exist. */}
  <Row
    w={1920}
    h={420}
    gap={24}
    padding={96}
    animator={animator}
    count={rail.items.length}
    itemSize={240}
    render={(i) => <Card item={rail.items[i]} />}
    onSelectedChanged={(i) => setInfo(rail.items[i])}
  />
  <Row w={1920} gap={24} selected={2} animator={animator}>
    <For each={buttons}>{(b) => <Button {...b} />}</For>
  </Row>
  <Grid w={1920} h={800} columns={6} itemWidth={240} itemHeight={360} gap={24} scroll="edge">
    <For each={movies}>{(m) => <Card item={m} />}</For>
  </Grid>
</Column>;
```

| Prop                                                  | What it does                                                                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `x`, `y`, `w`, `h`, `clip`                            | The viewport: scrolling keeps the focused item inside `w` (Row) or `h` (Column, Grid).                                       |
| `gap`, `padding`                                      | Space between items, and before the first and after the last.                                                                |
| `selected`                                            | The index to select: focuses it when focus is inside, else entering goes to it. Reactive.                                    |
| `onSelectedChanged`                                   | `(index, child)`: the focused item changed (also on the first entry).                                                        |
| `scroll`                                              | `start` (the item at `offset` from the start, default), `edge` (only as much as needed), `center`, `none`.                   |
| `offset`                                              | For `start`. Default: `padding`.                                                                                             |
| `animator`, `duration`, `easing`                      | Animates scrolling (`@tv-stack/renderer/animation`); without an animator it jumps.                                           |
| `wrap`                                                | Past the last item, the first.                                                                                               |
| `leave`                                               | Row and Column: an arrow along the list leaves it at its ends. Default: it stops there (a held Right ends on the last card). |
| `autofocus`, `onAction`, `onWithinChange`, `focusRef` | As on a `view`.                                                                                                              |
| `count`, `itemSize`, `render`                         | Row and Column: virtual (`@tv-stack/renderer/virtual`); also `margin`, `preload`, `preloadItem`.                             |
| `columns`, `itemWidth`, `itemHeight`                  | Grid: rows of `columns` cells of that size; it scrolls by rows.                                                              |

Each is a group with `memory: true`, so coming back into it focuses the item it had. In a virtual
list each item sits in a one-item group whose `order` is its index; `revealFocus` (for
`createFocusMemory(engine, { reveal: revealFocus })` of `@tv-stack/focus/memory`) makes a saved
item of a virtual list exist so a page comes back to it.

They never change how an item looks: its focus style is its own. The default focus style is a
border and a background (or text) color, with no scale: the frame of a key press then writes only
the quads of the two items, with no draw order to build again (a border, shadow or fill that comes
and goes keeps its quad, empty while it is off; so do an image that waits for its next file, a text line not drawn yet, and a leaf at alpha 0). After a rest (50 ms with nothing animated), a
virtual list's new item made off the screen is written in the frame after, so it does not slow
the frame that shows the focus; while keys are held it is written at once.

## Benchmark

`examples/renderer-bench` draws the same OTT home screen (top nav, a hero with buttons, 6 rails of
20 cards with an image and a title; the focused card gets a border and a title color, and is not
scaled, on both pages) with this
renderer and with `@solidtv/renderer` 2.1.0 + `@solidtv/solid` 2.0.0-1, and runs the same key
script on both: 19 Rights along a rail, 19 fast Lefts, 5 Downs through the rails, 19 fast Rights,
6 fast Ups and 6 fast Downs. `?scale` on either page brings back the earlier focus look (the card
scaled 1.08 with a shadow, in a 150 ms tween), which the results under Results and On a TV below
were measured with.

`?scene=mixed&rows=30` draws a second scene: a side menu and 30 rows of banners, posters, wide
16:9 cards, featured posters, vertical lists and grids, focus shown by a ring and a background
(no scale), with a key script through every kind. Its design and results are in
[`examples/renderer-bench/README.md`](../../examples/renderer-bench/README.md).

A third page, `lightning.html`, draws both scenes on `@lightningjs/renderer` 3.15.0 used directly
(no framework), with the same key scripts; the three-way results of both scenes, on the TV and on
the desktop, are under Three renderers in that README.

### Results

Headless Chrome 158.0.8127.109, darwin arm64, GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version). Canvas 1920x1080, median of 5 runs.

| Renderer                             | CPU | fps avg | fps 1% low | dropped | frame p95 (ms) | rAF work avg / p95 (ms) | key handler avg / max (ms) | draw calls / frame (max) | textures (MB) | JS heap (MB) | first frame (ms) |
| ------------------------------------ | --- | ------- | ---------- | ------- | -------------- | ----------------------- | -------------------------- | ------------------------ | ------------- | ------------ | ---------------- |
| @tv-stack/renderer                   | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.34 / 0.80             | 0.55 / 2.6                 | 13.2 (15)                | 53.8          | 3.3          | 48               |
| @tv-stack/renderer                   | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.13 / 0.70             | 0.23 / 2.4                 | 13.2 (15)                | 53.8          | 3.3          | 122              |
| @tv-stack/renderer, no virtual rails | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.33 / 0.80             | 0.26 / 2.3                 | 12.6 (15)                | 37.8          | 3.4          | 45               |
| @tv-stack/renderer, no virtual rails | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.17 / 0.90             | 0.11 / 2.2                 | 12.9 (15)                | 37.8          | 3.4          | 125              |
| @solidtv/renderer                    | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.27 / 0.70             | 0.19 / 1.8                 | 42.4 (66)                | 58.3          | 4.2          | 78               |
| @solidtv/renderer                    | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.11 / 0.60             | 0.07 / 1.2                 | 42.4 (66)                | 58.3          | 4.1          | 166              |

| App     | JavaScript (min) | gzip     | by chunk (gzip)                                                              |
| ------- | ---------------- | -------- | ---------------------------------------------------------------------------- |
| tvstack | 112.1 KB         | 43.7 KB  | tvstack 2.6, data 3.7, tvstack-renderer 18.8, solid 15.7, tvstack-focus 2.8  |
| solidtv | 306.0 KB         | 101.4 KB | solidtv 2.0, data 3.7, solidtv-solid 16.2, solid 15.7, solidtv-renderer 63.7 |

Main-thread profiles below are from the run before the off-screen batch skip and the shorter text pages (7 interleaved profiles at 4x; they do not touch the main thread's work):

Main thread at 4x, tvstack (busy 302 of 10302 ms, median of 230 / 251 / 294 / 302 / 309 / 326 / 508): tvstack-renderer 34.4%, (program) 34.4%, bench harness and scene data 6.7%, texSubImage2D 6.2%, (garbage collector) 2.9%, bufferSubData 1.8%, solid 1.8%, tvstack-focus 1.6%

Main thread at 4x, tvstack-all (busy 328 of 10290 ms, median of 283 / 293 / 306 / 328 / 332 / 341 / 367): (program) 35.7%, tvstack-renderer 30.8%, texSubImage2D 7.6%, bench harness and scene data 6.7%, requestAnimationFrame 2.7%, (garbage collector) 2.4%, bufferSubData 1.7%, clear 1.7%

Main thread at 4x, solidtv (busy 310 of 10297 ms, median of 248 / 253 / 286 / 310 / 312 / 338 / 340): (program) 38.9%, solidtv-renderer 25.6%, bench harness and scene data 7.7%, solidtv-solid 4.8%, requestAnimationFrame 3.8%, texImage2D 3.8%, solid 3.5%, getError 2%

How to read it (December 2026, after the TV round):

- **60 fps held for every variant at 1x and 4x CPU throttling (6x in earlier runs)** on this machine: 0 dropped
  frames, frame p95 16.7-16.8 ms (one vsync). The page's own `requestAnimationFrame` loop is
  what is timed, so a stall anywhere on the main thread or in the compositor shows up as a
  dropped frame.
- **Texture memory: 53.8 MB against 58.3 MB** (37.8 MB without preloading, as the no-virtual-rails
  rows show). Posters are fetched, decoded and resized to their drawn size in a Web Worker
  (`createImageBitmap` with resize options, else an `OffscreenCanvas`), so `resizeImages` is on
  by default without the decode stalls it caused on the main thread in step 0 (where it was off,
  and textures took 88 MB). With the virtual rails' `preload: 8`, the bench preloads all 120
  posters (4 atlas pages); the focused card's image at its drawn size adds 0.4 MB.
- **Main-thread busy time: at parity.** Over the 10 s run at 4x, the median of 7 interleaved
  profiles is 302 ms for ours and 310 ms for @solidtv/renderer (328 ms without virtual rails),
  with runs spread over 230-508 and 248-340 ms. Ours: `texSubImage2D` of text (titles are
  Canvas2D text uploaded to an atlas, where @solidtv draws SDF text with no upload), rebuilds of
  the draw order when a virtual rail mounts or unmounts items, and the batching that reorders
  quads. Tried and dropped because they cost more: `willReadFrequently` text canvases, alpha-only
  text pages, RGBA text pages and a pool of text canvases.
- **Also:** about 13 draw calls per frame against 42 (up to 66), first frame 26-38% sooner,
  3.3 MB of JavaScript heap against 4.2, and 43 KB gzip for the whole app against 101 KB.
- **What this does not show:** a desktop GPU (Apple M2 through ANGLE Metal) with a throttled
  CPU is not a TV. Throttling slows JavaScript, not the GPU, the GPU process, or image decoding
  threads. A TV's GPU is much slower: see On a TV below.

### Same picture, less work

Changes that draw exactly the same pixels with less work, checked with
`pnpm --filter example-renderer-bench capture` (the page's own pixels, read back after the draw
calls, at 3 focus states with and without virtual rails: 0 of 2,073,600 pixels differ in each of
the 6 captures; checked again on the bench's current default focus style, with and without virtual
rails and with `?scale`: 0 differ in each of the 9). Headless Chrome on an Apple M2, median of 5
runs, the build before and after (measured with the scaled focused card the bench had then, now
`?scale`):

| Page, CPU                | draw calls / frame (max) | textures (MB) | uploads (MB) | first frame (ms) | fps, dropped, p50 / p95 (ms) |
| ------------------------ | ------------------------ | ------------- | ------------ | ---------------- | ---------------------------- |
| virtual rails, 1x        | 25.8 → 13.2              | 56.8 → 53.8   | 11.4 → 11.4  | 46 → 48          | 60, 0, 16.7 / 16.7 (both)    |
| virtual rails, 4x        | 25.8 → 13.2              | 56.8 → 53.8   | 11.3 → 11.2  | 123 → 122        | 60, 0, 16.7 / 16.7 (both)    |
| no virtual rails, 1x     | 29.1 → 12.6              | 40.8 → 37.8   | 43.2 → 43.2  | 45 → 45          | 60, 0, 16.7 / 16.7 (both)    |
| no virtual rails, 4x     | 29.1 → 12.9              | 40.8 → 37.8   | 43.2 → 43.3  | 125 → 125        | 60, 0, 16.7 / 16.7 (both)    |
| @solidtv/renderer, 1x/4x | 42.4                     | 58.3          | 57.6 / 57.4  | 68-78 / 153-166  | 60, 0, 16.7 / 16.7           |

- **A batch wholly off the screen is not drawn** (`GLBackend.draw` checks its box plus its
  layer's offset): the rails the page scrolled away and the hero once it is above the screen.
  Half the draw calls. 85 bytes gzip.
- **Text pages are a quarter page tall** (2048x512, one byte per texel): the bench's 36 lines
  fill 316 rows, so its one text page is 1 MB instead of 4. More text gets more pages. 25 bytes
  gzip.
- **`@tv-stack/renderer/image-url`** (opt-in subpath) loads each image at the size it is decoded
  at from a resizing server; the default is unchanged. The `imageDecoder` option it plugs into
  costs 8 bytes gzip in the default build; the subpath adds 35 bytes to an app that imports it. The page's `?sized` asks for posters that `scripts/images.mjs` resized by area average:
  pixels differ inside the posters (up to 34 levels), because the picture is then the server's
  resize, not the browser's; that area average is softer than Chrome's (variance of the
  Laplacian 132-178 against 139-192 on the cards, 112 against 158 on the focused one). Use it
  with a server whose resize is as sharp as the browser's.
- **A clip in a layer moves its scissor, not the draw order:** a rail's clip on a page that
  scrolls (or a clip around a rail's layer while the rail scrolls) used to build the draw order
  again every frame of the move, index upload included. Its scissor is now worked out again in
  place. A page of 6 clipped rails of 16 cards (288 quads), on the fake GL of the tests, Apple M2:
  25.6 → 10.4 µs per frame scrolling down, 25.3 → 9.8 scrolling a rail, and 2,000 → 0 rebuilds in
  2,000 frames. The captures above, and the mixed scene's (`scene=mixed&rows=30`): 0 pixels
  differ in each of the 9. 148 bytes gzip.
- **Already done before:** the context is made with `alpha`, `depth`, `stencil` and `antialias`
  off (edges are anti-aliased in the shader); the fill under an opaque image is not drawn; nodes
  outside a clip or the screen (outside layers) are left out of the draw order.
- **Not done, and why:** a cache of single glyphs instead of whole lines is not pixel-identical:
  with glyphs drawn at exactly the line's fractional advances, kerning pairs ("Te", "AV", "ov")
  still differ (123-3,556 pixels per line at 22-72 px), and glyphs rasterised once and placed on
  whole pixels differ more (332-4,908). Tighter image packing: the pages are 82%, 82% and 70%
  full, and what is left is the strip under the last shelf (238 rows, shorter than a poster) and
  112 columns at the right, which no poster fits. Skipping what is covered: nothing on this screen
  is under an opaque quad but the fills already skipped. `damage` (redraw only the changed part)
  draws the same pixels (0 differ) but needs `preserveDrawingBuffer`; whether it pays on Mali is a
  TV measurement (below), so it stays off by default.

### On a TV

Samsung UA43TU8000 (2020), Tizen 5.5, Chromium 69, GPU Mali (`Mali-TDVX`), 1920x1080, the packaged
app, median of 5 launches, the two renderers taking turns at going first; main (before Same
picture, less work) and this build measured in the same session (`--runs 5`, `results/tv-<app>.json`):

| Renderer, key script after load        | fps avg   | fps 1% low | dropped | frame p50 / p95 / max (ms) | rAF work avg / p95 (ms) | draw calls (max) | textures (MB) | uploads (MB) | first frame (ms) |
| -------------------------------------- | --------- | ---------- | ------- | -------------------------- | ----------------------- | ---------------- | ------------- | ------------ | ---------------- |
| @tv-stack/renderer, main               | 54.6      | 35.7       | 16      | 18.6 / 23.6 / 49.1         | 1.67 / 5.5              | 25.8 (30)        | 56.8          | 11.1         | 434              |
| @tv-stack/renderer                     | 54.9      | 28.4       | 19      | 18.7 / 23.3 / 47.0         | 1.65 / 5.3              | 13.2 (15)        | 53.8          | 11.2         | 415              |
| @tv-stack/renderer, `damage`           | 54.5      | 29.6       | 22      | 18.6 / 23.6 / 46.9         | 1.64 / 5.8              | 13.2 (15)        | 53.8          | 11.2         | 430              |
| @solidtv/renderer (3 sessions, ranges) | 53.1-53.3 | 23.3-23.7  | 41-47   | 18.3-18.6 / 26.1-26.6      | 1.53-1.57 / 5.0-5.1     | 42.3 (66)        | 58.3          | 55.1-55.2    | 721-859          |

And run a second time in the same page, without a reload (`--runs 5 --warm`,
`results/tv-<app>-warm.json`; the first pass of those launches gave ours 54.8 fps, 17 dropped, p50
18.8, p95 23.0, against main's 54.9, 27, 18.5, 23.5):

| Renderer, second pass    | fps avg   | fps 1% low | dropped | frame p50 / p95 / max (ms)   | rAF work avg / p95 (ms) | draw calls (max) | uploads (MB) |
| ------------------------ | --------- | ---------- | ------- | ---------------------------- | ----------------------- | ---------------- | ------------ |
| @tv-stack/renderer, main | 56.0      | 38.4       | 10      | 17.0 / 22.6 / 38.7           | 0.91 / 2.8              | 28.4 (31)        | 7.3          |
| @tv-stack/renderer       | 55.9      | 36.4       | 14      | 17.0 / 22.7 / 38.5           | 0.88 / 2.6              | 13.2 (17)        | 7.3          |
| @solidtv/renderer        | 56.5-56.6 | 27.2-28.1  | 14-18   | 16.9 / 21.4-21.6 / 51.1-51.3 | 0.31-0.32 / 1.2-1.3     | 48.3-48.4 (66)   | 7.1          |

Half the draw calls and 3 MB less texture leave the TV's frame times where they were (the
differences are within the launch-to-launch spread described below): on this TV the frame cost is
the GPU's fill and the presenting of each frame, not the draw calls. `damage` (a preserved drawing
buffer, redrawing only what changed) gains nothing there either (54.5 fps and 22 dropped against
54.9 and 19, p95 the same), so it stays off by default on Mali.

The frame p50 sits between the two groups of frame times (frames with nothing new, 16.7 ms, and
drawn frames, about 20 ms), so it moves by a few tenths of a millisecond from launch to launch for
both: in three earlier sessions of 5 launches the same day, with builds a step before this one,
ours was 0.1-0.16 ms behind on it, and ahead on every other number.

- **About 50 fps is this TV's ceiling for a canvas redrawn every frame.** A WebGL canvas that
  changes every frame is shown at most about every 20 ms on this TV (p50 19.9 ms), whatever it
  draws (a bare `clear` too), its size (960x540 too) or its context attributes. A frame with
  nothing new is 16.7 ms. So 60 fps while the rails scroll cannot be reached on this TV by any
  WebGL renderer, and a smaller canvas scaled up would not help: the canvas stays at 1080p. What
  can be won is to not cost more than that ceiling, and to draw only the frames that change.
- **How the GPU cost was measured.** `readPixels` does not wait for the GPU on this TV, so it
  cannot time a frame. A frame's draw calls were recorded and replayed N times in one
  `requestAnimationFrame` instead: on this GPU a full-screen layer that samples a texture or
  fills a color costs under 1.5 ms, one that computes the rounded-rect distance about 5 ms
  (mediump) or 7 ms (highp). One shared shader for every quad made the bench's frame cost about
  18 ms of GPU; it is now about 4-5 ms.
- **Step by step on the TV** (one launch each unless said; fps, dropped, frame p50 / p95 ms):

  | Change                                                                         | ours                   | @solidtv/renderer     |
  | ------------------------------------------------------------------------------ | ---------------------- | --------------------- |
  | Before (3efa567: one shader, one draw call)                                    | 48.2, 111, 19.0 / 40.1 | 53.1, 44, 18.5 / 26.2 |
  | A small program per kind of quad, batches reordered where quads do not overlap | 53.7, 35, 18.9 / 25.7  | 53.3, 43, 18.1 / 25.6 |
  | No fill drawn under an opaque image                                            | 54.2, 19, 18.9 / 23.6  | 53.1, 43, 18.6 / 26.1 |
  | Frames with nothing new on screen not drawn                                    | 54.3, 33, 18.8 / 24.7  | 53.5, 47, 18.8 / 26.5 |
  | A tween to the target it already goes to keeps running                         | 54.3, 29, 18.5 / 24.3  | 53.3, 53, 18.4 / 28.6 |
  | Same, median of 5                                                              | 54.4, 33, 18.3 / 25.0  | 53.4, 40, 18.5 / 26.3 |
  | Rounded shapes skip the edge math inside their corners' box, median of 5       | 54.6, 33, 18.4 / 25.2  | 53.1, 45, 18.6 / 27.1 |
  | Images drawn texel on pixel, median of 5                                       | 54.4, 31, 18.5 / 24.4  | 53.3, 51, 18.7 / 27.0 |
  | A focused card's image at its drawn size once it settles, median of 5          | 54.7, 33, 18.4 / 25.5  | 53.1, 44, 18.6 / 26.8 |
  | Preloading (the virtual rails' items and 8 more on each side), median of 5     | 54.6, 26, 18.2 / 23.8  | 53.1, 48, 18.4 / 27.3 |

  The first one is most of the win: the shared shader paid for the rounded-rect distance, the
  texture choice and the border on every pixel. The rail scroll frame went from about 18 ms of
  GPU to 8-10 ms, then the fill under posters and the interior shortcut took off about 1.2 ms
  more each.

- **Sharpness.** Nothing was traded for speed: same 1080p canvas, same text raster, same edge
  antialiasing. `scripts/tv-capture.mjs` reads the canvas on the TV (over the Web Inspector) at
  the same focus state for both renderers: `results/tv-<app>-hero.png` and
  `results/tv-<app>-rail.png`; `results/tv-tvstack-*-3efa567.png` are the build before these
  changes. The posters were softer than they should be before (in 3efa567 too): the image quad
  went from the first to the last texel centre, so a 240-texel poster drawn on 240 pixels was
  resampled half a texel off, and a focused card scaled 1.08 drew its 240-pixel image bigger.
  Both are fixed (see Sharp images above). Variance of the Laplacian of a poster in the TV
  captures (higher is sharper; the bench's 360x540 posters downscaled well to 240x360 give about
  135-150):

  | Poster in `tv-*-rail.png`          | 3efa567 | now   | @solidtv/renderer |
  | ---------------------------------- | ------- | ----- | ----------------- |
  | "Night Ember 21" (64, 642)         | 78.4    | 148.4 | 148.5             |
  | "Glass Winter 22" (328, 642)       | 131.9   | 269.9 | 270.7             |
  | "River Lantern 24" (856, 642)      | 89.7    | 177.0 | 177.6             |
  | "River Lantern 4" (328, 172)       | 74.2    | 153.9 | 153.9             |
  | The focused card (54, 158, scaled) | 58.2    | 155.4 | 156.5             |

  Text is drawn as before. The hero (1920x600) is 636.6 against 613.6.

- **What is left:** a frame that rasters new titles (13-26 ms of `fillText` and upload) and a GL
  stall of about 30 ms after some poster uploads give the few long frames (max 50-60 ms for
  both). The renderer's JavaScript is 1.96 ms a frame against 1.61.
- **The second pass, and preloading.** Without preloading, the second pass dropped 24-28 frames
  against @solidtv/renderer's 8-12 (2 launches each): it goes where the first pass did not, so
  ours loaded about 30 posters then (30 MB of uploads with a new atlas page), which
  @solidtv/renderer, holding every card as a node, had loaded in the first pass. Nothing was
  evicted or uploaded again, and each poster on its own texture (to rule out a copy of a whole
  atlas page on `texSubImage2D`) changed nothing. With `renderer.preload` through the virtual
  rails' `preload: 8`, ours uploads 7.3 MB in the second pass against 30, drops 14 frames against
  17, and uploads 11 MB in the first pass against 44 (the posters load before they are needed, at
  the lowest priority, in quiet moments). Preloading first started before the first frame, which
  took it from 427 to about 550 ms; it now waits for the first frame. Its cost is texture memory:
  56.8 MB at the end of the run against 40.8 (the whole of the bench's 120 posters, in 4 atlas
  pages), still under @solidtv/renderer's 58.3 MB and the `imageBudget` (96 MB then). A smaller
  `preload` keeps less; the bench takes `?preload=<n>` (`0`: none).
- **Earlier fixes found on the TV:** Chromium 69 takes `createImageBitmap`'s resize options and
  ignores them, so the worker checks the bitmap's size and scales it on an `OffscreenCanvas`
  (88 MB of textures down to 40.4); the fragment shaders run in mediump with texture coordinates
  in highp.
- Textures 56.8 MB against 58.3 MB (40.8 without preloading), and the first frame in about half the
  time.

### Focus: key to frame

A second script (`?focus`, `runFocus` in `src/bench.ts`) measures focus on both pages: 68 taps
about 400 ms apart (4 rounds of 17: down into the rails, along, down, back; each tap 0 to 16 ms
later than the last round's so taps fall on every phase of the vsync), then held keys at a
remote's repeat rate (a key-down every 50 ms, `repeat: true` after the first, one key-up at the
end): Right 30 times along the first rail (19 moves, then its end), Left 30 back, Down 6 through
the rails (5 moves), Up 7 to the hero. Ours runs twice: with `focus.handleKey` on each key-down,
and with `@tv-stack/focus/repeat` (`?repeat`, repeats wait for the frame of the previous move).
Both pages focus a card with a border and the title color, with no scale.

- **Latency**: from the press (when it was due, so a key that waited for a busy main thread counts
  its wait) to the first draw call after its focus change (the frame that shows it), p50 / p95 /
  max.
- **Where a tap's latency goes**: the key's wait for its handler, its JS (handlers and the
  microtasks they queued: focus, the app, Solid), the wait for the frame that draws it (mostly
  the vsync), and that frame's work before its first draw call.
- **Held keys**: moves and presses, dropped frames (vsyncs missed while the keys ran), coalesced
  moves (a move made before the previous one was drawn: focus ran ahead of the screen), the latency
  of the last move of each burst, and whether each burst ends on the item it should.
- **Engine JS per move**: the key's JS minus the app's focus callbacks (`focusCallback` in
  `src/bench.ts` wraps them): the focus engine and the framework updates of the focus change.

On the TV (Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.5) AppleWebKit/537.36 (KHTML, like Gecko) 69.0.3497.106/5.5 TV Safari/537.36), median of 3 launches.

| Focus                      | CPU | taps: latency p50 / p95 / max (ms) | held: latency p50 / p95 / max (ms) | held: moves / presses | held: dropped frames | held: coalesced moves | held: last move to frame (ms) | ends where it should | engine JS per move avg / p95 / max (ms) |
| -------------------------- | --- | ---------------------------------- | ---------------------------------- | --------------------- | -------------------- | --------------------- | ----------------------------- | -------------------- | --------------------------------------- |
| @tv-stack/focus            | TV  | 10.9 / 17.6 / 21.5                 | 14.1 / 21.6 / 39.5                 | 49 / 73               | 5                    | 0                     | 10.3 / 17.8 / 5.6 / 20.8      | yes                  | 0.97 / 1.5 / 11.2                       |
| @tv-stack/focus + ./repeat | TV  | 9.7 / 17.8 / 31.4                  | 12 / 21.6 / 39.6                   | 49 / 73               | 7                    | 0                     | 11.9 / 19.5 / 9.9 / 14.9      | yes                  | 1 / 1.8 / 4.9                           |
| @solidtv/solid             | TV  | 10.9 / 17.6 / 23.5                 | 12.7 / 25.6 / 30.9                 | 49 / 73               | 19                   | 0                     | 3.3 / 13.6 / 7.3 / 20         | yes                  | 1.99 / 3 / 14.3                         |

Where a tap's latency goes, p50 / p95 of each part (ms; the parts add up to each key's latency).

| Focus                      | CPU | key due to handler | key JS (focus, app, Solid) | to the frame's start | frame start to draw call |
| -------------------------- | --- | ------------------ | -------------------------- | -------------------- | ------------------------ |
| @tv-stack/focus            | TV  | 0 / 1.1            | 1.6 / 3.7                  | 7.5 / 14.4           | 0.8 / 2.6                |
| @tv-stack/focus + ./repeat | TV  | 0 / 1.1            | 1.7 / 3.6                  | 7.1 / 14.1           | 0.8 / 2.6                |
| @solidtv/solid             | TV  | 0 / 1.4            | 1.8 / 3.4                  | 7.5 / 13.7           | 0.7 / 1.4                |

Headless Chrome 158.0.8127.109, darwin arm64, median of 5 runs.

| Focus                      | CPU | taps: latency p50 / p95 / max (ms) | held: latency p50 / p95 / max (ms) | held: moves / presses | held: dropped frames | held: coalesced moves | held: last move to frame (ms) | ends where it should | engine JS per move avg / p95 / max (ms) |
| -------------------------- | --- | ---------------------------------- | ---------------------------------- | --------------------- | -------------------- | --------------------- | ----------------------------- | -------------------- | --------------------------------------- |
| @tv-stack/focus            | 1x  | 11.9 / 19.8 / 23.5                 | 12.2 / 20 / 30.6                   | 49 / 73               | 0                    | 0                     | 16.2 / 10.1 / 8.9 / 20.3      | yes                  | 0.24 / 0.5 / 2.2                        |
| @tv-stack/focus + ./repeat | 1x  | 12.3 / 20.4 / 23.5                 | 13.2 / 19.6 / 33.8                 | 49 / 73               | 0                    | 0                     | 6.1 / 13.2 / 8 / 33.2         | yes                  | 0.21 / 0.5 / 2.9                        |
| @solidtv/solid             | 1x  | 11.4 / 19.9 / 23                   | 13.2 / 17.5 / 19.9                 | 49 / 73               | 0                    | 0                     | 14.2 / 10 / 17.3 / 15.6       | yes                  | 0.5 / 0.9 / 1.5                         |
| @tv-stack/focus            | 6x  | 9.5 / 17.7 / 22.4                  | 10.7 / 18.1 / 25.7                 | 49 / 73               | 0                    | 0                     | 8.9 / 10.4 / 10.8 / 25.7      | yes                  | 0.15 / 0.6 / 2.7                        |
| @tv-stack/focus + ./repeat | 6x  | 9.7 / 16.8 / 20.6                  | 6.8 / 15.3 / 26.8                  | 49 / 73               | 0                    | 0                     | 6.4 / 6.8 / 14.5 / 23.4       | yes                  | 0.2 / 0.8 / 3                           |
| @solidtv/solid             | 6x  | 9.3 / 18.4 / 21.2                  | 14.4 / 17.3 / 18.2                 | 49 / 73               | 0                    | 0                     | 10.1 / 6.8 / 7.4 / 12.8       | yes                  | 0.4 / 1.3 / 4.6                         |

Where a tap's latency goes, p50 / p95 of each part (ms; the parts add up to each key's latency).

| Focus                      | CPU | key due to handler | key JS (focus, app, Solid) | to the frame's start | frame start to draw call |
| -------------------------- | --- | ------------------ | -------------------------- | -------------------- | ------------------------ |
| @tv-stack/focus            | 1x  | 2 / 4.7            | 0.5 / 1                    | 8.6 / 17.3           | 0.2 / 0.4                |
| @tv-stack/focus + ./repeat | 1x  | 2.2 / 5.1          | 0.5 / 1.1                  | 10 / 17.2            | 0.2 / 0.4                |
| @solidtv/solid             | 1x  | 1.6 / 4.4          | 0.7 / 1                    | 8.1 / 17.1           | 0.2 / 0.3                |
| @tv-stack/focus            | 6x  | 0.3 / 1.3          | 0.2 / 1.4                  | 8.3 / 16.4           | 0.1 / 0.7                |
| @tv-stack/focus + ./repeat | 6x  | 0.3 / 1.4          | 0.3 / 1.1                  | 8.2 / 15.8           | 0.1 / 0.7                |
| @solidtv/solid             | 6x  | 0.3 / 1.4          | 0.3 / 1.3                  | 8.7 / 16.6           | 0 / 0.5                  |

- On the Tizen 5.5 TV, taps are as fast as @solidtv's: 10.9 / 17.6 ms p50 / p95 against
  10.9 / 17.6 (9.7 / 17.8 through `./repeat`, which runs the same code for a tap). Most of a tap
  is the wait for the vsync (7 ms at p50); the key's JS is 1.6 ms against 1.8, and the frame's
  work before the draw call 0.8 ms against 0.7.
- That frame used to take 1.5 ms: every focus change built the draw order again (a border that
  came or went invalidated it, and so did each item a virtual rail made ahead of the scroll). A
  focus change now writes the quads of the two items and nothing else (see `solid/nav` above).
- Held keys at 20 a second: every page keeps up (no move made before the previous one was drawn,
  every burst ends on the right item), with fewer dropped frames for ours.
- JS per move on the TV: 1 ms for ours (engine, Solid updates and the binding) against 2 ms.
- Latency is measured to the draw call; the GPU and the display add the same to every page.
- The numbers move by 1 to 2 ms from one session to the next (the vsync phase); compare pages
  of one run.

### Run it

```bash
pnpm build
pnpm --filter example-renderer-bench bench -- --throttle 1,4,6 --runs 3
pnpm --filter example-renderer-bench focus -- --throttle 1,6 --runs 5
```

`bench` writes `examples/renderer-bench/results/results.{md,json}`, `focus`
`results/focus.{md,json}`. `CHROME_PATH` picks the browser.
`--scene mixed --rows 30` runs the mixed scene and writes `results/mixed.{md,json}`; `tizen` takes
the same `--scene mixed --rows 30`.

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
   (both renderers, 5 s apart, which one goes first in turn from one launch to the next;
   `--manual` to pick with the remote instead). Do not touch the remote during a run. Each result
   shows on the TV, comes back to the launcher (Up, Down, Enter; Back to leave), and is POSTed to
   the computer, which prints it and writes `examples/renderer-bench/results/tv-<app>.json` (with
   the TV's user agent). With `--runs 5` it starts the app 5 times (closing it between launches)
   and the file gets the median of each number and every run.

   `--warm` runs the key script twice in each page without a reload and writes the second pass to
   `results/tv-<app>-warm.json` (the first goes to `results/tv-<app>.json` as without it).
   `--damage` runs our page with `damage` on.

   `--focus` runs the focus script instead, on ours, ours with `?repeat` and @solidtv, into
   `results/tv-<app>-focus.json`; `pnpm --filter example-renderer-bench focus -- --tv` then writes
   their table to `results/focus-tv.md`.

   Options: `--profile <name>`, `--profiles <profiles.xml>` (where that profile is listed; by
   default the Tizen CLI's file, else the VS Code Tizen extension's), `--host <this computer's
address>`, `--port <collector>`, `--package-only` (no TV: just
   `dist-tizen/RendererBench.wgt`). `TIZEN_CLI` and `SDB` point at
   the tools when they are not in `~/tizen-studio`. When `sdb connect` fails, Developer Mode is
   off or has another Host PC IP.

4. Capture both renderers' canvas on the TV at the same focus state (the app installed as above):

   ```bash
   pnpm --filter example-renderer-bench tv-capture -- 192.168.1.20
   ```

   It starts the app in debug mode (`sdb shell 0 debug`), forwards its Web Inspector port, and for
   each renderer opens the page, presses the same keys, waits for the images, and reads the canvas
   right after the next draw: `results/tv-<app>-hero.png` ("Play" focused) and
   `results/tv-<app>-rail.png` (the third card of the first rail focused, the rail scrolled).
   Options: `--apps tvstack,solidtv`, `--port <local port>` (default 9471), `--suffix <s>`
   (`results/tv-<app>-<state>-<s>.png`, for a capture of another build).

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
WebGL1 by default, with `OES_element_index_uint` for more than 16383 quads (or a WebGL2 context with
`webgl2`). `/gpu` calls nothing newer where WebGPU is missing (it checks `navigator.gpu` first).
Text uses Canvas2D (`fillText`, `measureText`). Images are loaded with `XMLHttpRequest` (which
also reads the `file:` URLs of a packaged TV app; `fetch` does not) and decoded with
`createImageBitmap` in a Web Worker made from a `blob:` URL, resized there to the node's size
(when an engine refuses the resize options or ignores them, as Chromium 69 on Tizen 5.5 does: on
an `OffscreenCanvas` where there is one, else at the image's own size). The fragment shaders run
in `mediump` (texture coordinates in `highp` where the GPU has it): TV GPUs run `highp` at half
speed; the edge distance is computed from the quad's center, which keeps it within a quarter
pixel on quads up to 1024 px wide. Whether an image is opaque is read from its file's first
bytes (a JPEG, a PNG without alpha or `tRNS`); anything else counts as transparent. Without a worker, the same runs on the main thread's event loop, and an
`<img>` with `decode()` where `createImageBitmap` is missing. `renderer.stats.imageWorker` says
which one runs.

## Limits (step 0)

- Translate and uniform scale only: no rotation, no non-uniform scale.
- No SVG: images are decoded to bitmaps in a worker, which has no DOM to draw an SVG. Draw it to a
  canvas at the node's size on the main thread and pass the canvas's data URL as `src`.
- `contain` and `cover` read the file's size from its bytes: PNG, JPEG, GIF and WebP. Another
  format is stretched (and `onLoad` reports its decoded size).
- Text is Canvas2D rasterised per line: no MSDF, so text scaled up is blurry until it is drawn
  again at the new size, and a new line costs a raster and an upload.
- The WebGL1 backend has no instancing (4 vertices of 14 floats per quad); the WebGL2 and WebGPU
  backends draw instances, without `/subpixel`.
- Clips are scissor rectangles: a clip inside a scaled node is clipped to its box, not to
  rounded corners.
- Straight edges are not antialiased and text goes on whole pixels, unless the app imports
  [`/subpixel`](#tv-stackrenderersubpixel).
- No effects (blur of what is behind, masks, shaders per node).
- On the Tizen TV measured, a canvas redrawn every frame shows at about 50 fps at most: scrolling
  is not 60 fps there. Frames that raster new titles, and some poster uploads, still take 25-50
  ms.

## License

Dual licensed: [AGPL-3.0-only](LICENSE) for everyone, or a commercial license for those who cannot
meet the AGPL-3.0's terms (for example in a closed-source app or service). See
[COMMERCIAL-LICENSE.md](https://github.com/tv-stack/stack/blob/main/COMMERCIAL-LICENSE.md).
