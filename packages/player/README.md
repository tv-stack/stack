# @js-stack/player

**Docs: https://tv-stack.github.io/player/** (English) and https://tv-stack.github.io/vi/player/
(Vietnamese).

A small video player API for any web page, over the **official embed players** of YouTube and
TikTok and over the browser's own **`<video>`** for your streams (MP4, HLS, DASH, with DRM), with
**Google IMA ads**: create a player in an element from a URL or `{ provider, id }`, then `play`,
`pause`, `seek`, `mute`, `setVolume`, `destroy`, and listen to `ready`, `play`, `pause`, `ended`,
`timeupdate`, `error` and `ad`. It needs no framework and has no dependencies: hls.js, Shaka Player and the IMA SDK load from a
CDN at run time.

- **Official players only for video sites**: the YouTube IFrame Player API and TikTok's embed
  player (`tiktok.com/player/v1/<id>`) with its postMessage API. Their videos play inside the
  platform's own iframe, under its terms: no stream extraction, no download.
- **Your own streams** play in a `<video>`: progressive files (`./mp4`), HLS with hls.js or the
  browser's native HLS (`./hls`), DASH and HLS with Shaka Player, DRM included (`./shaka`).
- **Ads**: `withIma` (`./ima`) puts VAST/VMAP ads from the Google IMA SDK (loaded from Google at
  run time) over any `<video>` provider. A failed ad never stops the content.
- **Opt-in providers, the player's plugins**: each provider is its own subpath, and you pass the
  ones you use to `createPlayer` (`withIma` wraps one with ads). An app that plays only YouTube bundles nothing of TikTok, HLS or ads, and so on.
  A provider's remote script, page or library loads only when a player of it is created.
- **For TV remotes**: the embed is out of the tab order, its own keyboard shortcuts are off
  (YouTube), and when it takes focus the player gives it back, so the app keeps getting the
  remote's keys. `toggle` and `seekBy` are the OK and left/right keys.

| Import                                | Size (min+gzip, with the core) | Loaded on first use, not bundled with it                             |
| ------------------------------------- | ------------------------------ | -------------------------------------------------------------------- |
| `@js-stack/player/youtube`            | about 2.5 KB                   | the IFrame Player API (YouTube's)                                    |
| `@js-stack/player/tiktok`             | about 2.4 KB                   | TikTok's embed page                                                  |
| `@js-stack/player/mp4`                | about 2.4 KB                   | nothing                                                              |
| `@js-stack/player/hls`                | about 2.9 KB                   | hls.js from jsDelivr (about 185 KB gzip; not at all with native HLS) |
| `@js-stack/player/shaka`              | about 2.8 KB                   | Shaka Player from jsDelivr (about 290 KB gzip; 210 KB DASH-only)     |
| `@js-stack/player/ima` (with a video) | about 1.7 KB more              | the IMA SDK (`imasdk.googleapis.com`, Google's)                      |

`pnpm size` in this repository measures the package's numbers (`plain-player-youtube`,
`plain-player-tiktok`, `plain-player-mp4`, `plain-player-hls`, `plain-player-shaka`,
`player-ima`).

### Libraries from a CDN {#libraries}

hls.js and Shaka Player are not npm dependencies. Their provider adds one `<script>` tag when the
first player that needs it is created (several players at once still add one tag), and uses the
global it defines (`window.Hls`, `window.shaka`). A global already on the page is used as it is,
with no tag. A script that fails to load (offline, blocked) gives an `error` with code `load`, and
the next player tries again.

| Library      | Default URL (pinned version, jsDelivr)                                                       | Override                    |
| ------------ | -------------------------------------------------------------------------------------------- | --------------------------- |
| hls.js       | `HLS_JS_URL`: `https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.min.js`                    | `createHls({ url })`        |
| Shaka Player | `SHAKA_URL`: `https://cdn.jsdelivr.net/npm/shaka-player@5.3.8/dist/shaka-player.compiled.js` | `createShaka({ url })`      |
| IMA SDK      | `IMA_SDK_URL`: `https://imasdk.googleapis.com/js/sdkloader/ima3.js`                          | none: Google serves it only |

A packaged TV app (Tizen `.wgt`, webOS `.ipk`) that should not depend on a CDN ships its own copy
and points the provider at it:

```js
const hls = createHls({ url: "vendor/hls.min.js" }); // copied from node_modules/hls.js/dist
const shaka = createShaka({ url: "vendor/shaka-player.dash.js" }); // the DASH-only build
```

`loadHlsJs(url?)` and `loadShaka(url?)` load the library ahead of time (on a splash screen, say).
Content-Security-Policy: allow `cdn.jsdelivr.net` (and `imasdk.googleapis.com` for ads) in
`script-src`, or self-host.

## Install

```bash
pnpm add @js-stack/player
```

## Usage

YouTube (a TMDB trailer's `key` is a YouTube video id):

```js
import { createPlayer } from "@js-stack/player";
import { youtube } from "@js-stack/player/youtube";

const player = createPlayer(document.getElementById("trailer"), {
  source: { provider: "youtube", id: trailer.key }, // or "https://www.youtube.com/watch?v=..."
  providers: [youtube],
  autoplay: true,
  controls: false,
});
player.on("ended", () => closeTrailer());
player.on("error", (error) => showMessage(error.message));
```

TikTok:

```js
import { createPlayer } from "@js-stack/player";
import { tiktok } from "@js-stack/player/tiktok";

const player = createPlayer(element, {
  source: "https://www.tiktok.com/@scout2015/video/6718335390845095173",
  providers: [tiktok],
  autoplay: true,
  muted: true,
});
player.on("timeupdate", ({ currentTime, duration }) => updateProgress(currentTime / duration));
```

Both, with the source chosen at run time:

```ts
import { createPlayer, isPlayerError } from "@js-stack/player";
import { youtube } from "@js-stack/player/youtube";
import { tiktok } from "@js-stack/player/tiktok";

try {
  const player = createPlayer(element, { source: url, providers: [youtube, tiktok] });
} catch (error) {
  if (isPlayerError(error, "source")) showMessage("This link is not a YouTube or TikTok video.");
}
```

Your own streams (the URL is the id; `params` are attributes of the `<video>`):

```js
import { createPlayer } from "@js-stack/player";
import { mp4 } from "@js-stack/player/mp4";
import { hls } from "@js-stack/player/hls";
import { createShaka } from "@js-stack/player/shaka";

createPlayer(element, {
  source: "https://cdn.example.com/movie.mp4",
  providers: [mp4],
  params: { poster: "/poster.jpg" },
});
createPlayer(element, { source: "https://cdn.example.com/live/master.m3u8", providers: [hls] });

// DASH with Widevine or PlayReady: Shaka's config goes through as it is.
const shaka = createShaka({
  config: {
    drm: {
      servers: {
        "com.widevine.alpha": "https://license.example.com/widevine",
        "com.microsoft.playready": "https://license.example.com/playready",
      },
    },
  },
  // License headers and other request changes.
  setup(player) {
    player.getNetworkingEngine().registerRequestFilter((type, request) => {
      request.headers["x-token"] = token;
    });
  },
});
createPlayer(element, { source: "https://cdn.example.com/movie.mpd", providers: [shaka] });
```

Ads with the IMA SDK, over any of the three (`mp4`, `hls`, `shaka`):

```js
import { withIma } from "@js-stack/player/ima";

const player = createPlayer(element, {
  source: "https://cdn.example.com/live/master.m3u8",
  providers: [withIma(hls, { adTagUrl: "https://pubads.g.doubleclick.net/gampad/ads?..." })],
  autoplay: true,
});
player.on("ad", (event) => {
  if (event.type === "break-start") hideControls();
  else if (event.type === "break-end") showControls();
  else if (event.type === "skippable")
    showSkipHint(); // then player.skipAd() on OK (see "On TVs")
  else if (event.type === "error") console.warn(event.error.message); // the content plays on
});
```

The element should have a size: the embed or video fills it (`width` and `height` 100%).

### Remote keys

The player never handles keys itself; map them in your app:

```js
function onKey(event) {
  if (event.key === "Enter")
    player.toggle(); // OK
  else if (event.key === "ArrowLeft") player.seekBy(-10);
  else if (event.key === "ArrowRight") player.seekBy(10);
  else if (event.key === "Escape" || event.key === "GoBack" || event.keyCode === 10009 || event.keyCode === 461) {
    player.destroy(); // Back (Tizen 10009, webOS 461)
    closeTrailer();
  } else return;
  event.preventDefault();
}
document.addEventListener("keydown", onKey);
```

`seekBy` adds to the last position the player knows, and that position moves at once, so three
quick presses of right go 30 seconds forward.

## Options

`createPlayer(container, options)` throws a `PlayerError` with code `source` when no provider in
`providers` fits the source; every other failure comes as an `error` event.

| Option         | Default  | What it does                                                                                                                                                                                                                                                                         |
| -------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `source`       | required | `{ provider, id }`, or a URL that one of `providers` reads.                                                                                                                                                                                                                          |
| `providers`    | required | The providers this player may use: `[youtube]`, `[tiktok]`, `[hls]`, `[withIma(mp4, ...)]`, ... The first one that reads a URL plays it.                                                                                                                                             |
| `autoplay`     | `false`  | Play once ready. Browsers may block autoplay with sound; `muted: true` lets it through.                                                                                                                                                                                              |
| `muted`        | `false`  | Start muted.                                                                                                                                                                                                                                                                         |
| `controls`     | `true`   | Show the provider's own controls. A TV app usually turns them off and maps keys.                                                                                                                                                                                                     |
| `loop`         | `false`  | Play again at the end.                                                                                                                                                                                                                                                               |
| `start`        | `0`      | Start position in seconds (YouTube: whole seconds; TikTok: a seek once ready).                                                                                                                                                                                                       |
| `readyTimeout` | `15000`  | Milliseconds to wait for `ready`; then an `error` with code `timeout` (a late `ready` still works). `0` turns it off.                                                                                                                                                                |
| `returnFocus`  | `true`   | When the embed's iframe takes focus, give it back to the element that had it.                                                                                                                                                                                                        |
| `params`       | `{}`     | Extra embed parameters: YouTube `playerVars` (`cc_load_policy`, `hl`, ...) or TikTok query parameters (`music_info`, `description`, `progress_bar`, ...). They win over the options. For `mp4`, `hls` and `shaka`: attributes of the `<video>` (`poster`, `crossorigin`, `preload`). |

## The player

| Member                    | What it is                                                           |
| ------------------------- | -------------------------------------------------------------------- |
| `play()`, `pause()`       | Play, pause.                                                         |
| `toggle()`                | Pause when playing or buffering, else play.                          |
| `seek(seconds)`           | Go to a position, clamped to 0 and the duration when known.          |
| `seekBy(delta)`           | Move from the current position.                                      |
| `mute()`, `unmute()`      | Mute, unmute.                                                        |
| `setVolume(volume)`       | 0 to 1. Does nothing when `capabilities.volume` is false (TikTok).   |
| `skipAd()`                | Skip the current ad when it is skippable (with `withIma`).           |
| `on(type, listener)`      | Listen to an event; returns a function that stops listening.         |
| `destroy()`               | Remove the iframe, listeners and timers.                             |
| `state`                   | `loading`, `unstarted`, `playing`, `paused`, `buffering` or `ended`. |
| `currentTime`, `duration` | Seconds; `duration` is 0 while unknown.                              |
| `muted`                   | Whether it is muted.                                                 |
| `capabilities`            | What the provider supports (below).                                  |
| `source`, `iframe`        | `{ provider, id }`, and the provider's iframe once ready.            |
| `video`                   | The `<video>` once ready (`mp4`, `hls`, `shaka`).                    |

Commands called before `ready` are kept and run in order once the player is ready.

Events: `ready`, `play`, `pause`, `ended`, `timeupdate` (`{ currentTime, duration }`), `error`
(a `PlayerError`) and `ad` (`{ type, error? }`, below).

## Providers {#capabilities}

| Feature                              | YouTube (`./youtube`)                                       | TikTok (`./tiktok`)                                                                         |
| ------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Embed                                | IFrame Player API (`youtube.com/iframe_api`)                | `tiktok.com/player/v1/<id>` + postMessage                                                   |
| What it loads, when                  | the API script once, at the first player                    | one iframe per player                                                                       |
| play, pause, seek                    | yes                                                         | yes                                                                                         |
| mute, unmute                         | yes                                                         | yes                                                                                         |
| `setVolume`                          | yes                                                         | **no** (the embed has no volume command)                                                    |
| `timeupdate`, `duration`             | yes, polled every 250 ms while playing                      | yes, as the embed reports (`onCurrentTime`)                                                 |
| `ended`                              | yes                                                         | yes (state 0)                                                                               |
| `start`                              | yes (`start` playerVar, whole seconds)                      | yes, a seek right after ready                                                               |
| `loop`                               | yes (a playlist of the one video)                           | yes (`loop=1`)                                                                              |
| hide controls                        | yes (`controls: false`)                                     | yes (`controls=0`, and finer: `progress_bar`, ...)                                          |
| errors                               | not found, not embeddable, playback, refused page (152/153) | not found (1001), server (2001), playback (3001), autoplay blocked (3002)                   |
| playback rate, quality, captions API | not exposed (use `params` for captions)                     | no                                                                                          |
| URLs read                            | `watch?v=`, `youtu.be/`, `/embed/`, `/shorts/`, `/live/`    | `/@user/video/<id>`, `/player/v1/<id>`, `/embed/v2/<id>`; not short links (`vm.tiktok.com`) |

The stream providers play in a `<video>` and support everything the element does: play, pause,
seek, mute, `setVolume`, `timeupdate` (the element's event), `ended`, `start`, `loop`,
`controls` (the browser's own).

| Feature   | MP4 (`./mp4`)                                                  | HLS (`./hls`)                                                                                                           | Shaka (`./shaka`)                                                                |
| --------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Plays     | progressive files the browser plays                            | HLS: native when `canPlayType("application/vnd.apple.mpegurl")` says so (Safari, many TVs), else hls.js                 | DASH and HLS (Shaka Player)                                                      |
| Loads     | nothing                                                        | hls.js by a `<script>` (`HLS_JS_URL` or `url`) at the first player that needs it                                        | Shaka by a `<script>` (`SHAKA_URL` or `url`) at the first player, polyfills once |
| URLs read | `.mp4`, `.m4v`, `.webm`, `.mov`, `.ogv`                        | `.m3u8`                                                                                                                 | `.mpd`, `.m3u8` (pass it before `hls` to play HLS with Shaka)                    |
| Options   | none                                                           | `createHls({ config, native, url, setup })`: hls.js config, `native: false` to always use hls.js, its URL, the instance | `createShaka({ config, url, setup })`: Shaka's config (DRM), its URL, the player |
| DRM       | no                                                             | with hls.js: its `drmSystems` / `emeEnabled` config; native: the platform's                                             | Widevine, PlayReady, FairPlay, ClearKey: `config.drm`                            |
| errors    | media errors: `load` (network, not found), `playback` (decode) | fatal hls.js errors: `load` (network), `drm` (key system), `playback` (media, after one recovery)                       | critical Shaka errors: `load` (network), `drm`, `playback`                       |
| live      | -                                                              | yes (`duration` is 0 while infinite)                                                                                    | yes (`duration` is 0 while infinite)                                             |

A provider is an object (`PlayerProvider`: `name`, `label`, `capabilities`, `parse`, `mount`);
another site with an official embed API can be added the same way, as its own subpath.

## Ads (IMA) {#ads}

`withIma(provider, options)` from `@js-stack/player/ima` wraps a `<video>` provider (`mp4`, `hls`,
`shaka`) with the Google IMA SDK for HTML5. The SDK loads from
`https://imasdk.googleapis.com/js/sdkloader/ima3.js` when the first such player is created; it is
never bundled.

| Option        | Default | What it does                                                                                                                                                     |
| ------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `adTagUrl`    | -       | The VAST or VMAP ad tag. VAST: one pre-roll. VMAP: pre-, mid- and post-rolls at its cue points.                                                                  |
| `adsResponse` | -       | A VAST or VMAP document as a string, in place of `adTagUrl`.                                                                                                     |
| `timeout`     | `8000`  | Milliseconds to wait for the SDK and the ad tag once play is asked for, then the content plays without ads. Also the longest wait for a post-roll after the end. |
| `setup`       | -       | `(ima, request, renderingSettings) => void`, before the request: `ima.settings.setLocale`, VPAID mode, `renderingSettings.uiElements`, bitrate, ...              |

How it plays:

- The ad tag is requested once the content is ready. `play` (or `autoplay`) starts the ads; the
  content waits for the pre-roll and pauses during every break, and `play`, `pause` and `toggle`
  go to the ad while one plays. `seek` does nothing during a break.
- With VMAP, IMA follows the content's position for mid-rolls. When the content ends, `ended`
  waits for the post-roll (or `timeout`).
- `ad` events: `break-start`, `start`, `skippable`, `skip`, `complete`, `break-end`, `all-done`
  and `error`.
- **Ad errors never block the content**: the SDK not loading (offline, an ad blocker), an empty or
  broken ad tag, an ad that does not play, or no answer within `timeout` give an `ad` event of
  type `error` (a `PlayerError` with code `ad`) and the content plays. They are not `error` events.
- A provider in an iframe (YouTube, TikTok) cannot have IMA ads: `withIma` reports an ad error and
  plays the content.

**On TVs**, IMA's own UI is made for a mouse:

- **Skip**: IMA draws its own Skip button in its ad layer, a cross-origin frame that a remote's
  focus never reaches. And since IMA SDK 3.607, `adsManager.skip()` (what `player.skipAd()`
  calls) **does nothing while IMA shows that button**: seen in Chrome with Google's skippable
  sample tag. So with IMA's default UI a skippable ad plays to its end on a TV; the `skippable` ad
  event still tells you when it could be skipped. `skipAd()` works where IMA does not draw the
  button (its custom-UI mode, which Google enables per account).
- **No click-through**: a click on the ad opens the advertiser's page in a new window. A remote
  does not click, so on a TV nothing opens; keep the focus on your own element so the keys stay
  yours. `setup` can set `renderingSettings.uiElements` (attribution, countdown).
- **Custom playback**: on platforms where IMA plays the ad in the content's own `<video>` (iOS,
  some TV engines), switching the source of a video that hls.js or Shaka attached through Media
  Source Extensions can break the content. The player asks IMA to restore the content after a
  break; check it on each device.
- IMA's terms and its supported environments are Google's: check that your TV platform is one.

## Errors

| `code`           | When                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `source`         | Thrown by `createPlayer`: no provider in `providers` reads the URL, or the source's provider was not passed.                          |
| `load`           | The YouTube API script did not load, TikTok could not serve the video (2001), or a stream failed to download or is not playable here. |
| `not-found`      | Wrong id, removed or private (YouTube 2, 100; TikTok 1001).                                                                           |
| `not-embeddable` | The owner forbids embedding (YouTube 101, 150), or YouTube refused the page (152, 153; see below).                                    |
| `timeout`        | Not ready within `readyTimeout` (15 s by default): the embed's page did not load, and the embeds do not report that themselves.       |
| `autoplay`       | The browser blocked autoplay (TikTok 3002). Start muted, or `play` after a key press.                                                 |
| `playback`       | The video failed while playing (YouTube 5, TikTok 3001, a media error, a fatal hls.js or Shaka error).                                |
| `drm`            | No license or key (hls.js key system error, Shaka DRM category). Check the DRM config and the license server.                         |
| `ad`             | Only in `ad` events: an ad, the ad tag or the IMA SDK failed. The content plays on.                                                   |
| `unknown`        | Any other provider code; `detail` holds it.                                                                                           |

Every `PlayerError` has `code`, `provider` and `detail` (the provider's own code), and a message
that names the video: `YouTube video "dQw4w9WgXcQ" is not allowed in embeds by its owner.`

## Focus on TVs

The embed is an iframe from another origin: when it has focus, key presses go to it and the page
never sees them. The player prevents that:

- the iframe gets `tabindex="-1"`, so spatial or Tab navigation never lands in it;
- YouTube's own keyboard shortcuts are off (`disablekb=1`);
- with `returnFocus` (on by default), when focus moves into the iframe (a click or tap into it,
  or an embed that focuses itself) the player moves it back to the element that had it, or blurs
  the iframe.

Keep the focus on your own element (a close button, the page) and map keys as above.

## Tested on

- Unit tests (`pnpm vitest run packages/player`) on happy-dom, with the YouTube API and TikTok's
  embed replaced by fakes: options, command queueing, events, errors, focus return, destroy.
- Unit tests of `mp4`, `hls` and `shaka` with hls.js and Shaka replaced by fakes, and of `withIma`
  with a fake `google.ima`: pre-roll, VMAP mid- and post-roll, skip, ad errors and a slow or
  missing SDK falling back to the content.
- Desktop Chrome (headless, current version) against the real YouTube and TikTok players: ready,
  autoplay muted, `timeupdate`, seek, unmute, volume (YouTube), pause, focus given back after a
  click into the TikTok iframe, destroy.
- Desktop Chrome (headless, current version) with public test streams and Google's IMA sample ad
  tags: MP4, HLS with hls.js and natively, DASH and HLS with Shaka, a VAST pre-roll over MP4, a
  skippable pre-roll over HLS (`skippable` fires; `skipAd` is ignored by IMA, see "On TVs"), VMAP
  pre-, mid- and post-rolls over Shaka DASH (`ended` after the post-roll), a broken ad tag and a
  missing MP4 (an `ad` error and a `load` error; the content plays after the ad error).
- Desktop Chrome with hls.js and Shaka Player loaded from jsDelivr: two players at once add one
  script tag; a self-hosted `url` loads from the page's server; a missing `url` gives `load`.
- The built files pass `pnpm legacy` (Chromium 68 syntax and built-ins).

## Old TV engines and limits

- **Supported TV engines start at Chromium 68** (webOS 5+, Tizen 5.5+), like the rest of this
  repository. There is no ES5 build: Chromium 38-era engines (Tizen 2.4/3.0, webOS 3.x) are not
  supported. Not tested on TV hardware yet.
- **The embed players are not ours.** What runs inside the iframe is YouTube's or TikTok's code,
  and either can drop support for an old engine at any time. YouTube's player needs a modern
  engine with MSE; TikTok's embed is a modern web app. Test on the oldest TV you support.
- **YouTube needs a web origin.** YouTube's embed refuses a page that sends no HTTP referrer
  (error 152/153, code `not-embeddable`). A TV app packaged as local files (`file://`) may get
  this; an app served over HTTPS does not. Check it on the device.
- **TikTok**: no volume control (only mute), and TikTok may limit embeds per domain under heavy
  traffic. Its embed reports no error for a page that never loads: `readyTimeout` covers that.
- **Autoplay with sound** depends on the browser's policy; TV engines usually allow it, desktop
  browsers block it unless `muted`.
- **hls.js and Shaka Player are not ours either**: check that the versions you load support
  your oldest TV (Shaka tests Tizen and webOS; hls.js needs Media Source Extensions). Where the
  engine plays HLS itself, `hls` uses it and loads nothing.
- **IMA on TVs is not tested here**; see "On TVs" under Ads.
- One player per element. To change video, `destroy` and create another.
- No framework binding yet: a Solid component can be a later subpath (`./solid`, with `solid-js`
  as an optional peer); the core will not change for it.
