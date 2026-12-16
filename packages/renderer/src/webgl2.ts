// @tv-stack/renderer/webgl2: the WebGL2 backend, opt-in (the root entry draws with WebGL1):
//
//   import { createRenderer } from "@tv-stack/renderer";
//   import { webgl2 } from "@tv-stack/renderer/webgl2";
//   const renderer = createRenderer({ backend: webgl2 }); // WebGL1 where WebGL2 is missing
//
// What it does with WebGL2: the quads are instances (one record of 24 words per quad in draw
// order, in an RGBA32UI texture the vertex shader reads with texelFetch), so a batch is one
// drawArraysInstanced of a 4-vertex strip and a moved quad uploads 96 bytes, not 224; the canvas
// size and the 64 layer offsets are one uniform block (one upload when a layer moves, shared by
// every program); the atlases are immutable textures (texStorage2D, R8 for text). There are no
// vertex attributes, so the vertex array object bound once is an empty one.
import {
  FRAGMENTS,
  GLBackend,
  HEAD,
  MAX_LAYERS,
  intersect,
  type Backend,
  type BackendClass,
  type Batch,
  type Scissor,
} from "./gl";
import { INSTANCE_WORDS, Instances, offScreen } from "./instances";

/** Instances per row of the data texture. */
const PER_ROW = 256;
/** Texels (4 words each) per instance. */
const TEXELS = INSTANCE_WORDS / 4;

const VERTEX = `#version 300 es
uniform highp usampler2D u_q;
uniform int u_base;
layout(std140) uniform Frame { vec4 u_res; vec4 u_off[${MAX_LAYERS / 2}]; };
out vec2 v_p;
out vec2 v_hs;
out highp vec2 v_uv;
out vec3 v_params;
out vec4 v_color;
out vec4 v_border;
// The 4 bytes of a word, lowest first, 0 to 1 (unpackUnorm4x8 is GLSL ES 3.10: WebGL2 has not got it).
vec4 unpack(uint w) {
  return vec4(uvec4(w, w >> 8, w >> 16, w >> 24) & 255u) / 255.0;
}
void main() {
  int q = u_base + gl_InstanceID;
  ivec2 c = ivec2((q % ${PER_ROW}) * ${TEXELS}, q / ${PER_ROW});
  vec4 pos = uintBitsToFloat(texelFetch(u_q, c, 0));
  vec4 loc = uintBitsToFloat(texelFetch(u_q, c + ivec2(1, 0), 0));
  vec4 uv = uintBitsToFloat(texelFetch(u_q, c + ivec2(2, 0), 0));
  vec4 sp = uintBitsToFloat(texelFetch(u_q, c + ivec2(3, 0), 0));
  uvec4 t4 = texelFetch(u_q, c + ivec2(4, 0), 0);
  uvec4 cs = texelFetch(u_q, c + ivec2(5, 0), 0);
  bool r = (gl_VertexID & 1) == 1;
  bool b = gl_VertexID >= 2;
  int l = int(uintBitsToFloat(t4.y) + 0.5);
  vec4 o = u_off[l / 2];
  vec2 p = vec2(r ? pos.z : pos.x, b ? pos.w : pos.y) + (l % 2 == 1 ? o.zw : o.xy);
  gl_Position = vec4(p.x / u_res.x * 2.0 - 1.0, 1.0 - p.y / u_res.y * 2.0, 0.0, 1.0);
  v_hs = sp.xy * 0.5;
  v_p = vec2(r ? loc.z : loc.x, b ? loc.w : loc.y) - v_hs;
  v_uv = vec2(r ? uv.z : uv.x, b ? uv.w : uv.y);
  v_params = vec3(sp.zw, uintBitsToFloat(t4.x));
  vec4 k = unpack(cs[gl_VertexID]);
  v_color = vec4(k.rgb * k.a, k.a);
  k = unpack(t4.z);
  v_border = vec4(k.rgb * k.a, k.a);
}`;

// The WebGL1 fragment shaders in GLSL ES 3.00: the same math, text from the red channel of an R8 page.
const fragment = (body: string) =>
  "#version 300 es\n" +
  HEAD.replace(/varying /g, "in ") +
  "out vec4 o;\n" +
  body
    .replace("texture2D(u_t,v_uv).a", "texture(u_t,v_uv).r")
    .replace(/texture2D/g, "texture")
    .replace(/gl_FragColor/g, "o");

/** The WebGL2 resources and calls. */
class GL2Backend implements Backend {
  declare name: string;
  declare canvas: HTMLCanvasElement;
  declare gl: WebGL2RenderingContext;
  declare maxTexture: number;
  declare uintIndices: boolean;
  declare drawCalls: number;
  declare uploadBytes: number;
  declare programs: WebGLProgram[];
  /** Each program's u_base location. */
  declare bases: (WebGLUniformLocation | null)[];
  /** The uniform block: canvas size (and 2 spare floats), then the layer offsets. */
  declare frame: Float32Array;
  declare frameDirty: boolean;
  declare ubo: WebGLBuffer | null;
  declare vao: WebGLVertexArrayObject | null;
  /** The instance records' texture and its rows. */
  declare quads: WebGLTexture | null;
  declare rows: number;
  declare instances: Instances;
  declare current: number;
  /** The texture bound to unit 0. */
  declare bound: WebGLTexture | null;

  constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.name = "webgl2";
    this.canvas = canvas;
    this.gl = gl;
    this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.uintIndices = true;
    this.drawCalls = 0;
    this.uploadBytes = 0;
    this.frame = new Float32Array(4 + MAX_LAYERS * 2);
    this.instances = new Instances();
    this.init();
  }

  /** Makes every GL resource: at start and after a context loss. */
  init(): void {
    const gl = this.gl;
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost())
        throw new Error("Shader: " + gl.getShaderInfoLog(s));
      return s;
    };
    const vertex = shader(gl.VERTEX_SHADER, VERTEX);
    this.programs = [];
    this.bases = [];
    for (const f of FRAGMENTS) {
      const p = gl.createProgram()!;
      gl.attachShader(p, vertex);
      gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fragment(f)));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
        throw new Error("Program: " + gl.getProgramInfoLog(p));
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, "u_t"), 0);
      gl.uniform1i(gl.getUniformLocation(p, "u_q"), 1);
      gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, "Frame"), 0);
      this.programs.push(p);
      this.bases.push(gl.getUniformLocation(p, "u_base"));
    }
    this.current = -1;
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, this.frame.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    this.frame[0] = 0;
    this.frameDirty = true;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.quads = null;
    this.rows = 0;
    // Premultiplied alpha.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
    this.bound = null;
  }

  createTexture(w: number, h: number, alpha: boolean): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    this.bound = t;
    gl.texStorage2D(gl.TEXTURE_2D, 1, alpha ? gl.R8 : gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  deleteTexture(t: WebGLTexture): void {
    this.gl.deleteTexture(t);
    if (this.bound === t) this.bound = null;
  }

  upload(t: WebGLTexture, x: number, y: number, source: TexImageSource, alpha: boolean, bytes: number): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    this.bound = t;
    // Text is drawn white: the red channel of the premultiplied line is its alpha.
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, alpha ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.uploadBytes += bytes;
  }

  uploadVertices(data: Float32Array, _capacity: number, ranges: number[]): void {
    this.instances.update(data, ranges);
  }

  uploadIndices(indices: Uint16Array | Uint32Array, count: number): void {
    this.instances.order(indices, count);
  }

  /** Uploads the instance records that changed. */
  write(): void {
    const inst = this.instances;
    const runs = inst.flush();
    if (!runs.length) return;
    const gl = this.gl;
    const w = inst.words;
    const rows = inst.words.length / INSTANCE_WORDS / PER_ROW;
    if (rows > this.rows) {
      if (this.quads) gl.deleteTexture(this.quads);
      this.quads = gl.createTexture();
      this.rows = rows;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.quads);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, PER_ROW * TEXELS, rows);
      // An integer texture is read with NEAREST only (texelFetch ignores it, but completeness does not).
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.quads);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (let i = 0; i < runs.length; i += 2) {
      let a = runs[i]!;
      const b = runs[i + 1]!;
      while (a < b) {
        const row = Math.floor(a / PER_ROW);
        const end = Math.min(b, (row + 1) * PER_ROW);
        const x = a - row * PER_ROW;
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          x * TEXELS,
          row,
          (end - a) * TEXELS,
          1,
          gl.RGBA_INTEGER,
          gl.UNSIGNED_INT,
          w.subarray(a * INSTANCE_WORDS, end * INSTANCE_WORDS),
        );
        this.uploadBytes += (end - a) * INSTANCE_WORDS * 4;
        a = end;
      }
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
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

  draw(
    batches: Batch[],
    count: number,
    clear: [number, number, number, number],
    _uint: boolean,
    damage: Scissor | null,
  ): void {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const f = this.frame;
    this.write();
    gl.viewport(0, 0, w, h);
    if (f[0] !== w || f[1] !== h) {
      f[0] = w;
      f[1] = h;
      this.frameDirty = true;
    }
    if (this.frameDirty) {
      this.frameDirty = false;
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, f);
      this.uploadBytes += f.byteLength;
    }
    if (damage) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(damage.x, h - damage.y - damage.h, damage.w, damage.h);
    } else gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(clear[0], clear[1], clear[2], clear[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let scissorOn = !!damage;
    for (let i = 0; i < count; i++) {
      const b = batches[i]!;
      if (offScreen(b, f, 4, w, h)) continue;
      if (b.program !== this.current) {
        this.current = b.program;
        gl.useProgram(this.programs[b.program]!);
      }
      if (b.texture && this.bound !== b.texture) {
        gl.bindTexture(gl.TEXTURE_2D, b.texture);
        this.bound = b.texture;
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
      gl.uniform1i(this.bases[b.program]!, b.start / 6);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count / 6);
      this.drawCalls++;
    }
  }
}

/**
 * The WebGL2 backend, for `createRenderer({ backend: webgl2 })`. Where the canvas has no WebGL2
 * context it gives the WebGL1 backend; where WebGL2 is there but its shaders do not build, it warns
 * and gives the WebGL1 backend on the WebGL2 context (its name is then `"webgl"`).
 */
export const webgl2 = function (canvas: HTMLCanvasElement, attributes: WebGLContextAttributes): Backend {
  const gl = canvas.getContext("webgl2", attributes);
  if (gl)
    try {
      return new GL2Backend(canvas, gl);
    } catch (e) {
      console.warn("The WebGL2 backend cannot start, drawing with the WebGL1 one.", e);
    }
  return new GLBackend(canvas, attributes, !!gl);
} as unknown as BackendClass;
