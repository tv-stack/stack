// @js-stack/player/hls: HLS streams with the browser's own HLS where it has one, else hls.js,
// loaded from a CDN (or your URL) by a script tag at the first player that needs it.
//   import { hls } from "@js-stack/player/hls";
//   createPlayer(element, { source: "https://example.com/live.m3u8", providers: [hls] });
import { loadScript } from "./script";
import type { PlayerProvider } from "./types";
import { urlWith, videoProvider } from "./video";

/** The hls.js build the `hls` provider loads by default: a pinned version on jsDelivr. */
export const HLS_JS_URL = "https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.min.js";

/** An hls.js instance (only the part this module calls is typed; see hls.js's docs for the rest). */
export interface HlsInstance {
  /** Listen to an hls.js event. */
  on(event: string, listener: (event: string, data: any) => void): void;
  /** Load a manifest. */
  loadSource(url: string): void;
  /** Attach to a media element. */
  attachMedia(media: HTMLMediaElement): void;
  /** Try to recover from a media error. */
  recoverMediaError(): void;
  /** Stop and free everything. */
  destroy(): void;
}

/** The `Hls` class of hls.js (`window.Hls`), as far as this module uses it. */
export interface HlsLibrary {
  new (config?: object): HlsInstance;
  /** Whether the browser has Media Source Extensions as hls.js needs them. */
  isSupported(): boolean;
  /** Event names (`ERROR`, ...). */
  Events: { ERROR: string };
  /** Error types. */
  ErrorTypes: { NETWORK_ERROR: string; MEDIA_ERROR: string; KEY_SYSTEM_ERROR: string };
}

/** Options of `createHls`. */
export interface HlsOptions {
  /** hls.js config (`maxBufferLength`, `xhrSetup`, `drmSystems`, ...), passed to `new Hls(config)`. */
  config?: object;
  /**
   * Play with the browser's own HLS when `canPlayType("application/vnd.apple.mpegurl")` says it can
   * (Safari, many TV engines), without loading hls.js. Default true. False always uses hls.js when
   * the browser has Media Source Extensions.
   */
  native?: boolean;
  /**
   * Where to load hls.js from: a copy in your app (a packaged TV app with no CDN), or another CDN.
   * Default `HLS_JS_URL`. A `window.Hls` already on the page is used instead.
   */
  url?: string;
  /** Called with the hls.js instance before the stream loads: add listeners, set levels, ... */
  setup?(hls: HlsInstance): void;
}

const HLS_TYPE = "application/vnd.apple.mpegurl";

/** Load hls.js once from `url` (default `HLS_JS_URL`), or take `window.Hls` when it is there. */
export function loadHlsJs(url: string = HLS_JS_URL): Promise<HlsLibrary> {
  return loadScript(url, () => (window as Window & { Hls?: HlsLibrary }).Hls, "window.Hls");
}

/**
 * An HLS provider with these options. Reads http(s) `.m3u8` URLs. Without native HLS (or with
 * `native: false`) it loads hls.js by a script tag at the first player (once for every player); a
 * browser with neither gets an `error` with code `load`.
 */
export function createHls(options: HlsOptions = {}): PlayerProvider {
  return videoProvider("hls", "HLS", urlWith(/\.m3u8$/i), async (video, ctx, fail) => {
    if (options.native !== false && video.canPlayType(HLS_TYPE)) {
      video.src = ctx.id;
      return;
    }
    const Hls = await loadHlsJs(options.url);
    if (!Hls.isSupported()) {
      if (video.canPlayType(HLS_TYPE)) video.src = ctx.id;
      else fail("load", "cannot play here: the browser has neither Media Source Extensions nor native HLS");
      return;
    }
    const hls = new Hls(options.config);
    let recovered = false;
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data.fatal) return;
      // One try on a media error (a decode stall), as hls.js advises; then give up.
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
        recovered = true;
        hls.recoverMediaError();
        return;
      }
      const code =
        data.type === Hls.ErrorTypes.NETWORK_ERROR
          ? "load"
          : data.type === Hls.ErrorTypes.KEY_SYSTEM_ERROR
            ? "drm"
            : "playback";
      fail(code, `failed in hls.js (${data.details})`, data);
    });
    if (options.setup) options.setup(hls);
    hls.loadSource(ctx.id);
    hls.attachMedia(video);
    return () => hls.destroy();
  });
}

/** The HLS provider with the default options: see `createHls`. */
export const hls: PlayerProvider = createHls();
