// @tv-stack/renderer/webgpu: the WebGPU backend, opt-in (the root entry draws with WebGL1). WebGPU
// starts asynchronously, so ask for it first, then make the renderer:
//
//   import { createRenderer } from "@tv-stack/renderer";
//   import { requestWebGPU } from "@tv-stack/renderer/webgpu";
//   const backend = await requestWebGPU(); // null without navigator.gpu, an adapter or a device
//   const renderer = createRenderer({ backend: backend || undefined });
//
// What it does with WebGPU: one render pass per frame; the quads are instances in draw order in
// one vertex buffer (96 bytes each, written with queue.writeBuffer only where they changed) and a
// batch is one draw with its first instance, recorded in render bundles when the draw order
// changes and replayed by the frames after it; the canvas size and layer offsets are one uniform
// buffer in the bind group set once per pass, each atlas page has its bind group, made once;
// images and text lines go to their page with copyExternalImageToTexture. A lost device is asked
// for again; where there is none, it draws with WebGL on a new canvas put in the old one's place.
import { GLBackend, MAX_LAYERS, intersect, type Backend, type BackendFactory, type Batch, type Scissor } from "./gl";
import { INSTANCE_BYTES, Instances } from "./instances";

/** Options of {@link requestWebGPU}. */
export interface WebGPUOptions {
  /** The adapter to ask for. Default `"high-performance"`. */
  powerPreference?: "low-power" | "high-performance";
  /**
   * The backend to draw with when the device is lost and no other one can be had, on a new
   * canvas that takes the old one's place (a canvas that had WebGPU cannot have WebGL). Default:
   * WebGL1. `@tv-stack/renderer/gpu` passes WebGL2, then WebGL1.
   */
  fallback?: BackendFactory;
}

const SHADER = `
struct Frame { res: vec4f, off: array<vec4f, ${MAX_LAYERS / 2}> };
@group(0) @binding(0) var<uniform> u: Frame;
@group(0) @binding(1) var smp: sampler;
@group(1) @binding(0) var tex: texture_2d<f32>;
struct In {
  @builtin(vertex_index) v: u32,
  @location(0) pos: vec4f,
  @location(1) loc: vec4f,
  @location(2) uv: vec4f,
  @location(3) sp: vec4f,
  @location(4) bl: vec2f,
  @location(5) border: vec4f,
  @location(6) c0: vec4f,
  @location(7) c1: vec4f,
  @location(8) c2: vec4f,
  @location(9) c3: vec4f,
};
struct V {
  @builtin(position) position: vec4f,
  @location(0) p: vec2f,
  @location(1) hs: vec2f,
  @location(2) uv: vec2f,
  @location(3) params: vec3f,
  @location(4) color: vec4f,
  @location(5) border: vec4f,
};
@vertex fn vs(i: In) -> V {
  var o: V;
  let r = (i.v & 1u) == 1u;
  let b = i.v >= 2u;
  let l = u32(i.bl.y + 0.5);
  let f = u.off[l / 2u];
  let p = vec2f(select(i.pos.x, i.pos.z, r), select(i.pos.y, i.pos.w, b)) + select(f.xy, f.zw, (l & 1u) == 1u);
  o.position = vec4f(p.x / u.res.x * 2.0 - 1.0, 1.0 - p.y / u.res.y * 2.0, 0.0, 1.0);
  o.hs = i.sp.xy * 0.5;
  o.p = vec2f(select(i.loc.x, i.loc.z, r), select(i.loc.y, i.loc.w, b)) - o.hs;
  o.uv = vec2f(select(i.uv.x, i.uv.z, r), select(i.uv.y, i.uv.w, b));
  o.params = vec3f(i.sp.zw, i.bl.x);
  let k = select(select(i.c0, i.c1, r), select(i.c2, i.c3, r), b);
  o.color = vec4f(k.rgb * k.a, k.a);
  o.border = vec4f(i.border.rgb * i.border.a, i.border.a);
  return o;
}
fn edge(i: V) -> f32 {
  let r = min(i.params.x, min(i.hs.x, i.hs.y));
  let q = abs(i.p) - i.hs + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - r;
}
fn shape(i: V, color: vec4f) -> vec4f {
  var c = color;
  let e = abs(i.p) - i.hs + max(i.params.x, i.params.y) + 1.0;
  if (max(e.x, e.y) < 0.0) { return c; }
  let d = edge(i);
  if (i.params.y > 0.0) { c = mix(c, i.border, clamp(d + i.params.y + 0.5, 0.0, 1.0)); }
  return c * clamp(0.5 - d, 0.0, 1.0);
}
@fragment fn fill(i: V) -> @location(0) vec4f { return i.color; }
@fragment fn image(i: V) -> @location(0) vec4f { return i.color * textureSample(tex, smp, i.uv); }
@fragment fn text(i: V) -> @location(0) vec4f { return i.color * textureSample(tex, smp, i.uv).r; }
@fragment fn shapeFill(i: V) -> @location(0) vec4f { return shape(i, i.color); }
@fragment fn shapeImage(i: V) -> @location(0) vec4f { return shape(i, i.color * textureSample(tex, smp, i.uv)); }
@fragment fn shadow(i: V) -> @location(0) vec4f {
  let b = max(i.params.z, 0.5);
  return i.color * (1.0 - smoothstep(-b, b, edge(i)));
}`;
// By `PROGRAM_*`: the fragment entry point and whether it samples a texture.
const ENTRIES: [string, boolean][] = [
  ["fill", false],
  ["image", true],
  ["text", true],
  ["shapeFill", false],
  ["shapeImage", true],
  ["shadow", false],
];
// The instance record (see instances.ts) as vertex attributes.
const ATTRIBUTES: GPUVertexAttribute[] = (
  [
    ["float32x4", 0],
    ["float32x4", 16],
    ["float32x4", 32],
    ["float32x4", 48],
    ["float32x2", 64],
    ["unorm8x4", 72],
    ["unorm8x4", 80],
    ["unorm8x4", 84],
    ["unorm8x4", 88],
    ["unorm8x4", 92],
  ] as [GPUVertexFormat, number][]
).map(([format, offset], shaderLocation) => ({ format, offset, shaderLocation }));

// GPUBufferUsage and GPUTextureUsage bits, as numbers: the module also loads where those globals are missing.
const VERTEX = 0x20;
const UNIFORM = 0x40;
const COPY_DST = 0x08;
const TEXTURE_COPY_DST = 0x02;
const TEXTURE_BINDING = 0x04;
const RENDER_ATTACHMENT = 0x10;

/** A run of batches with the same clip, recorded as one render bundle. */
interface Segment {
  bundle: GPURenderBundle;
  scissor: Scissor | null;
  draws: number;
}

/** An atlas page: its texture and the bind group that samples it. */
interface Page {
  texture: GPUTexture;
  group: GPUBindGroup;
}

/** Asks for an adapter and a device; `null` where there is none. */
async function requestDevice(powerPreference: GPUPowerPreference): Promise<GPUDevice | null> {
  const gpu = typeof navigator !== "undefined" ? navigator.gpu : undefined;
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter({ powerPreference });
    return adapter ? await adapter.requestDevice() : null;
  } catch {
    return null;
  }
}

/** The WebGPU resources and calls. */
class GPUBackend implements Backend {
  declare name: string;
  declare canvas: HTMLCanvasElement;
  declare context: GPUCanvasContext;
  declare device: GPUDevice;
  declare format: GPUTextureFormat;
  declare maxTexture: number;
  declare uintIndices: boolean;
  declare drawCalls: number;
  declare uploadBytes: number;
  declare pipelines: GPURenderPipeline[];
  declare pageLayout: GPUBindGroupLayout;
  declare frameGroup: GPUBindGroup;
  declare uniforms: GPUBuffer;
  /** Canvas size (and 2 spare floats), then the layer offsets: the uniform buffer's contents. */
  declare frame: Float32Array<ArrayBuffer>;
  declare frameDirty: boolean;
  declare vertices: GPUBuffer | null;
  declare instances: Instances;
  declare pages: Set<Page>;
  /** The batches recorded as render bundles (null: record them at the next draw), and the canvas size they were for. */
  declare bundles: Segment[] | null;
  declare bundleSize: number;

  constructor(canvas: HTMLCanvasElement, context: GPUCanvasContext, device: GPUDevice) {
    this.name = "webgpu";
    this.canvas = canvas;
    this.context = context;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.uintIndices = true;
    this.drawCalls = 0;
    this.uploadBytes = 0;
    this.frame = new Float32Array(4 + MAX_LAYERS * 2);
    this.instances = new Instances();
    this.pages = new Set();
    this.setup(device);
    this.watch(device);
  }

  /** Does nothing: the backend makes its resources again itself, on a new device. */
  init(): void {}

  /** Makes every GPU resource on `device`: at start and on a new device after a loss. */
  setup(device: GPUDevice): void {
    this.device = device;
    this.maxTexture = device.limits.maxTextureDimension2D;
    this.context.configure({ device, format: this.format, alphaMode: "opaque" });
    const module = device.createShaderModule({ code: SHADER });
    const frameLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: 1, buffer: {} },
        { binding: 1, visibility: 2, sampler: {} },
      ],
    });
    this.pageLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 2, texture: {} }] });
    const plain = device.createPipelineLayout({ bindGroupLayouts: [frameLayout] });
    const textured = device.createPipelineLayout({ bindGroupLayouts: [frameLayout, this.pageLayout] });
    this.pipelines = ENTRIES.map(([entryPoint, sampled]) =>
      device.createRenderPipeline({
        layout: sampled ? textured : plain,
        vertex: {
          module,
          entryPoint: "vs",
          buffers: [{ arrayStride: INSTANCE_BYTES, stepMode: "instance", attributes: ATTRIBUTES }],
        },
        fragment: {
          module,
          entryPoint,
          targets: [
            {
              format: this.format,
              // Premultiplied alpha.
              blend: {
                color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
                alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" },
              },
            },
          ],
        },
        primitive: { topology: "triangle-strip" },
      }),
    );
    this.uniforms = device.createBuffer({ size: this.frame.byteLength, usage: UNIFORM | COPY_DST });
    this.frameGroup = device.createBindGroup({
      layout: frameLayout,
      entries: [
        { binding: 0, resource: { buffer: this.uniforms } },
        { binding: 1, resource: device.createSampler({ magFilter: "linear", minFilter: "linear" }) },
      ],
    });
    this.frameDirty = true;
    this.vertices = null;
    this.bundles = null;
    this.pages.clear();
  }

  createTexture(w: number, h: number, alpha: boolean): WebGLTexture {
    const texture = this.device.createTexture({
      size: [w, h],
      format: alpha ? "r8unorm" : "rgba8unorm",
      // copyExternalImageToTexture writes as a render pass would.
      usage: TEXTURE_BINDING | TEXTURE_COPY_DST | RENDER_ATTACHMENT,
    });
    const page: Page = {
      texture,
      group: this.device.createBindGroup({
        layout: this.pageLayout,
        entries: [{ binding: 0, resource: texture.createView() }],
      }),
    };
    this.pages.add(page);
    return page as unknown as WebGLTexture;
  }

  deleteTexture(t: WebGLTexture): void {
    const page = t as unknown as Page;
    if (this.pages.delete(page)) page.texture.destroy();
  }

  upload(t: WebGLTexture, x: number, y: number, source: TexImageSource, _alpha: boolean, bytes: number): void {
    const s = source as { naturalWidth?: number; naturalHeight?: number; width: number; height: number };
    // Text is drawn white: in an r8unorm page the premultiplied red channel is its alpha.
    this.device.queue.copyExternalImageToTexture(
      { source: source as GPUCopyExternalImageSource },
      { texture: (t as unknown as Page).texture, origin: [x, y], premultipliedAlpha: true },
      [s.naturalWidth || s.width, s.naturalHeight || s.height],
    );
    this.uploadBytes += bytes;
  }

  uploadVertices(data: Float32Array, _capacity: number, ranges: number[]): void {
    this.write(this.instances.update(data, ranges));
  }

  uploadIndices(indices: Uint16Array | Uint32Array, count: number, data: Float32Array): void {
    const inst = this.instances;
    inst.order(indices, count, data);
    this.bundles = null;
    const size = inst.words.byteLength;
    if (!this.vertices || this.vertices.size < size) {
      if (this.vertices) this.vertices.destroy();
      this.vertices = this.device.createBuffer({ size, usage: VERTEX | COPY_DST });
    }
    if (inst.count) this.write([0, inst.count]);
  }

  /** Writes the instance records of the [from, to) runs. */
  write(runs: number[]): void {
    const w = this.instances.words;
    for (let i = 0; i < runs.length; i += 2) {
      const a = runs[i]! * INSTANCE_BYTES;
      const n = runs[i + 1]! * INSTANCE_BYTES - a;
      this.device.queue.writeBuffer(this.vertices!, a, w.buffer, w.byteOffset + a, n);
      this.uploadBytes += n;
    }
  }

  setOffsets(offsets: Float32Array): void {
    const f = this.frame;
    for (let i = 0; i < offsets.length; i++)
      if (f[i + 4] !== offsets[i]) {
        f.set(offsets, 4);
        this.frameDirty = true;
        return;
      }
  }

  /** Draws every batch in one render pass. The whole canvas is drawn: `damage` is not used (a WebGPU canvas keeps nothing from the frame before). */
  draw(
    batches: Batch[],
    count: number,
    clear: [number, number, number, number],
    _uint: boolean,
    _damage: Scissor | null,
  ): void {
    const device = this.device;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const f = this.frame;
    if (f[0] !== w || f[1] !== h) {
      f[0] = w;
      f[1] = h;
      this.frameDirty = true;
    }
    if (this.frameDirty) {
      this.frameDirty = false;
      device.queue.writeBuffer(this.uniforms, 0, f);
      this.uploadBytes += f.byteLength;
    }
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    if (this.vertices && count) {
      if (!this.bundles || this.bundleSize !== w * 65536 + h) this.record(batches, count, w, h);
      let clipped = false;
      for (const seg of this.bundles!) {
        const sc = seg.scissor;
        if (sc) {
          if (sc.w <= 0 || sc.h <= 0) continue;
          pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
          clipped = true;
        } else if (clipped) {
          pass.setScissorRect(0, 0, w, h);
          clipped = false;
        }
        pass.executeBundles([seg.bundle]);
        this.drawCalls += seg.draws;
      }
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  /**
   * Records the batches as render bundles, one per run of batches with the same clip (a bundle
   * cannot set the scissor rect): the frames that follow replay them, until the draw order, the
   * vertex buffer or the canvas size changes.
   */
  record(batches: Batch[], count: number, w: number, h: number): void {
    const screen = { x: 0, y: 0, w, h };
    const out: Segment[] = [];
    let enc: GPURenderBundleEncoder | null = null;
    let seg: Segment | null = null;
    let pipeline = -1;
    let page: Page | null = null;
    const close = () => {
      if (enc && seg) {
        seg.bundle = enc.finish();
        out.push(seg);
      }
    };
    for (let i = 0; i < count; i++) {
      const b = batches[i]!;
      const sc = b.scissor ? intersect(b.scissor, screen) : null;
      const prev = seg && seg.scissor;
      if (!seg || (sc ? !prev || sc.x !== prev.x || sc.y !== prev.y || sc.w !== prev.w || sc.h !== prev.h : prev)) {
        close();
        enc = this.device.createRenderBundleEncoder({ colorFormats: [this.format] });
        enc.setBindGroup(0, this.frameGroup);
        enc.setVertexBuffer(0, this.vertices!);
        seg = { bundle: null as unknown as GPURenderBundle, scissor: sc, draws: 0 };
        pipeline = -1;
        page = null;
      }
      if (b.program !== pipeline) {
        pipeline = b.program;
        enc!.setPipeline(this.pipelines[pipeline]!);
      }
      const p = b.texture as unknown as Page | null;
      if (p && p !== page) {
        page = p;
        enc!.setBindGroup(1, p.group);
      }
      enc!.draw(4, b.count / 6, 0, b.start / 6);
      seg!.draws++;
    }
    close();
    this.bundles = out;
    this.bundleSize = w * 65536 + h;
  }

  /**
   * Tells the renderer when `device` is lost (unless it was destroyed on purpose), then asks for a
   * new device and makes everything again on it, or calls `onFail` when there is none.
   */
  watch(device: GPUDevice): void {
    device.lost.then((info) => {
      if (info.reason === "destroyed") return;
      fire(this.canvas, "webglcontextlost");
      requestDevice("high-performance").then((next) => {
        if (next) {
          this.setup(next);
          fire(this.canvas, "webglcontextrestored");
          this.watch(next);
        } else if (this.onFail) this.onFail();
      });
    });
  }

  /** Called when a lost device cannot be had again. */
  declare onFail: (() => void) | undefined;
}

/** Sends an event of `type` to `canvas`, the way the renderer hears of losses. */
function fire(canvas: HTMLCanvasElement, type: string): void {
  canvas.dispatchEvent(new Event(type, { cancelable: true }));
}

/**
 * Makes a WebGL backend for `old`'s place: on a new canvas that takes its place, with the new
 * canvas's loss events sent on to `old` (the canvas the renderer listens on). `null` when `make`
 * gives none or throws.
 */
function replace(old: HTMLCanvasElement, make: (canvas: HTMLCanvasElement) => Backend | null): Backend | null {
  let next: Backend | null = null;
  try {
    next = make(replaceCanvas(old));
  } catch {
    // No WebGL either.
  }
  if (next) {
    next.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      fire(old, "webglcontextlost");
    });
    next.canvas.addEventListener("webglcontextrestored", () => fire(old, "webglcontextrestored"));
  }
  return next;
}

/** A canvas in the place of `old`, with its size, id, classes and style. */
function replaceCanvas(old: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = old.width;
  c.height = old.height;
  c.id = old.id;
  c.className = old.className;
  c.style.cssText = old.style.cssText;
  if (old.parentNode) old.parentNode.replaceChild(c, old);
  return c;
}

/**
 * The backend the renderer holds: the WebGPU one, then the one it fell back to when the device
 * was lost for good (the renderer keeps the same object).
 */
class Switching implements Backend {
  declare b: Backend;
  /** True from the fall back to the renderer's `init` that follows it: the new backend is made already. */
  declare fresh: boolean;

  constructor(gpu: GPUBackend, make: (canvas: HTMLCanvasElement) => Backend | null) {
    this.b = gpu;
    this.fresh = false;
    gpu.onFail = () => {
      const next = replace(gpu.canvas, make);
      if (!next) return; // It stays lost.
      this.b = next;
      this.fresh = true;
      fire(gpu.canvas, "webglcontextrestored");
    };
  }
  get name(): string {
    return this.b.name;
  }
  get canvas(): HTMLCanvasElement {
    return this.b.canvas;
  }
  get maxTexture(): number {
    return this.b.maxTexture;
  }
  get uintIndices(): boolean {
    return this.b.uintIndices;
  }
  get drawCalls(): number {
    return this.b.drawCalls;
  }
  set drawCalls(n: number) {
    this.b.drawCalls = n;
  }
  get uploadBytes(): number {
    return this.b.uploadBytes;
  }
  set uploadBytes(n: number) {
    this.b.uploadBytes = n;
  }
  createTexture(w: number, h: number, alpha: boolean): WebGLTexture {
    return this.b.createTexture(w, h, alpha);
  }
  deleteTexture(t: WebGLTexture): void {
    this.b.deleteTexture(t);
  }
  upload(t: WebGLTexture, x: number, y: number, source: TexImageSource, alpha: boolean, bytes: number): void {
    this.b.upload(t, x, y, source, alpha, bytes);
  }
  uploadVertices(data: Float32Array, capacity: number, ranges: number[]): void {
    this.b.uploadVertices(data, capacity, ranges);
  }
  uploadIndices(indices: Uint16Array | Uint32Array, count: number, data: Float32Array): void {
    this.b.uploadIndices(indices, count, data);
  }
  setOffsets(offsets: Float32Array): void {
    this.b.setOffsets(offsets);
  }
  draw(
    batches: Batch[],
    count: number,
    clear: [number, number, number, number],
    uint: boolean,
    damage: Scissor | null,
  ): void {
    this.b.draw(batches, count, clear, uint, damage);
  }
  init(): void {
    if (this.fresh) this.fresh = false;
    else this.b.init();
  }
}

/**
 * Asks for a WebGPU adapter and device. Resolves to a backend factory for
 * `createRenderer({ backend })`, or to `null` where there is no `navigator.gpu`, no adapter or no
 * device (draw with WebGL then). The factory returns `null` where the canvas has no `webgpu`
 * context; where configuring it fails, it gives the fallback on a new canvas in its place.
 */
export async function requestWebGPU(options: WebGPUOptions = {}): Promise<BackendFactory | null> {
  const device = await requestDevice(options.powerPreference || "high-performance");
  if (!device) return null;
  const fallback = options.fallback;
  return (canvas, attributes) => {
    const make = (c: HTMLCanvasElement) => (fallback && fallback(c, attributes)) || new GLBackend(c, attributes, false);
    const context = canvas.getContext("webgpu");
    if (!context) return null;
    let gpu: GPUBackend;
    try {
      gpu = new GPUBackend(canvas, context, device);
    } catch {
      return replace(canvas, make);
    }
    return new Switching(gpu, make);
  };
}
