// The root entry and auth on Node's own fetch against a real HTTP server: no framework, no fake.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createApiClient, isApiError } from "@js-stack/api";
import { createAuth } from "@js-stack/api/auth";

let server: Server;
let baseUrl = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/slow") return void setTimeout(() => res.end("late"), 2000);
    if (req.url === "/private" && req.headers.authorization !== "Bearer fresh") {
      res.writeHead(401, { "Content-Type": "application/json" });
      return void res.end('{"error":"token"}');
    }
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ method: req.method, url: req.url, type: req.headers["content-type"] || null, body }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

test("sends JSON and reads JSON with the global fetch", async () => {
  const api = createApiClient({ baseUrl });
  expect(await api({ path: "/echo", method: "PUT", params: { a: 1 }, body: { x: true } })).toEqual({
    method: "PUT",
    url: "/echo?a=1",
    type: "application/json",
    body: '{"x":true}',
  });
});

test("times out on a slow server", async () => {
  const error = await createApiClient({ baseUrl, timeout: 50 })({ path: "/slow" }).catch((e: unknown) => e);
  expect(isApiError(error, "timeout")).toBe(true);
});

test("refreshes the token on a 401 and retries", async () => {
  let token = "old";
  const api = createApiClient({
    baseUrl,
    auth: createAuth({ getToken: () => token, refreshToken: async () => void (token = "fresh") }),
  });
  expect(await api<{ url: string }>({ path: "/private" })).toMatchObject({ url: "/private" });
});
