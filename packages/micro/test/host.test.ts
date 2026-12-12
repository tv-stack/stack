import { createInstance } from "@module-federation/runtime";
import { describe, expect, test, vi } from "vitest";
import { MicroCompatError, MicroError, createMicroHost, type MicroHostOptions } from "@tv-stack/micro";
import { defineMiniApp } from "@tv-stack/micro/remote";
import { failingModule, fakeRemotes, type FakeRemote } from "./fake-remote";

let hosts = 0;

/** A host on a real federation instance that shares solid-js 2.0.5 as a singleton, with fake mini apps. */
function setup(remotes: Record<string, FakeRemote>, options: Omit<MicroHostOptions, "federation"> = {}) {
  const fake = fakeRemotes(remotes);
  const federation = createInstance({
    name: `shell${++hosts}`,
    remotes: [],
    shared: {
      "solid-js": { version: "2.0.5", lib: () => ({}), shareConfig: { singleton: true, requiredVersion: "^2.0.5" } },
    },
  });
  const host = createMicroHost({ ...options, federation, plugins: [fake.plugin, ...(options.plugins || [])] });
  for (const name of Object.keys(remotes)) host.register({ name, manifest: fake.urls[name] });
  return { host, federation, ...fake };
}

const solid = (requiredVersion: string) => ({ name: "solid-js", version: "2.1.0", requiredVersion, singleton: true });

const hello = defineMiniApp<{ who?: string }>({
  meta: { name: "hello", version: "1.0.0" },
  mount(target, { props }) {
    (target as { text?: string }).text = `Hello, ${props.who}`;
    return () => delete (target as { text?: string }).text;
  },
});

describe("host API", () => {
  test("load: fetches the manifest, loads ./entry and returns the entry (default export)", async () => {
    const { host, requests } = setup({ hello: { module: { default: hello } } });
    const entry = await host.load("hello");
    expect(entry).toBe(hello);
    expect(entry.meta?.version).toBe("1.0.0");
    expect(requests).toHaveLength(1);
    // A loaded entry is kept: no second request.
    expect(await host.load("hello")).toBe(hello);
    expect(requests).toHaveLength(1);
  });

  test("load: an entry exported as the module itself (no default) works too", async () => {
    const { host } = setup({ hello: { module: hello } });
    expect(await host.load("hello")).toBe(hello);
  });

  test("register, get and apps list the mini apps in order", () => {
    const { host, urls } = setup({ a: {}, b: {} });
    expect(host.apps().map((a) => a.name)).toEqual(["a", "b"]);
    expect(host.get("a")).toEqual({ name: "a", manifest: urls.a });
    expect(host.get("c")).toBeUndefined();
  });

  test("mount: calls the entry's mount with the target and props; unmount undoes it once", async () => {
    const { host } = setup({ hello: { module: hello } });
    const target: { text?: string } = {};
    const app = await host.mount("hello", target, { who: "TV" });
    expect(target.text).toBe("Hello, TV");
    expect(app.entry).toBe(hello);
    app.unmount();
    expect(target.text).toBeUndefined();
    target.text = "again";
    app.unmount();
    expect(target.text).toBe("again");
  });

  test("mount: a mount that throws rejects with MOUNT_FAILED and reaches onError", async () => {
    const onError = vi.fn();
    const broken = defineMiniApp({
      mount() {
        throw new Error("no root");
      },
    });
    const { host } = setup({ broken: { module: broken } }, { onError });
    await expect(host.mount("broken", {})).rejects.toMatchObject({ code: "MOUNT_FAILED", app: "broken" });
    expect(onError.mock.calls[0][0].message).toBe('Mini app "broken" failed to mount: no root');
  });

  test("mount: an entry with only a component cannot be mounted", async () => {
    const { host } = setup({ comp: { module: defineMiniApp({ component: () => null }) } });
    await expect(host.mount("comp", {})).rejects.toMatchObject({ code: "INVALID_ENTRY" });
  });

  test("a module that is not a mini app entry is INVALID_ENTRY", async () => {
    const { host } = setup({ odd: { module: { something: 1 } } });
    await expect(host.load("odd")).rejects.toMatchObject({ code: "INVALID_ENTRY", app: "odd" });
  });

  test("a name never registered is NOT_REGISTERED", async () => {
    const { host } = setup({});
    await expect(host.load("nope")).rejects.toMatchObject({ code: "NOT_REGISTERED", app: "nope" });
    expect(() => host.update("nope", "x")).toThrow(MicroError);
  });

  test("update: the next load fetches the new manifest and returns the new entry", async () => {
    const v1 = defineMiniApp({ meta: { name: "news", version: "1" }, component: () => "v1" });
    const v2 = defineMiniApp({ meta: { name: "news", version: "2" }, component: () => "v2" });
    const one = setup({ news: { module: v1 } });
    const two = fakeRemotes({ news: { module: v2 } });
    one.host.use(two.plugin);
    expect((await one.host.load("news")).meta?.version).toBe("1");
    one.host.update("news", two.urls.news);
    expect(one.host.get("news")?.manifest).toBe(two.urls.news);
    expect((await one.host.load("news")).meta?.version).toBe("2");
    expect(two.requests).toEqual([two.urls.news]);
  });

  test("shared(): the host's versions come from the federation instance; options.shared overrides", () => {
    expect(setup({}).host.shared()).toEqual({ "solid-js": { version: "2.0.5", singleton: true } });
    const { host } = setup({}, { shared: { "solid-js": "2.3.0", "@tvui-kit/core": { version: "0.4.0" } } });
    expect(host.shared()).toEqual({
      "solid-js": { version: "2.3.0", singleton: true },
      "@tvui-kit/core": { version: "0.4.0" },
    });
  });
});

describe("compat check", () => {
  test("refuses a mini app that needs a newer singleton, before its code loads", async () => {
    const get = vi.fn();
    const { host } = setup({ next: { shared: [solid("^2.1.0")], module: { get } } });
    const error = await host.load("next").catch((e) => e);
    expect(error).toBeInstanceOf(MicroCompatError);
    expect(error.code).toBe("INCOMPATIBLE");
    expect(error.issues).toEqual([{ name: "solid-js", required: "^2.1.0", host: "2.0.5" }]);
    expect(error.message).toBe(
      'Mini app "next" needs newer shared dependencies than this host has:\n' +
        "  - solid-js: needs ^2.1.0, the host has 2.0.5\n" +
        "Update the host app, or build the mini app against the host's versions.",
    );
    expect(get).not.toHaveBeenCalled();
  });

  test("loads a mini app whose range the host's version satisfies", async () => {
    const { host } = setup({ ok: { shared: [solid("^2.0.0")], module: hello } });
    expect(await host.load("ok")).toBe(hello);
  });

  test('compat "warn" logs the issues and loads; "off" skips the check', async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const warned = setup({ next: { shared: [solid("^2.1.0")], module: hello } }, { compat: "warn" });
    expect(await warned.host.load("next")).toBe(hello);
    expect(warn.mock.calls.map((c) => String(c[0])).join("\n")).toContain("solid-js: needs ^2.1.0, the host has 2.0.5");
    warn.mockRestore();
    const off = setup({ next: { shared: [solid("^2.1.0")], module: hello } }, { compat: "off" });
    expect(await off.host.load("next")).toBe(hello);
  });

  test("an incompatible mini app gets the fallback like a failed one", async () => {
    const fallback = vi.fn((_error: MicroError) => defineMiniApp({ component: () => "fallback" }));
    const { host } = setup({ next: { shared: [solid("^3.0.0")] } }, { fallback });
    expect((await host.load("next")).component).toBeTypeOf("function");
    expect(fallback.mock.calls[0][0]).toBeInstanceOf(MicroCompatError);
  });
});

describe("errors and fallbacks", () => {
  test("a failed load without fallback rejects with LOAD_FAILED and its cause", async () => {
    const onError = vi.fn();
    const { host } = setup({ down: { down: true } }, { onError });
    const error = await host.load("down").catch((e) => e);
    expect(error).toBeInstanceOf(MicroError);
    expect(error).toMatchObject({ code: "LOAD_FAILED", app: "down" });
    expect(error.message).toMatch(/^Mini app "down" failed to load: /);
    expect(error.cause).toBeInstanceOf(Error);
    expect(onError).toHaveBeenCalledWith(error);
  });

  test("the host's fallback gives the entry when a mini app fails", async () => {
    const shown = defineMiniApp({ component: () => "sorry" });
    const { host } = setup({ down: { module: failingModule("boom") } }, { fallback: () => shown });
    expect(await host.load("down")).toBe(shown);
  });

  test("the app's own fallback wins over the host's", async () => {
    const own = defineMiniApp({ component: () => "own" });
    const fake = fakeRemotes({ down: { down: true } });
    const host = createMicroHost({
      federation: createInstance({ name: `shell${++hosts}`, remotes: [] }),
      plugins: [fake.plugin],
      apps: [{ name: "down", manifest: fake.urls.down, fallback: () => own }],
      fallback: () => defineMiniApp({ component: () => "host" }),
    });
    expect(await host.load("down")).toBe(own);
  });

  test("a fallback that returns nothing keeps the error", async () => {
    const { host } = setup({ down: { down: true } }, { fallback: () => undefined });
    await expect(host.load("down")).rejects.toMatchObject({ code: "LOAD_FAILED" });
  });

  test("a failed load is not kept: the next load tries again", async () => {
    const remote: FakeRemote = { down: true, module: hello };
    const { host } = setup({ flaky: remote });
    await expect(host.load("flaky")).rejects.toMatchObject({ code: "LOAD_FAILED" });
    remote.down = false;
    remote.module = failingModule("still broken");
    await expect(host.load("flaky")).rejects.toMatchObject({ code: "LOAD_FAILED" });
    remote.module = hello;
    expect(await host.load("flaky")).toBe(hello);
  });

  test("mount uses the fallback's mount when the mini app fails", async () => {
    const target: { text?: string } = {};
    const { host } = setup(
      { down: { down: true } },
      { fallback: (e) => ({ mount: (t) => void ((t as typeof target).text = e.code) }) },
    );
    await host.mount("down", target);
    expect(target.text).toBe("LOAD_FAILED");
  });
});

describe("plugins", () => {
  test("federation hooks pass through: beforeRequest, fetch and loadEntry run for a load", async () => {
    const seen: string[] = [];
    const spy = {
      name: "spy",
      beforeRequest(args: { id: string }) {
        seen.push(`beforeRequest ${args.id}`);
        return args;
      },
      async fetch(url: string) {
        seen.push(`fetch ${url.replace(/.*\//, "")}`);
        return undefined;
      },
      async loadEntry(args: { remoteInfo: { name: string } }) {
        seen.push(`loadEntry ${args.remoteInfo.name}`);
        return undefined;
      },
    };
    const { host } = setup({ hello: { module: hello } }, { plugins: [spy as never] });
    await host.load("hello");
    expect(seen).toEqual(["beforeRequest hello/entry", "fetch mf-manifest.json", "loadEntry hello"]);
  });

  test("beforeLoadApp can point a load at another manifest (another version)", async () => {
    const v2 = defineMiniApp({ meta: { name: "news", version: "2" }, component: () => "v2" });
    const two = fakeRemotes({ news: { module: v2 } });
    const pin = { name: "pin", beforeLoadApp: (args: { manifest: string }) => ({ ...args, manifest: two.urls.news }) };
    const { host } = setup({ news: { module: hello } }, { plugins: [two.plugin, pin as never] });
    expect((await host.load("news")).meta?.version).toBe("2");
    expect(two.requests).toEqual([two.urls.news]);
  });

  test("afterLoadApp sees each loaded entry", async () => {
    const afterLoadApp = vi.fn();
    const { host, urls } = setup({ hello: { module: hello } }, { plugins: [{ name: "after", afterLoadApp }] });
    await host.load("hello");
    expect(afterLoadApp).toHaveBeenCalledWith({ name: "hello", manifest: urls.hello, expose: "./entry", entry: hello });
  });

  test("loadAppError can recover before the fallbacks (a kept older build)", async () => {
    const kept = defineMiniApp({ meta: { name: "news", version: "1" }, component: () => "kept" });
    const fallback = vi.fn();
    const keep = { name: "keep", loadAppError: () => kept };
    const { host } = setup({ news: { down: true } }, { plugins: [keep], fallback });
    expect(await host.load("news")).toBe(kept);
    expect(fallback).not.toHaveBeenCalled();
  });

  test("errorLoadRemote of the federation runtime can recover a load too", async () => {
    const recover = { name: "recover", errorLoadRemote: () => ({ default: hello }) };
    const { host } = setup({ down: { module: failingModule("boom") } }, { plugins: [recover as never] });
    expect(await host.load("down")).toBe(hello);
  });

  test("a plugin added later with use() is registered on the instance", async () => {
    const { host } = setup({ hello: { module: hello } });
    await host.load("hello");
    const late = vi.fn((args) => args);
    host.use({ name: "late", beforeRequest: late } as never);
    const two = fakeRemotes({ hello: { module: hello } });
    host.use(two.plugin);
    host.update("hello", two.urls.hello);
    await host.load("hello");
    expect(late).toHaveBeenCalled();
  });
});
