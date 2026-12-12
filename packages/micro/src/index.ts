// @js-stack/micro: the host side of mini apps on Module Federation. Optional parts are subpaths:
// `@js-stack/micro/remote` (defineMiniApp, for a mini app), `@js-stack/micro/solid` (MiniApp, a
// Solid component that renders one) and `@js-stack/micro/vite` (the build preset, Node only).
export { createMicroHost } from "./host";
export type { CompatMode, Federation, MicroHost, MicroHostOptions, MountedMiniApp } from "./host";
export { checkShared, satisfies } from "./compat";
export type { HostShared, RemoteShared } from "./compat";
export { MicroCompatError, MicroError, compatMessage } from "./errors";
export type { CompatIssue, MicroErrorCode } from "./errors";
export type {
  Fallback,
  LoadAppArgs,
  MicroPlugin,
  MiniAppConfig,
  MiniAppEntry,
  MiniAppMeta,
  MountContext,
  Unmount,
} from "./types";
