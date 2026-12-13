# @tv-stack/cli

`tvs`, the one CLI for tv-stack apps on TVs: it builds the web app, packages it for Samsung Tizen
(a signed `.wgt`) and LG webOS (an `.ipk`), installs and starts it on a TV, lists devices and
checks the SDK tools. Apple TV is experimental: tvOS has no WebView, so `tvs` builds and runs a
NativeScript app there.

It is a **devDependency**: `tvs.config.ts` and the `tvs` binary run in Node. Nothing of this
package goes into the app's bundle (the size check fails if a module of it does).

Docs: https://tv-stack.github.io/cli/ (Vietnamese: https://tv-stack.github.io/vi/cli/).

## Install

```bash
pnpm add -D @tv-stack/cli
pnpm exec tvs init      # writes tvs.config.ts
pnpm exec tvs doctor    # which SDK tools are there, and how to get the others
```

Node 22.12 or later. The SDKs are installed apart, and only for the platforms you use (see
[Platforms](#platforms)).

## Commands

| Command                                          | What it does                                                                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tvs init [--id <id>] [--name <name>] [--force]` | Writes `tvs.config.ts` from `package.json`, with a new random Tizen package id. Refuses to overwrite a config without `--force`.                                                    |
| `tvs build <tizen\|webos\|tvos\|all>`            | Runs the web build (`web.command`), then packages. `all` is `tizen` and `webos`, with one web build. Options: `--skip-web`, `--profile <name>`, `--packager <auto\|ares\|builtin>`. |
| `tvs install <tizen\|webos> [--device <name>]`   | Installs the package `tvs build` wrote.                                                                                                                                             |
| `tvs run <tizen\|webos\|tvos> [--device <name>]` | Builds (unless `--no-build`), installs and starts the app. `--skip-web` skips only the web build.                                                                                   |
| `tvs devices`                                    | The devices each SDK sees: `sdb devices`, `ares-setup-device --list`, the Apple TV simulators.                                                                                      |
| `tvs doctor`                                     | Which tools are installed (`tizen`, `sdb`, `ares-*`, `ns`, `xcodebuild`, `xcrun`), which are missing or broken, and how to get them.                                                |

Every command takes `--config <file>` (default: `tvs.config.ts`, `.mts`, `.js` or `.mjs` in the
current folder). Exit code 0 on success, 1 on an error; the error says what to do.

## Config

```ts
// tvs.config.ts
import { defineConfig } from "@tv-stack/cli";

export default defineConfig({
  id: "com.example.news",
  name: "News",
  version: "1.0.0",
  icon: "tv/icon.png",
  web: { command: "vite build", dir: "dist" },
  tizen: { packageId: "AbCdE12345", profile: "my-tv" },
  webos: { packager: "auto" },
  tvos: { project: "tvos" },
});
```

`defineConfig` only types the object. TypeScript configs load natively on Node 22.18 and later;
on 22.13 to 22.17 `tvs` strips the types itself (`module.stripTypeScriptTypes`); on 22.12 name
the file `tvs.config.js`.

| Option        | Default        | What it is                                                                                                     |
| ------------- | -------------- | -------------------------------------------------------------------------------------------------------------- |
| `id`          | (required)     | The app id, reverse-DNS (`com.example.news`).                                                                  |
| `name`        | (required)     | The name the TV shows.                                                                                         |
| `version`     | (required)     | `major.minor.patch`, numbers only.                                                                             |
| `description` |                | A short description (Tizen `config.xml`).                                                                      |
| `vendor`      |                | Who makes the app (Tizen `<author>`, webOS `vendor`).                                                          |
| `icon`        | a placeholder  | A square PNG (Tizen shows 117 x 117, webOS 80 x 80). Without one, `tvs build` writes a plain icon and says so. |
| `web.command` | `"vite build"` | The web build, run in a shell in the config's folder with `node_modules/.bin` on the `PATH`. `false` skips it. |
| `web.dir`     | `"dist"`       | The folder the web build writes.                                                                               |
| `web.entry`   | `"index.html"` | The page the TV opens, in `web.dir`.                                                                           |
| `outDir`      | `"dist-tv"`    | Where packages are written (and each platform's staging folder, `<outDir>/<platform>/app`).                    |

`tizen`:

| Option            | Default                    | What it is                                                                                     |
| ----------------- | -------------------------- | ---------------------------------------------------------------------------------------------- |
| `packageId`       | (required for Tizen)       | 10 letters or digits. `tvs init` makes one.                                                    |
| `appName`         | `name`, letters and digits | The second part of the Tizen application id `<packageId>.<appName>`, and the `.wgt` file name. |
| `widgetId`        | `"http://" + id`           | The widget id in `config.xml`.                                                                 |
| `profile`         | see [Signing](#signing)    | The Tizen Studio certificate profile.                                                          |
| `privileges`      | `[]`                       | More privileges (full URIs); `http://tizen.org/privilege/internet` is always there.            |
| `access`          | `["*"]`                    | `<access origin>` entries.                                                                     |
| `requiredVersion` | `"2.3"`                    | `required_version`.                                                                            |

`webos`:

| Option                  | Default               | What it is                                                                                          |
| ----------------------- | --------------------- | --------------------------------------------------------------------------------------------------- |
| `id`                    | `id`, lowercase       | The webOS app id: lowercase letters, digits, `.`, `+`, `-`; not `com.palm`, `com.webos`, `com.lge`. |
| `vendor`                | `vendor`, else `name` | `vendor` in `appinfo.json`.                                                                         |
| `largeIcon`             |                       | A 130 x 130 PNG.                                                                                    |
| `resolution`            | `"1920x1080"`         | `resolution` in `appinfo.json`.                                                                     |
| `disableBackHistoryAPI` | `false`               | Let the app handle the Back key itself.                                                             |
| `packager`              | `"auto"`              | `"ares"` (`ares-package`), `"builtin"` (in JavaScript, no SDK) or `"auto"` (ares when installed).   |
| `appinfo`               | `{}`                  | More `appinfo.json` fields; they override the generated ones.                                       |

`tvos`: `project` (default `"tvos"`): the folder of the NativeScript app that runs on Apple TV.

`tvs` checks the whole config before it runs anything and lists every problem at once.

## Platforms

### Samsung Tizen

Tools: the Tizen CLI (`tizen`, from Tizen Studio) and `sdb`. `tvs` finds them on the `PATH`, in
`TIZEN_CLI` and `SDB`, or in `~/tizen-studio/` (and `sdb` in the VS Code Tizen extension's
folder).

- `tvs build tizen` copies `web.dir` to `<outDir>/tizen/app`, writes `config.xml` (`tizenConfigXml`)
  and `icon.png`, runs `tizen package -t wgt -s <profile>`, and moves the signed package to
  `<outDir>/<appName>.wgt`.
- `tvs install tizen` and `tvs run tizen` use `--device <serial>` as `sdb devices` lists it, or a
  TV's IP (`sdb connect <ip>:26101` first). Without `--device`, the only connected TV; with none or
  several, the error says what to pass. Then `tizen install` and `tizen run -p <packageId>.<appName>`.
- The TV must be in Developer Mode with this computer's IP as Host PC IP.

#### Signing

`tvs` never asks for or stores a password. The `.wgt` is signed with a Tizen Studio certificate
profile (an author certificate and a Samsung distributor certificate; their passwords are in the
profile). The profile is `--profile`, else `tizen.profile`, else `TVS_TIZEN_PROFILE`, else the
active profile of the profiles file the Tizen CLI uses (`tizen cli-config -l`). When the TV refuses
the signature (`Check certificate error`), the distributor certificate does not list the TV's DUID:
make a profile with the TV connected and pass it.

### LG webOS

Tools: the webOS CLI (`npm install -g @webos-tools/cli`): `ares-package` (optional),
`ares-install`, `ares-launch`, `ares-setup-device`.

- `tvs build webos` copies `web.dir` to `<outDir>/webos/app`, writes `appinfo.json`
  (`webosAppInfo`) and the icons, then writes `<outDir>/<id>_<version>_all.ipk` with
  `ares-package --no-minify` (the web build is minified already) or, without it, the built-in
  packer (`packIpk`: the same `ar` and `tar` layout, made in JavaScript).
- `tvs install webos` and `tvs run webos` run `ares-install` and `ares-launch` with
  `--device <name>` (a device added with `ares-setup-device`), or the ares default device.

### Apple TV (experimental)

tvOS has no WebView, so a web build cannot run there. `tvs` builds and runs a **NativeScript**
app instead (JavaScript on V8 with native UIKit views), in the folder `tvos.project`:

- `tvs build tvos` runs `ns build tvos` there; `tvs run tvos` runs `ns run tvos --emulator
--no-watch` (the Apple TV simulator) or `ns run tvos --device <id> --no-watch`. `tvs install tvos`
  is not offered: the NativeScript CLI installs as part of a run.
- `tvs devices` lists the Apple TV simulators (`xcrun simctl list devices available`).
- It needs macOS, Xcode with the tvOS platform, and the NativeScript CLI with tvOS support. That
  support is new upstream (merged in September 2026) and ships on the `tvos` npm tag only:
  `npm install -g nativescript@tvos`, `@nativescript/tvos` (9.1.0) and `@nativescript/core@tvos`
  in the project. The stable `nativescript` CLI (9.1.2) has no `tvos` platform yet.
- What `tvs` does not do yet: the web app does not run on Apple TV. The app's UI there is the
  NativeScript app's; drawing `@tv-stack/renderer` into it (planned as `@tv-stack/shell`) is not
  built. The NativeScript CLI's own limits apply (on a network-paired Apple TV: no HMR, debugger or
  console streaming).

### Another platform

Each platform is a `Platform` object (`@tv-stack/cli/node`): its tools (for `doctor`), `build`,
`install`, `launch`, `devices`, and whether it uses the web build. The commands call only that
interface, so another target is one more object in `PLATFORMS` (or in `main(argv, { platforms })`).

## Node API

`@tv-stack/cli/node` exports what the binary uses: `main`, `loadConfig`, `resolveConfig`,
`initConfig`, `doctor`, the platforms (`tizenPlatform`, `webosPlatform`, `tvosPlatform`), the
generators (`tizenConfigXml`, `webosAppInfo`, `packIpk`), the device list readers, `createRunner`
and the `ToolRunner` interface every SDK call goes through (tests pass a fake one).

## Errors

`TvsError` with a `code`: `BAD_ARGS`, `CONFIG_NOT_FOUND`, `BAD_CONFIG`, `TOOL_MISSING` (with how
to get the tool), `TOOL_FAILED` (with the end of the tool's output and a hint when one is known),
`NOT_BUILT` (run `tvs build` first), `NO_DEVICE`, `UNSUPPORTED`.

## Tested

- Unit tests (Vitest, every SDK tool mocked): config loading and checks, `config.xml` and
  `appinfo.json`, the `.ipk` archive read back, the device list readers, and every command's
  calls to the tools.
- By hand on macOS with the real tools: `tvs build all` with Tizen Studio and the webOS CLI (the
  built-in `.ipk` matches the layout `ares-package` writes); `tvs run tizen --device <IP>` built,
  signed, installed and started the app on a Samsung TV (UA43TU8000). `tvs doctor` and `tvs
devices` against the installed SDKs.
- Not tested: the built-in `.ipk` and `tvs run webos` on an LG TV or emulator, and the Apple TV
  commands with a real `ns` and Xcode.

## Limits

- No signing for webOS (webOS apps are not signed by the developer) and no store upload.
- `tvs run` does not watch files or reload; use the web dev server for that.
- Windows: the SDKs' `.bat` and `.cmd` tools run through a shell; not tested there.
