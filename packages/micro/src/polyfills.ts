// The legacy polyfills, opt-in: import { LEGACY_POLYFILLS } from "@js-stack/micro/polyfills". The
// Vite preset's TV preset (`microFederation({ preset: "tv" })`) loads it by itself; import it only
// to put the script on a page another way.

/**
 * Built-ins that Solid 2 and the federation runtime call and Chromium 68 lacks, as the source of a
 * classic script for the page's `<head>`: `globalThis` (Chromium 71), `queueMicrotask` (71),
 * `Array.prototype.flat` and `flatMap` (69), `Object.fromEntries` (73). Each is defined only when
 * missing. The TV preset puts it first in the host's index.html; a mini app runs on the host's page.
 */
export const LEGACY_POLYFILLS = `(function (g) {
  if (typeof globalThis === "undefined") g.globalThis = g;
  if (typeof g.queueMicrotask !== "function")
    g.queueMicrotask = function (cb) {
      Promise.resolve().then(cb).catch(function (e) { setTimeout(function () { throw e; }); });
    };
  function def(o, k, v) { if (!o[k]) Object.defineProperty(o, k, { value: v, configurable: true, writable: true }); }
  function flat(a, d) {
    return a.reduce(function (r, x) { return r.concat(Array.isArray(x) && d > 0 ? flat(x, d - 1) : [x]); }, []);
  }
  def(Array.prototype, "flat", function (d) { return flat(this, d === undefined ? 1 : Number(d)); });
  def(Array.prototype, "flatMap", function (f, t) { return flat(this.map(f, t), 1); });
  def(Object, "fromEntries", function (it) {
    var o = {};
    Array.from(it, function (e) { o[e[0]] = e[1]; });
    return o;
  });
})(typeof self !== "undefined" ? self : window);`;
