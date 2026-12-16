// Fakes for the backend tests, without a GPU: a canvas whose contexts are chosen per test, a WebGL
// context that accepts every call, and navigator.gpu with adapters, devices and device loss.

/** A WebGL1 or WebGL2 context that accepts every call; `failGLSL3` makes GLSL ES 3.00 shaders fail to compile. */
export function fakeGL(failGLSL3 = false): WebGL2RenderingContext {
  const constants = new Map<string, number>();
  const sources = new Map<object, string>();
  const target: Record<string, unknown> = {
    getParameter: () => 4096,
    createShader: () => ({}),
    shaderSource: (sh: object, src: string) => void sources.set(sh, src),
    getShaderParameter: (sh: object) => !(failGLSL3 && (sources.get(sh) || "").startsWith("#version 300")),
    getProgramParameter: () => true,
    getShaderInfoLog: () => "fake compile error",
    getProgramInfoLog: () => "",
    isContextLost: () => false,
    getExtension: () => ({}),
    getUniformBlockIndex: () => 0,
  };
  return new Proxy(target, {
    get(t, name: string) {
      if (name in t) return t[name];
      // GL constants: a distinct number each.
      if (/^[A-Z0-9_]+$/.test(name)) {
        if (!constants.has(name)) constants.set(name, constants.size + 1);
        return constants.get(name);
      }
      return () => ({});
    },
  }) as unknown as WebGL2RenderingContext;
}

/** A canvas: its contexts by type (a context type once taken, the others are `null`, as in browsers). */
export interface FakeCanvas {
  width: number;
  height: number;
  id: string;
  className: string;
  style: { cssText: string };
  parentNode: { replaceChild(n: FakeCanvas, old: FakeCanvas): void; children: FakeCanvas[] } | null;
  taken: string | null;
  getContext(type: string): unknown;
  addEventListener(type: string, f: (e: Event) => void): void;
  removeEventListener(type: string, f: (e: Event) => void): void;
  dispatchEvent(e: Event): boolean;
  /** Sends a canvas event (webglcontextlost, webglcontextrestored). */
  fire(type: string): void;
  /** The types of the events sent to the canvas, in order. */
  fired: string[];
}

export function fakeCanvas(contexts: Record<string, unknown>): FakeCanvas {
  const listeners: Record<string, ((e: Event) => void)[]> = {};
  const c: FakeCanvas = {
    width: 1920,
    height: 1080,
    id: "stage",
    className: "tv",
    style: { cssText: "width: 100%" },
    parentNode: null,
    taken: null,
    getContext(type) {
      const ctx = contexts[type] || null;
      if (!ctx) return null;
      if (c.taken && c.taken !== type) return null;
      c.taken = type;
      return ctx;
    },
    addEventListener(type, f) {
      (listeners[type] ||= []).push(f);
    },
    removeEventListener(type, f) {
      listeners[type] = (listeners[type] || []).filter((g) => g !== f);
    },
    dispatchEvent(e) {
      c.fired.push(e.type);
      for (const f of listeners[e.type] || []) f(e);
      return true;
    },
    fire(type) {
      c.dispatchEvent(new Event(type, { cancelable: true }));
    },
    fired: [],
  };
  return c;
}

/** A parent element for a canvas, which records the canvases put in it. */
export function fakeParent(canvas: FakeCanvas): NonNullable<FakeCanvas["parentNode"]> {
  const parent = {
    children: [canvas],
    replaceChild(n: FakeCanvas, old: FakeCanvas) {
      parent.children[parent.children.indexOf(old)] = n;
      n.parentNode = parent;
      old.parentNode = null;
    },
  };
  canvas.parentNode = parent;
  return parent;
}

/** A WebGPU device: counts draws and submits; `lose(reason)` resolves its `lost` promise. */
export interface FakeDevice {
  draws: number;
  submits: number;
  writes: number;
  /** Render bundles recorded. */
  bundles: number;
  /** Textures that live. */
  textures: number;
  /** The size of each image copied to a texture. */
  copies: number[][];
  /** The scissor rects of the last render pass. */
  scissors: number[][];
  lose(reason?: string): void;
}

/** What {@link fakeGPU} sets up. */
export interface FakeGPU {
  /** The devices made, in order. */
  devices: FakeDevice[];
  /** Adapters given by the next requestAdapter calls (`null`: none; an Error: it rejects); then one more device each. */
  next: (null | Error | "device-fails" | "ok")[];
  remove(): void;
}

function device(gpu: FakeGPU): GPUDevice {
  let resolve: (info: { reason: string; message: string }) => void = () => {};
  const d = {
    draws: 0,
    submits: 0,
    writes: 0,
    bundles: 0,
    textures: 0,
    copies: [] as number[][],
    scissors: [] as number[][],
    lose(reason = "unknown") {
      resolve({ reason, message: "lost" });
    },
    lost: new Promise((r) => (resolve = r)),
    limits: { maxTextureDimension2D: 8192 },
    queue: {
      writeBuffer: () => void d.writes++,
      submit: () => void d.submits++,
      copyExternalImageToTexture: (_s: unknown, _t: unknown, size: number[]) => void d.copies.push(size),
    },
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createRenderPipeline: () => ({}),
    createBindGroup: () => ({}),
    createSampler: () => ({}),
    createBuffer: (desc: { size: number }) => ({ size: desc.size, destroy() {} }),
    createTexture: () => {
      d.textures++;
      return { createView: () => ({}), destroy: () => void d.textures-- };
    },
    createRenderBundleEncoder: () => ({
      setBindGroup() {},
      setVertexBuffer() {},
      setPipeline() {},
      draw: () => void d.draws++,
      finish: () => ({ id: ++d.bundles }),
    }),
    createCommandEncoder: () => ({
      beginRenderPass: () => {
        d.scissors = [];
        return {
          setScissorRect: (...rect: number[]) => void d.scissors.push(rect),
          executeBundles() {},
          end() {},
        };
      },
      finish: () => ({}),
    }),
  };
  gpu.devices.push(d);
  return d as unknown as GPUDevice;
}

/** Installs navigator.gpu. */
export function fakeGPU(next: FakeGPU["next"] = ["ok"]): FakeGPU {
  const g = globalThis as unknown as { navigator?: { gpu?: unknown } };
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const gpu: FakeGPU = {
    devices: [],
    next,
    remove() {
      if (had) Object.defineProperty(globalThis, "navigator", had);
      else delete g.navigator;
    },
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      gpu: {
        getPreferredCanvasFormat: () => "bgra8unorm",
        requestAdapter: async () => {
          const n = gpu.next.length ? gpu.next.shift()! : null;
          if (n instanceof Error) throw n;
          if (!n) return null;
          return {
            requestDevice: async () => {
              if (n === "device-fails") throw new Error("no device");
              return device(gpu);
            },
          };
        },
      },
    },
  });
  return gpu;
}

/** A WebGPU canvas context. */
export const fakeGPUContext = () => ({ configure() {}, getCurrentTexture: () => ({ createView: () => ({}) }) });
