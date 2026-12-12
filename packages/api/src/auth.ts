// Auth, opt-in: import { createAuth } from "@js-stack/api/auth", then pass it as the `auth` option
// of createApiClient. The app keeps the tokens wherever it wants; this module only asks for them.
import { isApiError, type ApiError } from "./errors";
import type { ApiAuth } from "./types";

/** A token, or none (`null`, `undefined` or `""`: the request goes without credentials). */
export type AuthToken = string | null | undefined;

/** Options of {@link createAuth}. */
export interface AuthOptions {
  /** Returns the current access token, from wherever the app keeps it. Read before every request. */
  getToken: () => AuthToken | Promise<AuthToken>;
  /**
   * Gets a new token and stores it where `getToken` reads it. Resolve when done; reject (or resolve
   * `false`) when it failed. Called once for all requests that got a 401 at the same time. Send its
   * own request with `auth: false` (or through a client without auth); a request it starts
   * synchronously is recognised and never refreshes again. Without it, a 401 calls `onAuthError`.
   */
  refreshToken?: () => Promise<unknown>;
  /** Called once per failed refresh, with its error: log the user out here. */
  onAuthError?: (error: unknown) => void;
  /** The word before the token in the header. Default `Bearer`; `""` sends the token alone. */
  scheme?: string;
  /** The header that carries the token. Default `Authorization`. */
  header?: string;
  /**
   * The headers for a token, for schemes the two options above do not cover (for example
   * `(token) => ({ "X-Api-Key": token })`). Replaces `scheme` and `header`.
   */
  headers?: (token: string) => Record<string, string>;
  /** Which errors mean the token is not valid. Default: kind `http` with status 401. */
  isAuthError?: (error: ApiError) => boolean;
}

/** The auth that {@link createAuth} makes: pass it as `auth` to `createApiClient`. */
export interface Auth extends ApiAuth {
  /**
   * Refreshes the token now, or joins the refresh in flight. Resolves `true` when it worked and
   * `false` when it failed (`onAuthError` has then been called).
   */
  refresh(): Promise<boolean>;
}

/**
 * Makes the auth of a client: each request gets the token from `getToken` in a header. On a 401
 * the token is refreshed once for all requests that failed (one `refreshToken` call in flight,
 * shared), then each of them is sent again, once. When the refresh fails, `onAuthError` is called
 * and every waiting request rejects with its 401 error. Requests that start while a refresh is in
 * flight wait for it before they are sent.
 *
 * ```ts
 * const auth = createAuth({
 *   getToken: () => localStorage.getItem("token"),
 *   refreshToken: async () => {
 *     const res = await api<{ token: string }>({ path: "/auth/refresh", method: "POST", auth: false });
 *     localStorage.setItem("token", res.token);
 *   },
 *   onAuthError: () => logout(),
 * });
 * export const api = createApiClient({ baseUrl: "https://api.example.com", auth });
 * ```
 */
export function createAuth(options: AuthOptions): Auth {
  const scheme = options.scheme != null ? options.scheme : "Bearer";
  const header = options.header || "Authorization";
  const isAuthError = options.isAuthError || ((error: ApiError) => error.kind === "http" && error.status === 401);
  let refreshing: Promise<boolean> | undefined;
  // True while `refreshToken` runs its synchronous part: a request started then is the refresh's own.
  let inRefreshCall = false;

  const headersFor = (token: AuthToken): Record<string, string> => {
    if (token == null || token === "") return {};
    if (options.headers) return options.headers(token);
    return { [header]: scheme ? scheme + " " + token : token };
  };

  const fail = (error: unknown) => {
    try {
      if (options.onAuthError) options.onAuthError(error);
    } catch {}
    return false;
  };

  function refresh(): Promise<boolean> {
    if (refreshing) return refreshing;
    let started: Promise<unknown>;
    inRefreshCall = true;
    try {
      started = options.refreshToken
        ? Promise.resolve(options.refreshToken())
        : Promise.reject(new Error("No refreshToken option: a 401 cannot be recovered."));
    } catch (error) {
      started = Promise.reject(error);
    } finally {
      inRefreshCall = false;
    }
    const done = started
      .then(
        (result) => (result === false ? fail(new Error("refreshToken resolved false.")) : true),
        (error: unknown) => fail(error),
      )
      .then((ok) => {
        if (refreshing === done) refreshing = undefined;
        return ok;
      });
    refreshing = done;
    return done;
  }

  async function run<T>(send: (headers: Record<string, string>) => Promise<T>): Promise<T> {
    // The refresh's own request: sent with the token there is, and its 401 is not recovered.
    if (inRefreshCall) return send(headersFor(await options.getToken()));
    if (refreshing) await refreshing;
    const token = await options.getToken();
    try {
      return await send(headersFor(token));
    } catch (error) {
      if (!isApiError(error) || !isAuthError(error)) throw error;
      let ok: boolean;
      if (refreshing) {
        ok = await refreshing;
      } else {
        const current = await options.getToken();
        // Another request refreshed the token after this one was sent: try the new one.
        ok = !refreshing && current != null && current !== "" && current !== token ? true : await refresh();
      }
      if (!ok) throw error;
      // Once: a second 401 rejects.
      return send(headersFor(await options.getToken()));
    }
  }

  return { run, refresh };
}
