// Writes the bench's placeholder images to public/img (git-ignored): 120 posters of 360x540 (drawn
// at 240x360, as a CDN often serves a bigger size than the screen needs) and a 1920x600 hero, as
// PNG. Each poster differs (hue, shapes), so every card is its own texture. Each poster also comes
// resized (by area average, as a resizing CDN would) to the sizes the renderer decodes it at,
// poster-<i>@<w>x<h>.png: the card's 240x360 and the focused card's 259x389 (the page's ?sized
// asks for them through the renderer's `imageUrl`). No image library: a tiny PNG encoder on
// node:zlib.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("../public/img/", import.meta.url));
export const POSTERS = 120;

const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      raw[row + 1 + x * 3] = r;
      raw[row + 2 + x * 3] = g;
      raw[row + 3 + x * 3] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** The sizes the poster files also come in (`imageUrl` in the page's ?sized). */
export const SIZED = ["240x360", "259x389"];

function posterPixel(i, w, h) {
  const hue = (i * 47) % 360;
  const cx = w * (0.3 + ((i * 13) % 40) / 100);
  const cy = h * (0.35 + ((i * 7) % 30) / 100);
  const rad = w * (0.25 + ((i * 3) % 15) / 100);
  return (x, y) => {
    const t = y / h;
    let [r, g, b] = hsl(hue, 0.55, 0.18 + 0.32 * (1 - t));
    const d = Math.hypot(x - cx, y - cy);
    if (d < rad) [r, g, b] = hsl((hue + 160) % 360, 0.6, 0.45 + 0.2 * (1 - d / rad));
    if ((x + y * 2 + i * 5) % 90 < 6) [r, g, b] = [r + 30, g + 30, b + 30].map((v) => Math.min(255, v));
    return [r, g, b];
  };
}

// The w x h image of `pixel` (sw x sh), each pixel the area-weighted average of the source pixels it covers.
function resized(pixel, sw, sh, w, h) {
  const src = new Float64Array(sw * sh * 3);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) src.set(pixel(x, y), (y * sw + x) * 3);
  const kx = sw / w;
  const ky = sh / h;
  return png(w, h, (x, y) => {
    const sum = [0, 0, 0];
    for (let sy = Math.floor(y * ky); sy < Math.min(sh, Math.ceil((y + 1) * ky)); sy++) {
      const wy = Math.min(sy + 1, (y + 1) * ky) - Math.max(sy, y * ky);
      for (let sx = Math.floor(x * kx); sx < Math.min(sw, Math.ceil((x + 1) * kx)); sx++) {
        const a = wy * (Math.min(sx + 1, (x + 1) * kx) - Math.max(sx, x * kx));
        for (let c = 0; c < 3; c++) sum[c] += a * src[(sy * sw + sx) * 3 + c];
      }
    }
    return sum.map((v) => Math.round(v / (kx * ky)));
  });
}

if (!existsSync(out + `poster-0@${SIZED[0]}.png`)) {
  mkdirSync(out, { recursive: true });
  for (let i = 0; i < POSTERS; i++) {
    const pixel = posterPixel(i, 360, 540);
    writeFileSync(out + `poster-${i}.png`, png(360, 540, pixel));
    for (const size of SIZED) {
      const [w, h] = size.split("x").map(Number);
      writeFileSync(out + `poster-${i}@${size}.png`, resized(pixel, 360, 540, w, h));
    }
  }
  writeFileSync(
    out + "hero.png",
    png(1920, 600, (x, y) => {
      const [r, g, b] = hsl(220 + (x / 1920) * 60, 0.5, 0.15 + 0.3 * (1 - y / 600) * (x / 1920));
      const ring = Math.abs(Math.hypot(x - 1400, y - 300) - 220) < 40;
      return ring ? [200, 120, 60] : [r, g, b];
    }),
  );
  console.log(`Images written to ${out}`);
}
