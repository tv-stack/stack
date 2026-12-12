// Runs the built example in headless Chrome: the host (examples/host) loads the mini app
// (examples/hello) from its mf-manifest.json, as `pnpm dev` does but on the production build.
// Checks, in order:
//
// 1. MiniApp renders the mini app's component in the host's tree, and it reacts to a press.
// 2. solid-js and @solidjs/web are loaded once, from the host (shared singletons).
// 3. host.mount draws it into an element; unmount empties the element.
// 4. A mini app that does not load shows the host's fallback.
// 5. A mini app whose manifest needs a newer solid-js is refused with the compat message, and none
//    of its code is fetched.
//
// Run `pnpm build` first. Chrome: CHROME_PATH, else the usual install paths.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const CHROMES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const executablePath = CHROMES.find((p) => existsSync(p));
if (!executablePath) {
  console.error(`No Chrome found: set CHROME_PATH (looked in ${CHROMES.join(", ")}).`);
  process.exit(1);
}

const servers = [
  await preview({ root: root + "examples/hello", logLevel: "silent" }),
  await preview({ root: root + "examples/host", logLevel: "silent" }),
];
const browser = await chromium.launch({ executablePath, headless: true });
const failures = [];
const check = (ok, what) => (ok ? console.log(`  ok   ${what}`) : (failures.push(what), console.log(`  FAIL ${what}`)));

try {
  const page = await browser.newPage();
  const requests = [];
  const pageErrors = [];
  page.on("request", (r) => requests.push(r.url()));
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto("http://localhost:5180/");

  await page.waitForSelector("#solid-slot .hello", { timeout: 15000 });
  check((await page.textContent("#solid-slot h2")) === "Hello, shell!", "MiniApp renders the mini app's component");
  await page.click("#solid-slot .hello button");
  await page.waitForFunction(() => document.querySelector("#solid-slot button")?.textContent === "Pressed 1 times");
  check(true, "the mini app reacts to a press inside the host's tree");

  const shared = await page.evaluate(() => {
    const out = [];
    const all = window.__FEDERATION__.__SHARE__;
    for (const inst of Object.keys(all))
      for (const scope of Object.keys(all[inst]))
        for (const pkg of Object.keys(all[inst][scope]))
          for (const v of Object.keys(all[inst][scope][pkg]))
            out.push(`${pkg}@${v} from ${all[inst][scope][pkg][v].from}`);
    return [...new Set(out)];
  });
  const fromHost = shared.every((s) => s.endsWith("from shell"));
  check(fromHost && shared.length === 2, `solid-js and @solidjs/web come from the host only (${shared.join(", ")})`);
  const ownCopies = requests.filter((u) => u.includes(":5181") && u.includes("prebuild"));
  check(ownCopies.length === 0, "the mini app fetched no copy of its own of a shared package");

  await page.click("text=host.mount");
  await page.waitForSelector("#mount-slot .hello", { timeout: 10000 });
  check(
    (await page.textContent("#mount-slot h2")) === "Hello, mount()!",
    "host.mount draws the mini app into an element",
  );
  await page.click("text=unmount");
  await page.waitForFunction(() => document.querySelector("#mount-slot").childElementCount === 0);
  check(true, "unmount empties the element");

  await page.click("text=missing (falls back)");
  await page.waitForSelector("#solid-slot .error", { timeout: 15000 });
  check(
    (await page.textContent("#solid-slot")).startsWith('Fallback: Mini app "missing" failed to load'),
    "a mini app that does not load shows the fallback",
  );
  check(pageErrors.length === 0, `no uncaught page error (${pageErrors.join("; ") || "none"})`);

  // The same mini app, with a manifest that asks for a newer solid-js than the host has.
  const page2 = await browser.newPage();
  const after = [];
  await page2.route("http://localhost:5181/mf-manifest.json", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    for (const s of json.shared) if (s.name === "solid-js") s.requiredVersion = "^2.9.0";
    await route.fulfill({ response, json });
  });
  page2.on("request", (r) => r.url().includes(":5181") && !r.url().endsWith("mf-manifest.json") && after.push(r.url()));
  await page2.goto("http://localhost:5180/");
  await page2.waitForSelector("#solid-slot .error", { timeout: 15000 });
  const text = await page2.textContent("#solid-slot");
  check(
    text.includes("solid-js: needs ^2.9.0, the host has 2.0.5"),
    "a mini app needing a newer singleton is refused with the compat message",
  );
  check(after.length === 0, "no code of the refused mini app is fetched");
} finally {
  await browser.close();
  await Promise.all(servers.map((s) => s.close()));
}

if (failures.length) {
  console.error(`Example check failed: ${failures.length} check(s).`);
  process.exit(1);
}
console.log("Example check passed: the host loads, mounts, falls back and refuses as documented.");
