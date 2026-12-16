// Captures the exact pixels of the @tv-stack/renderer page drawn by each backend (WebGL1, WebGL2,
// WebGPU) at fixed focus states in headless Chrome, and compares each with WebGL1 pixel by pixel:
// the proof that a backend draws the same picture.
//
//   pnpm build
//   pnpm --filter example-renderer-bench backends -- --out <dir> [--backends webgl,webgl2,webgpu] [--query ",virtual=0,scene=mixed"]
//
// For each backend, page query and state, the page opens in a fresh context with
// ?backend=<backend>, the state's first keys are pressed, the images load, then its last key is
// pressed. Every frame the renderer draws is copied (drawImage, in the same task as its draw
// calls, so before the browser shows it) onto a 2D canvas; the last one drawn once nothing is left
// to load is kept as <dir>/<backend>/<query>-<state>.rgba (raw RGBA, top row first) and a .png.
// Then each backend's captures are compared with WebGL1's: the pixels that differ and the largest
// channel difference, and <dir>/<backend>/<name>-diff.png (differing pixels in red) when any do.
// It exits with 1 when a backend is not the one asked for (the page fell back) or a pixel differs.
//
// --flip draws WebGPU upside down and turns its captures back (the page's WGSL and scissor rects
// are rewritten by an init script; the package does not change). WebGL in Chrome draws the canvas
// bottom row first and flips it (ANGLE), so a quad's pixels are interpolated from the other side:
// with --flip, WebGPU's picture is the same as WebGL1's to the pixel, which shows that the few
// pixels one step apart without it (on gradients, where a blended value is half a step) come from
// that direction and nothing else.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { png } from "./images.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2).filter((a) => a !== "--");
const opt = (name, fallback) => (args.indexOf(`--${name}`) >= 0 ? args[args.indexOf(`--${name}`) + 1] : fallback);
const W = 1920;
const H = 1080;
const out = opt("out");
if (!out) {
  console.error("Usage: backends -- --out <dir> [--backends webgl,webgl2,webgpu] [--query <q1,q2>]");
  process.exit(1);
}
const backends = opt("backends", "webgl,webgl2,webgpu").split(",");
const flip = args.includes("--flip");
const FLIP = () => {
  const module = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (d) {
    return module.call(this, { ...d, code: d.code.replace("1.0 - p.y / u.res.y * 2.0", "p.y / u.res.y * 2.0 - 1.0") });
  };
  const configure = GPUCanvasContext.prototype.configure;
  GPUCanvasContext.prototype.configure = function (c) {
    window.__flipH = this.canvas.height;
    return configure.call(this, c);
  };
  const scissor = GPURenderPassEncoder.prototype.setScissorRect;
  GPURenderPassEncoder.prototype.setScissorRect = function (x, y, w, h) {
    return scissor.call(this, x, window.__flipH - y - h, w, h);
  };
};
const queries = opt("query", ",virtual=0,scene=mixed").split(",");
// Hero: "Play" focused. Rail: the third card of the first rail focused (scaled, border, shadow,
// the image at its drawn size). Down: the fourth rail focused, the page scrolled.
const STATES = [
  { name: "hero", before: [], last: ["ArrowRight", "ArrowLeft"] },
  { name: "rail", before: ["ArrowDown", "ArrowRight"], last: ["ArrowRight"] },
  { name: "down", before: ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight"], last: ["ArrowDown"] },
];
// The mixed scene (?scene=mixed): its first screen, then the rows 6, 14 and 22 Downs away, so every
// kind of row (hero, grid, rails, banners) is in a capture.
const down = (n) => Array(n - 1).fill("ArrowDown");
const MIXED = [
  { name: "top", before: [], last: ["ArrowRight", "ArrowLeft"] },
  ...[6, 14, 22].map((n) => ({ name: `down${n}`, before: down(n), last: ["ArrowDown"] })),
];
const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));

const toPng = (rgba) =>
  png(W, H, (x, y) => {
    const o = (y * W + x) * 4;
    return [rgba[o], rgba[o + 1], rgba[o + 2]];
  });

const port = Number(opt("port", "5194"));
const server = await preview({ root, logLevel: "silent", preview: { port, strictPort: true } });
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
// Copies every drawn frame onto a 2D canvas right after the renderer drew it.
const ARM = () => {
  const r = window.__renderer;
  const copy = document.createElement("canvas");
  copy.width = r.canvas.width;
  copy.height = r.canvas.height;
  const ctx = copy.getContext("2d");
  window.__copy = ctx;
  r.onFrame((s) => {
    if (s.drawCalls) ctx.drawImage(r.canvas, 0, 0);
  });
};
const idle = () => {
  const s = window.__renderer.stats;
  return s.pendingUploads === 0 && s.preloads === 0;
};
let failed = false;
const names = [];
for (const backend of backends) {
  mkdirSync(`${out}/${backend}`, { recursive: true });
  for (const q of queries)
    for (const state of q.includes("scene=mixed") ? MIXED : STATES) {
      const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      if (flip && backend === "webgpu") await page.addInitScript(FLIP);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`http://localhost:${port}/tvstack.html?backend=${backend}&${q}`);
      await page.waitForFunction(() => window.__renderer && window.__backend, null, { timeout: 60000 });
      for (const k of state.before) {
        await page.keyboard.press(k);
        await page.waitForTimeout(600);
      }
      await page.waitForFunction(idle, null, { timeout: 30000 });
      await page.evaluate(ARM);
      for (const k of state.last) {
        await page.keyboard.press(k);
        await page.waitForTimeout(600);
      }
      await page.waitForFunction(idle, null, { timeout: 30000 });
      await page.waitForTimeout(1500);
      const b64 = await page.evaluate(() => {
        const px = window.__copy.getImageData(0, 0, window.__copy.canvas.width, window.__copy.canvas.height).data;
        let s = "";
        for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
        return btoa(s);
      });
      const stats = await page.evaluate(() => ({ ...window.__renderer.stats, backend: window.__backend() }));
      if (errors.length) throw new Error(`${backend} ${q} ${state.name}: ${errors.join("; ")}`);
      const name = `${q || "default"}-${state.name}`.replace(/[^\w-]/g, "_");
      if (!names.includes(name)) names.push(name);
      let px = Buffer.from(b64, "base64");
      if (flip && backend === "webgpu") {
        const rows = Buffer.alloc(px.length);
        for (let y = 0; y < H; y++) px.copy(rows, y * W * 4, (H - 1 - y) * W * 4, (H - y) * W * 4);
        px = rows;
      }
      writeFileSync(`${out}/${backend}/${name}.rgba`, px);
      writeFileSync(`${out}/${backend}/${name}.png`, toPng(px));
      const drawn = stats.backend;
      if (drawn !== backend && backend !== "auto") {
        console.log(`${backend} ${name}: drawn by ${drawn}, not ${backend}`);
        failed = true;
      }
      console.log(
        `${backend} ${name}: ${stats.drawCalls} draw calls, ${stats.quads} quads, textures ${(stats.textureBytes / 1048576).toFixed(1)} MB`,
      );
      await context.close();
    }
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));

// Each backend against WebGL1.
const base = backends[0];
for (const backend of backends.slice(1))
  for (const name of names) {
    const pa = readFileSync(`${out}/${base}/${name}.rgba`);
    const pb = readFileSync(`${out}/${backend}/${name}.rgba`);
    let n = 0;
    let max = 0;
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const o = i * 4;
      const d = Math.max(
        Math.abs(pa[o] - pb[o]),
        Math.abs(pa[o + 1] - pb[o + 1]),
        Math.abs(pa[o + 2] - pb[o + 2]),
        Math.abs(pa[o + 3] - pb[o + 3]),
      );
      if (d) {
        n++;
        mask[i] = 1;
        if (d > max) max = d;
      }
    }
    console.log(
      `${backend} vs ${base} ${name}: ${n} of ${W * H} pixels differ${n ? `, max channel difference ${max}` : ""}`,
    );
    if (n) {
      failed = true;
      writeFileSync(
        `${out}/${backend}/${name}-diff.png`,
        png(W, H, (x, y) => {
          const i = y * W + x;
          return mask[i] ? [255, 0, 0] : [pb[i * 4] >> 2, pb[i * 4 + 1] >> 2, pb[i * 4 + 2] >> 2];
        }),
      );
    }
  }
process.exit(failed ? 1 : 0);
