// @tv-stack/renderer/gpu: picks the best backend the device has when the renderer starts: WebGPU
// (navigator.gpu, an adapter and a device), else WebGL2, else WebGL1. Opt-in; it pulls in both
// `@tv-stack/renderer/webgpu` and `@tv-stack/renderer/webgl2`:
//
//   import { createGpuRenderer } from "@tv-stack/renderer/gpu";
//   const renderer = await createGpuRenderer({ width: 1920, height: 1080 });
//   renderer.stats.backend; // "webgpu", "webgl2" or "webgl"
import type { BackendFactory } from "./gl";
import { createRenderer, type Renderer, type RendererOptions } from "./renderer";
import { webgl2 } from "./webgl2";
import { requestWebGPU } from "./webgpu";

/** A backend {@link pickBackend} may choose. */
export type BackendName = "webgpu" | "webgl2" | "webgl";

/** Options of {@link createGpuRenderer}: the renderer's, and which backends to try. */
export interface GpuRendererOptions extends RendererOptions {
  /**
   * The backends to try, best first. WebGL1 is the last resort whether it is listed or not.
   * Default `["webgpu", "webgl2", "webgl"]`.
   */
  backends?: BackendName[];
  /** The WebGPU adapter to ask for. Default `"high-performance"`. */
  powerPreference?: "low-power" | "high-performance";
}

/**
 * Resolves to a backend factory that makes the first of `backends` the device has (WebGPU is
 * asked for here, before the renderer exists, because it starts asynchronously). The factory
 * returns `null` when none of them works: the renderer draws with WebGL1 then. A WebGPU device
 * that is lost and cannot be had again falls back to WebGL2 (if listed), else WebGL1.
 */
export async function pickBackend(
  backends: BackendName[] = ["webgpu", "webgl2", "webgl"],
  powerPreference?: "low-power" | "high-performance",
): Promise<BackendFactory> {
  const gl2 = backends.indexOf("webgl2") >= 0 ? webgl2 : null;
  const gpu =
    backends.indexOf("webgpu") >= 0 ? await requestWebGPU({ powerPreference, fallback: gl2 || undefined }) : null;
  return (canvas, attributes) => (gpu && gpu(canvas, attributes)) || (gl2 && gl2(canvas, attributes)) || null;
}

/**
 * Creates a renderer on the best backend the device has (see {@link pickBackend}). An app that
 * gives its own `backend` gets it as it is.
 */
export async function createGpuRenderer(options: GpuRendererOptions = {}): Promise<Renderer> {
  const backend = options.backend || (await pickBackend(options.backends, options.powerPreference));
  return createRenderer({ ...options, backend });
}
