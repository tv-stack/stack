/**
 * A color: a number `0xRRGGBBAA` (fastest: no parsing) or a string `#rrggbb` / `#rrggbbaa`.
 */
export type Color = number | string;

/** A color as `0xRRGGBBAA`. Unknown strings are transparent. */
export function toRgba(color: Color | undefined | null): number {
  if (color === undefined || color === null) return 0;
  if (typeof color === "number") return color >>> 0;
  const hex = color.charAt(0) === "#" ? color.slice(1) : color;
  if (hex.length === 6) return ((parseInt(hex, 16) << 8) | 0xff) >>> 0;
  if (hex.length === 8) return parseInt(hex, 16) >>> 0;
  return 0;
}

/**
 * `0xRRGGBBAA` with its alpha multiplied by `alpha`, as the vertex buffer stores it: bytes R, G, B, A
 * in memory order, read as one little-endian uint32 (`0xAABBGGRR`).
 */
export function packColor(rgba: number, alpha: number): number {
  const a = Math.round((rgba & 0xff) * alpha);
  return ((a << 24) | (((rgba >>> 8) & 0xff) << 16) | (((rgba >>> 16) & 0xff) << 8) | (rgba >>> 24)) >>> 0;
}
