/**
 * What went wrong, as a stable string an app can branch on:
 *
 * - `timeout`: no complete response within the timeout; the request was aborted.
 * - `network`: `fetch` failed (no connection, DNS, CORS, the connection dropped while reading).
 * - `http`: the server answered with a status outside 200-299; `status` and `body` say what.
 * - `abort`: the caller's `signal` aborted the request.
 * - `parse`: the response is not valid JSON (`responseType: "json"`); `body` holds its text.
 */
export type ApiErrorKind = "timeout" | "network" | "http" | "abort" | "parse";

/**
 * An error of @js-stack/api. Every failed request rejects with one. `B` types the body of an error
 * response (`ApiError<{ message: string }>`); nothing checks it at run time.
 */
export class ApiError<B = unknown> extends Error {
  // `declare`: set in the constructor, so the build emits no class field helpers.
  /** What failed. */
  declare readonly kind: ApiErrorKind;
  /** The HTTP status, when a response came (kinds `http` and `parse`). */
  declare readonly status: number | undefined;
  /** The response body: parsed JSON when the response says JSON, else its text (kinds `http` and `parse`). */
  declare readonly body: B | undefined;
  /** The response, when one came. Its body has been read. */
  declare readonly response: Response | undefined;
  /** The method of the request. */
  declare readonly method: string;
  /** The URL of the request, query string included. */
  declare readonly url: string;
  /** The error that caused this one (the `fetch` or JSON error), when there is one. */
  declare readonly cause: unknown;

  constructor(
    kind: ApiErrorKind,
    message: string,
    request: { method: string; url: string },
    extra: { status?: number; body?: B; response?: Response; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "ApiError";
    const self = this as { -readonly [K in keyof ApiError<B>]: ApiError<B>[K] };
    self.kind = kind;
    self.method = request.method;
    self.url = request.url;
    self.status = extra.status;
    self.body = extra.body;
    self.response = extra.response;
    self.cause = extra.cause;
  }
}

/**
 * Whether `error` is an {@link ApiError}, optionally of one kind. `B` types its body:
 * `isApiError<{ message: string }>(error, "http")`.
 */
export function isApiError<B = unknown>(error: unknown, kind?: ApiErrorKind): error is ApiError<B> {
  return error instanceof ApiError && (!kind || error.kind === kind);
}
