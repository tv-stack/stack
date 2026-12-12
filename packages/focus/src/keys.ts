/** A direction of the remote's arrow keys. */
export type Direction = "up" | "down" | "left" | "right";

/**
 * What a key press means to the app, whatever remote sent it. Arrows are {@link Direction}s;
 * `digit0` to `digit9` are the number keys.
 */
export type Action =
  | Direction
  | "enter"
  | "back"
  | "exit"
  | "play"
  | "pause"
  | "playPause"
  | "stop"
  | "fastForward"
  | "rewind"
  | "next"
  | "previous"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "channelUp"
  | "channelDown"
  | "info"
  | "menu"
  | "search"
  | `digit${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;

/** The part of a `KeyboardEvent` a key map reads: `keyCode` first (TV remotes), then `key`. */
export interface KeyLike {
  /** The legacy key code. TV remotes send vendor codes here (webOS Back is 461, Tizen Back 10009). */
  keyCode?: number;
  /** The key name of the event, e.g. `ArrowLeft`, `Enter`, `GoBack`, `MediaPlayPause`. */
  key?: string;
}

/** Key codes and key names to actions. Build one with {@link createKeyMap}. */
export interface KeyMap {
  /** By `keyCode`. */
  codes: Record<number, Action>;
  /** By `key`, used when the code is not in `codes`. */
  keys: Record<string, Action>;
}

/**
 * The default key codes: the arrows, Enter and Backspace of a keyboard, and the remote keys of
 * webOS (Back 461, media 412 to 417, colors 403 to 406, channel 33/34), Tizen (Back 10009, Exit
 * 10182, Play/Pause 10252, channel 427/428, Info 457) and the HbbTV/Android TV codes they share.
 */
export const DEFAULT_KEY_CODES: Record<number, Action> = {
  37: "left",
  38: "up",
  39: "right",
  40: "down",
  13: "enter",
  8: "back",
  27: "back",
  461: "back",
  10009: "back",
  10182: "exit",
  415: "play",
  19: "pause",
  10252: "playPause",
  179: "playPause",
  413: "stop",
  417: "fastForward",
  228: "fastForward",
  412: "rewind",
  227: "rewind",
  425: "next",
  424: "previous",
  403: "red",
  404: "green",
  405: "yellow",
  406: "blue",
  33: "channelUp",
  427: "channelUp",
  34: "channelDown",
  428: "channelDown",
  457: "info",
  18: "menu",
  10133: "menu",
  48: "digit0",
  49: "digit1",
  50: "digit2",
  51: "digit3",
  52: "digit4",
  53: "digit5",
  54: "digit6",
  55: "digit7",
  56: "digit8",
  57: "digit9",
};

/** The default key names, for engines that send a `key` but a code not in {@link DEFAULT_KEY_CODES}. */
export const DEFAULT_KEY_NAMES: Record<string, Action> = {
  ArrowLeft: "left",
  ArrowUp: "up",
  ArrowRight: "right",
  ArrowDown: "down",
  Left: "left",
  Up: "up",
  Right: "right",
  Down: "down",
  Enter: "enter",
  " ": "enter",
  Backspace: "back",
  Escape: "back",
  GoBack: "back",
  BrowserBack: "back",
  Exit: "exit",
  MediaPlay: "play",
  MediaPause: "pause",
  MediaPlayPause: "playPause",
  MediaStop: "stop",
  MediaFastForward: "fastForward",
  MediaRewind: "rewind",
  MediaTrackNext: "next",
  MediaTrackPrevious: "previous",
  ColorF0Red: "red",
  ColorF1Green: "green",
  ColorF2Yellow: "yellow",
  ColorF3Blue: "blue",
  ChannelUp: "channelUp",
  ChannelDown: "channelDown",
  Info: "info",
  ContextMenu: "menu",
  BrowserSearch: "search",
};

/**
 * A key map from the defaults plus your own codes and names (yours win). Pass `false` as `defaults`
 * to start from nothing.
 */
export function createKeyMap(
  codes: Record<number, Action> = {},
  keys: Record<string, Action> = {},
  defaults = true,
): KeyMap {
  return {
    codes: defaults ? assign(assign({}, DEFAULT_KEY_CODES), codes) : assign({}, codes),
    keys: defaults ? assign(assign({}, DEFAULT_KEY_NAMES), keys) : assign({}, keys),
  };
}

function assign<T>(to: Record<string | number, T>, from: Record<string | number, T>): Record<string | number, T> {
  for (const k in from) to[k] = from[k]!;
  return to;
}

const defaultMap = createKeyMap();

/** The action of a key event, or `undefined` for a key the map does not know. */
export function keyAction(event: KeyLike, map: KeyMap = defaultMap): Action | undefined {
  if (event.keyCode !== undefined && event.keyCode in map.codes) return map.codes[event.keyCode];
  if (event.key !== undefined && event.key in map.keys) return map.keys[event.key];
  return undefined;
}

/** Whether an action is one of the four arrows. */
export function isDirection(action: Action | string): action is Direction {
  return action === "up" || action === "down" || action === "left" || action === "right";
}
