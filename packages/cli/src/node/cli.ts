import { homedir } from "node:os";
import { parseArgs } from "node:util";
import type { PlatformName } from "../config";
import { buildWeb, doctor, formatDevices, formatDoctor, initConfig } from "./commands";
import { hostDesktop, initDesktop, linuxPlatform, macPlatform, windowsPlatform } from "./desktop";
import { TvsError } from "./errors";
import { loadConfig } from "./load-config";
import type { Platform, PlatformContext } from "./platform";
import { type Host, type ToolRunner, createRunner } from "./runner";
import { tizenPlatform } from "./tizen";
import { tvosPlatform } from "./tvos";
import { webosPlatform } from "./webos";

/** The platforms `tvs` knows, by name. */
export const PLATFORMS: Record<PlatformName, Platform> = {
  tizen: tizenPlatform,
  webos: webosPlatform,
  tvos: tvosPlatform,
  mac: macPlatform,
  windows: windowsPlatform,
  linux: linuxPlatform,
};

/** The CLI's help text. */
export const USAGE = `tvs: build, package, install and run tv-stack apps on TVs and desktops.

  tvs init [--id <app id>] [--name <name>] [--force]
      Writes tvs.config.ts (app id, name, version, icon, web build, per-platform settings)
      from package.json, with a new Tizen package id.

  tvs init desktop [--force]
      Writes the Tauri 2 project of the desktop apps beside src/ (desktop.project, default
      desktop/): src-tauri with Cargo.toml, a minimal main.rs and tauri.conf.json.

  tvs build <tizen|webos|tvos|mac|windows|linux|desktop|all> [--skip-web] [--profile <name>]
            [--packager <auto|ares|builtin>]
      Runs the web build (web.command, default "vite build"), then packages: Tizen .wgt signed
      with a Tizen Studio certificate profile, webOS .ipk (ares-package, or the built-in packer).
      mac, windows, linux: tauri build in the Tauri project, packages (desktop.bundle: app, dmg,
      msi, nsis, appimage, deb, rpm) copied to <outDir>/<platform>; each builds only on its own
      OS, and desktop is the one of this computer.
      tvos (experimental): pnpm exec ns build tvos in the NativeScript project beside src/
      (tvos.project, default nativescript/), no web build first.
      all = tizen, webos and this computer's desktop platform when the app has a Tauri project.

  tvs install <tizen|webos> [--device <name>]
      Installs the package tvs build made. Tizen: sdb + tizen (--device <serial or TV IP>);
      webOS: ares-install (--device <ares device name>, default: the ares default device).

  tvs run <tizen|webos|tvos|mac|windows|linux|desktop> [--device <name>] [--no-build]
      Builds (unless --no-build), installs and starts the app. tvos: pnpm exec ns run tvos
      --emulator --no-hmr (an Apple TV simulator), or --device <udid>. mac, windows, linux:
      tauri dev, a window on the dev server (desktop.devCommand, default vite on port 1420).

  tvs devices
      Lists the devices each SDK sees (sdb devices, ares-setup-device --list, Apple TV simulators).

  tvs doctor
      Checks which SDK tools are installed (tizen, sdb, ares-*, pnpm, the project's ns,
      xcodebuild, xcrun; rustc, cargo, the Tauri CLI and this OS's desktop needs) and says how to
      get the missing ones.

Options: --config <file> (default: tvs.config.ts in this folder). Signing passwords are never asked
for or stored: they stay in the SDK's own certificate profile. Tool paths: TIZEN_CLI, SDB, RUSTC, CARGO.`;

/** What {@link main} runs with; tests pass fakes. */
export interface MainOptions {
  /** The folder to work in. Default: `process.cwd()`. */
  cwd?: string;
  /** Runs and finds tools. Default: {@link createRunner}. */
  runner?: ToolRunner;
  /** The environment. Default: `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** The home folder. Default: `os.homedir()`. */
  home?: string;
  /** The operating system. Default: `process.platform`. */
  os?: NodeJS.Platform;
  /** The platforms. Default: {@link PLATFORMS}. */
  platforms?: Record<string, Platform>;
  /** Prints a line. Default: `console.log`. */
  log?: (line: string) => void;
  /** Prints an error. Default: `console.error`. */
  error?: (line: string) => void;
}

/** Runs `tvs` with its arguments (without `node` and the script). Resolves with the exit code. */
export async function main(argv: string[], options: MainOptions = {}): Promise<number> {
  const log = options.log ?? console.log;
  const error = options.error ?? console.error;
  try {
    return await route(argv, options, log);
  } catch (e) {
    if (e instanceof TvsError) {
      error(e.message);
      return 1;
    }
    throw e;
  }
}

async function route(argv: string[], options: MainOptions, log: (line: string) => void): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") {
    log(USAGE);
    return command ? 0 : 1;
  }
  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        config: { type: "string" },
        device: { type: "string" },
        profile: { type: "string" },
        packager: { type: "string" },
        id: { type: "string" },
        name: { type: "string" },
        force: { type: "boolean" },
        "skip-web": { type: "boolean" },
        "no-build": { type: "boolean" },
      },
      strict: true,
    });
  } catch (e) {
    throw new TvsError("BAD_ARGS", `${(e as Error).message}. Run tvs --help.`);
  }
  const { values, positionals } = parsed;
  const cwd = options.cwd ?? process.cwd();
  const platforms: Record<string, Platform> = options.platforms ?? PLATFORMS;
  const host: Host = {
    runner: options.runner ?? createRunner(),
    env: options.env ?? process.env,
    home: options.home ?? homedir(),
    os: options.os ?? process.platform,
    log,
  };
  const packager = values.packager;
  if (packager !== undefined && !["auto", "ares", "builtin"].includes(packager))
    throw new TvsError("BAD_ARGS", "--packager must be auto, ares or builtin.");

  // One platform by name; "desktop" is the desktop platform of this computer's OS.
  const pick = (all: boolean): Platform | undefined => {
    const name = positionals[0];
    const names = Object.keys(platforms);
    const desktop = names.includes("mac") ? ", desktop" : "";
    if (!name)
      throw new TvsError("BAD_ARGS", `tvs ${command} needs a platform: ${names.join(", ")}${desktop}. Run tvs --help.`);
    if (all && name === "all") return undefined;
    const p = desktop && name === "desktop" ? platforms[hostDesktop(host.os) ?? ""] : platforms[name];
    if (!p) {
      if (desktop && name === "desktop")
        throw new TvsError("UNSUPPORTED", `There is no desktop platform for ${host.os}: use mac, windows or linux.`);
      throw new TvsError(
        "BAD_ARGS",
        `Unknown platform "${name}": use ${names.join(", ")}${desktop}${all ? " or all" : ""}.`,
      );
    }
    // A platform of another OS (a Windows app on a Mac) fails before the web build.
    const why = p.unavailable?.(host);
    if (why) throw new TvsError("UNSUPPORTED", why);
    return p;
  };
  const context = async (): Promise<PlatformContext> => ({ ...host, app: await loadConfig(cwd, values.config) });

  switch (command) {
    case "init": {
      if (positionals[0] === "desktop") {
        const files = initDesktop(await loadConfig(cwd, values.config), values.force);
        log(`Wrote ${files.join(", ")}.`);
        log(
          "Add @tauri-apps/cli@^2 to devDependencies and install Rust (tvs doctor checks both), then tvs run desktop.",
        );
        return 0;
      }
      if (positionals.length)
        throw new TvsError("BAD_ARGS", `Unknown init target "${positionals[0]}": use tvs init or tvs init desktop.`);
      const file = initConfig(cwd, { id: values.id, name: values.name, force: values.force });
      log(`Wrote ${file}. Add @tv-stack/cli to devDependencies, then run tvs doctor.`);
      return 0;
    }
    case "doctor": {
      // The config, when there is one, says where project-local tools are (tvos.project).
      const app = await loadConfig(cwd, values.config).catch(() => undefined);
      const reports = await doctor(host, Object.values(platforms), app);
      log(formatDoctor(reports));
      return 0;
    }
    case "devices": {
      for (const p of Object.values(platforms)) {
        try {
          log(formatDevices(p.title, await p.devices(host)));
        } catch (e) {
          if (!(e instanceof TvsError)) throw e;
          log(`${p.title}: ${e.message}`);
        }
      }
      return 0;
    }
    case "build": {
      const one = pick(true);
      const ctx = await context();
      const list = one ? [one] : [];
      if (!one) {
        for (const p of Object.values(platforms)) {
          const why = p.notInAll ? p.notInAll(ctx) : p.usesWebBuild ? undefined : "it has no web build";
          if (why) log(`${p.name} is not part of all: ${why}.`);
          else list.push(p);
        }
      }
      if (list.some((p) => p.usesWebBuild) && !values["skip-web"]) await buildWeb(ctx);
      for (const p of list) {
        const file = await p.build(ctx, { profile: values.profile, packager: packager as never });
        log(`${p.title}: ${file}`);
      }
      return 0;
    }
    case "install": {
      const p = pick(false)!;
      const ctx = await context();
      await p.install(ctx, { device: values.device });
      log(`Installed on ${p.title}.`);
      return 0;
    }
    case "run": {
      const p = pick(false)!;
      const ctx = await context();
      if (!p.launchInstalls) {
        if (!values["no-build"]) {
          if (p.usesWebBuild && !values["skip-web"]) await buildWeb(ctx);
          log(`${p.title}: ${await p.build(ctx, { profile: values.profile, packager: packager as never })}`);
        }
        await p.install(ctx, { device: values.device });
      }
      await p.launch(ctx, { device: values.device });
      log(`Started on ${p.title}.`);
      return 0;
    }
    default:
      throw new TvsError("BAD_ARGS", `Unknown command "${command}". Run tvs --help.`);
  }
}
