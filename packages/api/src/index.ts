// @js-stack/api: requests on fetch with one config object, timeouts, cancellation and typed
// errors. Auth (`@js-stack/api/auth`) and the Solid hooks (`@js-stack/api/solid`) are opt-in
// subpaths: this entry never imports them.
export { ApiError, isApiError } from "./errors";
export type { ApiErrorKind } from "./errors";
export { buildUrl, createApiClient, DEFAULT_TIMEOUT, fetchApi } from "./fetch-api";
export type { ApiAuth, ApiClient, ApiConfig, ApiFetch, ApiOptions, ApiParam, ApiResponseType } from "./types";
