/** A decoded image ready to upload. */
export interface Decoded {
  source: TexImageSource;
  width: number;
  height: number;
  /** Whether the file has no transparent pixels (a JPEG, a PNG without alpha or tRNS). */
  opaque: boolean;
  /** Frees the decoded pixels after the upload (an `ImageBitmap`'s `close`). */
  close(): void;
}

/** Decodes images for the renderer. */
export interface ImageDecoder {
  /** Decodes the image at `url` at `w` x `h` (0: its own size). */
  decode(url: string, w: number, h: number): Promise<Decoded>;
  /** Whether decoding runs in a Web Worker. */
  readonly worker: boolean;
  /** Stops the worker. */
  destroy(): void;
}

const BITMAP_OPTIONS: ImageBitmapOptions = { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" };

function fromBitmap(bitmap: ImageBitmap, opaque: boolean): Decoded {
  return { source: bitmap, width: bitmap.width, height: bitmap.height, opaque, close: () => bitmap.close() };
}

/**
 * Whether an image file has no transparent pixels, from its first bytes: a JPEG, or a PNG of a
 * color type without alpha and no tRNS chunk before its pixels. Anything else counts as
 * transparent. It is passed to the worker as an argument, so it uses nothing from outside.
 */
export function opaqueFile(b: Uint8Array): boolean {
  if (b[0] === 0xff && b[1] === 0xd8) return true;
  if (b[0] !== 0x89 || b[1] !== 0x50 || b[25] === 4 || b[25] === 6) return false;
  for (let o = 8; o + 8 <= b.length;) {
    const type = String.fromCharCode(b[o + 4]!, b[o + 5]!, b[o + 6]!, b[o + 7]!);
    if (type === "tRNS") return false;
    if (type === "IDAT") return true;
    o += 12 + ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!);
  }
  return false;
}

/**
 * The worker's code. It runs in the worker (as the text of this function), so it uses nothing
 * from outside it. For each `{ id, url, w, h }` it fetches the image, decodes it with
 * `createImageBitmap` (resized to `w` x `h`; where the resize options are refused, decoded at its
 * own size and scaled on an `OffscreenCanvas` when there is one) and sends the bitmap back
 * (transferred, so no copy) with whether the file is opaque. `{ id, error }` on failure; `{ ready, ok }` first, which says whether
 * the worker can decode at all.
 */
function workerMain(opaqueFile: (b: Uint8Array) => boolean): void {
  const scope = self as unknown as {
    onmessage: (e: MessageEvent) => void;
    postMessage(message: unknown, transfer?: Transferable[]): void;
  };
  const ok = typeof createImageBitmap === "function" && typeof XMLHttpRequest === "function";
  // XMLHttpRequest, not fetch: a packaged TV app loads its own files from file: URLs, which fetch
  // refuses (status 0 is a file read).
  const load = (url: string): Promise<ArrayBuffer> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", url);
      xhr.responseType = "arraybuffer";
      xhr.onload = () =>
        (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) && xhr.response
          ? resolve(xhr.response as ArrayBuffer)
          : reject(new Error("HTTP " + xhr.status));
      xhr.onerror = () => reject(new Error("network error"));
      xhr.send();
    });
  scope.postMessage({ ready: true, ok });
  const base: ImageBitmapOptions = { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" };
  const scaled = (blob: Blob, w: number, h: number): Promise<ImageBitmap> => {
    const resize: ImageBitmapOptions = {
      premultiplyAlpha: "premultiply",
      colorSpaceConversion: "none",
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: "medium",
    };
    const fit = (full: ImageBitmap): ImageBitmap => {
      const Offscreen = (self as unknown as { OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas })
        .OffscreenCanvas;
      if (!Offscreen || (full.width === w && full.height === h)) return full;
      const canvas = new Offscreen(w, h);
      const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | null;
      if (!ctx) return full;
      ctx.drawImage(full, 0, 0, w, h);
      full.close();
      return canvas.transferToImageBitmap();
    };
    // Some engines (Chromium 69 on Tizen 5.5) take the resize options and ignore them: the size
    // of the bitmap is checked, not only whether the call worked.
    return createImageBitmap(blob, resize).then(fit, () => createImageBitmap(blob, base).then(fit));
  };
  scope.onmessage = (e: MessageEvent) => {
    const d = e.data as { id: number; url: string; w: number; h: number };
    let opaque = false;
    load(d.url)
      .then((buffer) => {
        opaque = opaqueFile(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 4096)));
        const blob = new Blob([buffer]);
        return d.w > 0 && d.h > 0 ? scaled(blob, d.w, d.h) : createImageBitmap(blob, base);
      })
      .then(
        (bitmap) => scope.postMessage({ id: d.id, bitmap, opaque }, [bitmap]),
        (err) => scope.postMessage({ id: d.id, error: String((err && err.message) || err) }),
      );
  };
}

/** The file at `url` (XMLHttpRequest: it also reads the file: URLs of a packaged TV app). */
function loadFile(url: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", url);
    xhr.responseType = "arraybuffer";
    xhr.onload = () =>
      (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) && xhr.response
        ? resolve(xhr.response as ArrayBuffer)
        : reject(new Error(`Image ${url}: HTTP ${xhr.status}`));
    xhr.onerror = () => reject(new Error(`Image ${url} did not load.`));
    xhr.send();
  });
}

/** Decodes on the main thread's event loop: the file and `createImageBitmap`, else an `<img>`. */
function decodeHere(url: string, w: number, h: number): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    let opaque = false;
    return loadFile(url)
      .then((buffer) => {
        opaque = opaqueFile(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 4096)));
        const blob = new Blob([buffer]);
        if (!(w > 0 && h > 0)) return createImageBitmap(blob, BITMAP_OPTIONS);
        const options: ImageBitmapOptions = {
          premultiplyAlpha: "premultiply",
          colorSpaceConversion: "none",
          resizeWidth: w,
          resizeHeight: h,
          resizeQuality: "medium",
        };
        return createImageBitmap(blob, options).catch(() => createImageBitmap(blob, BITMAP_OPTIONS));
      })
      .then((bitmap) => fromBitmap(bitmap, opaque));
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const done = () =>
        resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, opaque: false, close: () => {} });
      if (typeof img.decode === "function") img.decode().then(done, done);
      else done();
    };
    img.onerror = () => reject(new Error(`Image ${url} did not load.`));
    img.src = url;
  });
}

/**
 * Makes the renderer's image decoder. With `worker` (and where the engine allows a worker made
 * from a `blob:` URL that has `XMLHttpRequest` and `createImageBitmap`), the load, the decode and the
 * resize run in a Web Worker: the main thread only receives the bitmap. Otherwise, or when the
 * worker cannot start (a Content-Security-Policy without `worker-src blob:`), on the main thread.
 */
export function createImageDecoder(worker: boolean): ImageDecoder {
  let w: Worker | null = null;
  let ok: boolean | null = null;
  let ids = 0;
  const waiting = new Map<
    number,
    { url: string; w: number; h: number; resolve(d: Decoded): void; reject(e: Error): void }
  >();
  // Requests made before the worker said whether it can decode.
  const queue: number[] = [];

  const fallBack = () => {
    ok = false;
    if (w) w.terminate();
    w = null;
    waiting.forEach((p, id) => {
      waiting.delete(id);
      decodeHere(p.url, p.w, p.h).then(p.resolve, p.reject);
    });
    queue.length = 0;
  };
  const send = (id: number) => {
    const p = waiting.get(id);
    if (p && w) w.postMessage({ id, url: p.url, w: p.w, h: p.h });
  };

  if (worker && typeof Worker === "function" && typeof Blob === "function" && typeof URL !== "undefined") {
    try {
      const src = URL.createObjectURL(
        new Blob(["(" + workerMain.toString() + ")(" + opaqueFile.toString() + ")"], { type: "text/javascript" }),
      );
      w = new Worker(src);
      URL.revokeObjectURL(src);
      w.onmessage = (e: MessageEvent) => {
        const d = e.data as {
          ready?: boolean;
          ok?: boolean;
          id: number;
          bitmap?: ImageBitmap;
          opaque?: boolean;
          error?: string;
        };
        if (d.ready) {
          if (!d.ok) return fallBack();
          ok = true;
          for (const id of queue) send(id);
          queue.length = 0;
          return;
        }
        const p = waiting.get(d.id);
        if (!p) {
          if (d.bitmap) d.bitmap.close();
          return;
        }
        waiting.delete(d.id);
        if (d.bitmap) p.resolve(fromBitmap(d.bitmap, !!d.opaque));
        else p.reject(new Error(`Image ${p.url}: ${d.error}`));
      };
      w.onerror = (e) => {
        e.preventDefault();
        fallBack();
      };
    } catch {
      w = null;
      ok = false;
    }
  } else ok = false;

  return {
    get worker() {
      return ok !== false && w !== null;
    },
    decode(url, width, height) {
      if (ok === false || !w) return decodeHere(url, width, height);
      // The worker runs at a blob: URL: give it absolute URLs.
      const abs = new URL(url, location.href).href;
      return new Promise((resolve, reject) => {
        const id = ++ids;
        waiting.set(id, { url: abs, w: width, h: height, resolve, reject });
        if (ok) send(id);
        else queue.push(id);
      });
    },
    destroy() {
      if (w) w.terminate();
      w = null;
      ok = false;
      waiting.clear();
    },
  };
}
