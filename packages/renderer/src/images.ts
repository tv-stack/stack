/** A decoded image ready to upload. */
export interface Decoded {
  source: TexImageSource;
  width: number;
  height: number;
  /** Frees the decoded pixels after the upload (an `ImageBitmap`'s `close`). */
  close(): void;
}

/**
 * Decodes an image at `w` x `h` (0: its own size). With `createImageBitmap`, the fetch and the
 * decode (and the resize) run off the main thread; else an `<img>` with `decode()`.
 */
export function decodeImage(url: string, w: number, h: number): Promise<Decoded> {
  if (typeof createImageBitmap === "function" && typeof fetch === "function") {
    return fetch(url, { mode: "cors", credentials: "same-origin" })
      .then((r) => {
        if (!r.ok) throw new Error(`Image ${url}: HTTP ${r.status}`);
        return r.blob();
      })
      .then((blob) => {
        const options: ImageBitmapOptions = { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" };
        if (w > 0 && h > 0) {
          options.resizeWidth = w;
          options.resizeHeight = h;
          options.resizeQuality = "medium";
        }
        return createImageBitmap(blob, options).catch(() => createImageBitmap(blob));
      })
      .then((bitmap) => ({
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      }));
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const done = () => resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} });
      if (typeof img.decode === "function") img.decode().then(done, done);
      else done();
    };
    img.onerror = () => reject(new Error(`Image ${url} did not load.`));
    img.src = url;
  });
}
