import { QueryClient } from "@tanstack/solid-query";
import { createEffect, createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { createApiClient, type ApiConfig } from "@js-stack/api";
import { apiQueryKey, createApiHooks, useFetchData, useMutateData } from "@js-stack/api/solid";
import { fakeFetch, json } from "./fake-fetch";

const roots: (() => void)[] = [];
afterEach(() => {
  while (roots.length) roots.pop()!();
});

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

/** Runs `fn` in a root that the test's cleanup disposes. */
function inRoot<T>(fn: () => T): T {
  return createRoot((dispose) => {
    roots.push(dispose);
    return fn();
  });
}

/** Records what `read` returns each time it changes (from an effect, as a component would). */
function watch<T>(read: () => T) {
  const seen: T[] = [];
  createEffect(read, (value) => void seen.push(value));
  return seen;
}

test("apiQueryKey: the URL first, then the method, params and body", () => {
  expect(apiQueryKey({ path: "/users", params: { page: 2 } })).toEqual([
    "/users",
    { method: "GET", params: { page: 2 } },
  ]);
  expect(apiQueryKey({ baseUrl: "https://a.example.com/", path: "/x", method: "post", body: { a: 1 } })).toEqual([
    "https://a.example.com/x",
    { method: "POST", body: { a: 1 } },
  ]);
  expect(apiQueryKey({ url: "https://b.example.com/y", path: "/ignored" })).toEqual([
    "https://b.example.com/y",
    { method: "GET" },
  ]);
});

test("useFetchData fetches with the client and keys the query by the config", async () => {
  const fake = fakeFetch((req) => json({ url: req.url }));
  const api = createApiClient({ baseUrl: "https://api.example.com", fetch: fake.fetch });
  const queryClient = client();
  const query = inRoot(() =>
    useFetchData<{ url: string }>({
      apiConfig: { path: "/users", params: { page: 1 } },
      client: api,
      queryClient: () => queryClient,
    }),
  );
  await vi.waitFor(() => expect(query.data).toEqual({ url: "https://api.example.com/users?page=1" }));
  expect(queryClient.getQueryData(["/users", { method: "GET", params: { page: 1 } }])).toEqual(query.data);
});

test("a queryKey in queryOptions wins over the derived one", async () => {
  const fake = fakeFetch(() => json(7));
  const queryClient = client();
  const query = inRoot(() =>
    useFetchData<number>({
      apiConfig: { url: "/n" },
      queryOptions: { queryKey: ["mine"] },
      client: createApiClient({ fetch: fake.fetch }),
      queryClient: () => queryClient,
    }),
  );
  await vi.waitFor(() => expect(query.data).toBe(7));
  expect(queryClient.getQueryData(["mine"])).toBe(7);
});

test("an accessor config is followed: a new config is a new key and a new request", async () => {
  const fake = fakeFetch((req) => json(req.url));
  const queryClient = client();
  const [id, setId] = createSignal(1);
  const { query, seen } = inRoot(() => {
    const query = useFetchData<string>({
      apiConfig: (): ApiConfig => ({ path: `/users/${id()}` }),
      client: createApiClient({ fetch: fake.fetch }),
      queryClient: () => queryClient,
    });
    return { query, seen: watch(() => query.data) };
  });
  await vi.waitFor(() => expect(query.data).toBe("/users/1"));
  setId(2);
  flush();
  await vi.waitFor(() => expect(query.data).toBe("/users/2"));
  expect(fake.requests.map((r) => r.url)).toEqual(["/users/1", "/users/2"]);
  expect(seen).toContain("/users/2");
  expect(queryClient.getQueryData(["/users/2", { method: "GET" }])).toBe("/users/2");
});

test("accessor queryOptions are followed too (enabled)", async () => {
  const fake = fakeFetch(() => json("ok"));
  const queryClient = client();
  const [on, setOn] = createSignal(false);
  const query = inRoot(() =>
    useFetchData<string>({
      apiConfig: { url: "/x" },
      queryOptions: () => ({ enabled: on() }),
      client: createApiClient({ fetch: fake.fetch }),
      queryClient: () => queryClient,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fake.requests).toHaveLength(0);
  setOn(true);
  flush();
  await vi.waitFor(() => expect(query.data).toBe("ok"));
});

test("the query's signal reaches the request: cancelling the query aborts it", async () => {
  const fake = fakeFetch(() => "hang");
  const queryClient = client();
  inRoot(() =>
    useFetchData({
      apiConfig: { url: "/slow" },
      client: createApiClient({ fetch: fake.fetch }),
      queryClient: () => queryClient,
    }),
  );
  await vi.waitFor(() => expect(fake.requests).toHaveLength(1));
  await queryClient.cancelQueries({ queryKey: ["/slow"] });
  expect(fake.requests[0].signal.aborted).toBe(true);
});

test("errors reach the query as ApiError", async () => {
  const fake = fakeFetch(() => json({ message: "nope" }, 500));
  const queryClient = client();
  const query = inRoot(() =>
    useFetchData({
      apiConfig: { url: "/x" },
      client: createApiClient({ fetch: fake.fetch }),
      queryClient: () => queryClient,
    }),
  );
  await vi.waitFor(() => expect(query.error?.kind).toBe("http"));
  expect(query.error?.status).toBe(500);
});

test("useMutateData sends the variables as the body, or builds the config from them", async () => {
  const fake = fakeFetch((req) => json({ url: req.url, body: req.body }));
  const api = createApiClient({ fetch: fake.fetch });
  const queryClient = client();
  const onSuccess = vi.fn();
  const { save, remove } = inRoot(() => ({
    save: useMutateData<{ body: string }, { name: string }>({
      apiConfig: { url: "/me", method: "PATCH" },
      mutationOptions: { onSuccess },
      client: api,
      queryClient: () => queryClient,
    }),
    remove: useMutateData<unknown, number>({
      apiConfig: (id) => ({ url: `/items/${id}`, method: "DELETE" }),
      client: api,
      queryClient: () => queryClient,
    }),
  }));
  expect(await save.mutate({ name: "An" })).toEqual({ url: "/me", body: '{"name":"An"}' });
  expect(onSuccess).toHaveBeenCalledTimes(1);
  await remove.mutate(5);
  expect(fake.requests.map((r) => `${r.method} ${r.url}`)).toEqual(["PATCH /me", "DELETE /items/5"]);
});

test("createApiHooks binds the client", async () => {
  const fake = fakeFetch(() => json("bound"));
  const hooks = createApiHooks(createApiClient({ fetch: fake.fetch }));
  const queryClient = client();
  const query = inRoot(() => hooks.useFetchData<string>({ apiConfig: { url: "/b" }, queryClient: () => queryClient }));
  await vi.waitFor(() => expect(query.data).toBe("bound"));
});
