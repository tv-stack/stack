import { afterEach, describe, expect, test } from "vitest";
import { createRenderer, type Backend, type BackendFactory } from "@tv-stack/renderer";
import { pickBackend } from "@tv-stack/renderer/gpu";
import { webgl2 } from "@tv-stack/renderer/webgl2";
import { requestWebGPU } from "@tv-stack/renderer/webgpu";
import { INSTANCE_WORDS, Instances, merge } from "../src/instances";
import { GLBackend, QUAD_FLOATS } from "../src/gl";
import { fakeCanvas, fakeGL, fakeGPU, fakeGPUContext, fakeParent, type FakeCanvas, type FakeGPU } from "./fake-gpu";

const attributes: WebGLContextAttributes = { alpha: false };
const asCanvas = (c: FakeCanvas) => c as unknown as HTMLCanvasElement;
const tick = () => new Promise((r) => setTimeout(r, 0));

let gpu: FakeGPU | null = null;
afterEach(() => {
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
    const backend = (await pickBackend())(asCanvas(canvas), attributes)!;
    expect(backend.name).toBe("webgpu");
    expect(canvas.taken).toBe("webgpu");
    expect(backend.maxTexture).toBe(8192);
  });

  test("WebGL2 without navigator.gpu", async () => {
    const canvas = fakeCanvas(allContexts());
    const backend = (await pickBackend())(asCanvas(canvas), attributes)!;
    expect(backend.name).toBe("webgl2");
    expect(canvas.taken).toBe("webgl2");
  });

  test("WebGL2 when there is no adapter, the adapter request fails, or the device request fails", async () => {
    for (const next of [null, new Error("blocked"), "device-fails" as const]) {
      gpu = fakeGPU([next]);
      const canvas = fakeCanvas(allContexts());
      expect((await pickBackend())(asCanvas(canvas), attributes)!.name).toBe("webgl2");
      gpu.remove();
      gpu = null;
    }
  });

  test("null (the renderer's WebGL1) without WebGL2 and WebGPU", async () => {
    gpu = fakeGPU([null]);
    const canvas = fakeCanvas({ webgl: fakeGL() });
    expect((await pickBackend())(asCanvas(canvas), attributes)).toBeNull();
    // The canvas is still free for the WebGL1 context.
    expect(canvas.taken).toBeNull();
  });

  test("only the backends listed are tried", async () => {
    gpu = fakeGPU(["ok"]);
    const canvas = fakeCanvas(allContexts());
    expect((await pickBackend(["webgl2"]))(asCanvas(canvas), attributes)!.name).toBe("webgl2");
    expect(gpu.devices.length).toBe(0);
    const other = fakeCanvas(allContexts());
    expect((await pickBackend(["webgl"]))(asCanvas(other), attributes)).toBeNull();
  });

  test("WebGL2 when the canvas has no webgpu context", async () => {
    gpu = fakeGPU(["ok"]);
    const canvas = fakeCanvas({ webgl2: fakeGL(), webgl: fakeGL() });
    expect((await pickBackend())(asCanvas(canvas), attributes)!.name).toBe("webgl2");
  });
});

describe("webgl2", () => {
  test("null without a WebGL2 context", () => {
    expect(webgl2(asCanvas(fakeCanvas({ webgl: fakeGL() })), attributes)).toBeNull();
  });

  test("the WebGL1 programs on the WebGL2 context when its shaders do not build", () => {
    const canvas = fakeCanvas({ webgl2: fakeGL(true) });
    const backend = webgl2(asCanvas(canvas), attributes)!;
    expect(backend).toBeInstanceOf(GLBackend);
    expect(backend.name).toBe("webgl2");
  });
});

describe("WebGPU device loss", () => {
  const start = async (next: FakeGPU["next"], fallback?: BackendFactory) => {
    gpu = fakeGPU(next);
    const canvas = fakeCanvas(allContexts());
    const parent = fakeParent(canvas);
    const factory = (await requestWebGPU({ fallback }))!;
    const backend = factory(asCanvas(canvas), attributes)!;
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
    const backend = (await requestWebGPU())!(asCanvas(canvas), attributes)!;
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
  // A backend that records what the renderer asks of it.
  function recorder(
    name: string,
    canvas: FakeCanvas,
  ): { -readonly [K in keyof Backend]: Backend[K] } & { inits: number } {
    const b = {
      name,
      canvas: asCanvas(canvas),
      maxTexture: 1024,
      uintIndices: true,
      drawCalls: 0,
      uploadBytes: 0,
      inits: 0,
      createTexture: () => ({}) as WebGLTexture,
      deleteTexture() {},
      upload() {},
      uploadVertices() {},
      uploadIndices() {},
      setOffsets() {},
      draw() {},
      init() {
        b.inits++;
      },
    };
    return b;
  }

  test("draws with the backend the factory gives, and with WebGL1 when it gives null", () => {
    const canvas = fakeCanvas({ webgl: fakeGL() });
    const b = recorder("webgpu", canvas);
    const r = createRenderer({ canvas: asCanvas(canvas), imageWorker: false, backend: () => b });
    expect(r.stats.backend).toBe("webgpu");
    canvas.fire("webglcontextlost");
    canvas.fire("webglcontextrestored");
    expect(b.inits).toBe(1);
    expect(r.stats.contextLosses).toBe(1);
    r.destroy();
    // Not listened to after destroy.
    canvas.fire("webglcontextrestored");
    expect(b.inits).toBe(1);
    const plain = createRenderer({
      canvas: asCanvas(fakeCanvas({ webgl: fakeGL() })),
      imageWorker: false,
      backend: () => null,
    });
    expect(plain.stats.backend).toBe("webgl");
    plain.destroy();
  });

  test("after a fall back, stats.backend and canvas follow the backend", () => {
    const canvas = fakeCanvas({});
    const b = recorder("webgpu", canvas);
    const r = createRenderer({ canvas: asCanvas(canvas), imageWorker: false, backend: () => b });
    const next = fakeCanvas({});
    b.name = "webgl2";
    b.canvas = asCanvas(next);
    canvas.fire("webglcontextlost");
    canvas.fire("webglcontextrestored");
    expect(r.stats.backend).toBe("webgl2");
    expect(r.stats.contextLosses).toBe(1);
    expect(r.canvas).toBe(next);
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
    inst.order(indices([2, 0, 3]), 18, data);
    expect(inst.count).toBe(3);
    const w = inst.words;
    // Record 0 is slot 2: corner 0's pos, corner 3's pos (word 42, 43), ..., the 4 corner colors.
    expect(Array.from(w.subarray(0, 4))).toEqual([2000, 2001, 2042, 2043]);
    expect(Array.from(w.subarray(20, 24))).toEqual([2012, 2026, 2040, 2054]);
    expect(w[18]).toBe(2013);
    expect(w[INSTANCE_WORDS]).toBe(0);
    expect(Array.from(inst.place.subarray(0, 4))).toEqual([1, -1, 0, 2]);
  });

  test("update rewrites only the drawn slots that changed and returns their runs", () => {
    const data = quads(40);
    const inst = new Instances();
    const order = Array.from({ length: 40 }, (_, i) => 39 - i);
    inst.order(indices(order), 240, data);
    new Uint32Array(data.buffer)[5 * QUAD_FLOATS] = 7;
    expect(inst.update(data, [5, 6])).toEqual([34, 35]);
    expect(inst.words[34 * INSTANCE_WORDS]).toBe(7);
    // Slots 0 and 39 are records 39 and 0: far apart, two runs; slot 99 is not drawn.
    expect(inst.update(data, [0, 1, 39, 40, 99, 100])).toEqual([0, 1, 39, 40]);
  });

  test("merge joins runs less than 16 apart", () => {
    expect(merge([5, 1, 3, 40])).toEqual([1, 6, 40, 41]);
    expect(merge([])).toEqual([]);
  });
});
