// The quads as instances in draw order, for the WebGL2 and WebGPU backends (not imported by the
// root entry). The renderer keeps 4 vertices per quad in slot order and an index buffer in draw
// order; an instanced backend draws each batch as one run of instances, so it keeps one record
// per quad in the order the index buffer gives, and rewrites only the records of quads that
// changed.
import { QUAD_FLOATS, VERTEX_FLOATS, type Backend, type Batch, type GLBackend } from "./gl";

/**
 * 32-bit words per instance: the corners (x0, y0, x1, y1), the local corners, the texture
 * corners, size and radius and border width, blur and layer, the border color, a spare word,
 * then the colors of the 4 corners (top left, top right, bottom left, bottom right). Every word is
 * copied bit for bit from the vertices, so the picture is the same as the WebGL1 backend's.
 */
export const INSTANCE_WORDS = 24;
/** Bytes per instance. */
export const INSTANCE_BYTES = INSTANCE_WORDS * 4;

// Word offsets of vertex 0 and vertex 3 of a quad (top left and bottom right).
const V3 = VERTEX_FLOATS * 3;

/**
 * Instance records in draw order, made from the renderer's vertices. The renderer gives a new
 * draw order before the vertices it needs, so nothing is written until `flush`, at the draw.
 */
export class Instances {
  /** The records; `count` of them are used. */
  declare words: Uint32Array<ArrayBuffer>;
  declare count: number;
  /** Each slot's place in the draw order (-1: not drawn). */
  declare place: Int32Array;
  declare data: Float32Array;
  /** The index buffer of a draw order not written yet, or `null`. */
  declare indices: Uint16Array | Uint32Array | null;
  /** Records to write at the next `flush` (slots' places), when the order is the same. */
  declare changed: number[];

  constructor() {
    this.words = new Uint32Array(256 * INSTANCE_WORDS);
    this.count = 0;
    this.place = new Int32Array(1024).fill(-1);
    this.data = new Float32Array(0);
    this.indices = null;
    this.changed = [];
  }

  /** A new draw order: the index buffer, 6 indices per quad. */
  order(indices: Uint16Array | Uint32Array, count: number): void {
    this.indices = indices;
    this.count = count / 6;
  }

  /** The vertices, with the slots that changed in `ranges` ([from, to) pairs). */
  update(data: Float32Array, ranges: number[]): void {
    this.data = data;
    if (this.indices) return; // Every record is written at the next flush.
    const place = this.place;
    for (let r = 0; r < ranges.length; r += 2)
      for (let slot = ranges[r]!; slot < ranges[r + 1]!; slot++)
        if (slot < place.length && place[slot]! >= 0) this.changed.push(place[slot]!, slot);
  }

  /**
   * Writes the records that changed since the last call (all of them after a new order) and
   * returns them as [from, to) pairs, near ones merged. `words` may be a new, bigger array after it.
   */
  flush(): number[] {
    const { data, indices, changed, count } = this;
    this.changed = [];
    const u = new Uint32Array(data.buffer, data.byteOffset, data.length);
    if (!indices) {
      const places: number[] = [];
      for (let i = 0; i < changed.length; i += 2) {
        this.write(u, changed[i + 1]!, changed[i]!);
        places.push(changed[i]!);
      }
      return merge(places);
    }
    this.indices = null;
    const slots = data.length / QUAD_FLOATS;
    if (this.place.length < slots) this.place = new Int32Array(slots);
    this.place.fill(-1);
    let size = this.words.length;
    while (size < count * INSTANCE_WORDS) size *= 2;
    if (size > this.words.length) this.words = new Uint32Array(size);
    for (let i = 0; i < count; i++) {
      const slot = indices[i * 6]! >> 2;
      this.place[slot] = i;
      this.write(u, slot, i);
    }
    return count ? [0, count] : [];
  }

  /** Copies slot `slot`'s quad into record `i`. */
  write(u: Uint32Array, slot: number, i: number): void {
    const o = slot * QUAD_FLOATS;
    const w = this.words;
    const k = i * INSTANCE_WORDS;
    w[k] = u[o]!;
    w[k + 1] = u[o + 1]!;
    w[k + 2] = u[o + V3]!;
    w[k + 3] = u[o + V3 + 1]!;
    w[k + 4] = u[o + 2]!;
    w[k + 5] = u[o + 3]!;
    w[k + 6] = u[o + V3 + 2]!;
    w[k + 7] = u[o + V3 + 3]!;
    w[k + 8] = u[o + 6]!;
    w[k + 9] = u[o + 7]!;
    w[k + 10] = u[o + V3 + 6]!;
    w[k + 11] = u[o + V3 + 7]!;
    w[k + 12] = u[o + 4]!;
    w[k + 13] = u[o + 5]!;
    w[k + 14] = u[o + 8]!;
    w[k + 15] = u[o + 9]!;
    w[k + 16] = u[o + 10]!;
    w[k + 17] = u[o + 11]!;
    w[k + 18] = u[o + 13]!;
    w[k + 19] = 0;
    w[k + 20] = u[o + 12]!;
    w[k + 21] = u[o + VERTEX_FLOATS + 12]!;
    w[k + 22] = u[o + VERTEX_FLOATS * 2 + 12]!;
    w[k + 23] = u[o + V3 + 12]!;
  }
}

/** Sorted [from, to) runs of the numbers in `xs`, runs less than 16 apart merged. */
export function merge(xs: number[]): number[] {
  if (!xs.length) return xs;
  xs.sort((p, q) => p - q);
  const out: number[] = [];
  let a = xs[0]!;
  let b = a + 1;
  for (let i = 1; i < xs.length; i++) {
    const x = xs[i]!;
    if (x <= b + 16) b = Math.max(b, x + 1);
    else {
      out.push(a, b);
      a = x;
      b = x + 1;
    }
  }
  out.push(a, b);
  return out;
}

/** Whether all of a batch is off a canvas of `w` x `h`, with the layers' `offsets` (a rail scrolled away in a layer). */
export function offScreen(b: Batch, offsets: Float32Array, at: number, w: number, h: number): boolean {
  const x = offsets[at + b.layer * 2]!;
  const y = offsets[at + b.layer * 2 + 1]!;
  const box = b.box;
  return box[0]! + x >= w || box[2]! + x <= 0 || box[1]! + y >= h || box[3]! + y <= 0;
}

/** The name of the API a backend draws with: `"webgl"`, `"webgl2"` or `"webgpu"`. */
export function nameOf(b: Backend): string {
  return b.name || ((b as GLBackend).webgl2 ? "webgl2" : "webgl");
}
