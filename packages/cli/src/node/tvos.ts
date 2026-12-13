import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { TvsError } from "./errors";
import type { Device, Platform, PlatformContext } from "./platform";
import { type Host, type ToolSpec, requireTool, runTool } from "./runner";

const XCODE_HINT =
  "Install Xcode with its tvOS platform from the App Store, then: sudo xcode-select -s /Applications/Xcode.app";

/** The NativeScript CLI, the native host on Apple TV (its tvOS support ships on the `tvos` npm tag). */
export const NS_TOOL: ToolSpec = {
  name: "ns",
  role: "build and run the NativeScript tvOS app",
  hint: "Install the NativeScript CLI with tvOS support: npm install -g nativescript@tvos (the stable release has no tvOS yet).",
};

/** xcodebuild, Xcode's build tool. */
export const XCODEBUILD_TOOL: ToolSpec = {
  name: "xcodebuild",
  role: "build for tvOS",
  hint: XCODE_HINT,
  // /usr/bin/xcodebuild exists with the Command Line Tools alone, and fails without Xcode.
  async verify(path, host) {
    const r = await host.runner.run(path, ["-version"], { env: host.env });
    return r.code === 0 ? undefined : `it needs Xcode, not only the Command Line Tools. ${XCODE_HINT}`;
  },
};

/** xcrun, Xcode's tool runner (simulators). */
export const XCRUN_TOOL: ToolSpec = { name: "xcrun", role: "Apple TV simulators", hint: XCODE_HINT };

/** The NativeScript project of the Apple TV app: `tvos.project`, default `tvos`. */
export function tvosProject(ctx: PlatformContext): string {
  const dir = resolve(ctx.app.root, ctx.app.config.tvos?.project ?? "tvos");
  if (!["nativescript.config.ts", "nativescript.config.js"].some((f) => existsSync(join(dir, f)))) {
    throw new TvsError(
      "BAD_CONFIG",
      `There is no NativeScript project in ${dir}. Apple TV has no WebView, so the app runs in a NativeScript ` +
        "app: make one there (ns create), add @nativescript/tvos@tvos to its devDependencies, or set tvos.project to its folder.",
    );
  }
  return dir;
}

/** Reads `xcrun simctl list devices available --json`: the Apple TV simulators. */
export function parseSimctlDevices(json: string): Device[] {
  let data: { devices?: Record<string, { udid: string; name: string; state: string }[]> };
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  const out: Device[] = [];
  for (const [runtime, list] of Object.entries(data.devices ?? {})) {
    if (!/tvOS/i.test(runtime)) continue;
    const version = /tvOS[-.](\d+)[-.](\d+)/i.exec(runtime);
    for (const d of list)
      out.push({ id: d.udid, name: version ? `${d.name} (tvOS ${version[1]}.${version[2]})` : d.name, state: d.state });
  }
  return out;
}

function checkHost(host: Host): void {
  const why = tvosPlatform.unavailable?.(host);
  if (why) throw new TvsError("UNSUPPORTED", why);
}

/**
 * Apple TV, experimental: tvOS has no WebView, so the app runs in a NativeScript app (JavaScript on
 * V8 with native views) that `tvs` builds and runs with the NativeScript CLI.
 */
export const tvosPlatform: Platform = {
  name: "tvos",
  title: "Apple TV (tvOS, experimental)",
  usesWebBuild: false,
  launchInstalls: true,
  tools: () => [NS_TOOL, XCODEBUILD_TOOL, XCRUN_TOOL],
  unavailable: (host) => (host.os === "darwin" ? undefined : "Apple TV apps build only on macOS with Xcode."),

  async build(ctx) {
    checkHost(ctx);
    const project = tvosProject(ctx);
    requireTool(XCODEBUILD_TOOL, ctx);
    const ns = requireTool(NS_TOOL, ctx);
    await runTool(ctx, ns, ["build", "tvos"], { label: "ns build tvos", cwd: project, stream: true });
    return join(project, "platforms", "tvos");
  },

  async install() {
    throw new TvsError(
      "UNSUPPORTED",
      "The NativeScript CLI installs an Apple TV app only as part of a run: use tvs run tvos [--device <id>].",
    );
  },

  async launch(ctx, options) {
    checkHost(ctx);
    const project = tvosProject(ctx);
    requireTool(XCODEBUILD_TOOL, ctx);
    const ns = requireTool(NS_TOOL, ctx);
    const target = options.device ? ["--device", options.device] : ["--emulator"];
    await runTool(ctx, ns, ["run", "tvos", ...target, "--no-watch"], {
      label: "ns run tvos",
      cwd: project,
      stream: true,
    });
  },

  async devices(host) {
    checkHost(host);
    const xcrun = requireTool(XCRUN_TOOL, host);
    const r = await runTool(host, xcrun, ["simctl", "list", "devices", "available", "--json"], {
      label: "xcrun simctl",
      hint: () => `Apple TV simulators need Xcode. ${XCODE_HINT}`,
    });
    return parseSimctlDevices(r.stdout);
  },
};
