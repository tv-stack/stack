# Renderer bench

The benchmark of `@tv-stack/renderer` against `@solidtv/renderer` 2.1.0 with `@solidtv/solid`
2.0.0-1: the same screen built twice (`tvstack.html`, `src/tvstack/`; `solidtv.html`,
`src/solidtv/`) and the same scripted remote keys run on both. How to run it on a desktop and on a
TV, and the home scene's results: the Benchmark section of
[`packages/renderer/README.md`](../../packages/renderer/README.md#benchmark).

Two scenes, picked by a parameter of the page:

- **home** (the default, so earlier numbers stay comparable): a hero with buttons, a top nav and 6
  rails of 20 posters; a focused card gets a border (`?scale`: it also scales up).
- **mixed** (`?scene=mixed&rows=<n>`, default 30 rows, 10 to 60): rows of different kinds, to see
  how the render work changes with the mix.

## The mixed scene

`src/mixed/scene.ts` holds the data, the sizes and the key script; `src/tvstack/Mixed.tsx` and
`src/solidtv/Mixed.tsx` draw it; `src/mixed/run.ts` runs and measures it.

- A **side menu** on the left (a vertical list of 8 items), fixed while the page scrolls.
- A page of `rows` rows in a cycle of 10: banner rail (6 items of 1280x480), poster rail (20 of
  240x360), rail of wide 16:9 cards (15 of 400x225), poster rail, featured posters (12 of 360x540),
  a **vertical list** (10 rows of a 1200x120 thumbnail and two lines, 4 shown in a clip, scrolled
  inside), poster rail, wide rail, a **grid** (6 columns by 3 rows of 240x135 tiles), poster rail.
  Every item has a caption under it.
- Focus: a ring drawn outside the item and a change of its background; nothing scales.
- Images: the 120 posters of `scripts/images.mjs`, and `scripts/mixed-images.mjs` adds 60 wide
  images (640x360, for wide cards, list thumbnails and grid tiles) and 8 banners (1280x480) to
  `public/img/` (git-ignored). Rows reuse the pools, offset per row.
- Ours: rails are virtual (`./virtual`, `?virtual=0` makes every card), the page and each rail
  are layers, lists and grids are plain nodes; groups with `memory`, the grid a `grid` group.
  Solidtv: rails are `Row`s with every card made, lists `Column`s in a clipping view, the grid a
  `Column` of `Row`s with `plinko`, the menu a `Column`.
- **Rows made around the screen** (both pages, the default; `?vvirtual=0` makes every row):
  `rowWindow` keeps the rows within a screen's height above and below what the page shows for the
  focused row, and the page's `For` makes and drops the others. One key moves
  the page by less than a screen, so a row leaves while it is off the screen. The rows are 381 to
  704 px tall (wide rail 381, poster rail 516, list 636, banner 644, grid 681, featured 704). The
  bench windows them itself, the same way on both pages, so both make and drop the same rows at the
  same keys; `createVirtualList` of `@tv-stack/renderer/virtual` now takes `itemSize` as a function
  of the index and could make the rows of our page instead. `@solidtv/solid` offers
  `VirtualColumn` (a fixed number of items around the selection, re-sliced as it moves) and
  `LazyColumn` (mounts items ahead as focus goes down, never removes them); neither places rows of
  different heights at the page's own scroll, so its page is a plain view with the same window
  and its own Up/Down (a `Column`'s `selected` is an index into its children, which change as rows
  come and go). A row made again is a new one: focus enters it as a group it has not been in.
- A rail that gets focus from Up or Down (from another row) jumps to its offset; Left and Right
  animate it. Otherwise the next fast Up or Down would pick its entry item from a rail still moving
  (`@tv-stack/focus` uses the live position on the screen), and the two pages would part.
- **Images** (`src/images.ts`, both scenes): `?images=generated` (the default: the PNGs above),
  `?images=real` (movie posters and backdrops as JPEG from the TMDB image CDN,
  `https://image.tmdb.org/t/p/<size><path>`, at the size nearest to the drawn one: w342 posters,
  w500 featured, w780 wide cards, w300 thumbnails and grid tiles, w1280 banners and the hero) or
  `?images=real-local` (the same files from `public/tmdb/`, so the network is left out). The paths
  are a fixed list in `src/tmdb-images.json` (120 posters, 80 backdrops) written by
  `TMDB_API_KEY=<token> node scripts/tmdb.mjs collect` (the key is read from the environment of that
  run only and never written); `node scripts/tmdb.mjs download` fetches the files into
  `public/tmdb/` (git-ignored, about 37 MB). No image file is committed. A 16:9 backdrop drawn in a
  1280x480 banner or the 1920x600 hero is stretched. This product uses the TMDB API but is not
  endorsed or certified by TMDB.

The **key script** (`mixedScript`, about 300 keys and 54 s with 30 rows): along the first cycle,
right along each rail (150 ms a key) and back fast (60 ms), down through the vertical list and back
up a little, around the grid; left into the menu, down it, up it, right back; down through every
row to the last (300 ms a key: lists and grids take a key per item or line), then up to the top at
120 ms a key (a held key). It simulates the moves of `@tv-stack/focus` (memory, else the item
nearest to the last focus; a column entered along it, its near end), so every key knows where
focus lands. `@solidtv/solid` enters a `Row` or `Column` at its `selected` child: its app sets
`selected` as `@tv-stack/focus` would pick before Up, Down or Left moves into a row it has not
been in. The run checks each key's landing against the script (`mismatches`): both apps make the
same moves.

**What it measures** (`MixedResult` in `src/mixed/run.ts`): the home scene's numbers for the whole
run, plus key-to-frame latency (from a key press to the first draw call after it; p50, p95, max),
and the same numbers for each part of the script (`phases`: each row kind visited along, the menu,
scrolling down, scrolling up) and for the scroll keys by the kind of row they land in (`kinds`).
For the images: `imagesInMs` (from navigation start to the upload of the last of the first
screen's 9 images, counting uploads of an `ImageBitmap` or `<img>`, not text), `uploadMsLoad` and
`uploadMsRun` (main-thread time inside `texImage2D`/`texSubImage2D`, before and during the run,
`src/mixed/gl-time.ts`), `decodeMsAvg` (after the run, the first screen's files decoded again one
by one with `createImageBitmap` at their drawn size: the cost of the format, the same for both
pages; both renderers decode off the main thread), and `nodes` (renderer nodes alive at the end).

## Run it

```bash
pnpm build
pnpm --filter example-renderer-bench tmdb download        # for --images real-local
pnpm --filter example-renderer-bench bench -- --scene mixed --rows 30 --throttle 1,4,6 --runs 3
pnpm --filter example-renderer-bench bench -- --scene mixed --rows 30 --vvirtual 0 --apps tvstack,solidtv
pnpm --filter example-renderer-bench bench -- --scene mixed --rows 30 --images real-local --apps tvstack,solidtv
pnpm --filter example-renderer-bench tizen -- <TV_IP> --scene mixed --rows 30 --runs 5
pnpm --filter example-renderer-bench tizen -- <TV_IP> --scene mixed --rows 30 --runs 5 --warm
pnpm --filter example-renderer-bench tizen -- <TV_IP> --scene mixed --rows 30 --runs 5 --images real
```

The desktop run writes `results/mixed[-allrows][-real|-real-local].{json,md}`; the TV run
`results/tv-<app>-mixed[-allrows][-real|-real-local][-warm].json`. `--warm` writes the first pass
to the same file as a run without it: keep a copy of that one first. When no result comes for 5
minutes (a page stalled on the TV), `tizen` starts the app again. In a browser:
`tvstack.html?scene=mixed&rows=30&run&fps` (add `&vvirtual=0`, `&images=real`).

## Results

Samsung Tizen 5.5 TV (2020, Chromium 69 engine, 1920x1080): the median of 5 launches of the packaged
app, both renderers in each launch, in turn first. Desktop: headless Chrome 158 on an Apple M2,
ANGLE Metal, median of 3 runs. 30 rows, rows made around the screen unless the table says
otherwise; generated images unless it says otherwise; 0 keys off the script in every run.

### TV

| Run               | Renderer | fps  | dropped | frame p50 / p95 (ms) | draw calls | textures (MB) | uploads (MB) | first frame (ms) | key to frame p50 / p95 (ms) | rAF work avg / p95 (ms) | nodes |
| ----------------- | -------- | ---- | ------- | -------------------- | ---------- | ------------- | ------------ | ---------------- | --------------------------- | ----------------------- | ----- |
| cold              | ours     | 55.8 | 154     | 17.6 / 24.0          | 18         | 97.1          | 180.0        | 454              | 12.5 / 28.8                 | 1.7 / 5.8               | 274   |
| cold              | solidtv  | 55.6 | 204     | 18.4 / 29.3          | 10         | 46.8          | 54.2         | 739              | 11.7 / 24.7                 | 0.6 / 1.7               | 418   |
| warm              | ours     | 55.6 | 106     | 18.0 / 23.0          | 19         | 97.1          | 147.4        | 454              | 11.9 / 20.3                 | 1.3 / 3.1               | 274   |
| warm              | solidtv  | 55.6 | 177     | 18.5 / 25.4          | 10         | 46.8          | 22.0         | 739              | 10.9 / 18.6                 | 0.4 / 1.3               | 418   |
| every row made    | ours     | 55.6 | 130     | 17.8 / 23.7          | 18         | 101.8         | 65.5         | 848              | 13.0 / 20.1                 | 3.3 / 8.1               | 1790  |
| every row made    | solidtv  | 55.8 | 163     | 18.3 / 25.8          | 10         | 46.0          | 53.5         | 1658             | 10.1 / 18.1                 | 0.6 / 1.7               | 2510  |
| real-local images | ours     | 54.4 | 264     | 17.3 / 25.5          | 18         | 97.1          | 245.2        | 427              | 12.9 / 31.5                 | 1.9 / 6.0               | 274   |
| real-local images | solidtv  | 55.6 | 216     | 18.1 / 33.6          | 10         | 60.1          | 63.7         | 1633             | 11.7 / 25.0                 | 0.6 / 1.7               | 418   |
| real images (CDN) | ours     | 55.3 | 233     | 17.1 / 25.4          | 18         | 97.1          | 236.6        | 488              | 13.0 / 33.0                 | 1.8 / 6.3               | 274   |
| real images (CDN) | solidtv  | 55.7 | 224     | 18.0 / 34.1          | 10         | 60.1          | 63.6         | 751              | 11.5 / 24.0                 | 0.6 / 1.7               | 418   |

Warm is the second pass of the key script in the same page (`--warm`). A cold launch is the first
pass of the warm runs: each launch starts the app afresh.

By part of the script (cold; each cell ours / solidtv):

| Part        | keys | dropped | frame p95 (ms) | key to frame p50 (ms) | key to frame p95 (ms) | draw calls | uploads (MB) | rAF work (ms) |
| ----------- | ---- | ------- | -------------- | --------------------- | --------------------- | ---------- | ------------ | ------------- |
| banner      | 10   | 7 / 11  | 25.4 / 26.5    | 14.1 / 13.4           | 28.1 / 25.2           | 13 / 21    | 0.1 / 5.8    | 2.1 / 2.3     |
| poster      | 84   | 25 / 44 | 23.7 / 27.8    | 12.3 / 10.7           | 19.6 / 18.5           | 18 / 14    | 6.5 / 21.2   | 1.7 / 0.8     |
| wide        | 42   | 10 / 22 | 23.1 / 25.2    | 11.8 / 11.6           | 18.4 / 18.1           | 18 / 29    | 3.0 / 19.1   | 1.8 / 1.1     |
| featured    | 21   | 3 / 9   | 23.0 / 24.9    | 11.5 / 10.8           | 21.5 / 18.2           | 16 / 3     | 7.8 / 0.8    | 1.7 / 0.4     |
| list        | 16   | 4 / 11  | 21.9 / 24.4    | 11.2 / 9.9            | 17.9 / 18.5           | 16 / 3     | 3.3 / 0.7    | 1.3 / 0.3     |
| grid        | 13   | 7 / 2   | 17.5 / 19.5    | 10.6 / 9.6            | 22.9 / 16.9           | 17 / 3     | 33.8 / 0.2   | 0.6 / 0.1     |
| menu        | 16   | 0 / 0   | 17.1 / 17.0    | 9.1 / 8.4             | 17.7 / 16.3           | 19 / 5     | 2.1 / 0.1    | 0.2 / 0.0     |
| scroll down | 42   | 52 / 45 | 25.5 / 28.9    | 16.1 / 13.1           | 33.5 / 24.1           | 19 / 3     | 81.4 / 3.0   | 2.1 / 0.3     |
| scroll up   | 62   | 42 / 51 | 27.3 / 35.9    | 12.6 / 12.4           | 29.5 / 24.8           | 18 / 4     | 34.9 / 3.4   | 2.0 / 0.5     |

### TV: rows made around the screen, or every row made

|                   | Renderer | nodes alive | textures (MB) | uploads (MB) | first frame (ms) | fps  | dropped | rAF work avg / p95 (ms) | scroll down: uploads (MB), key to frame p95 (ms) |
| ----------------- | -------- | ----------- | ------------- | ------------ | ---------------- | ---- | ------- | ----------------------- | ------------------------------------------------ |
| around the screen | ours     | 274         | 97.1          | 180.0        | 454              | 55.8 | 154     | 1.7 / 5.8               | 81.4, 33.5                                       |
| around the screen | solidtv  | 418         | 46.8          | 54.2         | 739              | 55.6 | 204     | 0.6 / 1.7               | 3.0, 24.1                                        |
| every row         | ours     | 1790        | 101.8         | 65.5         | 848              | 55.6 | 130     | 3.3 / 8.1               | 15.7, 20.4                                       |
| every row         | solidtv  | 2510        | 46.0          | 53.5         | 1658             | 55.8 | 163     | 0.6 / 1.7               | 3.0, 16.6                                        |

### Images

TV, cold. "First screen in" is from navigation start to the upload of the last of the 9 images of
the first screen; "decode" is `createImageBitmap` of one of those files at its drawn size.

| Images          | Renderer | first frame (ms) | first screen in (ms) | upload ms load / run | decode ms per image | textures (MB) | uploads (MB) | fps  | dropped | scroll down: dropped, frame p95 (ms) | scroll up: dropped, frame p95 (ms) |
| --------------- | -------- | ---------------- | -------------------- | -------------------- | ------------------- | ------------- | ------------ | ---- | ------- | ------------------------------------ | ---------------------------------- |
| generated PNG   | ours     | 454              | 972                  | 209 / 282            | 37.9                | 97.1          | 180.0        | 55.8 | 154     | 52, 25.5                             | 42, 27.3                           |
| generated PNG   | solidtv  | 739              | 960                  | 118 / 141            | 36.3                | 46.8          | 54.2         | 55.6 | 204     | 45, 28.9                             | 51, 35.9                           |
| real-local JPEG | ours     | 427              | 890                  | 29 / 184             | 50.8                | 97.1          | 245.2        | 54.4 | 264     | 72, 26.9                             | 103, 34.9                          |
| real-local JPEG | solidtv  | 1633             | 1868                 | 193 / 212            | 44.8                | 60.1          | 63.7         | 55.6 | 216     | 62, 35.6                             | 50, 36.1                           |
| real JPEG (CDN) | ours     | 488              | 991                  | 21 / 191             | 50.2                | 97.1          | 236.6        | 55.3 | 233     | 84, 26.6                             | 61, 28.6                           |
| real JPEG (CDN) | solidtv  | 751              | 1571                 | 180 / 199            | 44.2                | 60.1          | 63.6         | 55.7 | 224     | 56, 35.6                             | 58, 36.2                           |

With JPEGs, solidtv's first frame differs from launch to launch in two groups that alternate with
the order the two pages run in: real-local 776 to 827 ms or 1633 to 2200 ms, CDN 699 to 751 ms or
1749 to 1812 ms (ours 402 to 603 ms and 449 to 535 ms). The table shows the medians.

Desktop at 1x and 4x CPU:

| CPU | Images          | Renderer | first frame (ms) | first screen in (ms) | upload ms load / run | decode ms per image | textures (MB) | uploads (MB) | fps  | dropped | scroll down: dropped, frame p95 (ms) | scroll up: dropped, frame p95 (ms) |
| --- | --------------- | -------- | ---------------- | -------------------- | -------------------- | ------------------- | ------------- | ------------ | ---- | ------- | ------------------------------------ | ---------------------------------- |
| 1x  | generated PNG   | ours     | 52               | 78                   | 18 / 114             | 2.7                 | 97.1          | 175.9        | 60.0 | 0       | 0, 16.7                              | 0, 16.8                            |
| 4x  | generated PNG   | ours     | 117              | 182                  | 46 / 124             | 4.5                 | 97.1          | 176.6        | 60.0 | 0       | 0, 16.8                              | 0, 16.8                            |
| 1x  | generated PNG   | solidtv  | 83               | 102                  | 3 / 14               | 2.8                 | 49.1          | 59.8         | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |
| 4x  | generated PNG   | solidtv  | 188              | 222                  | 13 / 13              | 4.5                 | 49.1          | 59.4         | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |
| 1x  | real-local JPEG | ours     | 44               | 83                   | 23 / 129             | 5.5                 | 97.1          | 225.8        | 60.0 | 0       | 0, 16.7                              | 0, 16.8                            |
| 4x  | real-local JPEG | ours     | 130              | 200                  | 50 / 156             | 9.1                 | 97.1          | 238.7        | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |
| 1x  | real-local JPEG | solidtv  | 80               | 100                  | 4 / 21               | 5.7                 | 63.6          | 70.3         | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |
| 4x  | real-local JPEG | solidtv  | 171              | 204                  | 19 / 27              | 9.3                 | 63.6          | 70.0         | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |
| 1x  | real JPEG (CDN) | ours     | 51               | 818                  | 15 / 125             | 5.8                 | 97.1          | 224.9        | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |
| 4x  | real JPEG (CDN) | ours     | 111              | 780                  | 41 / 146             | 9.2                 | 97.1          | 228.0        | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |
| 1x  | real JPEG (CDN) | solidtv  | 79               | 747                  | 7 / 23               | 5.9                 | 60.1          | 66.9         | 60.0 | 0       | 0, 16.7                              | 0, 16.8                            |
| 4x  | real JPEG (CDN) | solidtv  | 172              | 803                  | 17 / 19              | 9.0                 | 60.1          | 66.5         | 60.0 | 0       | 0, 16.7                              | 0, 16.7                            |

### Desktop

No desktop run drops a frame, even at 6x CPU: there the two differ in uploads, CPU work per
frame and first frame.

Rows made around the screen:

| CPU | Renderer               | fps  | dropped | frame p50 / p95 (ms) | draw calls | textures (MB) | uploads (MB) | first frame (ms) | key to frame p50 / p95 (ms) | rAF work avg / p95 (ms) | nodes | JS heap (MB) |
| --- | ---------------------- | ---- | ------- | -------------------- | ---------- | ------------- | ------------ | ---------------- | --------------------------- | ----------------------- | ----- | ------------ |
| 1x  | ours                   | 60.0 | 0       | 16.7 / 16.7          | 18         | 97.1          | 175.9        | 52               | 11.0 / 18.5                 | 0.3 / 0.8               | 274   | 4.3          |
| 4x  | ours                   | 60.0 | 0       | 16.7 / 16.8          | 18         | 97.1          | 176.6        | 117              | 8.9 / 17.7                  | 0.1 / 0.7               | 274   | 4.3          |
| 6x  | ours                   | 60.0 | 0       | 16.7 / 16.7          | 18         | 97.1          | 178.0        | 165              | 9.3 / 17.4                  | 0.2 / 1.0               | 274   | 4.3          |
| 1x  | ours, no virtual rails | 60.0 | 0       | 16.7 / 16.7          | 18         | 83.4          | 213.3        | 53               | 10.8 / 18.3                 | 0.4 / 1.0               | 423   | 4.4          |
| 4x  | ours, no virtual rails | 60.0 | 0       | 16.7 / 16.7          | 18         | 83.4          | 213.1        | 127              | 8.0 / 17.1                  | 0.2 / 0.8               | 423   | 4.4          |
| 6x  | ours, no virtual rails | 60.0 | 0       | 16.7 / 16.7          | 18         | 83.4          | 213.0        | 191              | 8.6 / 17.3                  | 0.2 / 1.2               | 423   | 4.4          |
| 1x  | solidtv                | 60.0 | 0       | 16.7 / 16.7          | 10         | 49.1          | 59.8         | 83               | 11.0 / 18.1                 | 0.1 / 0.4               | 418   | 5.0          |
| 4x  | solidtv                | 60.0 | 0       | 16.7 / 16.7          | 10         | 49.1          | 59.4         | 188              | 9.0 / 17.4                  | 0.1 / 0.2               | 418   | 5.0          |
| 6x  | solidtv                | 60.0 | 0       | 16.7 / 16.7          | 10         | 49.1          | 59.6         | 243              | 8.8 / 17.6                  | 0.1 / 0.3               | 418   | 5.0          |

Every row made:

| CPU | Renderer | fps  | dropped | frame p50 / p95 (ms) | draw calls | textures (MB) | uploads (MB) | first frame (ms) | key to frame p50 / p95 (ms) | rAF work avg / p95 (ms) | nodes | JS heap (MB) |
| --- | -------- | ---- | ------- | -------------------- | ---------- | ------------- | ------------ | ---------------- | --------------------------- | ----------------------- | ----- | ------------ |
| 1x  | ours     | 60.0 | 0       | 16.7 / 16.7          | 18         | 117.8         | 83.9         | 60               | 11.4 / 18.9                 | 0.8 / 1.7               | 1790  | 6.0          |
| 4x  | ours     | 60.0 | 0       | 16.7 / 16.7          | 18         | 101.8         | 68.2         | 147              | 9.4 / 17.3                  | 0.3 / 1.0               | 1790  | 6.0          |
| 6x  | ours     | 60.0 | 0       | 16.7 / 16.7          | 18         | 117.8         | 83.8         | 246              | 9.0 / 17.5                  | 0.3 / 1.4               | 1790  | 6.0          |
| 1x  | solidtv  | 60.0 | 0       | 16.7 / 16.7          | 10         | 48.4          | 59.0         | 86               | 10.8 / 18.2                 | 0.1 / 0.4               | 2510  | 6.9          |
| 4x  | solidtv  | 60.0 | 0       | 16.7 / 16.7          | 10         | 48.4          | 58.7         | 204              | 9.4 / 17.0                  | 0.0 / 0.1               | 2510  | 6.9          |
| 6x  | solidtv  | 60.0 | 0       | 16.7 / 16.8          | 10         | 48.4          | 58.8         | 292              | 9.0 / 17.2                  | 0.0 / 0.1               | 2510  | 6.9          |

### Where `@tv-stack/renderer` is weaker here

- **Images uploaded again while scrolling.** Ours keeps 97.1 MB of image textures through the run
  (the default `imageBudget` of 96 MB is reached), solidtv 46.8 MB. Ours packs images into
  2048x2048 atlas pages (16 MB each) counted whole against the budget, and a page is freed only
  when it is empty; the scene's 6 image sizes fill pages unevenly. So at the budget the cache evicts
  the images of rows that left the window, least recently drawn first, and uploads them again when
  the rows come back: on the TV, 81.4 MB uploaded while scrolling down (solidtv 3.0 MB) and 34.9 MB
  while scrolling up (3.4 MB); 180 MB in the run against 54 MB. Those keys pay for it: key to frame
  p95 33.5 ms against 24.1 ms scrolling down, 29.5 against 24.8 scrolling up. With every row made
  the same scroll uploads 15.7 MB. Preloading is not the cause: with `?preload=0` the desktop run
  uploads more (219 MB, 105 MB while scrolling), not less.
- **CPU work per frame grows with nodes.** rAF work on the TV is 1.7 ms average (p95 5.8) for 274
  nodes against solidtv's 0.6 (1.7) for 418, and 3.3 ms (p95 8.1) with every row made (1790 nodes)
  while solidtv stays at 0.6 with 2510. It does not drop frames yet (ours drops fewer: 154 against
  204), but it is the part that grows with the screen.
- **Texture memory.** 97 MB against 47 MB for the same images, from the atlas pages above.
- **More dropped frames with JPEGs.** With movie images ours drops 264 frames against 216
  (real-local) and 233 against 224 (CDN), most of them while scrolling: 72 + 103 against 62 + 50
  down and up with real-local. It uploads 245 MB against 64 MB in the run, the re-uploads above. Its frame p95 stays lower
  (25.5 ms against 33.6).

Where it is ahead: first frame (454 ms against 739 on the TV; 848 against 1658 with every row made;
427 against 1633 with real-local JPEGs), fewer dropped frames with the generated images and a lower frame p95 in every part of the script but the menu (24.0 ms against 29.3 overall), and
fewer nodes for the same screen.
