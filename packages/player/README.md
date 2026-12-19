# @js-stack/player

**Docs: https://vie-stack.github.io/player/** (English) and https://vie-stack.github.io/vi/player/
(Vietnamese).

A small video player API for any web page, over the **official embed players** of YouTube and
TikTok: create a player in an element from a URL or `{ provider, id }`, then `play`, `pause`,
`seek`, `mute`, `setVolume`, `destroy`, and listen to `ready`, `play`, `pause`, `ended`,
`timeupdate` and `error`. It needs no framework and has no dependencies.

- **Official players only**: the YouTube IFrame Player API and TikTok's embed player
  (`tiktok.com/player/v1/<id>`) with its postMessage API. The video plays inside the platform's
  own iframe, under its terms: no stream extraction, no download.
- **Opt-in providers**: each provider is its own subpath, and you pass the ones you use to
  `createPlayer`. An app that plays only YouTube bundles nothing of TikTok, and the other way
  round. A provider's remote script or page loads only when a player of it is created.
- **For TV remotes**: the embed is out of the tab order, its own keyboard shortcuts are off
  (YouTube), and when it takes focus the player gives it back, so the app keeps getting the
  remote's keys. `toggle` and `seekBy` are the OK and left/right keys.

| Import                     | Size (min+gzip, with the core) |
| -------------------------- | ------------------------------ |
| `@js-stack/player/youtube` | about 2.5 KB                   |
| `@js-stack/player/tiktok`  | about 2.4 KB                   |

`pnpm size` in this repository measures these numbers (`plain-player-youtube`,
`plain-player-tiktok`).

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

The element should have a size: the embed fills it (`width` and `height` 100%).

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

| Option         | Default  | What it does                                                                                                                                                                         |
| -------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `source`       | required | `{ provider, id }`, or a URL that one of `providers` reads.                                                                                                                          |
| `providers`    | required | The providers this player may use: `[youtube]`, `[tiktok]` or both.                                                                                                                  |
| `autoplay`     | `false`  | Play once ready. Browsers may block autoplay with sound; `muted: true` lets it through.                                                                                              |
| `muted`        | `false`  | Start muted.                                                                                                                                                                         |
| `controls`     | `true`   | Show the provider's own controls. A TV app usually turns them off and maps keys.                                                                                                     |
| `loop`         | `false`  | Play again at the end.                                                                                                                                                               |
| `start`        | `0`      | Start position in seconds (YouTube: whole seconds; TikTok: a seek once ready).                                                                                                       |
| `readyTimeout` | `15000`  | Milliseconds to wait for `ready`; then an `error` with code `timeout` (a late `ready` still works). `0` turns it off.                                                                |
| `returnFocus`  | `true`   | When the embed's iframe takes focus, give it back to the element that had it.                                                                                                        |
| `params`       | `{}`     | Extra embed parameters: YouTube `playerVars` (`cc_load_policy`, `hl`, ...) or TikTok query parameters (`music_info`, `description`, `progress_bar`, ...). They win over the options. |

## The player

| Member                    | What it is                                                           |
| ------------------------- | -------------------------------------------------------------------- |
| `play()`, `pause()`       | Play, pause.                                                         |
| `toggle()`                | Pause when playing or buffering, else play.                          |
| `seek(seconds)`           | Go to a position, clamped to 0 and the duration when known.          |
| `seekBy(delta)`           | Move from the current position.                                      |
| `mute()`, `unmute()`      | Mute, unmute.                                                        |
| `setVolume(volume)`       | 0 to 1. Does nothing when `capabilities.volume` is false (TikTok).   |
| `on(type, listener)`      | Listen to an event; returns a function that stops listening.         |
| `destroy()`               | Remove the iframe, listeners and timers.                             |
| `state`                   | `loading`, `unstarted`, `playing`, `paused`, `buffering` or `ended`. |
| `currentTime`, `duration` | Seconds; `duration` is 0 while unknown.                              |
| `muted`                   | Whether it is muted.                                                 |
| `capabilities`            | What the provider supports (below).                                  |
| `source`, `iframe`        | `{ provider, id }`, and the provider's iframe once ready.            |

Commands called before `ready` are kept and run in order once the player is ready.

Events: `ready`, `play`, `pause`, `ended`, `timeupdate` (`{ currentTime, duration }`) and `error`
(a `PlayerError`).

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

A provider is an object (`PlayerProvider`: `name`, `label`, `capabilities`, `parse`, `mount`);
another site with an official embed API can be added the same way, as its own subpath.

## Errors

| `code`           | When                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `source`         | Thrown by `createPlayer`: no provider in `providers` reads the URL, or the source's provider was not passed.                    |
| `load`           | The YouTube API script did not load, or TikTok could not serve the video (2001).                                                |
| `not-found`      | Wrong id, removed or private (YouTube 2, 100; TikTok 1001).                                                                     |
| `not-embeddable` | The owner forbids embedding (YouTube 101, 150), or YouTube refused the page (152, 153; see below).                              |
| `timeout`        | Not ready within `readyTimeout` (15 s by default): the embed's page did not load, and the embeds do not report that themselves. |
| `autoplay`       | The browser blocked autoplay (TikTok 3002). Start muted, or `play` after a key press.                                           |
| `playback`       | The video failed while playing (YouTube 5, TikTok 3001).                                                                        |
| `unknown`        | Any other provider code; `detail` holds it.                                                                                     |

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
- Desktop Chrome (headless, current version) against the real YouTube and TikTok players: ready,
  autoplay muted, `timeupdate`, seek, unmute, volume (YouTube), pause, focus given back after a
  click into the TikTok iframe, destroy.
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
- One player per element. To change video, `destroy` and create another.
- No framework binding yet: a Solid component can be a later subpath (`./solid`, with `solid-js`
  as an optional peer); the core will not change for it.

## License

Dual licensed: [AGPL-3.0-only](LICENSE) for everyone, or a commercial license for those who cannot
meet the AGPL-3.0's terms (for example in a closed-source app or service). See
[COMMERCIAL-LICENSE.md](https://github.com/vie-stack/stack/blob/main/COMMERCIAL-LICENSE.md).
