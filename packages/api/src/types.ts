// Types shared by the root entry and the opt-in subpaths (auth, solid). Types only: no code.
import type { ApiError } from "./errors";

/** A value of a query string parameter. `null` and `undefined` are left out; an array repeats the name. */
export type ApiParam = string | number | boolean | null | undefined;

/** How the body of a successful response is read. */
export type ApiResponseType = "json" | "text" | "blob" | "raw";

/** One request: where it goes, what it sends and how its response is read. */
export interface ApiConfig {
  /**
   * The full URL, absolute or relative to the page. When it is set, `baseUrl` and `path` are not
   * used.
   */
  url?: string;
  /** The start of the URL, e.g. `https://api.example.com/v1`. Overrides the client's `baseUrl`. */
  baseUrl?: string;
  /** The path after `baseUrl`, e.g. `/users/42`. One slash is kept between the two. */
  path?: string;
  /** The HTTP method. Default `GET`. */
  method?: string;
  /** Query string parameters, appended to the URL (encoded; `null` and `undefined` left out). */
  params?: Record<string, ApiParam | ApiParam[]>;
  /**
   * The request body. Plain objects, arrays, numbers and booleans are sent as JSON with
   * `Content-Type: application/json` (unless a `Content-Type` header is set). Strings and other
   * objects (`FormData`, `Blob`, `URLSearchParams`, `ArrayBuffer`, ...) are passed to `fetch` as
   * they are.
   */
  body?: unknown;
  /** Headers of this request, on top of the client's headers. */
  headers?: Record<string, string>;
  /**
   * Milliseconds before the request is aborted with an `ApiError` of kind `timeout`, reading the
   * body included. Overrides the client's `timeout`; `0` means no timeout.
   */
  timeout?: number;
  /** How the body of a successful response is read. Default `json`. */
  responseType?: ApiResponseType;
  /** `false` sends this request without the client's auth (no token, no refresh on 401). */
  auth?: false;
}

/**
 * Auth for a client: it wraps each request. `createAuth` from `@js-stack/api/auth` makes one; any
 * object with this shape works.
 */
export interface ApiAuth {
  /**
   * Runs one request. `send(headers)` sends it with these extra headers and rejects with an
   * `ApiError` when it fails; `run` may call it again (once, after a refresh).
   */
  run<T>(send: (headers: Record<string, string>) => Promise<T>): Promise<T>;
}

/** The `fetch` function a client uses: the global one by default. */
export type ApiFetch = (input: string, init: RequestInit) => Promise<Response>;

/** Options of a client ({@link createApiClient}) and of one call of {@link fetchApi}. */
export interface ApiOptions {
  /** The start of every URL whose config has no `url` and no `baseUrl` of its own. */
  baseUrl?: string;
  /** The `fetch` to use. Default: the global `fetch`. */
  fetch?: ApiFetch;
  /** Milliseconds before a request times out; `0` means never. Default `30000`. */
  timeout?: number;
  /** Headers of every request, or a function that returns them for each request. */
  headers?: Record<string, string> | (() => Record<string, string>);
  /** Auth for every request whose config does not say `auth: false`. */
  auth?: ApiAuth;
  /**
   * Called with every error before the request rejects with it (to log it or show a message).
   * Not called for kind `abort`: the caller cancelled on purpose.
   */
  onError?: (error: ApiError) => void;
  /** Aborts the request (kind `abort`), e.g. the `signal` a query gives its query function. */
  signal?: AbortSignal;
}

/** A configured {@link fetchApi}: the client's options apply to each call, then the call's own. */
export type ApiClient = <T = unknown>(config: ApiConfig, options?: ApiOptions) => Promise<T>;
