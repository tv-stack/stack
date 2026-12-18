/** A platform `tvs` knows: Samsung Tizen, LG webOS, Apple TV, and the desktop apps of macOS, Windows and Linux. */
export type PlatformName = "tizen" | "webos" | "tvos" | DesktopPlatformName;

/** A desktop platform: an app for macOS, Windows or Linux, built with Tauri 2 on that same OS. */
export type DesktopPlatformName = "mac" | "windows" | "linux";

/**
 * A desktop package Tauri makes. Each one is made only on its own OS: `app` and `dmg` on macOS,
 * `msi` and `nsis` (a setup `.exe`) on Windows, `appimage`, `deb` and `rpm` on Linux.
 */
export type DesktopBundle = "app" | "dmg" | "msi" | "nsis" | "appimage" | "deb" | "rpm";

/** How the app's web part is built before it is packaged. */
export interface WebConfig {
  /**
   * The command that builds the web app, run in a shell in the config's folder with the project's
   * `node_modules/.bin` on the `PATH`. Default `"vite build"`. `false` skips the build: `dir` must
   * already hold the built app.
   */
  command?: string | false;
  /** The folder the build writes, relative to the config's folder. Default `"dist"`. */
  dir?: string;
  /** The page the TV opens, relative to `dir`. Default `"index.html"`. */
  entry?: string;
}

/** Settings for Samsung Tizen TVs (a `.wgt` signed by the Tizen CLI). */
export interface TizenConfig {
  /** The Tizen package id: 10 letters or digits, unique on the TV. `tvs init` makes one. */
  packageId: string;
  /**
   * The app's name in its Tizen application id (`<packageId>.<appName>`): letters and digits.
   * Default: `name` without the other characters.
   */
  appName?: string;
  /** The widget id in config.xml (an IRI). Default `"http://" + id`. */
  widgetId?: string;
  /**
   * The Tizen Studio certificate profile that signs the package (author and distributor
   * certificates; their passwords stay in the profile). Default: `TVS_TIZEN_PROFILE`, else the
   * profile marked active in the Tizen CLI's `profiles.xml`.
   */
  profile?: string;
  /** Privileges beyond `http://tizen.org/privilege/internet`, as full URIs. */
  privileges?: string[];
  /** Origins the app may reach (`<access origin>`). Default `["*"]`. */
  access?: string[];
  /** The lowest Tizen version (`required_version`). Default `"2.3"`. */
  requiredVersion?: string;
}

/** Settings for LG webOS TVs (an `.ipk`). */
export interface WebosConfig {
  /** The webOS app id. Default: `id`. Lowercase letters, digits, `.`, `+` and `-`. */
  id?: string;
  /** The vendor shown in appinfo.json. Default: `vendor`, else `name`. */
  vendor?: string;
  /** A large icon (130 x 130 PNG), relative to the config's folder. */
  largeIcon?: string;
  /** The app's resolution in appinfo.json. Default `"1920x1080"`. */
  resolution?: string;
  /**
   * The app handles the remote's Back key itself (appinfo.json): webOS sends it as key 461 and does not
   * go back in the page's history as well. Default `true`: an app that also went back on 461 (every
   * tv-ui app) would go back twice with `false`, and on its first screen would never get the key.
   */
  disableBackHistoryAPI?: boolean;
  /**
   * What makes the `.ipk`: `"ares"` (the webOS CLI's `ares-package`), `"builtin"` (a packer in
   * JavaScript, no SDK needed) or `"auto"` (`ares-package` when it is on the `PATH`, else the
   * built-in one). Default `"auto"`.
   */
  packager?: "auto" | "ares" | "builtin";
  /** More fields for appinfo.json; they override the generated ones. */
  appinfo?: Record<string, unknown>;
}

/** Settings for Apple TV, through a NativeScript project (experimental, see `@tv-stack/nativescript`). */
export interface TvosConfig {
  /**
   * The folder of the NativeScript project that runs the app on Apple TV (it holds
   * `nativescript.config.ts` and its own `node_modules` with the NativeScript CLI), relative to the
   * config's folder. Default `"nativescript"`, beside `src/`.
   */
  project?: string;
}

/** The desktop app's window. */
export interface DesktopWindowConfig {
  /** The window's width in pixels. Default `1280`. */
  width?: number;
  /** The window's height in pixels. Default `720`. */
  height?: number;
  /** Open the window full screen. Default `false`. */
  fullscreen?: boolean;
  /** Let the user resize the window. Default `true`. */
  resizable?: boolean;
  /** The window's title. Default: `name`. */
  title?: string;
}

/**
 * Settings for desktop apps (macOS, Windows, Linux) through Tauri 2. `tvs` writes the Tauri
 * project's `tauri.conf.json` from these on every `tvs build` and `tvs run` of a desktop platform.
 */
export interface DesktopConfig {
  /**
   * The folder of the Tauri project (it holds `src-tauri/`), relative to the config's folder.
   * Default `"desktop"`, beside `src/`. `tvs init desktop` writes it.
   */
  project?: string;
  /**
   * The bundle identifier, reverse-DNS (letters, digits, `-` and `.`), not ending in `.app`.
   * Default: `id`.
   */
  identifier?: string;
  /** The window. */
  window?: DesktopWindowConfig;
  /**
   * The packages to make. `tvs build` makes the ones of the OS it runs on and leaves the others to a
   * build on their OS. Default: `["app", "dmg"]` on macOS, `["nsis"]` on Windows,
   * `["deb", "appimage"]` on Linux.
   */
  bundle?: DesktopBundle[];
  /**
   * The command that serves the web app for `tvs run`, run by Tauri in the config's folder.
   * Default `"vite --port 1420 --strictPort"`. `false`: start the dev server yourself.
   */
  devCommand?: string | false;
  /** The address of that dev server. Default `"http://localhost:1420"`. */
  devUrl?: string;
  /**
   * More fields for `tauri.conf.json`, merged over the generated ones (objects merge, other values
   * replace), such as `{ bundle: { category: "Video" } }`.
   */
  tauri?: Record<string, unknown>;
}

/** The app as `tvs` sees it: the contents of `tvs.config.ts`. */
export interface TvsConfig {
  /** The app id in reverse-DNS form, such as `"com.example.news"`. */
  id: string;
  /** The app's name, shown on the TV. */
  name: string;
  /** The version, `major.minor.patch` (numbers only, as the TV stores ask). */
  version: string;
  /** A short description. */
  description?: string;
  /** Who makes the app. */
  vendor?: string;
  /**
   * The app icon, a square PNG relative to the config's folder (Tizen shows 117 x 117, webOS
   * 80 x 80; desktop apps take it at 1024 x 1024 or less). Without one, `tvs build` writes a plain placeholder and says so.
   */
  icon?: string;
  /** The web build. */
  web?: WebConfig;
  /** Where packages are written, relative to the config's folder. Default `"dist-tv"`. */
  outDir?: string;
  /** Samsung Tizen. */
  tizen?: TizenConfig;
  /** LG webOS. */
  webos?: WebosConfig;
  /** Apple TV (experimental, through NativeScript). */
  tvos?: TvosConfig;
  /** Desktop apps for macOS, Windows and Linux (Tauri 2). */
  desktop?: DesktopConfig;
}

/** Types a `tvs.config.ts` and returns it as it is: `export default defineConfig({ ... })`. */
export function defineConfig(config: TvsConfig): TvsConfig {
  return config;
}
