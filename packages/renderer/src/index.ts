// @tv-stack/renderer: a retained scene of nodes drawn with WebGL on demand, for TV apps. Optional
// parts are subpaths: `@tv-stack/renderer/animation` (tweens, springs), `/virtual` (virtual lists
// and rails), `/stats` (an fps overlay), `/image-url` (images from a resizing server) and `/solid`
// (Solid 2 JSX).
export { createRenderer } from "./renderer";
export type { Renderer, RendererOptions, RendererStats } from "./renderer";
export {
  DIRTY_ALPHA,
  DIRTY_CHILD,
  DIRTY_LAYOUT,
  DIRTY_SIZE,
  DIRTY_TEXT,
  DIRTY_TRANSFORM,
  DIRTY_VISUAL,
  Node,
} from "./node";
export type { Align, Border, Justify, Layout, NodeOwner, NodeProps, Shadow } from "./node";
export { layoutChildren, runLayout } from "./layout";
export { ShelfPacker, TextureCache } from "./atlas";
export type { AtlasRect, Entry, Page, TextureBackend, TextureCacheOptions } from "./atlas";
export { layoutText, cssFont } from "./text";
export type { CapHeightFn, MeasureFn, TextLayout, TextLine, TextStyle } from "./text";
export type { Decoded, ImageDecoder } from "./images";
export { DynamicTexture, createDynamicTexture } from "./texture";
export type { DynamicTextureSource } from "./texture";
export { toRgba } from "./color";
export type { Color } from "./color";
