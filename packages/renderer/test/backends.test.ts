import { afterEach, describe, expect, test, vi } from "vitest";
import { createRenderer, type BackendClass } from "@tv-stack/renderer";
import { createDynamicTexture } from "@tv-stack/renderer/dynamic-texture";
import { activeBackend, pickBackend } from "@tv-stack/renderer/gpu";
import { resize } from "@tv-stack/renderer/resize";
import { webgl2 } from "@tv-stack/renderer/webgl2";
import { requestWebGPU } from "@tv-stack/renderer/webgpu";
import { INSTANCE_WORDS, Instances, merge, nameOf } from "../src/instances";
import { GLBackend, QUAD_FLOATS } from "../src/gl";
import { fakeCanvas, fakeGL, fakeGPU, fakeGPUContext, fakeParent, type FakeCanvas, type FakeGPU } from "./fake-gpu";

const attributes: WebGLContextAttributes = { alpha: false };
const asCanvas = (c: FakeCanvas) => c as unknown as HTMLCanvasElement;
const tick = () => new Promise((r) => setTimeout(r, 0));

let gpu: FakeGPU | null = null;
afterEach(() => {
  vi.restoreAllMocks();
  if (gpu) gpu.remove();
  gpu = null;
  delete (globalThis as { document?: unknown }).document;
});

// Every context a canvas can have.
const allContexts = () => ({ webgpu: fakeGPUContext(), webgl2: fakeGL(), webgl: fakeGL() });

describe("pickBackend", () => {
  test("WebGPU when navigator.gpu gives an adapter and a device", async () => {
    gpu = fakeGPU(["ok"]);
    const canvas = fakeCanvas(allContexts());
    const backend = new (await pickBackend())(asCanvas(canvas), attributes);
    expect(backend.name).toBe("webgpu");
    expect(canvas.taken).toBe("webgpu");
    expect(backend.maxTexture).toBe(8192);
  });

  test("WebGL2 without navigator.gpu", async () => {
    const canvas = fakeCanvas(allContexts());
    const backend = new (await pickBackend())(asCanvas(canvas), attributes);
    expect(backend.name).toBe("webgl2");
    expect(canvas.taken).toBe("webgl2");
  });

  test("WebGL2 when there is no adapter, the adapter request fails, or the device request fails", async () => {
    for (const next of [null, new Error("blocked"), "device-fails" as const]) {
      gpu = fakeGPU([next]);
      const canvas = fakeCanvas(allContexts());
      expect(nameOf(new (await pickBackend())(asCanvas(canvas), attributes))).toBe("webgl2");
      gpu.remove();
      gpu = null;
    }
  });

  test("WebGL1 without WebGL2 and WebGPU", async () => {
    gpu = fakeGPU([null]);
    const canvas = fakeCanvas({ webgl: fakeGL() });
    expect(nameOf(new (await pickBackend())(asCanvas(canvas), attributes))).toBe("webgl");
    expect(canvas.taken).toBe("webgl");
  });

  test("only the backends listed are tried", async () => {
    gpu = fakeGPU(["ok"]);
    const canvas = fakeCanvas(allContexts());
    expect(nameOf(new (await pickBackend(["webgl2"]))(asCanvas(canvas), attributes))).toBe("webgl2");
    expect(gpu.devices.length).toBe(0);
    const other = fakeCanvas(allContexts());
    expect(nameOf(new (await pickBackend(["webgl"]))(asCanvas(other), attributes))).toBe("webgl");
  });

  test("WebGL2 when the canvas has no webgpu context", async () => {
    gpu = fakeGPU(["ok"]);
    const canvas = fakeCanvas({ webgl2: fakeGL(), webgl: fakeGL() });
    expect(nameOf(new (await pickBackend())(asCanvas(canvas), attributes))).toBe("webgl2");
  });
});

describe("webgl2", () => {
  test("WebGL1 without a WebGL2 context", () => {
    expect(nameOf(new webgl2(asCanvas(fakeCanvas({ webgl: fakeGL() })), attributes))).toBe("webgl");
  });

  test("the WebGL1 programs on the WebGL2 context when its shaders do not build", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const canvas = fakeCanvas({ webgl2: fakeGL(true) });
    const backend = new webgl2(asCanvas(canvas), attributes);
    expect(backend).toBeInstanceOf(GLBackend);
    expect(nameOf(backend)).toBe("webgl");
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("WebGPU device loss", () => {
  const start = async (next: FakeGPU["next"], fallback?: BackendClass) => {
    gpu = fakeGPU(next);
    const canvas = fakeCanvas(allContexts());
    const parent = fakeParent(canvas);
    const factory = (await requestWebGPU({ fallback }))!;
    const backend = new factory(asCanvas(canvas), attributes);
    // What the renderer hears: the events on its canvas, and the backend drawing after each.
    const calls: string[] = [];
    canvas.addEventListener("webglcontextlost", (e) => {
      expect(e.cancelable).toBe(true);
      calls.push("lost");
    });
    canvas.addEventListener("webglcontextrestored", () => {
      backend.init();
      calls.push("restored " + backend.name);
    });
    return { canvas, parent, backend, calls };
  };

  test("a new device is asked for and the backend draws on it", async () => {
    const { backend, calls } = await start(["ok", "ok"]);
    gpu!.devices[0]!.lose();
    await tick();
    await tick();
    expect(calls).toEqual(["lost", "restored webgpu"]);
    expect(gpu!.devices.length).toBe(2);
    backend.draw([], 0, [0, 0, 0, 1], false, null);
    expect(gpu!.devices[1]!.submits).toBe(1);
    // A second loss is watched too.
    gpu!.devices[1]!.lose();
    await tick();
    await tick();
    expect(calls).toEqual(["lost", "restored webgpu", "lost"]);
  });

  test("without a new device it falls back to WebGL on a new canvas in the old one's place", async () => {
    const made: FakeCanvas[] = [];
    // Shaders made on the new canvas's WebGL2 context: a count of the backend's init.
    let shaders = 0;
    const gl2 = fakeGL();
    (gl2 as unknown as Record<string, unknown>).createShader = () => (shaders++, {});
    (globalThis as { document?: unknown }).document = {
      createElement: () => {
        const c = fakeCanvas({ webgl2: gl2, webgl: fakeGL() });
        made.push(c);
        return c;
      },
    };
    const { canvas, parent, backend, calls } = await start(["ok", null], webgl2);
    gpu!.devices[0]!.lose();
    await tick();
    await tick();
    expect(calls).toEqual(["lost", "restored webgl2"]);
    expect(backend.name).toBe("webgl2");
    const next = made[0]!;
    expect(backend.canvas).toBe(next);
    expect(parent.children).toEqual([next]);
    expect([next.width, next.height, next.id, next.className, next.style.cssText]).toEqual([
      canvas.width,
      canvas.height,
      canvas.id,
      canvas.className,
      canvas.style.cssText,
    ]);
    // The init after the fall back made nothing again (the backend is new); the WebGL context's
    // own losses reach the renderer's canvas from then on, and init makes it all again then.
    const once = shaders;
    expect(once).toBeGreaterThan(0);
    next.fire("webglcontextlost");
    next.fire("webglcontextrestored");
    expect(calls).toEqual(["lost", "restored webgl2", "lost", "restored webgl2"]);
    expect(shaders).toBe(once * 2);
  });

  test("WebGL1 is the fallback by default", async () => {
    (globalThis as { document?: unknown }).document = {
      createElement: () => fakeCanvas({ webgl: fakeGL() }),
    };
    const { calls } = await start(["ok", null]);
    gpu!.devices[0]!.lose();
    await tick();
    await tick();
    expect(calls).toEqual(["lost", "restored webgl"]);
  });

  test("a device destroyed on purpose is not handled", async () => {
    const { calls } = await start(["ok", "ok"]);
    gpu!.devices[0]!.lose("destroyed");
    await tick();
    expect(calls).toEqual([]);
    expect(gpu!.devices.length).toBe(1);
  });

  test("when WebGPU cannot be configured, WebGL on a new canvas, its losses sent to the old one", async () => {
    (globalThis as { document?: unknown }).document = {
      createElement: () => fakeCanvas({ webgl: fakeGL() }),
    };
    gpu = fakeGPU(["ok"]);
    const context = fakeGPUContext();
    context.configure = () => {
      throw new Error("no");
    };
    const canvas = fakeCanvas({ webgpu: context });
    fakeParent(canvas);
    const backend = new (await requestWebGPU())!(asCanvas(canvas), attributes);
    expect(backend.name).toBe("webgl");
    expect(backend.canvas).not.toBe(canvas);
    (backend.canvas as unknown as FakeCanvas).fire("webglcontextlost");
    expect(canvas.fired).toEqual(["webglcontextlost"]);
  });

  test("requestWebGPU resolves to null without navigator.gpu", async () => {
    expect(await requestWebGPU()).toBeNull();
  });
});

describe("createRenderer and its backend", () => {
  // Creates a renderer on the fake WebGPU device.
  const onGPU = async (next: FakeGPU["next"] = ["ok"], fallback?: BackendClass) => {
    gpu = fakeGPU(next);
    const canvas = fakeCanvas(allContexts());
    const parent = fakeParent(canvas);
    const r = createRenderer({
      canvas: asCanvas(canvas),
      imageWorker: false,
      backend: await requestWebGPU({ fallback }),
    });
    return { r, canvas, parent, device: gpu.devices[0]! };
  };

  test("draws with the backend given, with WebGL1 without one, and makes it again after a loss", () => {
    const canvas = fakeCanvas({ webgl: fakeGL() });
    let inits = 0;
    class Mine extends GLBackend {
      init() {
        inits++;
        super.init();
      }
    }
    const r = createRenderer({ canvas: asCanvas(canvas), imageWorker: false, backend: Mine });
    expect(inits).toBe(1);
    canvas.fire("webglcontextlost");
    canvas.fire("webglcontextrestored");
    expect(inits).toBe(2);
    expect(r.stats.contextLosses).toBe(1);
    r.destroy();
    expect(activeBackend(r)).toBeNull();
    // Not listened to after destroy.
    canvas.fire("webglcontextrestored");
    expect(inits).toBe(2);
    for (const backend of [null, undefined]) {
      const c = fakeCanvas(allContexts());
      const plain = createRenderer({ canvas: asCanvas(c), imageWorker: false, backend });
      expect(activeBackend(plain)).toEqual({ name: "webgl", canvas: c });
      plain.destroy();
    }
  });

  test("after a fall back, activeBackend gives the new canvas, which follows a resize", async () => {
    const next = fakeCanvas({ webgl2: fakeGL() });
    (globalThis as { document?: unknown }).document = { createElement: () => next };
    const { r, canvas, parent, device } = await onGPU(["ok", null], webgl2);
    expect(activeBackend(r)).toEqual({ name: "webgpu", canvas });
    device.lose();
    await tick();
    await tick();
    expect(activeBackend(r)!.name).toBe("webgl2");
    expect(activeBackend(r)!.canvas).toBe(next);
    expect(parent.children).toEqual([next]);
    expect(r.stats.contextLosses).toBe(1);
    resize(r, 1280, 720);
    r.flush();
    expect([next.width, next.height]).toEqual([1280, 720]);
    r.destroy();
  });

  test("WebGPU: a clip in a layer that moves is drawn at its new place from the same bundles", async () => {
    const { r, device } = await onGPU();
    const layer = r.createNode({ w: 1920, h: 1080, layer: true });
    const clip = r.createNode({ x: 100, y: 200, w: 400, h: 300, clip: true });
    clip.insert(r.createNode({ w: 800, h: 100, color: 0xff0000ff }));
    layer.insert(clip);
    r.root.insert(layer);
    r.flush();
    expect(device.scissors).toEqual([[100, 200, 400, 300]]);
    expect(device.bundles).toBe(1);
    layer.y = -50;
    r.flush();
    r.flush();
    expect(device.scissors).toEqual([[100, 150, 400, 300]]);
    expect(device.bundles).toBe(1);
    expect(r.stats.drawCalls).toBe(1);
    r.destroy();
  });

  test("WebGPU and WebGL2: batches off the screen are not drawn", async () => {
    for (const name of ["webgpu", "webgl2"]) {
      let r: ReturnType<typeof createRenderer>;
      if (name === "webgpu") r = (await onGPU()).r;
      else r = createRenderer({ canvas: asCanvas(fakeCanvas(allContexts())), imageWorker: false, backend: webgl2 });
      const layers = [0, 1].map((i) => {
        const l = r.createNode({ y: i * 300, w: 1920, h: 300, layer: true });
        l.insert(r.createNode({ w: 200, h: 200, color: 0xff0000ff }));
        r.root.insert(l);
        return l;
      });
      r.flush();
      expect(r.stats.drawCalls).toBe(2);
      layers[0]!.y = -300;
      r.flush();
      expect(r.stats.drawCalls).toBe(1);
      r.destroy();
    }
  });

  test("a dynamic texture on WebGPU: new pixels in place, another size in a new texture", async () => {
    const { r, device } = await onGPU();
    const source = { width: 64, height: 32 };
    const tex = createDynamicTexture(source as unknown as HTMLCanvasElement);
    r.root.insert(r.createNode({ w: 64, h: 32, texture: tex }));
    r.flush();
    expect(device.copies).toEqual([[64, 32]]);
    const live = device.textures;
    tex.update();
    r.flush();
    expect(device.copies).toEqual([
      [64, 32],
      [64, 32],
    ]);
    expect(device.textures).toBe(live);
    const bundles = device.bundles;
    source.width = 128;
    tex.update();
    r.flush();
    expect(device.copies[2]).toEqual([128, 32]);
    expect(device.textures).toBe(live);
    expect(tex.width).toBe(128);
    // The bundles drew the old texture: recorded again.
    expect(device.bundles).toBeGreaterThan(bundles);
    r.destroy();
  });
});

describe("Instances", () => {
  // Quads in slot order with recognisable words: word k of slot s is s * 1000 + k.
  function quads(n: number): Float32Array {
    const data = new Float32Array(n * QUAD_FLOATS);
    const u = new Uint32Array(data.buffer);
    for (let s = 0; s < n; s++) for (let k = 0; k < QUAD_FLOATS; k++) u[s * QUAD_FLOATS + k] = s * 1000 + k;
    return data;
  }
  const indices = (slots: number[]) => {
    const out = new Uint16Array(slots.length * 6);
    slots.forEach((s, i) => out.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 1, s * 4 + 3, s * 4 + 2], i * 6));
    return out;
  };

  test("records follow the draw order and copy the corners' words bit for bit", () => {
    const data = quads(4);
    const inst = new Instances();
    inst.order(indices([2, 0, 3]), 18);
    inst.update(data, [0, 4]);
    expect(inst.flush()).toEqual([0, 3]);
    const w = inst.words;
    // Record 0 is slot 2: corner 0's pos, corner 3's pos (word 42, 43), ..., the 4 corner colors.
    expect(Array.from(w.subarray(0, 4))).toEqual([2000, 2001, 2042, 2043]);
    expect(Array.from(w.subarray(20, 24))).toEqual([2012, 2026, 2040, 2054]);
    expect(w[18]).toBe(2013);
    expect(w[INSTANCE_WORDS]).toBe(0);
    expect(Array.from(inst.place.subarray(0, 4))).toEqual([1, -1, 0, 2]);
  });

  test("flush rewrites only the drawn slots that changed and returns their runs", () => {
    const data = quads(40);
    const inst = new Instances();
    const order = Array.from({ length: 40 }, (_, i) => 39 - i);
    inst.order(indices(order), 240);
    inst.update(data, []);
    inst.flush();
    new Uint32Array(data.buffer)[5 * QUAD_FLOATS] = 7;
    inst.update(data, [5, 6]);
    expect(inst.flush()).toEqual([34, 35]);
    expect(inst.words[34 * INSTANCE_WORDS]).toBe(7);
    // Slots 0 and 39 are records 39 and 0: far apart, two runs; slot 99 is not drawn.
    inst.update(data, [0, 1, 39, 40]);
    inst.update(data, [99, 100]);
    expect(inst.flush()).toEqual([0, 1, 39, 40]);
    expect(inst.flush()).toEqual([]);
  });

  test("merge joins runs less than 16 apart", () => {
    expect(merge([5, 1, 3, 40])).toEqual([1, 6, 40, 41]);
    expect(merge([])).toEqual([]);
  });
});
