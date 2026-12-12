// Solid hooks, opt-in: import { useFetchData, useMutateData } from "@js-stack/api/solid". Needs
// @tanstack/solid-query (6, for Solid 2) and solid-js, and a QueryClientProvider above (or the
// `queryClient` option).
import { useMutation, useQuery } from "@tanstack/solid-query";
import type {
  QueryClient,
  QueryOptions,
  UndefinedInitialDataOptions,
  UseMutationOptions,
  UseMutationResult,
  UseQueryResult,
} from "@tanstack/solid-query";
import type { Accessor } from "solid-js";
import type { ApiError } from "./errors";
import { fetchApi } from "./fetch-api";
import type { ApiClient, ApiConfig } from "./types";

/** A value, or an accessor that returns it (read in a tracking scope, so a change is seen). */
export type MaybeAccessor<T> = T | Accessor<T>;

/** The query key {@link useFetchData} gives a config: `[url, { method, params, body }]`. */
export type ApiQueryKey = [string, { method: string; params?: ApiConfig["params"]; body?: unknown }];

/**
 * The query key of a config: its URL (`url`, or `baseUrl` and `path` joined, without the query
 * string) first, so `invalidateQueries({ queryKey: [url] })` matches every query of that URL;
 * then the method, `params` and `body`. Headers, timeout and the client's `baseUrl` are not part
 * of it.
 */
export function apiQueryKey(config: ApiConfig): ApiQueryKey {
  const path = config.path || "";
  const url =
    config.url != null
      ? config.url
      : config.baseUrl
        ? config.baseUrl.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, "")
        : path;
  const rest: ApiQueryKey[1] = { method: (config.method || "GET").toUpperCase() };
  if (config.params) rest.params = config.params;
  if (config.body !== undefined) rest.body = config.body;
  return [url, rest];
}

/** Query options of {@link useFetchData}: those of `useQuery` but `queryFn`; `queryKey` is optional. */
export type FetchDataQueryOptions<T, TData = T> = Omit<QueryOptions<T, ApiError, TData>, "queryFn" | "queryKey"> & {
  /** The query key. Default: {@link apiQueryKey} of the config. */
  queryKey?: readonly unknown[];
};

/** Options of {@link useFetchData}. */
export interface FetchDataOptions<T, TData = T> {
  /** The request. An accessor makes the query follow it: a new config is a new key and a new fetch. */
  apiConfig: MaybeAccessor<ApiConfig>;
  /** Options of `useQuery` (`enabled`, `staleTime`, `select`, ...), or an accessor of them. */
  queryOptions?: MaybeAccessor<FetchDataQueryOptions<T, TData>>;
  /** The client that sends the request. Default: {@link fetchApi} without options. */
  client?: ApiClient;
  /** The query client. Default: the one of the nearest `QueryClientProvider`. */
  queryClient?: Accessor<QueryClient>;
}

const read = <T>(value: MaybeAccessor<T>): T => (typeof value === "function" ? (value as Accessor<T>)() : value);

/**
 * Fetches a config with `useQuery`. The query key comes from the config unless `queryOptions`
 * has one, and the query's `signal` goes to the request, so a cancelled query aborts it.
 *
 * ```tsx
 * const user = useFetchData<User>({
 *   apiConfig: () => ({ path: `/users/${props.id}` }),
 *   queryOptions: { staleTime: 60000 },
 *   client: api,
 * });
 * return <p>{user.data?.name}</p>;
 * ```
 */
export function useFetchData<T = unknown, TData = T>(
  options: FetchDataOptions<T, TData>,
): UseQueryResult<TData, ApiError> {
  const client = options.client || fetchApi;
  const query = (() => {
    const config = read(options.apiConfig);
    const extra = options.queryOptions ? read(options.queryOptions) : undefined;
    return {
      ...extra,
      queryKey: extra && extra.queryKey ? extra.queryKey : apiQueryKey(config),
      queryFn: ({ signal }: { signal: AbortSignal }) => client<T>(config, { signal }),
    };
  }) as UndefinedInitialDataOptions<T, ApiError, TData>;
  return useQuery(query, options.queryClient);
}

/** Mutation options of {@link useMutateData}: those of `useMutation` but `mutationFn`. */
export type MutateDataMutationOptions<T, V, C = unknown> = Omit<
  ReturnType<UseMutationOptions<T, ApiError, V, C>>,
  "mutationFn"
>;

/** Options of {@link useMutateData}. */
export interface MutateDataOptions<T, V, C = unknown> {
  /**
   * The request. A config sends the mutation's variables as its `body`; a function of the
   * variables returns the whole config.
   */
  apiConfig: ApiConfig | ((variables: V) => ApiConfig);
  /** Options of `useMutation` (`onSuccess`, `onError`, `retry`, ...), or an accessor of them. */
  mutationOptions?: MaybeAccessor<MutateDataMutationOptions<T, V, C>>;
  /** The client that sends the request. Default: {@link fetchApi} without options. */
  client?: ApiClient;
  /** The query client. Default: the one of the nearest `QueryClientProvider`. */
  queryClient?: Accessor<QueryClient>;
}

/**
 * Sends a config with `useMutation`. The variables of `mutate(variables)` are the body, or the
 * argument of `apiConfig` when it is a function.
 *
 * ```tsx
 * const save = useMutateData<User, Partial<User>>({
 *   apiConfig: { path: "/me", method: "PATCH" },
 *   mutationOptions: { onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/me"] }) },
 *   client: api,
 * });
 * save.mutate({ name: "An" });
 * ```
 */
export function useMutateData<T = unknown, V = void, C = unknown>(
  options: MutateDataOptions<T, V, C>,
): UseMutationResult<T, ApiError, V, C> {
  const client = options.client || fetchApi;
  return useMutation<T, ApiError, V, C>(() => {
    const mutation = options.mutationOptions ? read(options.mutationOptions) : undefined;
    return {
      ...mutation,
      mutationFn: (variables: V) => {
        const config = options.apiConfig;
        return client<T>(typeof config === "function" ? config(variables) : { ...config, body: variables });
      },
    };
  }, options.queryClient);
}

/**
 * The two hooks bound to one client, so components need not pass `client` each time.
 *
 * ```ts
 * export const { useFetchData, useMutateData } = createApiHooks(api);
 * ```
 */
export function createApiHooks(client: ApiClient): {
  useFetchData: <T = unknown, TData = T>(options: FetchDataOptions<T, TData>) => UseQueryResult<TData, ApiError>;
  useMutateData: <T = unknown, V = void, C = unknown>(
    options: MutateDataOptions<T, V, C>,
  ) => UseMutationResult<T, ApiError, V, C>;
} {
  return {
    useFetchData: (options) => useFetchData({ ...options, client: options.client || client }),
    useMutateData: (options) => useMutateData({ ...options, client: options.client || client }),
  };
}
