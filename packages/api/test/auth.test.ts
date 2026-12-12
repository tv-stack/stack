import { expect, test, vi } from "vitest";
import { createApiClient, isApiError, type ApiClient } from "@js-stack/api";
import { createAuth, type AuthOptions } from "@js-stack/api/auth";
import { fakeFetch, json, type SeenRequest } from "./fake-fetch";

/**
 * A server whose valid token is `valid`: other tokens get a 401. `/refresh` answers the new
 * token after `release()` (so tests can send requests while a refresh is in flight).
 */
function setup(options: Partial<AuthOptions> & { refreshFails?: boolean } = {}) {
  let valid = "t1";
  let stored = "t1";
  const fake = fakeFetch((req: SeenRequest) => {
    if (req.url === "/refresh") {
      return gate.then(() => (options.refreshFails ? json({ error: "expired" }, 401) : json({ token: "t2" })));
    }
    return req.headers.Authorization === `Bearer ${valid}` ? json({ ok: req.url }) : json({ error: "token" }, 401);
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const onAuthError = vi.fn();
  let api!: ApiClient;
  const refreshToken = vi.fn(async () => {
    const res = await api<{ token: string }>({ url: "/refresh", method: "POST", auth: false });
    stored = res.token;
  });
  const auth = createAuth({ getToken: () => stored, refreshToken, onAuthError, ...options });
  api = createApiClient({ fetch: fake.fetch, auth });
  return {
    api,
    auth,
    fake,
    refreshToken,
    onAuthError,
    release,
    expire: () => void (valid = "t2"),
    sent: (url: string) => fake.requests.filter((r) => r.url === url).map((r) => r.headers.Authorization),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("sends the token as a Bearer header", async () => {
  const s = setup();
  expect(await s.api({ url: "/a" })).toEqual({ ok: "/a" });
  expect(s.sent("/a")).toEqual(["Bearer t1"]);
  expect(s.refreshToken).not.toHaveBeenCalled();
});

test("concurrent 401s share one refresh, then each request is sent again once", async () => {
  const s = setup();
  s.expire();
  const results = Promise.all([s.api({ url: "/a" }), s.api({ url: "/b" }), s.api({ url: "/c" })]);
  await settle();
  // All three got their 401 and wait for the one refresh.
  expect(s.refreshToken).toHaveBeenCalledTimes(1);
  s.release();
  expect(await results).toEqual([{ ok: "/a" }, { ok: "/b" }, { ok: "/c" }]);
  expect(s.refreshToken).toHaveBeenCalledTimes(1);
  expect(s.sent("/refresh")).toEqual([undefined]);
  for (const url of ["/a", "/b", "/c"]) expect(s.sent(url)).toEqual(["Bearer t1", "Bearer t2"]);
  expect(s.onAuthError).not.toHaveBeenCalled();
});

test("a request started during a refresh waits for it and goes out with the new token", async () => {
  const s = setup();
  s.expire();
  const first = s.api({ url: "/a" });
  await settle();
  const second = s.api({ url: "/b" });
  await settle();
  expect(s.sent("/b")).toEqual([]);
  s.release();
  await Promise.all([first, second]);
  expect(s.sent("/b")).toEqual(["Bearer t2"]);
  expect(s.refreshToken).toHaveBeenCalledTimes(1);
});

test("a 401 that comes after another request already refreshed retries without a new refresh", async () => {
  let stored = "t1";
  let valid = "t1";
  let answerLate!: () => void;
  const late = new Promise<void>((resolve) => (answerLate = resolve));
  const fake = fakeFetch((req) => {
    const ok = req.headers.Authorization === `Bearer ${valid}`;
    const answer = () => (ok ? json({ ok: req.url }) : json({}, 401));
    return req.url === "/late" && !ok ? late.then(answer) : answer();
  });
  const refreshToken = vi.fn(async () => void (stored = "t2"));
  const api = createApiClient({ fetch: fake.fetch, auth: createAuth({ getToken: () => stored, refreshToken }) });
  valid = "t2";
  const slow = api({ url: "/late" });
  await api({ url: "/fast" });
  answerLate();
  expect(await slow).toEqual({ ok: "/late" });
  expect(refreshToken).toHaveBeenCalledTimes(1);
});

test("a request is retried once: a second 401 rejects without another refresh", async () => {
  const s = setup();
  s.expire();
  // The refresh "works" but the server still refuses the new token.
  const fake = fakeFetch(() => json({}, 401));
  const api = createApiClient({ fetch: fake.fetch, auth: s.auth });
  s.release();
  const error = await api({ url: "/a" }).catch((e: unknown) => e);
  expect(isApiError(error, "http") && error.status).toBe(401);
  expect(fake.requests).toHaveLength(2);
  expect(s.refreshToken).toHaveBeenCalledTimes(1);
});

test("a failed refresh calls onAuthError once and rejects every waiting request", async () => {
  const s = setup({ refreshFails: true });
  s.expire();
  const results = [s.api({ url: "/a" }), s.api({ url: "/b" })].map((p) => p.catch((e: unknown) => e));
  await settle();
  s.release();
  const errors = await Promise.all(results);
  for (const error of errors) expect(isApiError(error, "http") && error.status).toBe(401);
  expect(s.onAuthError).toHaveBeenCalledTimes(1);
  expect(isApiError(s.onAuthError.mock.calls[0][0], "http")).toBe(true);
  // The refresh request itself was sent once and never retried.
  expect(s.sent("/refresh")).toHaveLength(1);
  expect(s.refreshToken).toHaveBeenCalledTimes(1);
});

test("the refresh request is not refreshed again even without auth: false", async () => {
  let api!: ApiClient;
  const fake = fakeFetch(() => json({}, 401));
  const onAuthError = vi.fn();
  // Calls the endpoint through the client with auth on, synchronously.
  const refreshToken = vi.fn(() => api({ url: "/refresh", method: "POST" }));
  api = createApiClient({ fetch: fake.fetch, auth: createAuth({ getToken: () => "t1", refreshToken, onAuthError }) });
  const error = await api({ url: "/a" }).catch((e: unknown) => e);
  expect(isApiError(error, "http")).toBe(true);
  expect(fake.requests.map((r) => r.url)).toEqual(["/a", "/refresh"]);
  expect(refreshToken).toHaveBeenCalledTimes(1);
  expect(onAuthError).toHaveBeenCalledTimes(1);
});

test("without refreshToken a 401 calls onAuthError and rejects", async () => {
  const fake = fakeFetch(() => json({}, 401));
  const onAuthError = vi.fn();
  const api = createApiClient({ fetch: fake.fetch, auth: createAuth({ getToken: () => "t", onAuthError }) });
  expect(isApiError(await api({ url: "/a" }).catch((e: unknown) => e), "http")).toBe(true);
  expect(onAuthError).toHaveBeenCalledTimes(1);
  expect(fake.requests).toHaveLength(1);
});

test("refreshToken resolving false counts as a failure", async () => {
  const fake = fakeFetch(() => json({}, 401));
  const onAuthError = vi.fn();
  const auth = createAuth({ getToken: () => "t", refreshToken: async () => false, onAuthError });
  expect(await auth.refresh()).toBe(false);
  const api = createApiClient({ fetch: fake.fetch, auth });
  await api({ url: "/a" }).catch(() => {});
  expect(onAuthError).toHaveBeenCalledTimes(2);
});

test("auth: false sends no token and does not refresh on 401", async () => {
  const s = setup();
  s.expire();
  await s.api({ url: "/a", auth: false }).catch(() => {});
  expect(s.sent("/a")).toEqual([undefined]);
  expect(s.refreshToken).not.toHaveBeenCalled();
});

test("other errors pass through untouched", async () => {
  const fake = fakeFetch(() => json({}, 403));
  const refreshToken = vi.fn(async () => {});
  const api = createApiClient({ fetch: fake.fetch, auth: createAuth({ getToken: () => "t", refreshToken }) });
  const error = await api({ url: "/a" }).catch((e: unknown) => e);
  expect(isApiError(error, "http") && error.status).toBe(403);
  expect(refreshToken).not.toHaveBeenCalled();
});

test("other schemes: scheme, header, headers(), isAuthError, async getToken and no token", async () => {
  const fake = fakeFetch(() => json(1));
  const api = (auth: ReturnType<typeof createAuth>) => createApiClient({ fetch: fake.fetch, auth })({ url: "/x" });
  await api(createAuth({ getToken: async () => "abc", scheme: "Token" }));
  await api(createAuth({ getToken: () => "abc", scheme: "", header: "X-Auth" }));
  await api(createAuth({ getToken: () => "abc", headers: (t) => ({ "X-Api-Key": t, "X-Client": "tv" }) }));
  await api(createAuth({ getToken: () => null }));
  expect(fake.requests.map((r) => r.headers)).toEqual([
    { Authorization: "Token abc" },
    { "X-Auth": "abc" },
    { "X-Api-Key": "abc", "X-Client": "tv" },
    {},
  ]);

  const forbidden = fakeFetch((req) => (req.headers.Authorization === "Bearer new" ? json(2) : json({}, 419)));
  let token = "old";
  const auth = createAuth({
    getToken: () => token,
    refreshToken: async () => void (token = "new"),
    isAuthError: (e) => e.status === 419,
  });
  expect(await createApiClient({ fetch: forbidden.fetch, auth })({ url: "/y" })).toBe(2);
});

test("onError sees only the final error, not the 401 that was recovered", async () => {
  const s = setup();
  s.expire();
  const onError = vi.fn();
  const api = createApiClient({ fetch: s.fake.fetch, auth: s.auth, onError });
  s.release();
  expect(await api({ url: "/a" })).toEqual({ ok: "/a" });
  expect(onError).not.toHaveBeenCalled();
});
