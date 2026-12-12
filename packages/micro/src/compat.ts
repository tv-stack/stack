import { satisfy } from "@module-federation/runtime";
import type { CompatIssue } from "./errors";

/** A shared dependency as a mini app's `mf-manifest.json` lists it (the fields the check reads). */
export interface RemoteShared {
  name: string;
  /** The range the mini app was built against; `false` or empty means any version. */
  requiredVersion?: string | false | null;
  /** Whether the mini app asked for one copy across host and mini apps. */
  singleton?: boolean;
}

/** A shared dependency the host provides: its version and whether it is a singleton. */
export interface HostShared {
  version: string;
  singleton?: boolean;
}

/**
 * Compares what a mini app needs with what the host provides. A dependency is an issue when the
 * host provides it, either side makes it a singleton (so the mini app would run on the host's
 * copy), and the host's version is outside the mini app's `requiredVersion`. A dependency the host
 * does not provide is not an issue: the mini app loads its own copy. Returns `[]` when it fits.
 */
export function checkShared(host: Record<string, HostShared>, remote: RemoteShared[]): CompatIssue[] {
  const issues: CompatIssue[] = [];
  for (const dep of remote) {
    const provided = Object.prototype.hasOwnProperty.call(host, dep.name) ? host[dep.name] : undefined;
    const range = dep.requiredVersion;
    if (!provided || !range || !(dep.singleton || provided.singleton)) continue;
    if (!satisfies(provided.version, range)) issues.push({ name: dep.name, required: range, host: provided.version });
  }
  return issues;
}

/** Whether `version` is inside the semver `range` (`^2.0.5`, `~1.2.0`, `>=1 <3`, `1.x`, `*`, `a || b`). */
export function satisfies(version: string, range: string): boolean {
  return satisfy(version, range);
}
