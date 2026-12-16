// Times the texture uploads of the renderers (texImage2D, texSubImage2D, WebGPU's
// copyExternalImageToTexture): the main thread's time
// inside them, and when each image (an ImageBitmap or an <img>, not a canvas of text) went up.
// Imported before any WebGL context exists (by ./run.ts, which the apps import before they render).

/** Upload time so far (ms) and the times images were uploaded (performance.now()). */
export const uploads = { ms: 0, images: [] as number[] };

type Proto = Record<string, (...args: unknown[]) => unknown>;

const isImage = (x: unknown) =>
  (typeof ImageBitmap !== "undefined" && x instanceof ImageBitmap) ||
  (typeof HTMLImageElement !== "undefined" && x instanceof HTMLImageElement);

function time(proto: Proto | undefined, names = ["texImage2D", "texSubImage2D"]): void {
  if (!proto) return;
  for (const name of names) {
    const original = proto[name];
    if (typeof original !== "function") continue;
    proto[name] = function (this: unknown, ...args: unknown[]) {
      const s = performance.now();
      try {
        return original.apply(this, args);
      } finally {
        const e = performance.now();
        uploads.ms += e - s;
        // The source is the last argument of the forms that take one; in WebGPU, in the first one.
        const last = args[args.length - 1];
        if (isImage(last) || isImage((args[0] as { source?: unknown }).source)) uploads.images.push(e);
      }
    };
  }
}

const g = globalThis as unknown as Record<string, { prototype: Proto } | undefined>;
time(g.WebGLRenderingContext && g.WebGLRenderingContext.prototype);
time(g.WebGL2RenderingContext && g.WebGL2RenderingContext.prototype);
time(g.GPUQueue && g.GPUQueue.prototype, ["copyExternalImageToTexture"]);
