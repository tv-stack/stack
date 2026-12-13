import { PlayerError } from "./errors";
import type {
  Player,
  PlayerEvents,
  PlayerOptions,
  PlayerProvider,
  PlayerState,
  ProviderContext,
  ProviderPlayer,
  VideoSource,
} from "./types";

/** How long `createPlayer` waits for the provider's player to be ready, by default: 15 s. */
export const DEFAULT_READY_TIMEOUT = 15000;

/**
 * The provider and video id of a source: `{ provider, id }` as it is, or a URL read by the first
 * provider that knows it. Throws a `PlayerError` with code `source` when none of `providers` fits.
 */
export function resolveSource(
  source: VideoSource | string,
  providers: PlayerProvider[],
): { provider: PlayerProvider; id: string } {
  if (typeof source === "string") {
    for (const provider of providers) {
      const id = provider.parse(source.trim());
      if (id) return { provider, id };
    }
    const names = providers.map((p) => p.label).join(", ") || "none";
    throw new PlayerError("source", `No provider reads the URL "${source}" (providers: ${names}).`);
  }
  for (const provider of providers)
    if (provider.name === source.provider && source.id) return { provider, id: source.id };
  throw new PlayerError(
    "source",
    source.id
      ? `Provider "${source.provider}" was not passed to createPlayer: add it to \`providers\`.`
      : `The source of provider "${source.provider}" has no id.`,
    source.provider,
  );
}

/**
 * Create a player in `container` with the source's provider: an official embed player (YouTube,
 * TikTok) or a `<video>` element (`mp4`, `hls`, `shaka`). The provider's script, page or library
 * loads now, and only for the provider used.
 */
export function createPlayer(container: HTMLElement, options: PlayerOptions): Player {
  const { provider, id } = resolveSource(options.source, options.providers);
  const opts: ProviderContext["options"] = {
    autoplay: !!options.autoplay,
    muted: !!options.muted,
    controls: options.controls !== false,
    loop: !!options.loop,
    start: options.start || 0,
    returnFocus: options.returnFocus !== false,
    readyTimeout: options.readyTimeout === undefined ? DEFAULT_READY_TIMEOUT : options.readyTimeout,
    params: options.params || {},
  };
  const listeners: { [K in keyof PlayerEvents]?: Array<(value: PlayerEvents[K]) => void> } = {};
  const queue: Array<() => void> = [];
  let state: PlayerState = "loading";
  let currentTime = opts.start;
  let duration = 0;
  let muted = opts.muted;
  let element: HTMLIFrameElement | HTMLVideoElement | undefined;
  let destroyed = false;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;
  // The embeds report no error for a page that never loads (TikTok): time out ourselves.
  const readyTimer =
    opts.readyTimeout > 0
      ? setTimeout(
          () =>
            emit(
              "error",
              new PlayerError(
                "timeout",
                `${provider.label} video "${id}" was not ready after ${opts.readyTimeout} ms. Check the connection.`,
                provider.name,
              ),
            ),
          opts.readyTimeout,
        )
      : undefined;
  // The element that had focus before the iframe took it.
  let lastFocus: Element | null = document.activeElement;

  const emit = <K extends keyof PlayerEvents>(type: K, value: PlayerEvents[K]) => {
    if (destroyed) return;
    for (const listener of (listeners[type] || []).slice()) listener(value);
  };
  // Commands wait for `ready`: the embed players ignore or reject them before.
  const run = (command: (p: ProviderPlayer) => void) => {
    if (destroyed) return;
    if (element) command(instance);
    else queue.push(() => command(instance));
  };

  const onFocusIn = (event: FocusEvent) => {
    if (event.target !== element) lastFocus = event.target as Element;
  };
  // Focus moving into the iframe blurs the page's window; give it back after the move.
  const onWindowBlur = () => {
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => {
      if (!element || document.activeElement !== element) return;
      const back = lastFocus as HTMLElement | null;
      if (back && back !== element && back.focus && document.documentElement.contains(back)) back.focus();
      else element.blur();
    });
  };
  if (opts.returnFocus) {
    document.addEventListener("focusin", onFocusIn);
    window.addEventListener("blur", onWindowBlur);
  }

  const instance = provider.mount({
    container,
    id,
    options: opts,
    ready(frame) {
      if (destroyed || element) return;
      element = frame;
      clearTimeout(readyTimer);
      // Out of the page's tab order: D-pad navigation never lands in the embed.
      frame.tabIndex = -1;
      if (state === "loading") state = "unstarted";
      emit("ready", undefined);
      for (const command of queue.splice(0)) command();
    },
    state(next) {
      if (destroyed || next === state) return;
      state = next;
      if (next === "playing") emit("play", undefined);
      else if (next === "paused") emit("pause", undefined);
      else if (next === "ended") emit("ended", undefined);
    },
    time(time) {
      currentTime = time.currentTime;
      if (time.duration) duration = time.duration;
      emit("timeupdate", { currentTime, duration });
    },
    muted(value) {
      muted = value;
    },
    error(error) {
      emit("error", error);
    },
    ad: (event) => emit("ad", event),
  });

  const is = <T>(tag: string) => (element && element.tagName === tag ? (element as T) : undefined);
  const seek = (seconds: number) => {
    const to = Math.max(0, duration ? Math.min(seconds, duration) : seconds);
    // Known at once, so repeated left/right presses add up before the provider reports.
    currentTime = to;
    run((p) => p.seek(to));
  };

  return {
    source: { provider: provider.name, id },
    capabilities: provider.capabilities,
    get state() {
      return state;
    },
    get currentTime() {
      return currentTime;
    },
    get duration() {
      return duration;
    },
    get muted() {
      return muted;
    },
    get iframe() {
      return is<HTMLIFrameElement>("IFRAME");
    },
    get video() {
      return is<HTMLVideoElement>("VIDEO");
    },
    skipAd: () => run((p) => p.skipAd && p.skipAd()),
    play: () => run((p) => p.play()),
    pause: () => run((p) => p.pause()),
    toggle() {
      if (state === "playing" || state === "buffering") run((p) => p.pause());
      else run((p) => p.play());
    },
    seek,
    seekBy: (delta) => seek(currentTime + delta),
    mute() {
      muted = true;
      run((p) => p.mute());
    },
    unmute() {
      muted = false;
      run((p) => p.unmute());
    },
    setVolume(volume) {
      if (provider.capabilities.volume) run((p) => p.setVolume(Math.max(0, Math.min(1, volume))));
    },
    on(type, listener) {
      const list = (listeners[type] = listeners[type] || []) as Array<typeof listener>;
      list.push(listener);
      return () => {
        const i = list.indexOf(listener);
        if (i >= 0) list.splice(i, 1);
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      queue.length = 0;
      clearTimeout(focusTimer);
      clearTimeout(readyTimer);
      document.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("blur", onWindowBlur);
      instance.destroy();
    },
  };
}
