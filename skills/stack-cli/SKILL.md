---
name: stack-cli
description: Work on @tv-stack/cli, the tvs binary that builds, packages, installs and runs tv-stack apps on Samsung Tizen, LG webOS and Apple TV - tvs.config.ts and defineConfig, the commands (init, build, install, run, devices, doctor), the Platform interface and adding a platform, SDK tools through the ToolRunner, Tizen config.xml and certificate-profile signing, webOS appinfo.json and the built-in .ipk packer, Apple TV through the NativeScript CLI, and checking on a real TV. Use when asked to change tvs, add a command, option or platform, or debug a TV install.
---

# @tv-stack/cli (tvs)

Read `AGENTS.md` (The tvs CLI) and `packages/cli/README.md` first.

| What                         | Where                                                                     |
| ---------------------------- | ------------------------------------------------------------------------- |
| Config types, `defineConfig` | `src/config.ts` (the root entry: no Node import)                          |
| Loading and checks           | `src/node/load-config.ts` (`loadConfig`, `resolveConfig`)                 |
| Commands and help            | `src/node/cli.ts` (`main`, `USAGE`, `PLATFORMS`)                          |
| Web build, init, doctor      | `src/node/commands.ts`                                                    |
| Platform interface           | `src/node/platform.ts`                                                    |
| Tizen, webOS, Apple TV       | `src/node/tizen.ts`, `src/node/webos.ts`, `src/node/tvos.ts`              |
| `.ipk` packer (tar, ar)      | `src/node/ipk.ts`                                                         |
| Running and finding tools    | `src/node/runner.ts` (`ToolRunner`, `ToolSpec`, `requireTool`, `runTool`) |
| Errors                       | `src/node/errors.ts` (`TvsError`, `TvsErrorCode`)                         |
| Binary                       | `bin/tvs.js` (imports `dist/node.js`: build first)                        |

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

## Check

```bash
pnpm vitest run packages/cli
pnpm --filter @tv-stack/cli build
node packages/cli/bin/tvs.js --help
node packages/cli/bin/tvs.js doctor
node packages/cli/bin/tvs.js devices
```

On a real TV (by hand, never in CI): in a folder with a built web app and a `tvs.config.ts`,
`tvs build all`, then `tvs run tizen --device <TV IP>` (Developer Mode on, this computer's IP as
Host PC IP, a certificate profile whose distributor certificate lists the TV's DUID) or
`tvs run webos --device <ares device>`. Remove the test app afterwards
(`tizen uninstall -p <packageId>.<appName> -s <serial>`; on webOS, the remove option in
`ares-install --help`), and write in the PR body what ran on which TV.
