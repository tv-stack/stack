// @js-stack/player/hls: HLS streams with hls.js (an optional peer, loaded on first use), or the
// browser's own HLS where it has one.
//   import { hls } from "@js-stack/player/hls";
//   createPlayer(element, { source: "https://example.com/live.m3u8", providers: [hls] });
import type Hls from "hls.js";
import type { HlsConfig } from "hls.js";
import type { PlayerProvider } from "./types";
import { urlWith, videoProvider } from "./video";

/** Options of `createHls`. */
export interface HlsOptions {
  /** hls.js config (`maxBufferLength`, `xhrSetup`, `drmSystems`, ...), passed to `new Hls(config)`. */
  config?: Partial<HlsConfig>;
  /**
   * Play with the browser's own HLS when `canPlayType("application/vnd.apple.mpegurl")` says it can
   * (Safari, many TV engines), without loading hls.js. Default true. False always uses hls.js when
   * the browser has Media Source Extensions.
   */
  native?: boolean;
  /** Called with the hls.js instance before the stream loads: add listeners, set levels, ... */
  setup?(hls: Hls): void;
}

const HLS_TYPE = "application/vnd.apple.mpegurl";

/**
 * An HLS provider with these options. Reads http(s) `.m3u8` URLs. Without native HLS (or with
 * `native: false`) it imports `hls.js` (install it: it is an optional peer dependency) at the first
 * player; a browser with neither gets an `error` with code `load`.
 */
export function createHls(options: HlsOptions = {}): PlayerProvider {
  return videoProvider("hls", "HLS", urlWith(/\.m3u8$/i), async (video, ctx, fail) => {
    if (options.native !== false && video.canPlayType(HLS_TYPE)) {
      video.src = ctx.id;
      return;
    }
    const Hls = (await import("hls.js")).default;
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
