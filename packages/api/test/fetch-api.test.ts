import { afterEach, expect, test, vi } from "vitest";
import { ApiError, buildUrl, createApiClient, fetchApi, isApiError } from "@js-stack/api";
import { fakeFetch, json } from "./fake-fetch";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The error a promise rejects with. */
async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!isApiError(error)) throw new Error(`expected an ApiError, got ${String(error)}`);
  return error;
}

test("buildUrl joins baseUrl and path with one slash and appends the params", () => {
  expect(buildUrl({ path: "/users" }, "https://api.example.com/v1/")).toBe("https://api.example.com/v1/users");
  expect(buildUrl({ path: "users", baseUrl: "https://b.example.com" }, "https://a.example.com")).toBe(
    "https://b.example.com/users",
  );
  expect(buildUrl({ url: "https://x.example.com/a?b=1", path: "/ignored" }, "https://a.example.com")).toBe(
    "https://x.example.com/a?b=1",
  );
  expect(buildUrl({ path: "https://other.example.com/x" }, "https://a.example.com")).toBe(
    "https://other.example.com/x",
  );
  expect(
    buildUrl({
      url: "/search?x=1#top",
      params: { q: "tv & radio", page: 2, tag: ["a", "b"], none: null, u: undefined },
    }),
  ).toBe("/search?x=1&q=tv%20%26%20radio&page=2&tag=a&tag=b#top");
});

test("sends the method, the merged headers and a JSON body, and reads JSON", async () => {
  const fake = fakeFetch(() => json({ id: 1 }));
  const api = createApiClient({ baseUrl: "https://api.example.com", fetch: fake.fetch, headers: { "X-App": "tv" } });
  const data = await api<{ id: number }>(
    { path: "/users", method: "post", body: { name: "An" }, headers: { "X-Req": "1" } },
    { headers: () => ({ "X-Call": "2" }) },
  );
  expect(data).toEqual({ id: 1 });
  const [req] = fake.requests;
  expect(req.url).toBe("https://api.example.com/users");
  expect(req.method).toBe("POST");
  expect(req.headers).toEqual({ "X-App": "tv", "X-Call": "2", "X-Req": "1", "Content-Type": "application/json" });
  expect(req.body).toBe('{"name":"An"}');
});

test("passes FormData, Blob and strings through as they are, without a JSON content type", async () => {
  const fake = fakeFetch(() => new Response(null, { status: 204 }));
  const form = new FormData();
  form.append("a", "1");
  const blob = new Blob(["x"]);
  for (const body of [form, blob, "raw text"]) {
    expect(await fetchApi({ url: "/up", method: "POST", body }, { fetch: fake.fetch })).toBeUndefined();
  }
  expect(fake.requests.map((r) => r.body)).toEqual([form, blob, "raw text"]);
  expect(fake.requests.every((r) => !("Content-Type" in r.headers))).toBe(true);
});

test("reads text, blob and raw responses", async () => {
  const fake = fakeFetch(() => new Response("hello"));
  const opts = { fetch: fake.fetch };
  expect(await fetchApi({ url: "/t", responseType: "text" }, opts)).toBe("hello");
  expect(await (await fetchApi<Blob>({ url: "/b", responseType: "blob" }, opts)).text()).toBe("hello");
  const raw = await fetchApi<Response>({ url: "/r", responseType: "raw" }, opts);
  expect(raw).toBeInstanceOf(Response);
  expect(await raw.text()).toBe("hello");
});

test("uses the global fetch when none is given", async () => {
  const fake = fakeFetch(() => json([1, 2]));
  vi.stubGlobal("fetch", fake.fetch);
  expect(await fetchApi({ url: "https://api.example.com/list" })).toEqual([1, 2]);
});

test("an HTTP error has kind http, the status and the parsed body", async () => {
  const fake = fakeFetch(() => json({ message: "no such user" }, 404));
  const error = await rejection(fetchApi({ url: "/users/9" }, { fetch: fake.fetch }));
  expect(error).toBeInstanceOf(ApiError);
  expect(error.kind).toBe("http");
  expect(error.status).toBe(404);
  expect(error.body).toEqual({ message: "no such user" });
  expect(error.response).toBeInstanceOf(Response);
  expect(error.method).toBe("GET");
  expect(error.url).toBe("/users/9");
  expect(error.message).toBe("Request GET /users/9 failed with HTTP 404.");
});

test("an HTTP error with a text body keeps the text", async () => {
  const fake = fakeFetch(() => new Response("oops", { status: 500, statusText: "Server Error" }));
  const error = await rejection(fetchApi({ url: "/x" }, { fetch: fake.fetch }));
  expect([error.kind, error.status, error.body]).toEqual(["http", 500, "oops"]);
  expect(error.message).toBe("Request GET /x failed with HTTP 500 Server Error.");
});

test("a failed fetch has kind network", async () => {
  const fake = fakeFetch(() => Promise.reject(new TypeError("Failed to fetch")));
  const error = await rejection(fetchApi({ url: "/x" }, { fetch: fake.fetch }));
  expect(error.kind).toBe("network");
  expect(error.cause).toBeInstanceOf(TypeError);
  expect(error.message).toBe(
    "Request GET /x failed before a response came: Failed to fetch. Check the connection and the URL.",
  );
});

test("a body that is not JSON has kind parse, with the text", async () => {
  const fake = fakeFetch(() => new Response("<html>"));
  const error = await rejection(fetchApi({ url: "/x" }, { fetch: fake.fetch }));
  expect([error.kind, error.status, error.body]).toEqual(["parse", 200, "<html>"]);
  expect(error.cause).toBeInstanceOf(SyntaxError);
});

test("an empty JSON body resolves undefined", async () => {
  const fake = fakeFetch(() => new Response(""));
  expect(await fetchApi({ url: "/x" }, { fetch: fake.fetch })).toBeUndefined();
});

test("a request that takes too long is aborted with kind timeout, and its timer is cleared", async () => {
  vi.useFakeTimers();
  const fake = fakeFetch(() => "hang");
  const result = rejection(fetchApi({ url: "/slow", timeout: 500 }, { fetch: fake.fetch }));
  await vi.advanceTimersByTimeAsync(499);
  expect(fake.requests[0].signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  const error = await result;
  expect(error.kind).toBe("timeout");
  expect(error.message).toBe("Request GET /slow timed out after 500 ms.");
  expect(fake.requests[0].signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

test("the timeout covers reading the body", async () => {
  vi.useFakeTimers();
  const fake = fakeFetch(
    (req) =>
      new Response(
        new ReadableStream({
          start(controller) {
            req.signal.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
          },
        }),
      ),
  );
  const result = rejection(fetchApi({ url: "/stream" }, { fetch: fake.fetch, timeout: 100 }));
  await vi.advanceTimersByTimeAsync(100);
  expect((await result).kind).toBe("timeout");
});

test("the client's timeout applies, the config's wins, 0 turns it off; success clears the timer", async () => {
  vi.useFakeTimers();
  const fake = fakeFetch(() => "hang");
  const api = createApiClient({ fetch: fake.fetch, timeout: 1000 });
  const a = rejection(api({ url: "/a" }));
  const b = rejection(api({ url: "/b", timeout: 200 }));
  api({ url: "/c", timeout: 0 }).catch(() => {});
  await vi.advanceTimersByTimeAsync(200);
  expect((await b).kind).toBe("timeout");
  await vi.advanceTimersByTimeAsync(800);
  expect((await a).kind).toBe("timeout");
  expect(fake.requests[2].signal.aborted).toBe(false);
  expect(vi.getTimerCount()).toBe(0);

  const ok = fakeFetch(() => json(1));
  await fetchApi({ url: "/d" }, { fetch: ok.fetch });
  expect(vi.getTimerCount()).toBe(0);
});

test("the caller's signal aborts the request with kind abort and its listener is removed", async () => {
  const fake = fakeFetch(() => "hang");
  const controller = new AbortController();
  const remove = vi.spyOn(controller.signal, "removeEventListener");
  const result = rejection(fetchApi({ url: "/x" }, { fetch: fake.fetch, signal: controller.signal }));
  await Promise.resolve();
  controller.abort();
  const error = await result;
  expect(error.kind).toBe("abort");
  expect(error.message).toBe("Request GET /x was aborted.");
  expect(fake.requests[0].signal.aborted).toBe(true);
  expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
});

test("an already aborted signal rejects without a request", async () => {
  const fake = fakeFetch(() => json(1));
  const controller = new AbortController();
  controller.abort();
  const error = await rejection(fetchApi({ url: "/x" }, { fetch: fake.fetch, signal: controller.signal }));
  expect(error.kind).toBe("abort");
  expect(fake.requests).toHaveLength(0);
});

test("onError gets every error but aborts", async () => {
  const onError = vi.fn();
  const fake = fakeFetch((req) => (req.url === "/hang" ? "hang" : json({}, 500)));
  const api = createApiClient({ fetch: fake.fetch, onError });
  await rejection(api({ url: "/x" }));
  const controller = new AbortController();
  const aborted = rejection(api({ url: "/hang" }, { signal: controller.signal }));
  controller.abort();
  expect((await aborted).kind).toBe("abort");
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls[0][0].status).toBe(500);
});

test("a fetch given as an option is called without a this", async () => {
  const seen: unknown[] = [];
  const fetchFn = function (this: unknown) {
    seen.push(this);
    return Promise.resolve(json(1));
  };
  await fetchApi({ url: "/x" }, { fetch: fetchFn });
  expect(seen).toEqual([undefined]);
});
