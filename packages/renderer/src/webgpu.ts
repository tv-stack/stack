// @tv-stack/renderer/webgpu: the WebGPU backend, opt-in (the root entry draws with WebGL1). WebGPU
// starts asynchronously, so ask for it first, then make the renderer:
//
//   import { createRenderer } from "@tv-stack/renderer";
//   import { requestWebGPU } from "@tv-stack/renderer/webgpu";
//   const backend = await requestWebGPU(); // null without navigator.gpu, an adapter or a device
//   const renderer = createRenderer({ backend });
//
// What it does with WebGPU: one render pass per frame; the quads are instances in draw order in
// one vertex buffer (96 bytes each, written with queue.writeBuffer only where they changed) and a
// batch is one draw with its first instance, recorded in render bundles when the draw order
// changes and replayed by the frames after it; the canvas size and layer offsets are one uniform
// buffer in the bind group set once per pass, each atlas page has its bind group, made once;
// images and text lines go to their page with copyExternalImageToTexture. A lost device is asked
// for again; where there is none, it draws with WebGL on a new canvas put in the old one's place.
import { GLBackend, MAX_LAYERS, intersect, type Backend, type BackendClass, type Batch, type Scissor } from "./gl";
import { INSTANCE_BYTES, Instances, nameOf, offScreen } from "./instances";

/** Options of {@link requestWebGPU}. */
export interface WebGPUOptions {
  /** The adapter to ask for. Default `"high-performance"`. */
  powerPreference?: "low-power" | "high-performance";
  /**
   * The backend to draw with when the device is lost and no other one can be had, on a new
   * canvas that takes the old one's place (a canvas that had WebGPU cannot have WebGL). Default:
   * WebGL1. `@tv-stack/renderer/gpu` passes WebGL2, then WebGL1.
   */
  fallback?: BackendClass;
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

/** A run of batches with the same clip and layer, recorded as one render bundle. */
interface Segment {
  bundle: GPURenderBundle;
  /** The first of its batches: its `scissor` is read at each draw (a clip in a layer moves with it). */
  batch: Batch;
  /** Its batches: it is skipped when all of them are off the screen. */
  batches: Batch[];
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
  /** The batches recorded as render bundles (null: record them at the next draw). */
  declare bundles: Segment[] | null;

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
    const s = source as HTMLVideoElement & HTMLImageElement;
    // Text is drawn white: in an r8unorm page the premultiplied red channel is its alpha.
    this.device.queue.copyExternalImageToTexture(
      { source: source as GPUCopyExternalImageSource },
      { texture: (t as unknown as Page).texture, origin: [x, y], premultipliedAlpha: true },
      [s.videoWidth || s.naturalWidth || s.width, s.videoHeight || s.naturalHeight || s.height],
    );
    this.uploadBytes += bytes;
  }

  uploadVertices(data: Float32Array, _capacity: number, ranges: number[]): void {
    this.instances.update(data, ranges);
  }

  uploadIndices(indices: Uint16Array | Uint32Array, count: number): void {
    this.instances.order(indices, count);
    this.bundles = null;
  }

  /** Writes the instance records that changed. */
  write(): void {
    const inst = this.instances;
    const runs = inst.flush();
    if (!runs.length) return;
    const w = inst.words;
    const size = inst.words.byteLength;
    if (!this.vertices || this.vertices.size < size) {
      if (this.vertices) this.vertices.destroy();
      this.vertices = this.device.createBuffer({ size, usage: VERTEX | COPY_DST });
    }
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
    this.write();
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
      if (!this.bundles) this.record(batches, count);
      const screen = { x: 0, y: 0, w, h };
      let set: Scissor | null = null;
      // Bundles under the same clip, replayed by one call.
      let run: GPURenderBundle[] = [];
      for (const seg of this.bundles!) {
        if (seg.batches.every((b) => offScreen(b, f, 4, w, h))) continue;
        const clip = seg.batch.scissor;
        const sc = clip ? intersect(clip, screen) : screen;
        if (sc.w <= 0 || sc.h <= 0) continue;
        const last = set || screen;
        if (sc.x !== last.x || sc.y !== last.y || sc.w !== last.w || sc.h !== last.h) {
          if (run.length) pass.executeBundles(run);
          run = [];
          pass.setScissorRect(sc.x, sc.y, sc.w, sc.h);
          set = sc;
        }
        run.push(seg.bundle);
        this.drawCalls += seg.batches.length;
      }
      if (run.length) pass.executeBundles(run);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  /**
   * Records the batches as render bundles, one per run of batches with the same clip and layer (a
   * bundle cannot set the scissor rect): the frames that follow replay them, until the draw order
   * changes.
   */
  record(batches: Batch[], count: number): void {
    const out: Segment[] = [];
    for (let i = 0; i < count;) {
      const first = batches[i]!;
      const enc = this.device.createRenderBundleEncoder({ colorFormats: [this.format] });
      enc.setBindGroup(0, this.frameGroup);
      enc.setVertexBuffer(0, this.vertices!);
      let pipeline = -1;
      let page: Page | null = null;
      const own: Batch[] = [];
      for (; i < count; i++) {
        const b = batches[i]!;
        if (b.scissor !== first.scissor || b.layer !== first.layer) break;
        if (b.program !== pipeline) {
          pipeline = b.program;
          enc.setPipeline(this.pipelines[pipeline]!);
        }
        const p = b.texture as unknown as Page | null;
        if (p && p !== page) {
          page = p;
          enc.setBindGroup(1, p.group);
        }
        enc.draw(4, b.count / 6, 0, b.start / 6);
        own.push(b);
      }
      out.push({ bundle: enc.finish(), batch: first, batches: own });
    }
    this.bundles = out;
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
 * canvas's loss events sent on to `old` (the canvas the renderer listens on). `null` when there
 * is no WebGL either.
 */
function replace(old: HTMLCanvasElement, make: (canvas: HTMLCanvasElement) => Backend): Backend | null {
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
  /** The renderer's canvas. */
  declare given: HTMLCanvasElement;

  constructor(given: HTMLCanvasElement, b: Backend, make: (canvas: HTMLCanvasElement) => Backend) {
    this.b = b;
    this.given = given;
    this.fresh = false;
    if (b instanceof GPUBackend)
      b.onFail = () => {
        const next = replace(given, make);
        if (!next) return; // It stays lost.
        this.b = next;
        this.fresh = true;
        fire(given, "webglcontextrestored");
      };
  }
  get name(): string {
    return nameOf(this.b);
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
  uploadIndices(indices: Uint16Array | Uint32Array, count: number): void {
    this.b.uploadIndices(indices, count);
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
    const { canvas } = this.b;
    const { given } = this;
    // The renderer's canvas was given another size (`@tv-stack/renderer/resize`): the one drawn on follows.
    if (canvas.width !== given.width) canvas.width = given.width;
    if (canvas.height !== given.height) canvas.height = given.height;
    this.b.draw(batches, count, clear, uint, damage);
  }
  init(): void {
    if (this.fresh) this.fresh = false;
    else this.b.init();
  }
}

/**
 * Asks for a WebGPU adapter and device. Resolves to a backend for `createRenderer({ backend })`,
 * or to `null` where there is no `navigator.gpu`, no adapter or no device (the renderer draws with
 * WebGL1 then). On a canvas with no `webgpu` context it gives the fallback; where configuring it
 * fails, the fallback on a new canvas in the canvas's place.
 */
export async function requestWebGPU(options: WebGPUOptions = {}): Promise<BackendClass | null> {
  const device = await requestDevice(options.powerPreference || "high-performance");
  if (!device) return null;
  const Fallback = options.fallback;
  return function (canvas: HTMLCanvasElement, attributes: WebGLContextAttributes): Backend {
    const make = (c: HTMLCanvasElement) =>
      Fallback ? new Fallback(c, attributes) : new GLBackend(c, attributes, false);
    const context = canvas.getContext("webgpu");
    if (!context) return make(canvas);
    let b: Backend | null;
    try {
      b = new GPUBackend(canvas, context, device);
    } catch {
      b = replace(canvas, make);
      if (!b) throw new Error("Neither WebGPU nor WebGL is available.");
    }
    return new Switching(canvas, b, make);
  } as unknown as BackendClass;
}
