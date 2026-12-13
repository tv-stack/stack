// A renderer without a GPU, for tests: a canvas whose WebGL context does nothing but keep the
// vertex buffer the renderer uploads, and image files that "decode" to bitmaps of the size asked.
import { createRenderer, type Renderer, type RendererOptions } from "@tv-stack/renderer";

/** The bytes of a PNG header of `w` x `h` (enough for the renderer's size and opaque checks). */
export function pngHeader(w: number, h: number): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  b.set(
    [w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255],
    16,
  );
  b[24] = 8;
  b[25] = 2; // RGB, and the pixels (IDAT) come with no tRNS before them: opaque
  b.set([0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54], 33);
  return b;
}

/** A call of `createImageBitmap` that the fake saw: its crop (if any) and the size it gave. */
export interface BitmapCall {
  crop: number[] | null;
  width: number;
  height: number;
}

/**
 * Installs XMLHttpRequest and createImageBitmap on the global object: `files[url]` is the file's
 * size (or `null`: a 404). Returns the createImageBitmap calls.
 */
export function fakeImages(files: Record<string, [number, number] | null>): BitmapCall[] {
  const calls: BitmapCall[] = [];
  const g = globalThis as Record<string, unknown>;
  g.self = globalThis;
  g.XMLHttpRequest = class {
    url = "";
    status = 0;
    response: ArrayBuffer | null = null;
    responseType = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    open(_m: string, url: string) {
      this.url = url;
    }
    send() {
      setTimeout(() => {
        const f = files[this.url];
        if (!f) {
          this.status = 404;
          this.onload!();
          return;
        }
        this.status = 200;
        this.response = pngHeader(f[0], f[1]).buffer as ArrayBuffer;
        this.onload!();
      }, 0);
    }
  };
  g.createImageBitmap = (src: unknown, ...args: unknown[]) => {
    const crop = args.length >= 4 ? (args.slice(0, 4) as number[]) : null;
    const o = (args.length >= 4 ? args[4] : args[0]) as ImageBitmapOptions | undefined;
    const size = (): Promise<number[]> =>
      src instanceof Blob
        ? src.arrayBuffer().then((b) => {
            const v = new DataView(b);
            return [v.getUint32(16), v.getUint32(20)];
          })
        : Promise.resolve([(src as ImageBitmap).width, (src as ImageBitmap).height]);
    return size().then(([nw, nh]) => {
      let w = crop ? crop[2]! : nw!;
      let h = crop ? crop[3]! : nh!;
      if (o && o.resizeWidth) {
        w = o.resizeWidth;
        h = o.resizeHeight!;
      }
      calls.push({ crop, width: w, height: h });
      return { width: w, height: h, close() {} };
    });
  };
  return calls;
}

/** A renderer on a fake WebGL canvas; `quads()` reads what the vertex buffer holds. */
export function fakeRenderer(options: RendererOptions = {}): {
  renderer: Renderer;
  /** Non-empty quads: position (x0, y0, x1, y1, canvas pixels) and texture coordinates (texels of a 2048 page). */
  quads(): { x0: number; y0: number; x1: number; y1: number; u0: number; v0: number; u1: number; v1: number }[];
  /** Waits for the decodes and draws the frames they ask for. */
  settle(): Promise<void>;
  /** The translate layers' offsets (canvas pixels) of the last frame drawn: x, y of layer 1, then layer 2, … */
  offsets(): number[];
} {
  let vertices: Float32Array = new Float32Array(0);
  let offsets: number[] = [];
  const names = new Map<string, number>();
  const gl = new Proxy(
    {},
    {
      get(_t, name: string) {
        if (/^[A-Z0-9_]+$/.test(name)) {
          if (!names.has(name)) names.set(name, names.size + 1);
          return names.get(name);
        }
        switch (name) {
          case "getParameter":
            return () => 4096;
          case "getExtension":
            return () => ({});
          case "getShaderParameter":
          case "getProgramParameter":
            return () => true;
          case "isContextLost":
            return () => false;
          case "getAttribLocation":
            return () => 0;
          case "uniform2fv":
            return (_location: unknown, data: Float32Array) => {
              if (data.length > 2) offsets = [...data.subarray(2)];
            };
          case "bufferData":
            return (target: number, data: unknown) => {
              if (target === names.get("ARRAY_BUFFER") && data instanceof Float32Array) vertices = data;
            };
          default:
            return () => ({});
        }
      },
    },
  );
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => gl,
    addEventListener() {},
    removeEventListener() {},
  } as unknown as HTMLCanvasElement;
  const renderer = createRenderer({ canvas, imageWorker: false, atlasSize: 2048, uploadBudget: 1000, ...options });
  const P = 2048;
  return {
    renderer,
    quads() {
      const out = [];
      for (let o = 0; o + 56 <= vertices.length; o += 56) {
        const x0 = vertices[o]!;
        const y0 = vertices[o + 1]!;
        const x1 = vertices[o + 42]!;
        const y1 = vertices[o + 43]!;
        if (!(x1 > x0 && y1 > y0)) continue;
        out.push({
          x0,
          y0,
          x1,
          y1,
          u0: vertices[o + 6]! * P,
          v0: vertices[o + 7]! * P,
          u1: vertices[o + 48]! * P,
          v1: vertices[o + 49]! * P,
        });
      }
      return out;
    },
    offsets: () => offsets,
    async settle() {
      for (let i = 0; i < 5; i++) {
        renderer.flush();
        await new Promise((r) => setTimeout(r, 5));
      }
      renderer.flush();
    },
  };
}
