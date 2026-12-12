/** One laid-out line of a text node. */
export interface TextLine {
  text: string;
  /** Width in stage pixels. */
  width: number;
  /** Offset of the line in the node (the alignment), in stage pixels. */
  x: number;
  y: number;
}

/** A text node's lines and size, from {@link layoutText}. */
export interface TextLayout {
  lines: TextLine[];
  width: number;
  height: number;
  lineHeight: number;
  /** The CSS font of the lines. */
  font: string;
}

/** The style {@link layoutText} reads. */
export interface TextStyle {
  fontSize: number;
  fontFamily: string;
  fontWeight: string;
  /** 0: 1.2 times the font size. */
  lineHeight: number;
  /** 0: no limit. */
  maxLines: number;
  /** 0: no wrapping. */
  maxWidth: number;
  align: "left" | "center" | "right";
}

/** Measures a string's width in pixels in a CSS font. */
export type MeasureFn = (text: string, font: string) => number;

/** The CSS font string of a style. */
export function cssFont(style: Pick<TextStyle, "fontSize" | "fontFamily" | "fontWeight">): string {
  return `${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
}

const ELLIPSIS = "…";

/**
 * Splits text into lines: on new lines, and at spaces to fit `maxWidth`; at most `maxLines`, the
 * last cut one ending with an ellipsis. Sync: the measure function is Canvas2D's `measureText`
 * (cached) in the browser.
 */
export function layoutText(text: string, style: TextStyle, measure: MeasureFn): TextLayout {
  const font = cssFont(style);
  const lineHeight = style.lineHeight || Math.round(style.fontSize * 1.2);
  const max = style.maxWidth > 0 ? style.maxWidth : Infinity;
  const maxLines = style.maxLines > 0 ? style.maxLines : Infinity;
  const out: string[] = [];
  let cut = false;
  const paragraphs = text.split("\n");
  outer: for (let p = 0; p < paragraphs.length; p++) {
    const words = paragraphs[p]!.split(" ");
    let line = "";
    for (let i = 0; i < words.length; i++) {
      const word = words[i]!;
      const next = line ? line + " " + word : word;
      if (line && measure(next, font) > max) {
        out.push(line);
        if (out.length >= maxLines) {
          cut = true;
          break outer;
        }
        line = word;
      } else line = next;
    }
    out.push(line);
    if (out.length >= maxLines && p < paragraphs.length - 1) {
      cut = true;
      break;
    }
  }
  if (cut || (out.length && measure(out[out.length - 1]!, font) > max)) {
    // The last line ends with an ellipsis, cut to fit.
    let last = out[out.length - 1]!;
    while (last && measure(last + ELLIPSIS, font) > max) last = last.slice(0, -1);
    out[out.length - 1] = last.replace(/\s+$/, "") + ELLIPSIS;
  }
  let width = 0;
  const widths = out.map((l) => {
    const w = measure(l, font);
    width = Math.max(width, w);
    return w;
  });
  const box = style.maxWidth > 0 ? style.maxWidth : width;
  const lines = out.map((l, i) => ({
    text: l,
    width: widths[i]!,
    x: style.align === "center" ? (box - widths[i]!) / 2 : style.align === "right" ? box - widths[i]! : 0,
    y: i * lineHeight,
  }));
  return { lines, width: Math.ceil(width), height: lines.length * lineHeight, lineHeight, font };
}

/**
 * Canvas2D text: a cached `measureText`, and lines drawn white on a canvas whose alpha becomes an
 * alpha atlas entry.
 */
export class CanvasText {
  declare canvas: HTMLCanvasElement | undefined;
  declare ctx: CanvasRenderingContext2D | undefined;
  declare widths: Map<string, number>;
  declare measure: MeasureFn;

  constructor() {
    this.canvas = undefined;
    this.ctx = undefined;
    this.widths = new Map();
    this.measure = (text, font) => {
      const key = font + "\u0001" + text;
      let w = this.widths.get(key);
      if (w === undefined) {
        const ctx = this.context();
        if (!ctx) return text.length * 10;
        if (ctx.font !== font) ctx.font = font;
        w = ctx.measureText(text).width;
        if (this.widths.size > 20000) this.widths.clear();
        this.widths.set(key, w);
      }
      return w;
    };
  }

  context(): CanvasRenderingContext2D | undefined {
    if (!this.ctx && typeof document !== "undefined") {
      this.canvas = document.createElement("canvas");
      this.canvas.width = 2;
      this.canvas.height = 2;
      this.ctx = this.canvas.getContext("2d") || undefined;
    }
    return this.ctx;
  }

  /**
   * Draws one line at `ratio` (canvas pixels per stage pixel) on a canvas of exactly its size.
   */
  raster(text: string, font: string, fontSize: number, lineHeight: number, ratio: number) {
    const ctx = this.context()!;
    const canvas = this.canvas!;
    const w = Math.max(1, Math.ceil(this.measure(text, font) * ratio) + 2);
    const h = Math.max(1, Math.ceil(lineHeight * ratio));
    // Exactly the line's size: a canvas is uploaded whole.
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    } else ctx.clearRect(0, 0, w, h);
    ctx.font = `${font.replace(/\s\d+(\.\d+)?px\s/, ` ${fontSize * ratio}px `)}`;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 1, h / 2);
    return { canvas, w, h };
  }
}
