import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunOptions, RunResult, ToolRunner } from "@tv-stack/cli/node";

/** One call the fake runner saw. */
export interface Call {
  command: string;
  args: string[];
  options: RunOptions;
}

/**
 * A runner with no SDK: `tools` are the tools "on the PATH" (name -> path), `respond` answers each
 * call (default: exit 0, no output) and may write files as the real tool would.
 */
export function fakeRunner(
  tools: Record<string, string>,
  respond: (call: Call) => Partial<RunResult> | void = () => {},
): ToolRunner & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async run(command, args, options = {}) {
      const call = { command, args, options };
      calls.push(call);
      return { code: 0, stdout: "", stderr: "", ...respond(call) };
    },
    which: (name) => tools[name],
    exists: () => false,
  };
}

/** The usual tools at fake paths. */
export const ALL_TOOLS = {
  tizen: "/sdk/tizen",
  sdb: "/sdk/sdb",
  "ares-package": "/sdk/ares-package",
  "ares-install": "/sdk/ares-install",
  "ares-launch": "/sdk/ares-launch",
  "ares-setup-device": "/sdk/ares-setup-device",
  ns: "/sdk/ns",
  xcodebuild: "/sdk/xcodebuild",
  xcrun: "/sdk/xcrun",
};

/** A temp app folder with a built web app in dist/ and `config` as tvs.config.mjs. */
export function makeApp(config: Record<string, unknown>, file = "tvs.config.mjs"): string {
  const dir = mkdtempSync(join(tmpdir(), "tvs-"));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist/index.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(dir, "dist/app.js"), "console.log(1)");
  writeFileSync(join(dir, file), `export default ${JSON.stringify(config, null, 2)};\n`);
  return dir;
}

/** A config with every platform. */
export const CONFIG = {
  id: "com.example.news",
  name: "News & More",
  version: "1.2.3",
  web: { command: "vite build" },
  tizen: { packageId: "AbCdE12345", profile: "tv-profile" },
  webos: { packager: "builtin" },
};

/** Collects lines printed by `main`. */
export function output() {
  const lines: string[] = [];
  const errors: string[] = [];
  return { lines, errors, log: (l: string) => lines.push(l), error: (l: string) => errors.push(l) };
}
