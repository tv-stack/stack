import type { GLBackend } from "./gl";
import { DIRTY_VISUAL, type Node } from "./node";

/** Pixel sources a {@link DynamicTexture} uploads directly to WebGL without URL loading or probing. */
export type DynamicTextureSource =
  HTMLCanvasElement | OffscreenCanvas | ImageBitmap | HTMLVideoElement | HTMLImageElement;

/** Internal bridge implemented by the renderer for dynamic texture GL operations. */
export interface DynamicTextureHost {
  gl: GLBackend;
  markDirty(tex: DynamicTexture): void;
  onBytes(delta: number): void;
  onDetach(tex: DynamicTexture): void;
}

interface SourceLike {
  videoWidth?: number;
  videoHeight?: number;
  readyState?: number;
  naturalWidth?: number;
  naturalHeight?: number;
  complete?: boolean;
  width?: number;
  height?: number;
}

// Reusable scratch pair so reading dimensions allocates nothing on 60 fps updates.
const tmpDims: [number, number] = [0, 0];

function sourceDims(source: DynamicTextureSource, out: [number, number]): boolean {
  const v = source as unknown as SourceLike;
  let w: number;
  let h: number;
  if (v.videoWidth !== undefined) {
    if (v.readyState !== undefined && v.readyState < 2) return false;
    w = v.videoWidth;
    h = v.videoHeight || 0;
  } else if (v.naturalWidth !== undefined) {
    if (v.complete === false) return false;
    w = v.naturalWidth;
    h = v.naturalHeight || 0;
  } else {
    w = v.width || 0;
    h = v.height || 0;
  }
  if (w > 0 && h > 0) {
    out[0] = w;
    out[1] = h;
    return true;
  }
  return false;
}

/**
 * A live WebGL1 texture backed by a local pixel source (`HTMLCanvasElement`, `OffscreenCanvas`,
 * `ImageBitmap`, `HTMLVideoElement` or `HTMLImageElement`). Bind it to one or more nodes via
 * `node.texture = tex` and call `tex.update()` (or `tex.invalidate()`) whenever the source's pixels
 * change: same-size frames upload in place with `texSubImage2D` without rebuilding the draw order
 * or rewriting node quads. The WebGL texture is deleted automatically when the last attached node
 * leaves the tree, when `tex.source` is set to `null`, or when `tex.destroy()` or
 * `renderer.destroy()` is called.
 */
export class DynamicTexture {
  declare _source: DynamicTextureSource | null;
  declare _uploadedSource: DynamicTextureSource | null;
  declare _width: number;
  declare _height: number;
  declare _bytes: number;
  declare _destroyed: boolean;
  declare _dirty: boolean;
  declare _glTexture: WebGLTexture | null;
  declare _host: DynamicTextureHost | null;
  declare _users: Set<Node>;

  constructor(source: DynamicTextureSource | null = null) {
    this._source = source === undefined ? null : source;
    this._uploadedSource = null;
    this._width = 0;
    this._height = 0;
    this._bytes = 0;
    this._destroyed = false;
    this._dirty = this._source !== null;
    this._glTexture = null;
    this._host = null;
    this._users = new Set();
  }

  /** Current pixel source (`null` draws nothing and frees the GPU texture). */
  get source(): DynamicTextureSource | null {
    return this._source;
  }
  set source(v: DynamicTextureSource | null) {
    const next = v === undefined ? null : v;
    if (next === null && this._source === null) return;
    this.update(next);
  }

  /** Width of the uploaded WebGL texture in pixels (0 when none is uploaded). */
  get width(): number {
    return this._width;
  }

  /** Height of the uploaded WebGL texture in pixels (0 when none is uploaded). */
  get height(): number {
    return this._height;
  }

  /** Whether {@link destroy} has been called. */
  get destroyed(): boolean {
    return this._destroyed;
  }

  /**
   * Marks the texture dirty so its pixels upload on the next frame. Pass `source` to replace the
   * pixel source at the same time (or `null` to clear it and release its GPU memory). When the
   * dimensions are unchanged, pixels upload in place via `texSubImage2D` with no draw-order rebuild.
   */
  update(source?: DynamicTextureSource | null): void {
    if (this._destroyed) return;
    if (source !== undefined) this._source = source;
    this._dirty = true;
    if (this._host) this._host.markDirty(this);
  }

  /** Marks the current source's pixels dirty for upload on the next frame. */
  invalidate(): void {
    this.update();
  }

  /** Deletes the WebGL texture and detaches every node using it. */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._source = null;
    this._dirty = false;
    this._releaseGl();
    if (this._host) this._host.onDetach(this);
    this._host = null;
    if (this._users.size) {
      this._users.forEach((n) => {
        n.mark(DIRTY_VISUAL);
        if (n.owner) n.owner.invalidateDisplay();
      });
      this._users.clear();
    }
  }

  /** @internal */
  _releaseGl(): void {
    if (this._glTexture !== null) {
      if (this._host) this._host.gl.deleteTexture(this._glTexture);
      this._glTexture = null;
    }
    this._uploadedSource = null;
    if (this._bytes) {
      if (this._host) this._host.onBytes(-this._bytes);
      this._bytes = 0;
    }
    this._width = 0;
    this._height = 0;
  }

  /** @internal */
  _attach(host: DynamicTextureHost, node: Node): void {
    if (this._destroyed) return;
    if (this._host && this._host !== host) {
      this._releaseGl();
      this._host.onDetach(this);
    }
    this._host = host;
    this._users.add(node);
    if (this._dirty || (this._source !== null && this._glTexture === null)) {
      this._dirty = true;
      host.markDirty(this);
    }
  }

  /** @internal */
  _detach(node: Node): void {
    this._users.delete(node);
    if (!this._users.size) {
      this._releaseGl();
      if (this._host) this._host.onDetach(this);
      this._host = null;
    }
  }

  /** @internal Called on WebGL context restore (`keepHost: true`) or `renderer.destroy()` (`keepHost: false`). */
  _lost(keepHost: boolean): void {
    if (this._glTexture !== null) {
      if (!keepHost && this._host) this._host.gl.deleteTexture(this._glTexture);
      this._glTexture = null;
    }
    this._uploadedSource = null;
    if (this._bytes) {
      if (this._host) this._host.onBytes(-this._bytes);
      this._bytes = 0;
    }
    this._width = 0;
    this._height = 0;
    if (keepHost) {
      if (this._source !== null) {
        this._dirty = true;
        if (this._host) this._host.markDirty(this);
      }
    } else {
      this._host = null;
      this._users.clear();
    }
  }

  /**
   * @internal Uploads dirty pixels to WebGL.
   * Returns 0 (no change / unready), 1 (in-place pixel update), or 2 (created, resized, or cleared).
   */
  _sync(): number {
    this._dirty = false;
    const host = this._host;
    if (this._destroyed || !host || !this._users.size) return 0;
    const src = this._source;
    if (src === null) {
      if (this._glTexture === null) return 0;
      this._releaseGl();
      return 2;
    }
    if (!sourceDims(src, tmpDims)) {
      // Switched to a different source that is not ready yet: clear the previous source's pixels.
      if (this._glTexture !== null && this._uploadedSource !== src) {
        this._releaseGl();
        return 2;
      }
      return 0;
    }
    const w = tmpDims[0];
    const h = tmpDims[1];
    const bytes = w * h * 4;
    if (this._glTexture !== null && this._width === w && this._height === h) {
      host.gl.upload(this._glTexture, 0, 0, src, false, bytes);
      this._uploadedSource = src;
      return 1;
    }
    if (this._glTexture === null) this._glTexture = host.gl.createTexture(0, 0, false);
    host.gl.uploadImage(this._glTexture, src, bytes);
    const delta = bytes - this._bytes;
    this._bytes = bytes;
    if (delta) host.onBytes(delta);
    this._width = w;
    this._height = h;
    this._uploadedSource = src;
    return 2;
  }
}

/** Creates a {@link DynamicTexture} for live canvas, bitmap, or video pixel sources. */
export function createDynamicTexture(source?: DynamicTextureSource | null): DynamicTexture {
  return new DynamicTexture(source);
}
