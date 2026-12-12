import { ApiError, isApiError } from "./errors";
import type { ApiClient, ApiConfig, ApiOptions } from "./types";

/** The timeout of a request when neither the client nor the config sets one, in milliseconds. */
export const DEFAULT_TIMEOUT = 30000;

/**
 * The URL a config points at: `url`, or `baseUrl` (the config's, else `baseUrl` given here) and
 * `path` joined with one slash, then `params` as a query string.
 */
export function buildUrl(config: ApiConfig, baseUrl?: string): string {
  let url = config.url;
  if (url == null) {
    const path = config.path || "";
    const base = config.baseUrl != null ? config.baseUrl : baseUrl;
    url = !base || /^[a-z][a-z\d+.-]*:/i.test(path) ? path : join(base, path);
  }
  const query: string[] = [];
  const params = config.params || {};
  for (const name of Object.keys(params)) {
    const value = params[name];
    for (const one of Array.isArray(value) ? value : [value]) {
      if (one != null) query.push(encodeURIComponent(name) + "=" + encodeURIComponent(String(one)));
    }
  }
  if (!query.length) return url;
  const hash = url.indexOf("#");
  const tail = hash < 0 ? "" : url.slice(hash);
  const head = hash < 0 ? url : url.slice(0, hash);
  return (
    head + (head.indexOf("?") < 0 ? "?" : head.endsWith("?") || head.endsWith("&") ? "" : "&") + query.join("&") + tail
  );
}

function join(base: string, path: string): string {
  if (!path) return base;
  return base.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, "");
}

/** A body that goes out as JSON: plain objects, arrays, numbers, booleans and null. */
function isJsonBody(body: unknown): boolean {
  if (body === null || typeof body === "number" || typeof body === "boolean" || Array.isArray(body)) return true;
  if (typeof body !== "object") return false;
  const proto = Object.getPrototypeOf(body);
  return proto === Object.prototype || proto === null;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === name);
}

/** Reads the body of a failed response: JSON when it says so and parses, else text. */
async function errorBody(response: Response): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch {
    return undefined;
  }
  if (/json/i.test(response.headers.get("content-type") || "")) {
    try {
      return JSON.parse(text);
    } catch {}
  }
  return text;
}

/**
 * Sends one request and reads its response. A status outside 200-299, a network failure, a
 * timeout, an abort or a body that is not JSON rejects with an {@link ApiError}.
 *
 * Without a client, `fetchApi` uses the global `fetch` and only the options given here; see
 * {@link createApiClient} for one set of options shared by many requests.
 *
 * ```ts
 * const user = await fetchApi<User>({ url: "https://api.example.com/users/42" });
 * ```
 */
export function fetchApi<T = unknown>(config: ApiConfig, options: ApiOptions = {}): Promise<T> {
  const auth = config.auth === false ? undefined : options.auth;
  const result = auth ? auth.run((headers) => send<T>(config, options, headers)) : send<T>(config, options, undefined);
  const onError = options.onError;
  if (!onError) return result;
  return result.catch((error: unknown) => {
    if (isApiError(error) && error.kind !== "abort") onError(error);
    throw error;
  });
}

async function send<T>(config: ApiConfig, options: ApiOptions, authHeaders: Record<string, string> | undefined) {
  const method = (config.method || "GET").toUpperCase();
  const url = buildUrl(config, options.baseUrl);
  const request = { method, url };
  const name = `${method} ${url}`;
  const signal = options.signal;
  if (signal && signal.aborted) throw new ApiError("abort", `Request ${name} was aborted.`, request);

  const base = typeof options.headers === "function" ? options.headers() : options.headers;
  const headers: Record<string, string> = { ...base, ...config.headers, ...authHeaders };
  let body = config.body as BodyInit | undefined;
  if (body !== undefined && isJsonBody(body)) {
    body = JSON.stringify(body);
    if (!hasHeader(headers, "content-type")) headers["Content-Type"] = "application/json";
  }

  // One controller per attempt: the timeout and the caller's signal both abort it. Every path
  // below ends in `finally`, which clears the timer and the listener.
  const controller = new AbortController();
  let reason: "timeout" | "abort" | undefined;
  const abort = () => {
    reason = reason || "abort";
    controller.abort();
  };
  const timeout = config.timeout != null ? config.timeout : options.timeout != null ? options.timeout : DEFAULT_TIMEOUT;
  const timer =
    timeout > 0
      ? setTimeout(() => {
          reason = reason || "timeout";
          controller.abort();
        }, timeout)
      : undefined;
  if (signal) signal.addEventListener("abort", abort);

  const failed = (error: unknown, what: string) => {
    if (reason === "timeout")
      return new ApiError("timeout", `Request ${name} timed out after ${timeout} ms.`, request, { cause: error });
    if (reason === "abort") return new ApiError("abort", `Request ${name} was aborted.`, request, { cause: error });
    const detail = error instanceof Error ? error.message : String(error);
    return new ApiError(
      "network",
      `Request ${name} failed ${what}: ${detail}. Check the connection and the URL.`,
      request,
      { cause: error },
    );
  };

  try {
    const doFetch = options.fetch || fetch;
    let response: Response;
    try {
      response = await doFetch(url, { method, headers, body, signal: controller.signal });
    } catch (error) {
      throw failed(error, "before a response came");
    }
    if (!response.ok) {
      const errBody = await errorBody(response);
      if (reason) throw failed(undefined, "while reading the response");
      const status = `HTTP ${response.status}${response.statusText ? " " + response.statusText : ""}`;
      throw new ApiError("http", `Request ${name} failed with ${status}.`, request, {
        status: response.status,
        body: errBody,
        response,
      });
    }
    const type = config.responseType || "json";
    if (type === "raw") return response as unknown as T;
    let data: unknown;
    try {
      data = type === "blob" ? await response.blob() : await response.text();
    } catch (error) {
      throw failed(error, "while reading the response");
    }
    if (type !== "json") return data as T;
    const text = data as string;
    if (text === "") return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch (error) {
      throw new ApiError("parse", `Request ${name} returned a body that is not valid JSON.`, request, {
        status: response.status,
        body: text,
        response,
        cause: error,
      });
    }
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", abort);
  }
}

/**
 * Makes a client: {@link fetchApi} with these options applied to each call. A call's own options
 * override them; `headers` of both are merged (the call's win).
 *
 * ```ts
 * export const api = createApiClient({ baseUrl: "https://api.example.com/v1", timeout: 10000 });
 * const users = await api<User[]>({ path: "/users", params: { page: 2 } });
 * ```
 */
export function createApiClient(defaults: ApiOptions = {}): ApiClient {
  return <T = unknown>(config: ApiConfig, options?: ApiOptions) => {
    if (!options) return fetchApi<T>(config, defaults);
    const a = defaults.headers;
    const b = options.headers;
    const headers =
      a && b ? () => ({ ...(typeof a === "function" ? a() : a), ...(typeof b === "function" ? b() : b) }) : b || a;
    return fetchApi<T>(config, { ...defaults, ...options, headers });
  };
}
