import { describe, expect, test } from "vitest";
import { Node, type Renderer } from "@tv-stack/renderer";
import { createAnimator, easings } from "@tv-stack/renderer/animation";
import { createVirtualList } from "@tv-stack/renderer/virtual";

// A renderer that only runs tickers, at the times the test gives.
function fakeRenderer() {
  const tickers: ((t: number) => boolean)[] = [];
  const r = {
    addTicker(t: (n: number) => boolean) {
      tickers.push(t);
      return () => {};
    },
  } as unknown as Renderer;
  const at = (t: number) => {
    for (let i = 0; i < tickers.length; i++) if (!tickers[i]!(t)) tickers.splice(i--, 1);
  };
  return { r, at, tickers };
}

describe("tweens", () => {
  test("move from the current value to the target over the duration, with the easing", async () => {
    const { r, at, tickers } = fakeRenderer();
    const a = createAnimator(r);
    const n = new Node({ x: 0 });
    const anim = a.tween(n, { x: 100 }, { duration: 100, easing: easings.linear });
    at(1000); // the first frame starts it
    expect(n.x).toBe(0);
    at(1050);
    expect(n.x).toBe(50);
    expect(a.target(n, "x")).toBe(100);
    at(1100);
    expect(n.x).toBe(100);
    await anim.finished;
    expect(a.running).toBe(0);
    // No animation left: the ticker is gone, so the loop can stop.
    expect(tickers).toHaveLength(0);
  });

  test("a new tween of the same property replaces the old one from where it is", () => {
    const { r, at } = fakeRenderer();
    const a = createAnimator(r);
    const n = new Node();
    a.tween(n, { x: 100 }, { duration: 100, easing: easings.linear });
    at(0);
    at(50);
    a.tween(n, { x: 0 }, { duration: 100, easing: easings.linear });
    expect(a.running).toBe(1);
    at(60);
    at(110);
    expect(n.x).toBe(25);
  });

  test("a tween to the value a running tween goes to, or the value the property has, changes nothing", async () => {
    const { r, at } = fakeRenderer();
    const a = createAnimator(r);
    const n = new Node({ x: 0 });
    const first = a.tween(n, { x: 100 }, { duration: 100, easing: easings.linear });
    at(1000);
    at(1050);
    const again = a.tween(n, { x: 100 }, { duration: 100, easing: easings.linear });
    at(1100);
    // Still the first tween: it ends at its own time.
    expect(n.x).toBe(100);
    expect(a.running).toBe(0);
    await Promise.all([first.finished, again.finished]);
    await a.tween(n, { x: 100 }, { duration: 100 }).finished;
    expect(a.running).toBe(0);
  });

  test("delay and stop", () => {
    const { r, at } = fakeRenderer();
    const a = createAnimator(r);
    const n = new Node({ alpha: 1 });
    const anim = a.tween(n, { alpha: 0 }, { duration: 100, delay: 100, easing: easings.linear });
    at(0);
    at(50);
    expect(n.alpha).toBe(1);
    at(150);
    expect(n.alpha).toBe(0.5);
    anim.stop();
    at(300);
    expect(n.alpha).toBe(0.5);
  });
});

describe("springs", () => {
  test("settle at the target", () => {
    const { r, at } = fakeRenderer();
    const a = createAnimator(r);
    const n = new Node({ scale: 1 });
    a.spring(n, { scale: 1.2 }, { stiffness: 300, damping: 30 });
    let t = 0;
    for (; t < 3000 && a.running; t += 16) at(t);
    expect(n.scale).toBe(1.2);
    expect(t).toBeLessThan(1500);
  });
});

describe("tween tails", () => {
  test("a tween ends as soon as what is left moves less than a quarter pixel", async () => {
    const { r, at, tickers } = fakeRenderer();
    const a = createAnimator(r);
    const n = new Node({ x: 0, w: 100, h: 100 });
    const anim = a.tween(n, { x: 100 }, { duration: 100, easing: easings.easeOut });
    at(1000);
    at(1080); // 100 * 0.2^3 = 0.8 px left: goes on
    expect(n.x).toBeCloseTo(99.2, 5);
    expect(a.running).toBe(1);
    at(1090); // 0.1 px left: ends at the target
    expect(n.x).toBe(100);
    expect(a.running).toBe(0);
    expect(tickers).toHaveLength(0);
    await anim.finished;
  });

  test("scale counts in pixels of the node's size", () => {
    const { r, at } = fakeRenderer();
    const a = createAnimator(r);
    const n = new Node({ w: 400, h: 100 });
    a.tween(n, { scale: 1.1 }, { duration: 100, easing: easings.easeOut });
    at(1000);
    at(1090); // 0.1 * 0.001 * 400 = 0.04 px left
    expect(n.scale).toBe(1.1);
    expect(a.running).toBe(0);
  });
});

describe("virtual list", () => {
  const make = (count = 100) => {
    const parent = new Node({ w: 1000, h: 300 });
    const made: number[] = [];
    const gone: number[] = [];
    const list = createVirtualList({
      parent,
      count,
      itemSize: 100,
      gap: 0,
      margin: 1,
      create: (i) => {
        made.push(i);
        return new Node({ w: 100, h: 100 });
      },
      destroy: (i) => void gone.push(i),
    });
    return { parent, list, made, gone };
  };

  test("only the visible items and the margin exist", () => {
    const { list } = make();
    expect(list.range()).toEqual([0, 11]);
    expect(list.content.children).toHaveLength(12);
    expect(list.item(5)!.x).toBe(500);
  });

  test("scrolling by focus creates the items on the way and drops the ones left behind", () => {
    const { list, gone } = make();
    list.scrollTo(30, false);
    expect(list.content.x).toBe(-3000);
    expect(list.range()).toEqual([29, 41]);
    expect(list.content.children).toHaveLength(13);
    expect(gone).toContain(0);
  });

  test("preload: the made items and the ones beyond are preloaded, and cancelled when they leave the range", () => {
    const parent = new Node({ w: 1000, h: 300 });
    const live = new Set<number>();
    const list = createVirtualList({
      parent,
      count: 100,
      itemSize: 100,
      margin: 1,
      preload: 3,
      create: () => new Node({ w: 100, h: 100 }),
      preloadItem: (i) => {
        live.add(i);
        return () => live.delete(i);
      },
    });
    const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    expect(list.range()).toEqual([0, 11]);
    expect([...live].sort((a, b) => a - b)).toEqual(range(0, 14));
    list.scrollTo(1, false);
    expect(list.range()).toEqual([0, 12]);
    expect([...live].sort((a, b) => a - b)).toEqual(range(0, 15));
    list.scrollTo(30, false);
    expect(list.range()).toEqual([29, 41]);
    expect([...live].sort((a, b) => a - b)).toEqual(range(26, 44));
    list.destroy();
    expect(live.size).toBe(0);
  });

  test("the end clamps the scroll", () => {
    const { list } = make(15);
    list.scrollTo(14, false);
    expect(list.scroll()).toBe(500);
    expect(list.range()).toEqual([4, 14]);
  });

  test("animated: the items of the whole path exist during the scroll, then only the target's", async () => {
    const { r, at } = fakeRenderer();
    const animator = createAnimator(r);
    const parent = new Node({ w: 1000, h: 300 });
    const list = createVirtualList({
      parent,
      count: 100,
      itemSize: 100,
      margin: 0,
      animator,
      create: () => new Node({ w: 100 }),
      duration: 100,
    });
    list.scrollTo(20);
    expect(list.range()).toEqual([0, 30]);
    at(0);
    at(50);
    expect(list.content.x).toBeLessThan(0);
    expect(list.content.x).toBeGreaterThan(-2000);
    at(100);
    await new Promise((r) => setTimeout(r, 0));
    expect(list.content.x).toBe(-2000);
    expect(list.range()).toEqual([20, 30]);
  });
});
