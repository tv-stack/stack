// @js-stack/player/shaka: DASH and HLS streams with shaka-player (an optional peer, loaded on first
// use), DRM (Widevine, PlayReady, FairPlay) included.
//   import { createShaka } from "@js-stack/player/shaka";
//   const shaka = createShaka({ config: { drm: { servers: { "com.widevine.alpha": licenseUrl } } } });
//   createPlayer(element, { source: "https://example.com/movie.mpd", providers: [shaka] });
import type shakaLib from "shaka-player";
import type { PlayerErrorCode } from "./errors";
import type { PlayerProvider } from "./types";
import { urlWith, videoProvider } from "./video";

/** Options of `createShaka`. */
export interface ShakaOptions {
  /**
   * Shaka's player configuration, passed to `player.configure(config)` as it is. DRM goes here:
   * `{ drm: { servers: { "com.widevine.alpha": url, "com.microsoft.playready": url } } }`.
   */
  config?: object;
  /**
   * Called with the Shaka player (attached, before the stream loads): license request headers
   * (`getNetworkingEngine().registerRequestFilter`), listeners, ...
   */
  setup?(player: shakaLib.Player, shaka: typeof shakaLib): void | Promise<void>;
}

// shaka.util.Error categories and severity.
const NETWORK = 1;
const DRM = 6;
const CRITICAL = 2;

let polyfilled = false;

/**
 * A Shaka provider with these options. Reads http(s) `.mpd` and `.m3u8` URLs (pass it before `hls`
 * to play HLS with Shaka). Imports `shaka-player` (install it: it is an optional peer dependency)
 * at the first player and installs its polyfills once; a browser Shaka does not support gets an
 * `error` with code `load`.
 */
export function createShaka(options: ShakaOptions = {}): PlayerProvider {
  return videoProvider("shaka", "Shaka", urlWith(/\.(mpd|m3u8)$/i), async (video, ctx, fail) => {
    const mod = await import("shaka-player");
    // The package is a UMD bundle: the namespace is its default export, or the module itself.
    const shaka = ((mod as { default?: typeof shakaLib }).default || mod) as typeof shakaLib;
    if (!polyfilled) {
      shaka.polyfill.installAll();
      polyfilled = true;
    }
    if (!shaka.Player.isBrowserSupported()) {
      fail("load", "cannot play here: Shaka Player does not support this browser");
      return;
    }
    const player = new shaka.Player();
    const report = (error: { category?: number; code?: number; severity?: number }) => {
      const code: PlayerErrorCode = error.category === NETWORK ? "load" : error.category === DRM ? "drm" : "playback";
      fail(code, `failed in Shaka Player (error ${error.code})`, error);
    };
    player.addEventListener("error", (event) => {
      const error = (event as unknown as { detail: { severity?: number } }).detail;
      if (error && error.severity === CRITICAL) report(error);
    });
    await player.attach(video);
    if (options.config) player.configure(options.config);
    if (options.setup) await options.setup(player, shaka);
    player.load(ctx.id).catch((error: { code?: number }) => {
      // 7000: LOAD_INTERRUPTED, a destroy during the load.
      if (error && error.code !== 7000) report(error);
    });
    return () => void player.destroy();
  });
}

/** The Shaka provider with the default options: see `createShaka`. */
export const shaka: PlayerProvider = createShaka();
