import { describe, expect, test } from "vitest";
import { deflateSync } from "node:zlib";
import { opaqueFile } from "../src/images";

// A PNG of one pixel of a color type, with the chunks given between IHDR and IDAT.
function png(colorType: number, extra: [string, number[]][] = []): Uint8Array {
  const chunk = (type: string, data: number[]) => {
    const len = [24, 16, 8, 0].map((s) => (data.length >>> s) & 255);
    return [...len, ...Buffer.from(type), ...data, 0, 0, 0, 0];
  };
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, colorType, 0, 0, 0]),
    ...extra.flatMap(([t, d]) => chunk(t, d)),
    ...chunk("IDAT", [...deflateSync(Buffer.from([0, 1, 2, 3, 4]))]),
  ]);
}

describe("opaqueFile", () => {
  test("a JPEG and a PNG without alpha are opaque", () => {
    expect(opaqueFile(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(opaqueFile(png(2))).toBe(true);
    expect(opaqueFile(png(0))).toBe(true);
    expect(opaqueFile(png(2, [["sRGB", [0]]]))).toBe(true);
  });

  test("a PNG with alpha or tRNS, and other files, are not", () => {
    expect(opaqueFile(png(6))).toBe(false);
    expect(opaqueFile(png(4))).toBe(false);
    expect(opaqueFile(png(3, [["tRNS", [0]]]))).toBe(false);
    expect(opaqueFile(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBe(false);
    expect(opaqueFile(new Uint8Array(0))).toBe(false);
  });
});
