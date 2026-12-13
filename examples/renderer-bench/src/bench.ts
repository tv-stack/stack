// The bench harness, imported first by both apps (before any WebGL context exists). It counts
// WebGL draw calls and texture bytes by wrapping the context's methods (and WebGPU's draws,
// textures and uploads by wrapping its prototypes, for ?backend=webgpu), records every animation
// frame, and runs the scripted remote-key session. It runs the same in headless Chrome
// (scripts/bench.mjs calls window.__bench.run()) and on a TV (open the page with ?run: the result
// is shown on the screen). ?fps shows a frame-rate counter of the page (both apps).

/** One step of the script: a key sent `count` times, `every` ms apart, then `after` ms of rest. */
export interface Step {
  key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";
  count: number;
  every: number;
  after?: number;
}

/**
 * The session: down into the first rail, right along it held (8 per second), back fast (20 per
 * second), down through every rail, right along the last one fast, up to the hero fast and down
 * again.
 */
export const SCRIPT: Step[] = [
  { key: "ArrowDown", count: 1, every: 400, after: 400 },
  { key: "ArrowRight", count: 19, every: 125, after: 300 },
  { key: "ArrowLeft", count: 19, every: 50, after: 400 },
  { key: "ArrowDown", count: 5, every: 300, after: 300 },
  { key: "ArrowRight", count: 19, every: 50, after: 400 },
  { key: "ArrowUp", count: 6, every: 80, after: 400 },
  { key: "ArrowDown", count: 6, every: 80, after: 0 },
];

const KEY_CODES: Record<string, number> = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };

/** What a run measured. */
export interface Result {
  renderer: string;
  /** Frames between the first key and 800 ms after the last. */
  frames: number;
  durationMs: number;
  fpsAvg: number;
  /** 1% low: the frame rate of the 99th percentile frame time. */
  fpsP1Low: number;
  /** Vsyncs missed: each frame interval of n * 16.7 ms counts n - 1. */
  dropped: number;
  frameP50: number;
  frameP95: number;
  frameMax: number;
  /** Draw calls per frame that drew, average and max. */
  drawCallsAvg: number;
  drawCallsMax: number;
  /** Texture bytes alive at the end (counted from texImage2D/texStorage2D minus deleteTexture). */
  textureBytes: number;
  /** Bytes sent to the GPU during the run (buffers and textures). */
  uploadBytes: number;
  /** Time spent in requestAnimationFrame callbacks (the renderer's frames), per frame. */
  rafMsAvg: number;
  rafMsP95: number;
  /** Time spent in the key handlers (focus, app code, the framework's updates), per key. */
  keyMsAvg: number;
  keyMsMax: number;
  /** From navigation start to the first draw call after the app mounted. */
  firstFrameMs: number;
  /** From navigation start until no texture upload for 1 s (images of the first screen loaded). */
  settledMs: number;
  /** usedJSHeapSize at the end, when the browser exposes it. */
  heapBytes: number;
  gl: string;
}

interface Counters {
  draws: number;
  uploads: number;
  textures: Map<WebGLTexture, number>;
  bound: Map<number, WebGLTexture | null>;
  unit: number;
  firstDraw: number;
  lastUpload: number;
  mounted: number;
  gl: string;
}

const c: Counters = {
  draws: 0,
  uploads: 0,
  textures: new Map(),
  bound: new Map(),
  unit: 0,
  firstDraw: 0,
  lastUpload: 0,
  mounted: 0,
  gl: "",
};

type Proto = Record<string, (...args: unknown[]) => unknown>;

function wrap(proto: Proto, name: string, before: (gl: WebGLRenderingContext, args: unknown[]) => void): void {
  const original = proto[name];
  if (typeof original !== "function") return;
  proto[name] = function (this: WebGLRenderingContext, ...args: unknown[]) {
    before(this, args);
    return original.apply(this, args);
  };
}

// Bytes per texel of a format: ALPHA, LUMINANCE and RED (0x1903, WebGL2) are 1, RGBA_INTEGER
// (0x8d99, the WebGL2 backend's RGBA32UI quads) 16.
const bytesPer = (gl: WebGLRenderingContext, format: number) =>
  format === gl.ALPHA || format === gl.LUMINANCE || format === 0x1903
    ? 1
    : format === gl.LUMINANCE_ALPHA
      ? 2
      : format === 0x8d99
        ? 16
        : 4;
// Of an internal format of texStorage2D: R8 (0x8229) 1, RGBA32UI (0x8d70) 16, else 4.
const storageBytes = (format: number) => (format === 0x8229 ? 1 : format === 0x8d70 ? 16 : 4);

function draw(gl: WebGLRenderingContext): void {
  c.draws++;
  if (!c.firstDraw && c.mounted) c.firstDraw = performance.now();
  if (!c.gl) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    c.gl = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  }
}

function instrument(proto: Proto | undefined): void {
  if (!proto) return;
  for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"])
    wrap(proto, name, draw);
  wrap(proto, "activeTexture", (gl, a) => void (c.unit = (a[0] as number) - gl.TEXTURE0));
  wrap(proto, "bindTexture", (_gl, a) => void c.bound.set(c.unit, a[1] as WebGLTexture | null));
  wrap(proto, "deleteTexture", (_gl, a) => void c.textures.delete(a[0] as WebGLTexture));
  wrap(proto, "texImage2D", (gl, a) => {
    const t = c.bound.get(c.unit);
    let bytes = 0;
    if (a.length >= 8) bytes = (a[3] as number) * (a[4] as number) * bytesPer(gl, a[6] as number);
    else {
      const src = a[5] as { width?: number; height?: number; videoWidth?: number };
      bytes = (src.width || 0) * (src.height || 0) * bytesPer(gl, a[3] as number);
    }
    if (t && (a[1] as number) === 0) c.textures.set(t, bytes);
    c.uploads += bytes;
    c.lastUpload = performance.now();
  });
  wrap(proto, "texStorage2D", (_gl, a) => {
    const t = c.bound.get(c.unit);
    if (t) c.textures.set(t, (a[3] as number) * (a[4] as number) * storageBytes(a[2] as number));
  });
  wrap(proto, "texSubImage2D", (gl, a) => {
    let bytes = 0;
    if (a.length >= 9) bytes = (a[4] as number) * (a[5] as number) * bytesPer(gl, a[6] as number);
    else {
      const src = a[6] as { width?: number; height?: number };
      bytes = (src.width || 0) * (src.height || 0) * bytesPer(gl, a[4] as number);
    }
    c.uploads += bytes;
    c.lastUpload = performance.now();
  });
  wrap(
    proto,
    "bufferData",
    (_gl, a) => void (c.uploads += typeof a[1] === "number" ? 0 : (a[1] as ArrayBufferView).byteLength || 0),
  );
  wrap(proto, "bufferSubData", (_gl, a) => void (c.uploads += (a[2] as ArrayBufferView).byteLength || 0));
}

const g = globalThis as unknown as Record<string, { prototype: Proto } | undefined>;
instrument(g.WebGLRenderingContext && g.WebGLRenderingContext.prototype);
instrument(g.WebGL2RenderingContext && g.WebGL2RenderingContext.prototype);
// ANGLE_instanced_arrays draws.
const getExtension = (g.WebGLRenderingContext!.prototype as Proto).getExtension!;
(g.WebGLRenderingContext!.prototype as Proto).getExtension = function (this: WebGLRenderingContext, name: unknown) {
  const ext = getExtension.call(this, name) as Proto | null;
  if (ext && name === "ANGLE_instanced_arrays" && !(ext as { __wrapped?: boolean }).__wrapped) {
    for (const n of ["drawElementsInstancedANGLE", "drawArraysInstancedANGLE"]) wrap(ext, n, () => draw(this));
    (ext as { __wrapped?: boolean }).__wrapped = true;
  }
  return ext;
};

// WebGPU: draws, textures (bytes from their size and format), texture copies and buffer writes.
const gpu = globalThis as unknown as Record<string, { prototype: Proto } | undefined>;
if (gpu.GPURenderPassEncoder) {
  // Bytes per texel of each texture.
  const texel = new WeakMap<object, number>();
  const drew = (n: number) => {
    c.draws += n;
    if (!c.firstDraw && c.mounted) c.firstDraw = performance.now();
  };
  wrap(gpu.GPURenderPassEncoder.prototype, "draw", () => drew(1));
  // Draws recorded in render bundles count when a pass executes the bundle.
  const recorded = new WeakMap<object, number>();
  const bundle = gpu.GPURenderBundleEncoder!.prototype;
  wrap(bundle, "draw", (e) => void recorded.set(e as object, (recorded.get(e as object) || 0) + 1));
  const finish = bundle.finish!;
  bundle.finish = function (this: object, ...a: unknown[]) {
    const b = finish.apply(this, a) as object;
    recorded.set(b, recorded.get(this) || 0);
    recorded.delete(this);
    return b;
  };
  wrap(gpu.GPURenderPassEncoder.prototype, "executeBundles", (_e, a) => {
    for (const b of a[0] as object[]) drew(recorded.get(b) || 0);
  });
  const device = gpu.GPUDevice!.prototype;
  const createTexture = device.createTexture!;
  device.createTexture = function (this: { adapterInfo?: { vendor: string; architecture: string } }, d: unknown) {
    if (!c.gl)
      c.gl = "WebGPU" + (this.adapterInfo ? ` ${this.adapterInfo.vendor} ${this.adapterInfo.architecture}` : "");
    const desc = d as { size: number[]; format: string };
    const t = createTexture.call(this, d) as object;
    const bpp = desc.format === "r8unorm" ? 1 : 4;
    texel.set(t, bpp);
    c.textures.set(t as WebGLTexture, desc.size[0]! * desc.size[1]! * bpp);
    return t;
  };
  wrap(gpu.GPUTexture!.prototype, "destroy", (t) => void c.textures.delete(t as unknown as WebGLTexture));
  wrap(gpu.GPUQueue!.prototype, "copyExternalImageToTexture", (_q, a) => {
    const size = a[2] as number[];
    c.uploads += size[0]! * size[1]! * (texel.get((a[1] as { texture: object }).texture) || 4);
    c.lastUpload = performance.now();
  });
  wrap(gpu.GPUQueue!.prototype, "writeBuffer", (_q, a) => {
    c.uploads += (a[4] as number | undefined) ?? (a[2] as ArrayBufferView).byteLength;
  });
}

// Time spent in other requestAnimationFrame callbacks: the renderer's frames.
let rafMs = 0;
const nativeRaf = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (cb: FrameRequestCallback) =>
  nativeRaf((t) => {
    const s = performance.now();
    try {
      cb(t);
    } finally {
      rafMs += performance.now() - s;
    }
  });

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function sendKey(key: string, type: "keydown" | "keyup"): number {
  const e = new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true });
  Object.defineProperty(e, "keyCode", { get: () => KEY_CODES[key] });
  Object.defineProperty(e, "which", { get: () => KEY_CODES[key] });
  const s = performance.now();
  (document.activeElement || document.body).dispatchEvent(e);
  return performance.now() - s;
}

const pct = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]! : 0;

/** Runs the script and measures it. */
export async function run(name: string, script: Step[] = SCRIPT): Promise<Result> {
  const times: number[] = [];
  const draws: number[] = [];
  const raf: number[] = [];
  let recording = true;
  let lastDraws = c.draws;
  let lastRaf = rafMs;
  const tick = (t: number) => {
    if (!recording) return;
    times.push(t);
    draws.push(c.draws - lastDraws);
    raf.push(rafMs - lastRaf);
    lastDraws = c.draws;
    lastRaf = rafMs;
    nativeRaf(tick);
  };
  const uploads0 = c.uploads;
  nativeRaf(tick);
  await sleep(100);
  const keyMs: number[] = [];
  for (const step of script) {
    for (let i = 0; i < step.count; i++) {
      keyMs.push(sendKey(step.key, "keydown"));
      sendKey(step.key, "keyup");
      await sleep(step.every);
    }
    await sleep(step.after || 0);
  }
  await sleep(800);
  recording = false;
  // Frame intervals; the first entry has no interval.
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i]! - times[i - 1]!);
  const sorted = gaps.slice().sort((a, b) => a - b);
  const vsync = 1000 / 60;
  let dropped = 0;
  for (const d of gaps) dropped += Math.max(0, Math.round(d / vsync) - 1);
  const drawn = draws.slice(1).filter((d) => d > 0);
  const rafSorted = raf.slice(1).sort((a, b) => a - b);
  const duration = times[times.length - 1]! - times[0]!;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  let tex = 0;
  c.textures.forEach((b) => (tex += b));
  return {
    renderer: name,
    frames: gaps.length,
    durationMs: Math.round(duration),
    fpsAvg: round((gaps.length * 1000) / duration),
    fpsP1Low: round(1000 / pct(sorted, 0.99)),
    dropped,
    frameP50: round(pct(sorted, 0.5)),
    frameP95: round(pct(sorted, 0.95)),
    frameMax: round(sorted[sorted.length - 1] || 0),
    drawCallsAvg: round(drawn.reduce((a, b) => a + b, 0) / Math.max(1, drawn.length)),
    drawCallsMax: Math.max(0, ...drawn),
    textureBytes: tex,
    uploadBytes: c.uploads - uploads0,
    rafMsAvg: round(rafSorted.reduce((a, b) => a + b, 0) / Math.max(1, rafSorted.length)),
    rafMsP95: round(pct(rafSorted, 0.95)),
    keyMsAvg: round(keyMs.reduce((a, b) => a + b, 0) / Math.max(1, keyMs.length)),
    keyMsMax: round(Math.max(0, ...keyMs)),
    firstFrameMs: round(c.firstDraw),
    settledMs: round(c.lastUpload),
    heapBytes: mem ? mem.usedJSHeapSize : 0,
    gl: c.gl,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Waits until no texture was uploaded for `quiet` ms (the first screen's images are in). */
export async function settled(quiet = 1000, max = 20000): Promise<void> {
  const start = performance.now();
  while (performance.now() - start < max) {
    if (c.lastUpload && performance.now() - c.lastUpload > quiet) return;
    await sleep(100);
  }
}

/** The app calls it once its scene is rendered. */
export function mounted(name: string): void {
  c.mounted = performance.now();
  const params = new URLSearchParams(location.search);
  if (params.has("fps")) fpsOverlay();
  if (params.has("run")) {
    // ?warm: the script runs twice in the same page; the second pass is reported as "<app>-warm".
    const warm = params.has("warm");
    settled()
      .then(() => run(name))
      .then((r) => {
        show(r);
        report(name, r, params, "", !warm);
        if (warm)
          return settled()
            .then(() => run(name))
            .then((w) => {
              show(w);
              report(name, w, params, "-warm", true);
            });
      });
  }
  // Back (a TV remote's Back key, Escape, Backspace) returns to the launcher.
  document.addEventListener("keydown", (e) => {
    if (e.isTrusted && (e.keyCode === 10009 || e.keyCode === 461 || e.keyCode === 27 || e.keyCode === 8))
      location.href = "./index.html" + keepReport(location.search);
  });
}

// Only the report address goes back to the launcher.
function keepReport(query: string): string {
  const report = new URLSearchParams(query).get("report");
  return report ? "?report=" + encodeURIComponent(report) : "";
}

/**
 * After a run: keeps the result for the launcher (localStorage), POSTs it to `report` (the
 * collector of scripts/tizen.mjs on the computer) and logs it, then, after the `last` run, goes
 * on to `next` if given. `suffix` is added to the app's name ("-warm" for a second pass).
 */
function report(name: string, r: Result, params: URLSearchParams, suffix: string, last: boolean): void {
  // The page's name (tvstack, solidtv), and the backend asked for (tvstack-webgl2): the launcher
  // and the collector key results by it.
  const backend = params.get("backend");
  const app = ((/(\w+)\.html/.exec(location.pathname) || [])[1] || name) + (backend ? "-" + backend : "") + suffix;
  const renderer = (window as unknown as { __renderer?: { stats: { imageWorker: boolean; backend?: string } } })
    .__renderer;
  const text = JSON.stringify({
    app,
    ...r,
    imageWorker: renderer && renderer.stats ? renderer.stats.imageWorker : undefined,
    backend: renderer && renderer.stats ? renderer.stats.backend : undefined,
    apis: apis(),
    userAgent: navigator.userAgent,
    screen: [screen.width, screen.height],
  });
  console.log("BENCH_RESULT " + text);
  try {
    localStorage.setItem("bench:" + app, text);
  } catch {
    // Private mode: the screen and the collector still have it.
  }
  const url = params.get("report");
  if (url) {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    // text/plain: a simple request, no CORS preflight.
    xhr.setRequestHeader("Content-Type", "text/plain");
    xhr.send(text);
  }
  const next = params.get("next");
  if (next && last) setTimeout(() => (location.href = next), 5000);
}

// The graphics APIs this browser has: WebGL (a context on a new canvas), WebGL2, and navigator.gpu.
function apis(): { webgl: boolean; webgl2: boolean; webgpu: boolean } {
  const has = (type: string) => {
    try {
      return !!document.createElement("canvas").getContext(type);
    } catch {
      return false;
    }
  };
  return { webgl: has("webgl"), webgl2: has("webgl2"), webgpu: "gpu" in navigator };
}

function box(): HTMLElement {
  const el = document.createElement("pre");
  el.style.cssText =
    "position:fixed;left:16px;bottom:16px;margin:0;padding:12px 16px;background:rgba(0,0,0,.75);color:#7cff7c;font:22px monospace;z-index:9;white-space:pre";
  document.body.appendChild(el);
  return el;
}

function show(r: Result): void {
  (window as unknown as { __benchResult: Result }).__benchResult = r;
  box().textContent =
    `${r.renderer}\nfps ${r.fpsAvg} (1% low ${r.fpsP1Low})  dropped ${r.dropped}\n` +
    `frame p50 ${r.frameP50} p95 ${r.frameP95} max ${r.frameMax} ms\n` +
    `rAF work ${r.rafMsAvg} ms (p95 ${r.rafMsP95})  key ${r.keyMsAvg} ms (max ${r.keyMsMax})\n` +
    `draw calls ${r.drawCallsAvg} (max ${r.drawCallsMax})  textures ${(r.textureBytes / 1048576).toFixed(1)} MB\n` +
    `first frame ${r.firstFrameMs} ms  images in ${r.settledMs} ms`;
}

// A frame counter of the page: every animation frame, whatever draws it.
function fpsOverlay(): void {
  const el = box();
  el.style.bottom = "";
  el.style.top = "16px";
  el.style.left = "";
  el.style.right = "16px";
  const times: number[] = [];
  let shown = 0;
  const loop = (t: number) => {
    times.push(t);
    while (t - times[0]! > 1000) times.shift();
    if (t - shown > 500) {
      shown = t;
      let worst = 0;
      for (let i = 1; i < times.length; i++) worst = Math.max(worst, times[i]! - times[i - 1]!);
      el.textContent = `${times.length - 1} fps  worst ${worst.toFixed(0)} ms`;
    }
    nativeRaf(loop);
  };
  nativeRaf(loop);
}

(window as unknown as { __bench: unknown }).__bench = { run, settled, mounted, counters: c };
