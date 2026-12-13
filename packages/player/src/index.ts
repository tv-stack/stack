// @js-stack/player: one small API over the official embed players of video sites and the
// `<video>` element. The providers are opt-in subpaths (`./youtube`, `./tiktok`, `./mp4`, `./hls`,
// `./shaka`), and so are ads (`./ima`): this entry never imports them, so an app bundles only the
// providers it passes to `createPlayer`.
export { PlayerError, isPlayerError } from "./errors";
export type { PlayerErrorCode } from "./errors";
export { createPlayer, DEFAULT_READY_TIMEOUT, resolveSource } from "./player";
export type {
  Player,
  AdEvent,
  PlayerCapabilities,
  PlayerEvents,
  PlayerOptions,
  PlayerProvider,
  PlayerState,
  PlayerTime,
  ProviderContext,
  ProviderPlayer,
  VideoSource,
} from "./types";
