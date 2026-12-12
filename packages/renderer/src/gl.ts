// The WebGL backend: one program (the uber-shader) for every quad, one vertex buffer of all quads
// in slot order, one index buffer in draw order.

/** Floats per vertex: pos 2, local 2, size 2, uv 2, params 4, then the color and the border color as 4 bytes each. */
export const VERTEX_FLOATS = 14;
/** Bytes per vertex. */
export const VERTEX_BYTES = VERTEX_FLOATS * 4;
/** Floats per quad (4 vertices). */
export const QUAD_FLOATS = VERTEX_FLOATS * 4;

/**
 * Quad kinds, in `params.w` as `layer * 256 + kind * 16 + texture unit`: the vertex shader adds
 * its layer's offset to the position (see {@link MAX_LAYERS}).
 */
export const KIND_BOX = 0;
export const KIND_IMAGE = 1;
export const KIND_TEXT = 2;
export const KIND_SHADOW = 3;

/** How many texture units a batch may use. */
export const MAX_UNITS = 8;

/**
 * Translate layers: offsets the vertex shader adds to the quads of a layer, so moving a layer
 * moves everything in it with one uniform. Layer 0 is the screen (offset 0). 64 offsets fit the
 * 128 vertex uniform vectors every WebGL1 GPU has.
 */
export const MAX_LAYERS = 64;

const VERTEX = `
attribute vec2 a_pos;
attribute vec2 a_local;
attribute vec2 a_size;
attribute vec2 a_uv;
attribute vec4 a_params;
attribute vec4 a_color;
attribute vec4 a_border;
uniform vec2 u_res;
uniform vec2 u_offset[${MAX_LAYERS}];
varying vec2 v_local;
varying vec2 v_size;
varying vec2 v_uv;
varying vec4 v_params;
varying vec4 v_color;
varying vec4 v_border;
void main() {
  float layer = floor(a_params.w / 256.0 + 0.001);
  vec2 pos = a_pos + u_offset[int(layer)];
  gl_Position = vec4(pos.x / u_res.x * 2.0 - 1.0, 1.0 - pos.y / u_res.y * 2.0, 0.0, 1.0);
  v_local = a_local;
  v_size = a_size;
  v_uv = a_uv;
  v_params = vec4(a_params.xyz, a_params.w - layer * 256.0);
  v_color = vec4(a_color.rgb * a_color.a, a_color.a);
  v_border = vec4(a_border.rgb * a_border.a, a_border.a);
}`;

// mediump: on TV GPUs (Mali) highp fragment math runs at half speed, and the whole screen goes
// through this shader each frame (on a 2020 Tizen TV, with the branch below, a 1080p frame of the
// benchmark went from 32 ms to 20 ms, the time of a frame that only samples a texture). The
// texture coordinates stay highp where the GPU has it: in mediump they would be off by up to a
// texel at the far side of a 2048 atlas page.
// The distance to the edge is computed only for quads that need it (a radius, a border, a
// shadow): the others cover their pixels whole, and most of the screen's pixels are theirs
// (backgrounds, the hero image). In mediump it would also be off by up to a pixel on quads wider
// than 1024 px. One branch per quad, with no early return (an early return cost more than it
// saved on the TV's GPU).
const FRAGMENT = `
precision mediump float;
#ifdef GL_FRAGMENT_PRECISION_HIGH
#define UV_PRECISION highp
#else
#define UV_PRECISION mediump
#endif
uniform sampler2D u_t0;
uniform sampler2D u_t1;
uniform sampler2D u_t2;
uniform sampler2D u_t3;
uniform sampler2D u_t4;
uniform sampler2D u_t5;
uniform sampler2D u_t6;
uniform sampler2D u_t7;
varying vec2 v_local;
varying vec2 v_size;
varying UV_PRECISION vec2 v_uv;
varying vec4 v_params;
varying vec4 v_color;
varying vec4 v_border;
vec4 sampleUnit(float u, vec2 uv) {
  if (u < 0.5) return texture2D(u_t0, uv);
  if (u < 1.5) return texture2D(u_t1, uv);
  if (u < 2.5) return texture2D(u_t2, uv);
  if (u < 3.5) return texture2D(u_t3, uv);
  if (u < 4.5) return texture2D(u_t4, uv);
  if (u < 5.5) return texture2D(u_t5, uv);
  if (u < 6.5) return texture2D(u_t6, uv);
  return texture2D(u_t7, uv);
}
void main() {
  float kind = floor(v_params.w / 16.0 + 0.01);
  float unit = v_params.w - kind * 16.0;
  vec4 c = v_color;
  if (kind > 0.5 && kind < 2.5) {
    vec4 t = sampleUnit(unit, v_uv);
    c = c * (kind > 1.5 ? vec4(t.a) : t);
  }
  if (v_params.x + v_params.y + step(2.5, kind) > 0.0) {
    vec2 hs = v_size * 0.5;
    vec2 p = v_local - hs;
    float r = min(v_params.x, min(hs.x, hs.y));
    vec2 q = abs(p) - hs + r;
    float d = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
    float bw = v_params.y;
    if (bw > 0.0) c = mix(c, v_border, clamp(d + bw + 0.5, 0.0, 1.0));
    float blur = max(v_params.z, 0.5);
    c = c * (kind > 2.5 ? 1.0 - smoothstep(-blur, blur, d) : clamp(0.5 - d, 0.0, 1.0));
  }
  gl_FragColor = c;
}`;

/** A scissor rect in canvas pixels, top-left origin. */
export interface Scissor {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A run of quads drawn by one draw call. */
export interface Batch {
  /** First index (6 per quad). */
  start: number;
  /** Number of indices. */
  count: number;
  /** The texture of each unit, or `null`. */
  textures: (WebGLTexture | null)[];
  scissor: Scissor | null;
}

/** The WebGL resources and calls. */
export class GLBackend {
  declare gl: WebGLRenderingContext;
  declare canvas: HTMLCanvasElement;
  declare program: WebGLProgram | null;
  declare vbo: WebGLBuffer | null;
  declare ibo: WebGLBuffer | null;
  declare white: WebGLTexture | null;
  declare uRes: WebGLUniformLocation | null;
  declare uOffset: WebGLUniformLocation | null;
  declare vboBytes: number;
  declare iboBytes: number;
  /** 32-bit indices (OES_element_index_uint or WebGL2). */
  declare uintIndices: boolean;
  declare webgl2: boolean;
  /** Textures bound to each unit, to skip redundant binds. */
  declare bound: (WebGLTexture | null)[];
  declare drawCalls: number;
  declare uploadBytes: number;

  constructor(canvas: HTMLCanvasElement, attributes: WebGLContextAttributes, webgl2: boolean) {
    this.canvas = canvas;
    let gl: WebGLRenderingContext | null = null;
    if (webgl2) gl = canvas.getContext("webgl2", attributes) as WebGLRenderingContext | null;
    this.webgl2 = !!gl;
    if (!gl)
      gl = (canvas.getContext("webgl", attributes) ||
        canvas.getContext("experimental-webgl", attributes)) as WebGLRenderingContext | null;
    if (!gl) throw new Error("WebGL is not available.");
    this.gl = gl;
    this.program = null;
    this.vbo = null;
    this.ibo = null;
    this.white = null;
    this.uRes = null;
    this.uOffset = null;
    this.vboBytes = 0;
    this.iboBytes = 0;
    this.uintIndices = false;
    this.bound = [];
    this.drawCalls = 0;
    this.uploadBytes = 0;
    this.init();
  }

  /** Makes every GL resource: at start and after a context loss. */
  init(): void {
    const gl = this.gl;
    this.uintIndices = this.webgl2 || !!gl.getExtension("OES_element_index_uint");
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error("Shader: " + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    const names = ["a_pos", "a_local", "a_size", "a_uv", "a_params", "a_color", "a_border"];
    names.forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error("Program: " + gl.getProgramInfoLog(p));
    gl.useProgram(p);
    this.program = p;
    this.uRes = gl.getUniformLocation(p, "u_res");
    this.uOffset = gl.getUniformLocation(p, "u_offset");
    for (let u = 0; u < MAX_UNITS; u++) gl.uniform1i(gl.getUniformLocation(p, "u_t" + u), u);

    this.vbo = gl.createBuffer();
    this.ibo = gl.createBuffer();
    this.vboBytes = 0;
    this.iboBytes = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ibo);
    // The attributes never change: one program, one buffer.
    const f = 4;
    const layout: [number, number, number, boolean][] = [
      [2, gl.FLOAT, 0, false],
      [2, gl.FLOAT, 2 * f, false],
      [2, gl.FLOAT, 4 * f, false],
      [2, gl.FLOAT, 6 * f, false],
      [4, gl.FLOAT, 8 * f, false],
      [4, gl.UNSIGNED_BYTE, 12 * f, true],
      [4, gl.UNSIGNED_BYTE, 13 * f, true],
    ];
    layout.forEach(([size, type, offset, norm], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, norm, VERTEX_BYTES, offset);
    });
    // Premultiplied alpha.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

    this.white = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    this.bound = [];
    for (let u = 0; u < MAX_UNITS; u++) {
      gl.activeTexture(gl.TEXTURE0 + u);
      gl.bindTexture(gl.TEXTURE_2D, this.white);
      this.bound.push(this.white);
    }
  }

  /** A texture of `w` x `h`: RGBA, or one alpha byte per texel (text). Not filled. */
  createTexture(w: number, h: number, alpha: boolean): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    this.bound[0] = t;
    const format = alpha ? gl.ALPHA : gl.RGBA;
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, format, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  deleteTexture(t: WebGLTexture): void {
    this.gl.deleteTexture(t);
    for (let u = 0; u < this.bound.length; u++) if (this.bound[u] === t) this.bound[u] = null;
  }

  /** Copies an image, bitmap or canvas into a texture at `x`, `y`. */
  upload(t: WebGLTexture, x: number, y: number, source: TexImageSource, alpha: boolean, bytes: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    this.bound[0] = t;
    const format = alpha ? gl.ALPHA : gl.RGBA;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, format, gl.UNSIGNED_BYTE, source);
    this.uploadBytes += bytes;
  }

  /** Uploads quads `from` to `to` (exclusive) of `data`, growing the buffer to `capacity` quads. */
  uploadVertices(data: Float32Array, capacity: number, ranges: number[]): void {
    const gl = this.gl;
    const bytes = capacity * QUAD_FLOATS * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (bytes !== this.vboBytes) {
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      this.vboBytes = bytes;
      this.uploadBytes += bytes;
      return;
    }
    for (let i = 0; i < ranges.length; i += 2) {
      const a = ranges[i]! * QUAD_FLOATS;
      const b = ranges[i + 1]! * QUAD_FLOATS;
      gl.bufferSubData(gl.ARRAY_BUFFER, a * 4, data.subarray(a, b));
      this.uploadBytes += (b - a) * 4;
    }
  }

  uploadIndices(indices: Uint16Array | Uint32Array, count: number): void {
    const gl = this.gl;
    const view = indices.subarray(0, count);
    const bytes = indices.byteLength;
    if (bytes !== this.iboBytes) {
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);
      this.iboBytes = bytes;
    } else gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, view);
    this.uploadBytes += view.byteLength;
  }

  /** Sets the layers' offsets (x, y pairs in canvas pixels, layer 0 first). */
  setOffsets(offsets: Float32Array): void {
    this.gl.uniform2fv(this.uOffset, offsets);
  }

  /** Clears and draws the batches; with `damage`, only inside it. */
  draw(
    batches: Batch[],
    count: number,
    clear: [number, number, number, number],
    uint: boolean,
    damage: Scissor | null,
  ): void {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(this.uRes, w, h);
    if (damage) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(damage.x, h - damage.y - damage.h, damage.w, damage.h);
    } else gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(clear[0], clear[1], clear[2], clear[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let scissorOn = !!damage;
    const type = uint ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    const size = uint ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const b = batches[i]!;
      for (let u = 0; u < MAX_UNITS; u++) {
        const t = b.textures[u];
        if (t && this.bound[u] !== t) {
          gl.activeTexture(gl.TEXTURE0 + u);
          gl.bindTexture(gl.TEXTURE_2D, t);
          this.bound[u] = t;
        }
      }
      let s = b.scissor;
      if (damage) s = s ? intersect(s, damage) : damage;
      if (s) {
        if (s.w <= 0 || s.h <= 0) continue;
        if (!scissorOn) gl.enable(gl.SCISSOR_TEST);
        scissorOn = true;
        gl.scissor(s.x, h - s.y - s.h, s.w, s.h);
      } else if (scissorOn) {
        gl.disable(gl.SCISSOR_TEST);
        scissorOn = false;
      }
      gl.drawElements(gl.TRIANGLES, b.count, type, b.start * size);
      this.drawCalls++;
    }
  }
}

/** The overlap of two rects (zero size when they do not overlap). */
export function intersect(a: Scissor, b: Scissor): Scissor {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w);
  const bt = Math.min(a.y + a.h, b.y + b.h);
  return { x, y, w: Math.max(0, r - x), h: Math.max(0, bt - y) };
}
