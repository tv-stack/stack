// @tv-stack/renderer/virtual: a virtual list or rail. Only the items on the screen (and a margin)
// exist as nodes; scrolling moves one content node (a translate). Import it from
// "@tv-stack/renderer/virtual".
import type { Animator, Easing } from "./animation";
import { Node } from "./node";

/** Options of {@link createVirtualList}. */
export interface VirtualListOptions {
  /** The node the list is drawn in (its viewport). The list adds one child to it: the content. */
  parent: Node;
  /** Number of items. */
  count: number;
  /** Size of every item along the list (width of a rail's card). */
  itemSize: number;
  /** Space between items. Default 0. */
  gap?: number;
  /** Space before the first item and after the last. Default 0. */
  padding?: number;
  /** `row` (a rail) or `column`. Default `row`. */
  direction?: "row" | "column";
  /** Length of the visible part along the list. Default: the parent's width (row) or height. */
  viewport?: number;
  /** Items kept on each side beyond the visible ones. Default 2. */
  margin?: number;
  /** Makes item `index` (a new node; the list positions it). */
  create(index: number): Node;
  /** Called after a new item's node is in the content (register its focus here). */
  mounted?(index: number, node: Node): void;
  /** Called when an item leaves (after its node is removed). */
  destroy?(index: number, node: Node): void;
  /**
   * Items beyond the made ones, on each side, whose images `preloadItem` loads ahead (the made
   * ones are preloaded too: a made item far from the screen, in a rail further down, does not ask
   * for its image until it comes near). Default 0: no preloading.
   */
  preload?: number;
  /**
   * Starts loading what item `index` draws, before its node needs it: usually
   * `renderer.preload(src, w, h)`, whose cancel function it returns. The list cancels it when the
   * item leaves the range of made and preloaded items.
   */
  preloadItem?(index: number): (() => void) | void;
  /**
   * Where `scrollTo` puts the item: `start` (at `offset` from the start, the rail style), `edge`
   * (scroll only as much as needed to show it), `center`. Default `start`.
   */
  align?: "start" | "edge" | "center";
  /** For `start`: where the item goes. Default 0. */
  offset?: number;
  /** Animates scrolling (translate only). Without it, scrolling jumps. */
  animator?: Animator;
  /** Milliseconds of a scroll. Default 250. */
  duration?: number;
  easing?: Easing;
}

/** A virtual list. */
export interface VirtualList {
  /** The node that moves; the items are its children. */
  readonly content: Node;
  /** The node of an item, when it exists. */
  item(index: number): Node | undefined;
  /** The first and last index that exist. */
  range(): [number, number];
  /** Scrolls so the item shows (see `align`); `animate` false jumps. Creates the items on the way. */
  scrollTo(index: number, animate?: boolean): void;
  /** Where the content is going (a positive offset). */
  scroll(): number;
  /** Changes the number of items. */
  setCount(count: number): void;
  /** Removes every item and the content node. */
  destroy(): void;
}

/** Creates a virtual list in `options.parent`. Items 0 to the end of the viewport are made at once. */
export function createVirtualList(options: VirtualListOptions): VirtualList {
  const row = (options.direction || "row") === "row";
  const gap = options.gap || 0;
  const pad = options.padding || 0;
  const step = options.itemSize + gap;
  const margin = options.margin === undefined ? 2 : options.margin;
  const content = new Node();
  // Scrolling moves the content on the GPU: its items are not written again.
  content.layer = true;
  options.parent.insert(content);
  let count = options.count;
  const items = new Map<number, Node>();
  const preloadCount = options.preloadItem ? options.preload || 0 : 0;
  const preloads = new Map<number, (() => void) | void>();
  let first = 0;
  let last = -1;
  let target = 0;
  let generation = 0;
  const viewport = () => options.viewport || (row ? options.parent.w : options.parent.h);
  const length = () => (count ? pad * 2 + count * step - gap : 0);
  const maxScroll = () => Math.max(0, length() - viewport());
  const pos = (i: number) => pad + i * step;
  const current = () => -(row ? content.x : content.y);

  // Makes the items in [a, b] and removes the others.
  function sync(a: number, b: number): void {
    a = Math.max(0, a);
    b = Math.min(count - 1, b);
    items.forEach((node, i) => {
      if (i < a || i > b) {
        items.delete(i);
        content.remove(node);
        if (options.destroy) options.destroy(i, node);
      }
    });
    for (let i = a; i <= b; i++) {
      if (items.has(i)) continue;
      const node = options.create(i);
      if (row) node.x = pos(i);
      else node.y = pos(i);
      items.set(i, node);
      content.insert(node);
      if (options.mounted) options.mounted(i, node);
    }
    first = a;
    last = b;
    if (preloadCount) {
      // An empty range (destroy, no items) preloads nothing.
      const pa = a <= b ? Math.max(0, a - preloadCount) : 1;
      const pb = a <= b ? Math.min(count - 1, b + preloadCount) : 0;
      // Cancelled when the item leaves the whole range (made or preloaded).
      preloads.forEach((cancel, i) => {
        if (i >= pa && i <= pb) return;
        preloads.delete(i);
        if (cancel) cancel();
      });
      for (let i = pa; i <= pb; i++) if (!preloads.has(i)) preloads.set(i, options.preloadItem!(i));
    }
  }

  // The items seen anywhere between scroll offsets `from` and `to`.
  function span(from: number, to: number): [number, number] {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to) + viewport();
    return [Math.floor((lo - pad) / step) - margin, Math.ceil((hi - pad) / step) + margin];
  }

  function place(offset: number, animate: boolean): void {
    target = offset;
    const from = current();
    const [a, b] = span(from, offset);
    sync(a, b);
    const prop = row ? "x" : "y";
    const gen = ++generation;
    if (animate && options.animator && from !== offset) {
      const anim = options.animator.tween(
        content,
        { [prop]: -offset },
        { duration: options.duration === undefined ? 250 : options.duration, easing: options.easing },
      );
      anim.finished.then(() => {
        if (gen !== generation) return;
        const [c, d] = span(offset, offset);
        sync(c, d);
      });
    } else {
      if (options.animator) options.animator.stop(content, prop);
      content[prop] = -offset;
      const [c, d] = span(offset, offset);
      sync(c, d);
    }
  }

  place(0, false);

  return {
    content,
    item: (i) => items.get(i),
    range: () => [first, last],
    scrollTo(index, animate = true) {
      index = Math.max(0, Math.min(count - 1, index));
      const at = pos(index);
      const view = viewport();
      const align = options.align || "start";
      let offset: number;
      if (align === "center") offset = at + options.itemSize / 2 - view / 2;
      else if (align === "edge") {
        offset = target;
        if (at < offset + pad) offset = at - pad;
        else if (at + options.itemSize > offset + view - pad) offset = at + options.itemSize - view + pad;
      } else offset = at - pad - (options.offset || 0);
      offset = Math.max(0, Math.min(maxScroll(), offset));
      if (offset !== target || current() !== offset) place(offset, animate);
      else sync(...span(offset, offset));
    },
    scroll: () => target,
    setCount(n) {
      count = n;
      target = Math.min(target, maxScroll());
      place(target, false);
    },
    destroy() {
      sync(1, 0);
      options.parent.remove(content);
    },
  };
}
