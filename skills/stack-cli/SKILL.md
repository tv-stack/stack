---
name: stack-cli
description: Work on @tv-stack/cli, the tvs binary that builds, packages, installs and runs tv-stack apps on Samsung Tizen, LG webOS, Apple TV and as desktop apps (macOS, Windows, Linux through Tauri 2) - tvs.config.ts and defineConfig, the commands (init, init desktop, build, install, run, devices, doctor), the Platform interface and adding a platform, SDK tools through the ToolRunner, Tizen config.xml and certificate-profile signing, webOS appinfo.json and the built-in .ipk packer, Apple TV through the NativeScript CLI, the desktop/ Tauri project and tauri.conf.json, and checking on a real TV or desktop. Use when asked to change tvs, add a command, option or platform, or debug a TV install or a desktop build.
---

# @tv-stack/cli (tvs)

Read `AGENTS.md` (The tvs CLI) and `packages/cli/README.md` first.

| What                          | Where                                                                     |
| ----------------------------- | ------------------------------------------------------------------------- |
| Config types, `defineConfig`  | `src/config.ts` (the root entry: no Node import)                          |
| Loading and checks            | `src/node/load-config.ts` (`loadConfig`, `resolveConfig`)                 |
| Commands and help             | `src/node/cli.ts` (`main`, `USAGE`, `PLATFORMS`)                          |
| Web build, init, doctor       | `src/node/commands.ts`                                                    |
| Platform interface            | `src/node/platform.ts`                                                    |
| Tizen, webOS, Apple TV        | `src/node/tizen.ts`, `src/node/webos.ts`, `src/node/tvos.ts`              |
| Desktop (mac, windows, linux) | `src/node/desktop.ts` (Tauri 2: config, scaffold, tools, platforms)       |
| `.ipk` packer (tar, ar)       | `src/node/ipk.ts`                                                         |
| Running and finding tools     | `src/node/runner.ts` (`ToolRunner`, `ToolSpec`, `requireTool`, `runTool`) |
| Errors                        | `src/node/errors.ts` (`TvsError`, `TvsErrorCode`)                         |
| Binary                        | `bin/tvs.js` (imports `dist/node.js`: build first)                        |

## Rules

- Nothing of the CLI goes into an app: the root entry is types and `defineConfig`; the rest is
  `./node`. `pnpm size` fails if any app holds `cli/dist/`.
- Call an SDK tool only through `requireTool` and `runTool` with the context's runner. Give a new
  tool a `ToolSpec` (name, role, env var, home paths, hint; `verify` when the file can exist and
  still not work, as xcodebuild without Xcode) and return it from its platform's `tools()` so
  `tvs doctor` shows it.
- Never ask for, read or store a password or key. Tizen signs with a certificate profile, chosen by
  `--profile`, `tizen.profile`, `TVS_TIZEN_PROFILE`, else the active profile of the file in
  `tizen cli-config -l`.
- An error is a `TvsError` whose message says what to do; `TOOL_FAILED` carries the end of the
  tool's output and a hint for known failures (the Tizen `Check certificate error`).
- A TV package hands the remote's Back to the app, which goes back itself (a tv-ui app closes its open
  layer, then its screen, and exits on its first screen): webOS's `appinfo.json` has
  `disableBackHistoryAPI: true` by default (with `false` webOS also goes back in the page's history:
  two steps per press), Tizen's `config.xml` has `hwkey-event="enable"`.
- A new option goes in `src/config.ts` (JSDoc), is checked in `resolveConfig` when it has a format,
  and goes in the README's tables and the docs page.

## Add a platform

1. A module `src/node/<name>.ts` exporting a `Platform`: `name`, `title`, `usesWebBuild`,
   `tools()`, `unavailable()` when it needs a given OS, `build`, `install`, `launch`
   (`launchInstalls` when its tool installs as part of a run), `devices`.
2. Add its name to `PlatformName` (`src/config.ts`), its settings to `TvsConfig`, and it to
   `PLATFORMS` in `src/node/cli.ts`. `build all` takes every platform with `usesWebBuild`.
3. Tests in `test/cli.test.ts` with the fake runner (the exact command lines), and generators or
   parsers in `test/generate.test.ts`.
4. README, docs page, `AGENTS.md`, this skill.

Apple TV (`tvos.ts`) is the example of a platform without the web build: it runs the app's
`nativescript/` project beside `src/` (the layout of `@tv-stack/nativescript`, see the
`stack-nativescript` skill; `tvos.project` names another folder) through its own CLI:
`pnpm exec ns build tvos` and `pnpm exec ns run tvos --emulator|--device <id> --no-hmr`, in the
project, with `LC_ALL=en_US.UTF-8` (Ruby's `xcodeproj` gem needs a UTF-8 locale). The CLI is found
in `<project>/node_modules/.bin/ns` (`nsTool`, a `ToolSpec` with `find`), never on the `PATH`: the
stable `nativescript` has no tvOS, which ships on the `tvos` npm tag (check with
`npm view nativescript dist-tags` before changing what the docs say).

## Desktop (Tauri 2)

`desktop.ts` makes three platforms from one factory (`desktopPlatform("mac" | "windows" |
"linux")`); `desktop` on the command line is the one of `host.os` (`hostDesktop`).

- The app's Tauri project is `desktop/src-tauri/` beside `src/` (`desktop.project`), written by
  `tvs init desktop` (`desktopScaffold`: `Cargo.toml`, `build.rs`, a minimal `main.rs`,
  `.gitignore`). Keep `main.rs` minimal: app authors write no Rust.
- `tauri.conf.json` is generated (`tauriConfig`, `writeTauriConfig`) on every desktop build and
  run, from the config; `desktop.tauri` merges over it (`mergeJson`: objects merge, arrays
  replace). A new desktop option is a field of `DesktopConfig`, a check in `resolveConfig`, a line
  in `tauriConfig`, the README table and the docs page.
- `tvs build`: `tauri build --bundles <desktopBundles>` in `src-tauri/`, then the files of
  `target/release/bundle/<kind>/` copied to `<outDir>/<platform>/` (`CARGO_TARGET_DIR` is
  honoured). Icons: `tauri icon` once, from `icon` or a placeholder, when `icons/icon.png` is
  missing (the phone icons it also writes are removed).
- `tvs run`: `tauri dev --config <outDir>/<platform>/tauri.dev.json`, a file (not inline JSON:
  Windows runs `tauri.cmd` through a shell) whose `build.beforeDevCommand` starts
  `desktop.devCommand` with `cwd` the app's root.
- No cross-building: `unavailable(host)` refuses another OS before the web build, with the command
  to run on this machine; `notInAll` keeps other OSes and apps without a project out of `all`.
- Tools: `rustc`, `cargo` (`~/.cargo/bin` too; its folder goes first on the Tauri CLI's `PATH`),
  `tauriTool(root)` (the app's own, else the `PATH`), and per OS `XCODE_CLT_TOOL`
  (`xcode-select -p`), `MSVC_TOOL` (`vswhere` with the VC tools component) and `WEBVIEW2_TOOL`
  (registry), `WEBKITGTK_TOOL` (`pkg-config --exists webkit2gtk-4.1`), each with a `verify` and
  an install hint.
- Signing and notarizing stay with Tauri's own environment variables; `tvs` never reads them.

## Check

```bash
pnpm vitest run packages/cli
pnpm --filter @tv-stack/cli build
node packages/cli/bin/tvs.js --help
node packages/cli/bin/tvs.js doctor
node packages/cli/bin/tvs.js devices
```

A desktop build for real (Rust installed; on macOS the Xcode Command Line Tools), on the bench:

```bash
cd examples/renderer-bench
pnpm exec tvs doctor
pnpm exec tvs build desktop    # about 1 GB of Rust output in desktop/src-tauri/target (git-ignored)
pnpm exec tvs run desktop
```

Windows and Linux builds can only be checked on those OSes; say in the PR body which OS ran what.

On a real TV (by hand, never in CI): in a folder with a built web app and a `tvs.config.ts`,
`tvs build all`, then `tvs run tizen --device <TV IP>` (Developer Mode on, this computer's IP as
Host PC IP, a certificate profile whose distributor certificate lists the TV's DUID) or
`tvs run webos --device <ares device>`. Remove the test app afterwards
(`tizen uninstall -p <packageId>.<appName> -s <serial>`; on webOS, the remove option in
`ares-install --help`), and write in the PR body what ran on which TV.
