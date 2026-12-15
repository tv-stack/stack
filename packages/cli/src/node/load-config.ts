import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { TvsConfig } from "../config";
import { TvsError } from "./errors";

/** The config file names `tvs` looks for, in this order. */
export const CONFIG_FILES = ["tvs.config.ts", "tvs.config.mts", "tvs.config.js", "tvs.config.mjs"];

/** A checked config with its paths made absolute. */
export interface ResolvedConfig {
  /** The config as written (checked). */
  config: TvsConfig;
  /** The config file. */
  file: string;
  /** The config's folder: the app's root. */
  root: string;
  /** The built web app's folder. */
  webDir: string;
  /** Where packages are written. */
  outDir: string;
  /** The icon file, when the config names one. */
  icon: string | undefined;
}

/** The config file in `dir`, or `undefined`. */
export function findConfig(dir: string): string | undefined {
  return CONFIG_FILES.map((f) => join(dir, f)).find((f) => existsSync(f));
}

/**
 * Loads and checks the config: `file` when given (relative to `cwd`), else the first of
 * {@link CONFIG_FILES} in `cwd`. TypeScript configs load natively on Node 22.18 and later, and
 * through `module.stripTypeScriptTypes` on 22.13 to 22.17.
 */
export async function loadConfig(cwd: string, file?: string): Promise<ResolvedConfig> {
  const path = file ? resolve(cwd, file) : findConfig(cwd);
  if (!path || !existsSync(path)) {
    throw new TvsError(
      "CONFIG_NOT_FOUND",
      file
        ? `The config file ${path} does not exist.`
        : `No tvs.config.ts in ${cwd}. Run tvs init to write one, or pass --config <file>.`,
    );
  }
  let mod: { default?: unknown };
  try {
    mod = await importConfig(path);
  } catch (error) {
    if (error instanceof TvsError) throw error;
    throw new TvsError(
      "BAD_CONFIG",
      `${basename(path)} could not be loaded: ${error instanceof Error ? error.message : String(error)}`,
      error,
    );
  }
  return resolveConfig(mod.default, path);
}

async function importConfig(path: string): Promise<{ default?: unknown }> {
  const url = pathToFileURL(path).href;
  try {
    return await import(/* @vite-ignore */ url);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (!/\.m?ts$/.test(path) || (code !== "ERR_UNKNOWN_FILE_EXTENSION" && !(error instanceof SyntaxError)))
      throw error;
    // Node before 22.18 does not run TypeScript by itself: strip the types into a module next to
    // the config (so its imports resolve the same), load it and remove it.
    const strip = (nodeModule as { stripTypeScriptTypes?: (code: string) => string }).stripTypeScriptTypes;
    if (!strip) {
      throw new TvsError(
        "BAD_CONFIG",
        `This Node (${process.version}) cannot load ${basename(path)}: use Node 22.13 or later, or name it tvs.config.js.`,
      );
    }
    const temp = join(dirname(path), `.tvs.config.${process.pid}.${Date.now()}.mjs`);
    writeFileSync(temp, strip(readFileSync(path, "utf8")));
    try {
      return await import(/* @vite-ignore */ pathToFileURL(temp).href);
    } finally {
      rmSync(temp, { force: true });
    }
  }
}

const RESERVED_WEBOS = /^(com\.palm|com\.webos|com\.lge|com\.palmdts)(\.|$)/;

/** Checks a config object (the default export of a config file) and makes its paths absolute. */
export function resolveConfig(value: unknown, file: string): ResolvedConfig {
  const problems: string[] = [];
  if (!value || typeof value !== "object") {
    throw new TvsError(
      "BAD_CONFIG",
      `${basename(file)} has no config: export default defineConfig({ id, name, version }).`,
    );
  }
  const c = value as TvsConfig;
  const str = (v: unknown) => typeof v === "string" && v.length > 0;
  if (!str(c.id) || !/^[A-Za-z][\w-]*(\.[\w-]+)+$/.test(c.id))
    problems.push(`id must be a reverse-DNS id such as "com.example.news" (got ${JSON.stringify(c.id)})`);
  if (!str(c.name)) problems.push("name must be a non-empty string");
  if (!str(c.version) || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(c.version))
    problems.push(`version must be major.minor.patch, numbers only (got ${JSON.stringify(c.version)})`);
  if (c.icon !== undefined && !str(c.icon)) problems.push("icon must be a path to a PNG");
  if (c.web?.command !== undefined && c.web.command !== false && !str(c.web.command))
    problems.push("web.command must be a command line or false");
  if (c.tizen) {
    if (!str(c.tizen.packageId) || !/^[A-Za-z0-9]{10}$/.test(c.tizen.packageId))
      problems.push(
        `tizen.packageId must be 10 letters or digits (got ${JSON.stringify(c.tizen.packageId)}); tvs init makes one`,
      );
    if (c.tizen.appName !== undefined && !/^[A-Za-z0-9]+$/.test(c.tizen.appName))
      problems.push("tizen.appName must be letters and digits only");
  }
  if (c.webos) {
    const id = c.webos.id ?? c.id;
    if (c.webos.id !== undefined && !/^[a-z0-9][a-z0-9.+-]*$/.test(c.webos.id))
      problems.push("webos.id must be lowercase letters, digits, '.', '+' and '-'");
    if (typeof id === "string" && RESERVED_WEBOS.test(id.toLowerCase()))
      problems.push(`the webOS app id ${id} starts with a prefix LG reserves (com.palm, com.webos, com.lge)`);
    if (c.webos.packager !== undefined && !["auto", "ares", "builtin"].includes(c.webos.packager))
      problems.push('webos.packager must be "auto", "ares" or "builtin"');
  }
  if (c.desktop) {
    const d = c.desktop;
    const identifier = d.identifier ?? c.id;
    if (typeof identifier !== "string" || !/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(identifier))
      problems.push(
        `the desktop identifier ${JSON.stringify(identifier)} must be reverse-DNS with letters, digits, '-' and '.' only` +
          (d.identifier === undefined ? " (set desktop.identifier)" : ""),
      );
    else if (/\.app$/i.test(identifier))
      problems.push(`the desktop identifier ${identifier} must not end in .app (macOS takes it for the bundle)`);
    for (const key of ["width", "height"] as const) {
      const v = d.window?.[key];
      if (v !== undefined && !(Number.isInteger(v) && v > 0))
        problems.push(`desktop.window.${key} must be a whole number of pixels`);
    }
    if (d.bundle !== undefined) {
      const known = ["app", "dmg", "msi", "nsis", "appimage", "deb", "rpm"];
      const bad = Array.isArray(d.bundle) ? d.bundle.filter((b) => !known.includes(b)) : [d.bundle];
      if (bad.length || !Array.isArray(d.bundle) || !d.bundle.length)
        problems.push(`desktop.bundle must be a list of ${known.join(", ")} (got ${JSON.stringify(d.bundle)})`);
    }
    if (d.devCommand !== undefined && d.devCommand !== false && !str(d.devCommand))
      problems.push("desktop.devCommand must be a command line or false");
    if (d.devUrl !== undefined && !/^https?:\/\/[^\s/]+/.test(String(d.devUrl)))
      problems.push(`desktop.devUrl must be an http:// or https:// address (got ${JSON.stringify(d.devUrl)})`);
  }
  if (problems.length) {
    throw new TvsError("BAD_CONFIG", `${basename(file)} is not valid:\n  - ${problems.join("\n  - ")}`);
  }
  const root = dirname(file);
  return {
    config: c,
    file,
    root,
    webDir: resolve(root, c.web?.dir ?? "dist"),
    outDir: resolve(root, c.outDir ?? "dist-tv"),
    icon: c.icon ? resolve(root, c.icon) : undefined,
  };
}
