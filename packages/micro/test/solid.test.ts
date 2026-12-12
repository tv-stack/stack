import { createInstance } from "@module-federation/runtime";
import { createEffect, createRoot, createSignal, flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { createMicroHost } from "@js-stack/micro";
import { defineMiniApp } from "@js-stack/micro/remote";
import { MiniApp } from "@js-stack/micro/solid";
import { fakeRemotes, type FakeRemote } from "./fake-remote";

let n = 0;
function hostWith(remotes: Record<string, FakeRemote>, fallback?: () => ReturnType<typeof defineMiniApp>) {
  const fake = fakeRemotes(remotes);
  const host = createMicroHost({
    federation: createInstance({ name: `solid-shell${++n}`, remotes: [] }),
    plugins: [fake.plugin],
    apps: Object.keys(remotes).map((name) => ({ name, manifest: fake.urls[name] })),
    fallback,
  });
  return host;
}

/** Renders MiniApp in a root and records what it shows, or the error it throws. */
function render(props: Parameters<typeof MiniApp>[0] | (() => Parameters<typeof MiniApp>[0])) {
  const seen = { value: undefined as unknown, error: undefined as unknown };
  createRoot(() => {
    const view = MiniApp(typeof props === "function" ? props() : props) as unknown as () => unknown;
    createEffect(() => view(), {
      effect: (v) => void (seen.value = v),
      error: (e) => void (seen.error = e),
    });
  });
  return seen;
}

const Hello = (p: { who?: string }) => `Hello, ${p.who}`;

test("renders the mini app's component with the props, once loaded", async () => {
  const host = hostWith({ hello: { module: defineMiniApp({ component: Hello }) } });
  const seen = render({ host, name: "hello", props: { who: "TV" } });
  expect(seen.value).toBeUndefined();
  await vi.waitFor(() => expect(seen.value).toBe("Hello, TV"));
});

test("a change of name loads and shows the other mini app", async () => {
  const host = hostWith({
    a: { module: defineMiniApp({ component: () => "A" }) },
    b: { module: defineMiniApp({ component: () => "B" }) },
  });
  const [name, setName] = createSignal("a");
  const seen = { value: undefined as unknown };
  createRoot(() => {
    const view = MiniApp({
      host,
      get name() {
        return name();
      },
    }) as unknown as () => unknown;
    createEffect(
      () => view(),
      (v) => void (seen.value = v),
    );
  });
  await vi.waitFor(() => expect(seen.value).toBe("A"));
  setName("b");
  flush();
  await vi.waitFor(() => expect(seen.value).toBe("B"));
});

test("a failed load shows the fallback's component", async () => {
  const host = hostWith({ down: { down: true } }, () => defineMiniApp({ component: () => "fallback" }));
  const seen = render({ host, name: "down" });
  await vi.waitFor(() => expect(seen.value).toBe("fallback"));
});

test("a failed load with no fallback throws to the nearest error boundary", async () => {
  const host = hostWith({ down: { down: true } });
  const seen = render({ host, name: "down" });
  await vi.waitFor(() => expect(seen.error).toMatchObject({ code: "LOAD_FAILED", app: "down" }));
});

test("an entry without a component is INVALID_ENTRY", async () => {
  const host = hostWith({ m: { module: defineMiniApp({ mount: () => {} }) } });
  const seen = render({ host, name: "m" });
  await vi.waitFor(() => expect(seen.error).toMatchObject({ code: "INVALID_ENTRY", app: "m" }));
});
