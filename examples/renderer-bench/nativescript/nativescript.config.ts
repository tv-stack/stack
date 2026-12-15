import type { NativeScriptConfig } from "@nativescript/core";

export default {
  id: "dev.tvstack.rendererbench",
  projectName: "RendererBench",
  appPath: "app",
  appResourcesPath: "App_Resources",
  bundler: "webpack",
  cli: {
    packageManager: "pnpm",
  },
} as NativeScriptConfig;
