import { isDirection, keyAction, type Action, type Direction, type KeyLike, type KeyMap } from "./keys";

/** A box on the screen, in the same space for every node (stage pixels). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * How a group's children are laid out, which decides what the arrows do inside it:
 *
 * - `row`: Left and Right step through the children in order; Up and Down leave the group.
 * - `column`: Up and Down step; Left and Right leave.
 * - `grid`: rows of `columns` children; the four arrows step by one or by a row.
 * - `spatial`: the nearest child on the screen in that direction (needs `rect` on the children).
 */
export type Topology = "row" | "column" | "grid" | "spatial";

/** What makes a node a group. */
export interface GroupOptions {
  /** How the children are laid out. */
  topology: Topology;
  /** Children per row, for `grid`. Default 1. */
  columns?: number;
  /** Past the last child, go to the first (and back). Default `false`. */
  wrap?: boolean;
  /** Coming back into the group focuses the child that had focus last. Default `false`. */
  memory?: boolean;
  /** Arrows never leave the group (a modal): a move that would leave it does nothing. Default `false`. */
  scope?: boolean;
}

/**
 * Called with each action dispatched while focus is on the node or inside it, from the focused
 * node outward. Return `true` when the node handled it: the action goes no further (an arrow then
 * does not move focus).
 */
export type ActionHandler = (action: Action, node: FocusNode) => boolean | void;

/** What {@link FocusEngine.add} takes. */
export interface FocusNodeOptions {
  /** The group the node is in. Default: the engine's root (a `column`). */
  parent?: FocusNode;
  /** Makes the node a group; without it the node is an item that takes focus. */
  group?: GroupOptions;
  /** Its place among its siblings (ascending). Default: after the siblings added before it. */
  order?: number;
  /** Where the node is on the screen, for the spatial rules and the entry nearest to the last focus. */
  rect?: () => Rect | undefined;
  /** A disabled node (and everything in it) never takes focus. */
  disabled?: boolean;
  /** See {@link ActionHandler}. */
  onAction?: ActionHandler;
  /** The node became, or stopped being, the focused item. */
  onFocusChange?: (focused: boolean, node: FocusNode) => void;
  /** Focus entered or left the node (itself or anything inside it). */
  onWithinChange?: (within: boolean, node: FocusNode) => void;
  /** Anything of yours: the view a node stands for, an item's index. */
  data?: unknown;
}

/** A node of the focus tree: an item or a group. Change its fields through the engine's methods. */
export interface FocusNode {
  /** A number unique in the engine. */
  readonly id: number;
  /** The group it is in; `null` for the root and removed nodes. */
  parent: FocusNode | null;
  /** The children, by `order`. */
  readonly children: FocusNode[];
  group: GroupOptions | undefined;
  order: number;
  rect: (() => Rect | undefined) | undefined;
  disabled: boolean;
  /** The child that had focus last (the group's focus history). */
  last: FocusNode | undefined;
  /** Whether it is in the engine's tree. */
  attached: boolean;
  onAction: ActionHandler | undefined;
  onFocusChange: ((focused: boolean, node: FocusNode) => void) | undefined;
  onWithinChange: ((within: boolean, node: FocusNode) => void) | undefined;
  data: unknown;
}

/**
 * The rule that decided a move:
 *
 * - `linear`: the next child of a `row` or `column` group.
 * - `grid`: the next cell of a `grid` group.
 * - `spatial`: the nearest node on the screen: in a `spatial` group, or the fallback when no
 *   group along the way handled the arrow.
 * - `scope`: blocked by a scope (a modal); focus stays.
 * - `edge`: nothing in that direction; focus stays.
 * - `initial`: nothing had focus; the first item got it.
 * - `focus`: {@link FocusEngine.focus} was called.
 * - `removed`: the focused node was removed; the nearest remaining item got focus.
 */
export type MoveRule = "linear" | "grid" | "spatial" | "scope" | "edge" | "initial" | "focus" | "removed";

/**
 * How the item was picked inside the group that was entered: `history` (the group's memory),
 * `nearest` (closest on the screen to the item that had focus), `first`, `last` (the near end of a
 * row or column, by the direction of the move) or `self` (the target was an item).
 */
export type EntryRule = "history" | "nearest" | "first" | "last" | "self";

/** What a move did and why. */
export interface MoveResult {
  /** The arrow, or `undefined` for `focus()` and `removed`. */
  direction: Direction | undefined;
  /** The item that had focus. */
  from: FocusNode | undefined;
  /** The item that has focus now (`from` when focus stayed). */
  to: FocusNode | undefined;
  /** Whether focus changed. */
  moved: boolean;
  /** The rule that decided it. */
  rule: MoveRule;
  /** The group whose rule decided it (for `linear`, `grid`, `spatial`, `scope`). */
  group: FocusNode | undefined;
  /** How the item was picked inside the node that was entered, when a group was entered. */
  entry: EntryRule | undefined;
}

/** What {@link FocusEngine.dispatch} did. */
export interface DispatchResult {
  action: Action;
  /** The node whose handler returned `true`, if any. */
  handledBy: FocusNode | undefined;
  /** The move, when the action was an arrow nobody handled. */
  move: MoveResult | undefined;
}

/** The focus engine: a tree of groups and items, the focused item, moves and actions. */
export interface FocusEngine {
  /** The root group (a `column`). */
  readonly root: FocusNode;
  /** The focused item. */
  focused(): FocusNode | undefined;
  /** Adds a node to the tree. */
  add(options?: FocusNodeOptions): FocusNode;
  /** Removes a node and everything in it. If focus was inside, the nearest item gets it. */
  remove(node: FocusNode): void;
  /** Changes where a node is among its siblings. */
  setOrder(node: FocusNode, order: number): void;
  /** Enables or disables a node. Disabling the focused one moves focus as `remove` does. */
  setDisabled(node: FocusNode, disabled: boolean): void;
  /** Focuses an item, or enters a group (its memory, else its first item). Returns the focused item. */
  focus(node: FocusNode): FocusNode | undefined;
  /** Moves focus with an arrow. */
  move(direction: Direction): MoveResult;
  /** Sends an action from the focused item outward; an arrow no handler took then moves focus. */
  dispatch(action: Action): DispatchResult;
  /** `dispatch(keyAction(event, map))`; `undefined` for a key the map does not know. */
  handleKey(event: KeyLike, map?: KeyMap): DispatchResult | undefined;
  /** Calls `listener` after every change of focus (and every blocked move). Returns the unsubscribe. */
  onMove(listener: (result: MoveResult) => void): () => void;
  /** Whether the node can take focus now (an enabled, attached item, or a group with one inside). */
  canFocus(node: FocusNode): boolean;
}

/** Creates a focus engine. Pure TypeScript: no DOM, no timers. */
export function createFocusEngine(): FocusEngine {
  let ids = 0;
  let orders = 0;
  let focused: FocusNode | undefined;
  const listeners: ((r: MoveResult) => void)[] = [];

  const make = (options: FocusNodeOptions): FocusNode => ({
    id: ++ids,
    parent: null,
    children: [],
    group: options.group,
    order: options.order === undefined ? ++orders : options.order,
    rect: options.rect,
    disabled: !!options.disabled,
    last: undefined,
    attached: false,
    onAction: options.onAction,
    onFocusChange: options.onFocusChange,
    onWithinChange: options.onWithinChange,
    data: options.data,
  });

  const root = make({ group: { topology: "column" } });
  root.attached = true;

  function insert(parent: FocusNode, node: FocusNode): void {
    const list = parent.children;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.order <= node.order) lo = mid + 1;
      else hi = mid;
    }
    list.splice(lo, 0, node);
    node.parent = parent;
  }

  function detach(node: FocusNode): void {
    node.attached = false;
    for (const c of node.children) detach(c);
  }

  function attach(node: FocusNode): void {
    node.attached = true;
    for (const c of node.children) attach(c);
  }

  function enabled(node: FocusNode): boolean {
    for (let n: FocusNode | null = node; n; n = n.parent) if (n.disabled) return false;
    return node.attached;
  }

  // Whether the node or something in it can take focus. Ancestors are checked once by the caller.
  function enterable(node: FocusNode): boolean {
    if (node.disabled || !node.attached) return false;
    if (!node.group) return true;
    for (const c of node.children) if (enterable(c)) return true;
    return false;
  }

  function contains(group: FocusNode, node: FocusNode | undefined): boolean {
    for (let n = node; n; n = n.parent || undefined) if (n === group) return true;
    return false;
  }

  function center(r: Rect): [number, number] {
    return [r.x + r.w / 2, r.y + r.h / 2];
  }

  // Where a candidate is relative to `from` in a direction: undefined when it is not that way;
  // else a score (lower is nearer): the gap along the axis plus twice the miss across it.
  function score(from: Rect, to: Rect, dir: Direction): number | undefined {
    const horizontal = dir === "left" || dir === "right";
    const fromStart = horizontal ? from.x : from.y;
    const fromEnd = fromStart + (horizontal ? from.w : from.h);
    const toStart = horizontal ? to.x : to.y;
    const toEnd = toStart + (horizontal ? to.w : to.h);
    const forward = dir === "right" || dir === "down";
    const fc = (fromStart + fromEnd) / 2;
    const tc = (toStart + toEnd) / 2;
    if (forward ? tc <= fc + 0.5 : tc >= fc - 0.5) return undefined;
    const gap = Math.max(0, forward ? toStart - fromEnd : fromStart - toEnd);
    const a0 = horizontal ? from.y : from.x;
    const a1 = a0 + (horizontal ? from.h : from.w);
    const b0 = horizontal ? to.y : to.x;
    const b1 = b0 + (horizontal ? to.h : to.w);
    const miss = Math.max(0, b0 - a1, a0 - b1);
    // Outside the 45° cone of the direction (more across than along): only when nothing is inside.
    const cone = Math.abs(tc - fc) >= Math.abs((b0 + b1) / 2 - (a0 + a1) / 2) ? 0 : 1e6;
    return gap + 2 * miss + cone;
  }

  // The focusable items in `scope`, nearest first in `dir` from `from`.
  function spatialSearch(
    scope: FocusNode,
    from: Rect,
    dir: Direction,
    exclude: FocusNode | undefined,
  ): FocusNode | undefined {
    let best: FocusNode | undefined;
    let bestScore = Infinity;
    const walk = (node: FocusNode) => {
      if (node.disabled || !node.attached) return;
      if (node.group) {
        for (const c of node.children) walk(c);
        return;
      }
      if (node === exclude) return;
      const r = node.rect && node.rect();
      if (!r) return;
      const s = score(from, r, dir);
      if (s !== undefined && s < bestScore) {
        bestScore = s;
        best = node;
      }
    };
    walk(scope);
    return best;
  }

  // The child of a spatial group nearest in `dir`.
  function spatialChild(group: FocusNode, from: Rect, dir: Direction, exclude: FocusNode): FocusNode | undefined {
    let best: FocusNode | undefined;
    let bestScore = Infinity;
    for (const c of group.children) {
      if (c === exclude || !enterable(c)) continue;
      const r = c.rect && c.rect();
      if (!r) continue;
      const s = score(from, r, dir);
      if (s !== undefined && s < bestScore) {
        bestScore = s;
        best = c;
      }
    }
    return best;
  }

  // The children of a group in the order to try when entering it.
  function entryOrder(group: FocusNode, dir: Direction | undefined, from: Rect | undefined): [FocusNode[], EntryRule] {
    const list = group.children.filter(enterable);
    const topology = group.group!.topology;
    const horizontal = dir === "left" || dir === "right";
    const along =
      dir !== undefined &&
      ((topology === "row" && horizontal) || (topology === "column" && !horizontal && dir !== undefined));
    if (along) {
      const back = dir === "left" || dir === "up";
      return back ? [list.reverse(), "last"] : [list, "first"];
    }
    if (from && dir !== undefined) {
      const [fx, fy] = center(from);
      const dist = (n: FocusNode) => {
        const r = n.rect && n.rect();
        if (!r) return Infinity;
        const [x, y] = center(r);
        // Across a row, only the cross axis counts (the row is entered at the item under the last focus).
        if (topology === "row") return Math.abs(x - fx);
        if (topology === "column") return Math.abs(y - fy);
        return Math.hypot(x - fx, y - fy);
      };
      const withDist = list.map((n) => [dist(n), n] as [number, FocusNode]);
      if (withDist.some((d) => d[0] !== Infinity)) {
        withDist.sort((a, b) => a[0] - b[0]);
        return [withDist.map((d) => d[1]), "nearest"];
      }
    }
    return [list, "first"];
  }

  // The item to focus inside `node`, and how it was picked.
  function enter(
    node: FocusNode,
    dir: Direction | undefined,
    from: Rect | undefined,
  ): { item: FocusNode; entry: EntryRule } | undefined {
    if (!enterable(node)) return undefined;
    if (!node.group) return { item: node, entry: "self" };
    const memory = node.group.memory && node.last && node.last.parent === node && enterable(node.last);
    if (memory) {
      const inner = enter(node.last!, dir, from);
      if (inner) return { item: inner.item, entry: inner.entry === "self" ? "history" : inner.entry };
    }
    const [order, rule] = entryOrder(node, dir, from);
    for (const c of order) {
      const inner = enter(c, dir, from);
      if (inner) return { item: inner.item, entry: inner.entry === "self" ? rule : inner.entry };
    }
    return undefined;
  }

  // The sibling of `child` in `group` that `dir` steps to, or undefined when the group's topology
  // does not move that way (or is at its edge).
  function step(group: FocusNode, child: FocusNode, dir: Direction, from: Rect | undefined): FocusNode | undefined {
    const g = group.group!;
    const list = group.children;
    const n = list.length;
    const i = list.indexOf(child);
    if (i < 0) return undefined;
    if (g.topology === "spatial") return from ? spatialChild(group, from, dir, child) : undefined;
    let delta = 0;
    let rowLimited = false;
    const columns = Math.max(1, g.columns || 1);
    if (g.topology === "row") delta = dir === "left" ? -1 : dir === "right" ? 1 : 0;
    else if (g.topology === "column") delta = dir === "up" ? -1 : dir === "down" ? 1 : 0;
    else {
      // grid
      if (dir === "left" || dir === "right") {
        delta = dir === "left" ? -1 : 1;
        rowLimited = true;
      } else delta = dir === "up" ? -columns : columns;
    }
    if (delta === 0) return undefined;
    let j = i;
    for (let tries = 0; tries < n; tries++) {
      let next = j + delta;
      if (g.topology === "grid" && !rowLimited && next >= n) {
        // Down into a shorter last row: its last cell.
        const lastRow = Math.floor((n - 1) / columns);
        next = Math.floor(j / columns) < lastRow ? n - 1 : next;
      }
      if (rowLimited && Math.floor(next / columns) !== Math.floor(j / columns)) {
        if (!g.wrap) return undefined;
        next = Math.floor(j / columns) * columns + (((next % columns) + columns) % columns);
      } else if (next < 0 || next >= n) {
        if (!g.wrap || g.topology === "grid") return undefined;
        next = (next + n) % n;
      }
      if (next === i) return undefined;
      j = next;
      if (enterable(list[j]!)) return list[j];
    }
    return undefined;
  }

  function notify(result: MoveResult): MoveResult {
    // No copy of the list: a listener that removes itself is stepped back over.
    for (let i = 0; i < listeners.length; i++) {
      const l = listeners[i]!;
      l(result);
      if (listeners[i] !== l) i--;
    }
    return result;
  }

  // Focus came into `n` and the groups above it that do not hold `prev`: their within callbacks,
  // outermost first (a recursion up the path instead of an array).
  function enterWithin(n: FocusNode | null, prev: FocusNode | undefined): void {
    if (!n || contains(n, prev)) return;
    enterWithin(n.parent, prev);
    if (n.onWithinChange) n.onWithinChange(true, n);
  }

  function setFocus(item: FocusNode | undefined): void {
    const prev = focused;
    if (prev === item) return;
    focused = item;
    // The history of every group on the new path. No arrays: a move allocates nothing here.
    for (let n = item; n && n.parent; n = n.parent) n.parent.last = n;
    // Its parent is kept first: a callback that takes `prev` out still leaves the groups above it.
    const up = prev && prev.parent;
    if (prev && prev.onFocusChange) prev.onFocusChange(false, prev);
    for (let n = prev; n; n = (n === prev ? up : n.parent) || undefined)
      if (n.onWithinChange && !contains(n, item)) n.onWithinChange(false, n);
    enterWithin(item || null, prev);
    if (item && item.onFocusChange) item.onFocusChange(true, item);
  }

  function result(
    direction: Direction | undefined,
    from: FocusNode | undefined,
    to: FocusNode | undefined,
    rule: MoveRule,
    group?: FocusNode,
    entry?: EntryRule,
  ): MoveResult {
    return { direction, from, to, moved: from !== to, rule, group, entry };
  }

  function move(dir: Direction): MoveResult {
    const from = focused;
    if (!from || !enabled(from)) {
      const e = enter(root, undefined, undefined);
      setFocus(e && e.item);
      return notify(result(dir, from, focused, "initial", root, e && e.entry));
    }
    const fromRect = from.rect && from.rect();
    let child = from;
    for (let group = from.parent; group; child = group, group = group.parent) {
      const target = step(group, child, dir, fromRect);
      if (target) {
        const e = enter(target, dir, fromRect);
        if (e) {
          setFocus(e.item);
          const topology = group.group!.topology;
          const rule: MoveRule = topology === "grid" ? "grid" : topology === "spatial" ? "spatial" : "linear";
          return notify(result(dir, from, e.item, rule, group, e.entry));
        }
      }
      if (group.group!.scope || !group.parent) {
        // The spatial fallback, inside the scope (or the whole tree).
        const near = fromRect ? spatialSearch(group, fromRect, dir, from) : undefined;
        if (near) {
          setFocus(near);
          return notify(result(dir, from, near, "spatial", group, "nearest"));
        }
        return notify(result(dir, from, from, group.group!.scope ? "scope" : "edge", group));
      }
    }
    return notify(result(dir, from, from, "edge"));
  }

  // Focus left a removed or disabled subtree: the nearest item of the closest group that has one.
  function refocus(near: FocusNode | null): void {
    for (let g = near; g; g = g.parent) {
      if (!enabled(g)) continue;
      const e = enter(g, undefined, undefined);
      if (e) {
        const from = focused;
        setFocus(e.item);
        notify(result(undefined, from, e.item, "removed", g, e.entry));
        return;
      }
    }
    const from = focused;
    setFocus(undefined);
    notify(result(undefined, from, undefined, "removed"));
  }

  const engine: FocusEngine = {
    root,
    focused: () => focused,
    add(options = {}) {
      const node = make(options);
      const parent = options.parent || root;
      if (!parent.group) throw new Error("A focus node's parent must be a group (give it `group`).");
      insert(parent, node);
      if (parent.attached) attach(node);
      return node;
    },
    remove(node) {
      if (node === root) throw new Error("The root of the focus tree cannot be removed.");
      const parent = node.parent;
      if (!parent) return;
      const had = contains(node, focused);
      parent.children.splice(parent.children.indexOf(node), 1);
      if (parent.last === node) parent.last = undefined;
      node.parent = null;
      detach(node);
      if (had) refocus(parent);
    },
    setOrder(node, order) {
      node.order = order;
      const parent = node.parent;
      if (!parent) return;
      parent.children.splice(parent.children.indexOf(node), 1);
      insert(parent, node);
    },
    setDisabled(node, disabled) {
      node.disabled = disabled;
      if (disabled && contains(node, focused)) refocus(node.parent);
    },
    focus(node) {
      let ok = true;
      for (let n: FocusNode | null = node.parent; n; n = n.parent) if (n.disabled) ok = false;
      const e = ok ? enter(node, undefined, undefined) : undefined;
      if (!e) return undefined;
      const from = focused;
      setFocus(e.item);
      notify(result(undefined, from, e.item, "focus", node.group ? node : undefined, e.entry));
      return e.item;
    },
    move,
    dispatch(action) {
      for (let n = focused; n; n = n.parent || undefined) {
        if (n.onAction && n.onAction(action, n) === true) return { action, handledBy: n, move: undefined };
      }
      if (root.onAction && !focused && root.onAction(action, root) === true)
        return { action, handledBy: root, move: undefined };
      return { action, handledBy: undefined, move: isDirection(action) ? move(action) : undefined };
    },
    handleKey(event, map) {
      const action = keyAction(event, map);
      return action === undefined ? undefined : engine.dispatch(action);
    },
    onMove(listener) {
      listeners.push(listener);
      return () => {
        const i = listeners.indexOf(listener);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    canFocus: (node) => enabled(node) && enterable(node),
  };
  return engine;
}
