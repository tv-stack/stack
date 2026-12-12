/**
 * What went wrong, as a stable string a host can branch on:
 *
 * - `NOT_REGISTERED`: `load` or `mount` named a mini app that was never registered.
 * - `LOAD_FAILED`: the manifest, the remote entry or the exposed module did not load.
 * - `INCOMPATIBLE`: the mini app needs newer shared dependencies than the host provides
 *   (a {@link MicroCompatError}).
 * - `INVALID_ENTRY`: the module loaded but is not a mini app entry (no `mount` and no `component`).
 * - `MOUNT_FAILED`: the entry's `mount` threw or rejected.
 * - `NO_FEDERATION`: there is no Module Federation instance to load through.
 */
export type MicroErrorCode =
  "NOT_REGISTERED" | "LOAD_FAILED" | "INCOMPATIBLE" | "INVALID_ENTRY" | "MOUNT_FAILED" | "NO_FEDERATION";

/** An error of @js-stack/micro. `code` says what failed, `app` which mini app, `cause` the original error. */
export class MicroError extends Error {
  // `declare`: set in the constructor, so the build emits no class field helpers.
  /** What failed. */
  declare readonly code: MicroErrorCode;
  /** The mini app's name, when the error is about one. */
  declare readonly app: string | undefined;
  /** The error that caused this one, when there is one. */
  declare readonly cause: unknown;

  constructor(code: MicroErrorCode, message: string, app?: string, cause?: unknown) {
    super(message);
    this.name = "MicroError";
    const self = this as { code: MicroErrorCode; app: string | undefined; cause: unknown };
    self.code = code;
    self.app = app;
    self.cause = cause;
  }
}

/** One shared dependency a mini app needs in a version the host does not have. */
export interface CompatIssue {
  /** The shared package, e.g. `solid-js`. */
  name: string;
  /** The range the mini app was built against (its `requiredVersion`), e.g. `^2.1.0`. */
  required: string;
  /** The version the host provides, e.g. `2.0.5`. */
  host: string;
}

/**
 * The mini app needs newer shared dependencies than the host provides. Loading it would run it on
 * the host's copies (they are singletons), so it is refused before its code is fetched.
 */
export class MicroCompatError extends MicroError {
  /** Every shared dependency that does not match, in the manifest's order. */
  declare readonly issues: CompatIssue[];

  constructor(app: string, issues: CompatIssue[]) {
    super("INCOMPATIBLE", compatMessage(app, issues), app);
    this.name = "MicroCompatError";
    (this as { issues: CompatIssue[] }).issues = issues;
  }
}

/** The message of a {@link MicroCompatError}: one line per dependency. */
export function compatMessage(app: string, issues: CompatIssue[]): string {
  const lines = issues.map((i) => `  - ${i.name}: needs ${i.required}, the host has ${i.host}`);
  return (
    `Mini app "${app}" needs newer shared dependencies than this host has:\n${lines.join("\n")}\n` +
    `Update the host app, or build the mini app against the host's versions.`
  );
}
