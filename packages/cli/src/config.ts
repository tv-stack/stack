/** A platform `tvs` knows: Samsung Tizen, LG webOS, Apple TV. */
export type PlatformName = "tizen" | "webos" | "tvos";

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
  /** Let the app handle the Back key itself (appinfo.json). Default `false`. */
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
   * 80 x 80). Without one, `tvs build` writes a plain placeholder and says so.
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
}

/** Types a `tvs.config.ts` and returns it as it is: `export default defineConfig({ ... })`. */
export function defineConfig(config: TvsConfig): TvsConfig {
  return config;
}
