import { expect, test } from "vitest";
import { MicroCompatError, checkShared, satisfies } from "@js-stack/micro";

const host = { "solid-js": { version: "2.0.5", singleton: true }, "@tvui-kit/core": { version: "0.3.0" } };

test("a mini app built against the host's range or an older one fits", () => {
  expect(checkShared(host, [{ name: "solid-js", requiredVersion: "^2.0.0", singleton: true }])).toEqual([]);
  expect(checkShared(host, [{ name: "solid-js", requiredVersion: "^2.0.5", singleton: true }])).toEqual([]);
});

test("a singleton the mini app needs newer than the host has is an issue", () => {
  expect(checkShared(host, [{ name: "solid-js", requiredVersion: "^2.1.0", singleton: true }])).toEqual([
    { name: "solid-js", required: "^2.1.0", host: "2.0.5" },
  ]);
  // A new major is outside a caret range too.
  expect(checkShared(host, [{ name: "solid-js", requiredVersion: "^3.0.0", singleton: false }])).toHaveLength(1);
});

test("the host's singleton flag counts as much as the mini app's", () => {
  const issues = checkShared(host, [{ name: "solid-js", requiredVersion: ">=2.2.0", singleton: false }]);
  expect(issues).toEqual([{ name: "solid-js", required: ">=2.2.0", host: "2.0.5" }]);
});

test("a non-singleton on both sides is not an issue: the mini app loads its own copy", () => {
  expect(checkShared(host, [{ name: "@tvui-kit/core", requiredVersion: "^0.4.0", singleton: false }])).toEqual([]);
});

test("a dependency the host does not provide, or with no range, is not an issue", () => {
  expect(checkShared(host, [{ name: "lodash", requiredVersion: "^4.0.0", singleton: true }])).toEqual([]);
  expect(checkShared(host, [{ name: "solid-js", requiredVersion: false, singleton: true }])).toEqual([]);
  expect(checkShared(host, [{ name: "toString", requiredVersion: "^1.0.0", singleton: true }])).toEqual([]);
});

test("ranges: caret, tilde, comparators, x, or", () => {
  expect(satisfies("2.0.5", "~2.0.1")).toBe(true);
  expect(satisfies("2.1.0", "~2.0.1")).toBe(false);
  expect(satisfies("2.0.5", ">=2.0.0 <3.0.0")).toBe(true);
  expect(satisfies("2.0.5", "2.x")).toBe(true);
  expect(satisfies("2.0.5", "^1.0.0 || ^2.0.0")).toBe(true);
  expect(satisfies("2.0.0-beta.1", "^2.0.0")).toBe(false);
});

test("the compat error names every dependency, what is needed and what the host has", () => {
  const error = new MicroCompatError("news", [
    { name: "solid-js", required: "^2.1.0", host: "2.0.5" },
    { name: "@tvui-kit/component", required: "^0.5.0", host: "0.4.2" },
  ]);
  expect(error.code).toBe("INCOMPATIBLE");
  expect(error.app).toBe("news");
  expect(error.message).toBe(
    'Mini app "news" needs newer shared dependencies than this host has:\n' +
      "  - solid-js: needs ^2.1.0, the host has 2.0.5\n" +
      "  - @tvui-kit/component: needs ^0.5.0, the host has 0.4.2\n" +
      "Update the host app, or build the mini app against the host's versions.",
  );
});
