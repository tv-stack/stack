// The quads as instances in draw order, for the WebGL2 and WebGPU backends (not imported by the
// root entry). The renderer keeps 4 vertices per quad in slot order and an index buffer in draw
// order; an instanced backend draws each batch as one run of instances, so it keeps one record
// per quad in the order the index buffer gives, and rewrites only the records of quads that
// changed.
import { QUAD_FLOATS, VERTEX_FLOATS } from "./gl";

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

/** Instance records in draw order, made from the renderer's vertices. */
export class Instances {
  /** The records; `count` of them are used. */
  declare words: Uint32Array;
  declare count: number;
  /** Each slot's place in the draw order (-1: not drawn). */
  declare place: Int32Array;

  constructor() {
    this.words = new Uint32Array(256 * INSTANCE_WORDS);
    this.count = 0;
    this.place = new Int32Array(1024).fill(-1);
  }

  /**
   * Takes the new draw order from the index buffer and writes every record. Returns `true` when
   * the records array grew (the backend makes its buffer again).
   */
  order(indices: Uint16Array | Uint32Array, count: number, data: Float32Array): boolean {
    const n = count / 6;
    const slots = data.length / QUAD_FLOATS;
    if (this.place.length < slots) this.place = new Int32Array(slots);
    this.place.fill(-1);
    let grew = false;
    if (this.words.length < n * INSTANCE_WORDS) {
      let size = this.words.length;
      while (size < n * INSTANCE_WORDS) size *= 2;
      this.words = new Uint32Array(size);
      grew = true;
    }
    const u = new Uint32Array(data.buffer, data.byteOffset, data.length);
    for (let i = 0; i < n; i++) {
      const slot = indices[i * 6]! >> 2;
      this.place[slot] = i;
      this.write(u, slot, i);
    }
    this.count = n;
    return grew;
  }

  /**
   * Rewrites the records of the slots in `ranges` ([from, to) pairs) that are drawn. Returns the
   * changed records as [from, to) pairs, near ones merged.
   */
  update(data: Float32Array, ranges: number[]): number[] {
    const u = new Uint32Array(data.buffer, data.byteOffset, data.length);
    const places: number[] = [];
    const place = this.place;
    for (let r = 0; r < ranges.length; r += 2)
      for (let slot = ranges[r]!; slot < ranges[r + 1]!; slot++) {
        const i = slot < place.length ? place[slot]! : -1;
        if (i < 0) continue;
        this.write(u, slot, i);
        places.push(i);
      }
    return merge(places);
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
