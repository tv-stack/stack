# @tv-stack/focus

A focus engine for TV apps, in plain TypeScript: no DOM, no timers, no renderer. It keeps a tree
of **groups** and **items**, the focused item, and moves focus with the remote's arrows. Every
move says which rule decided it, so a wrong move can be explained from a log line.

It works with any view layer: `@tv-stack/renderer/solid` uses it (the `focusable` and
`focusGroup` props), and a DOM app can use it with `rect` functions that read the elements.

**Status: step 0 (a spike).** Not published yet.

## Install

```bash
pnpm add @tv-stack/focus
```

## Usage

```ts
import { createFocusEngine, createKeyMap } from "@tv-stack/focus";

const focus = createFocusEngine();
const nav = focus.add({ group: { topology: "row" } });
const rails = focus.add({ group: { topology: "column" } });
const rail = focus.add({ parent: rails, group: { topology: "row", memory: true } });
for (let i = 0; i < 20; i++)
  focus.add({
    parent: rail,
    rect: () => cardRect(i), // stage pixels; used by the spatial rules and the nearest entry
    onFocusChange: (on) => setFocused(i, on),
    onAction: (action) => action === "enter" && play(i),
  });

const keys = createKeyMap({ 10009: "back" }); // the defaults plus your codes
document.addEventListener("keydown", (e) => {
  const r = focus.handleKey(e, keys);
  if (r && (r.handledBy || r.move?.moved)) e.preventDefault();
});
focus.onMove((m) => console.log(m.rule, m.entry, m.from?.id, "->", m.to?.id));
```

## The tree

`createFocusEngine()` returns an engine whose `root` is a `column` group. `add(options)` puts a
node in it:

| Option           | What it does                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| `parent`         | The group the node is in. Default: the root.                                                            |
| `group`          | Makes the node a group (see below). Without it the node is an item that takes focus.                    |
| `order`          | Its place among its siblings (ascending). Default: after the siblings added before it.                  |
| `rect`           | `() => { x, y, w, h }` on the screen, for the spatial rules and the entry nearest to the previous item. |
| `disabled`       | A disabled node, and everything in it, never takes focus.                                               |
| `onAction`       | `(action, node) => boolean`: actions while focus is on or inside the node. `true` stops the action.     |
| `onFocusChange`  | The node became, or stopped being, the focused item.                                                    |
| `onWithinChange` | Focus entered or left the node (itself or anything inside).                                             |
| `data`           | Anything of yours.                                                                                      |

Group options:

| Option     | What it does                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------- |
| `topology` | `row` (Left/Right step), `column` (Up/Down step), `grid` (rows of `columns`), `spatial` (nearest). |
| `columns`  | Children per row of a `grid`. Default 1.                                                           |
| `wrap`     | Past the last child, go to the first (and back). Default `false`.                                  |
| `memory`   | Coming back into the group focuses the child that had focus last. Default `false`.                 |
| `scope`    | Arrows never leave the group (a modal). Default `false`.                                           |

The engine's other methods: `focused()`, `focus(node)` (an item, or a group's memory or first
item), `remove(node)`, `setOrder(node, order)`, `setDisabled(node, disabled)`, `move(direction)`,
`dispatch(action)`, `handleKey(event, map)`, `onMove(listener)`, `canFocus(node)`.

Removing or disabling the focused node gives focus to the nearest remaining item (rule `removed`).

## How a move is decided

An arrow goes from the focused item up through its groups. The first group whose topology handles
that direction and has a next child decides (`linear` or `grid`); entering a child group picks an
item inside it by its memory (`history`), else the one nearest to the previous item on the screen
(`nearest`, when `rect` is known), else its near end (`first` or `last`). A `scope` group stops
the search (`scope`: focus stays). When no group handles the arrow, the **spatial fallback**
picks the nearest item in that direction inside the innermost scope (`spatial`); with nothing
there, focus stays (`edge`).

`move()` and every `onMove` listener get a `MoveResult`: `direction`, `from`, `to`, `moved`,
`rule` (`linear`, `grid`, `spatial`, `scope`, `edge`, `initial`, `focus`, `removed`), `group`
(the group whose rule decided) and `entry` (`history`, `nearest`, `first`, `last`, `self`).

## Remote keys

`keyAction(event, map)` turns a `keydown` into an `Action`: the arrows, `enter`, `back`, `exit`,
media keys (`play`, `pause`, `playPause`, `stop`, `fastForward`, `rewind`, `next`, `previous`),
the color keys, `channelUp`/`channelDown`, `info`, `menu`, `search` and `digit0`..`digit9`. It
reads `keyCode` first (old TV engines), then `key`. `DEFAULT_KEY_CODES` holds the usual codes of
webOS (461 back, 412/417 rewind/fast-forward, 403..406 colors) and Tizen (10009 back, 10182
exit, 10252 play/pause, 427/428 channel); `createKeyMap(codes, keys, defaults = true)` adds yours.
On Tizen, keys other than the arrows, Enter and Back must be registered with
`tizen.tvinputdevice.registerKey` before they reach the page.

`dispatch(action)` calls `onAction` from the focused item outward; an arrow nobody handled then
moves focus.

## Old TV engines

Plain ES2017 with no built-in newer than Chromium 68 (`pnpm legacy` checks the built file). No
DOM, so the tests run in Vitest without a browser (`packages/focus/test/engine.test.ts`).

## Limits

- Groups of a few hundred children are fine; the spatial fallback scans every item of the scope.
- `rect` is called during a move, so keep it cheap (a stored box, not a layout read).
