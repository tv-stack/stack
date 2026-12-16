// @tv-stack/renderer/gpu: picks the best backend the device has when the renderer starts: WebGPU
// (navigator.gpu, an adapter and a device), else WebGL2, else WebGL1. Opt-in; it pulls in both
// `@tv-stack/renderer/webgpu` and `@tv-stack/renderer/webgl2`:
//
//   import { activeBackend, createGpuRenderer } from "@tv-stack/renderer/gpu";
//   const renderer = await createGpuRenderer({ width: 1920, height: 1080 });
//   activeBackend(renderer)!.name; // "webgpu", "webgl2" or "webgl"
import { GLBackend, type BackendClass } from "./gl";
import { nameOf } from "./instances";
import { createRenderer, type Renderer, type RendererOptions, type RendererOwner } from "./renderer";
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
 * Resolves to the backend for `createRenderer({ backend })` that draws with the first of
 * `backends` the device has (WebGPU is asked for here, before the renderer exists, because it
 * starts asynchronously). With none of them it draws with WebGL1. A WebGPU device that is lost and
 * cannot be had again falls back to WebGL2 (if listed), else WebGL1.
 */
export async function pickBackend(
  backends: BackendName[] = ["webgpu", "webgl2", "webgl"],
  powerPreference?: "low-power" | "high-performance",
): Promise<BackendClass> {
  const gl2 = backends.indexOf("webgl2") >= 0 ? webgl2 : undefined;
  const gpu = backends.indexOf("webgpu") >= 0 ? await requestWebGPU({ powerPreference, fallback: gl2 }) : null;
  return gpu || gl2 || GLBackend;
}

/**
 * Creates a renderer on the best backend the device has (see {@link pickBackend}). An app that
 * gives its own `backend` gets it as it is.
 */
export async function createGpuRenderer(options: GpuRendererOptions = {}): Promise<Renderer> {
  const backend = options.backend || (await pickBackend(options.backends, options.powerPreference));
  return createRenderer({ ...options, backend });
}

/**
 * What `renderer` draws with now: the API, and the canvas the picture is on. That is
 * `renderer.canvas`, except after WebGPU was lost for good: then the canvas put in its place.
 * `null` once the renderer is destroyed.
 */
export function activeBackend(renderer: Renderer): { name: BackendName; canvas: HTMLCanvasElement } | null {
  const owner = renderer.root.owner as RendererOwner | undefined;
  return owner ? { name: nameOf(owner.gl) as BackendName, canvas: owner.gl.canvas } : null;
}
