// A static "CDN" for the example's releases (cdn/ on http://localhost:5182), with CORS, as any
// static host would serve them. vite.config.js starts it with the dev and preview servers.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../cdn/", import.meta.url));
const TYPES = { ".json": "application/json", ".js": "text/javascript", ".css": "text/css" };

/** Starts the CDN server; resolves with it (close it with `server.close()`). */
export function serveCdn(port = 5182) {
  const server = createServer(async (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
    if (path.startsWith("..")) return res.writeHead(400).end();
    try {
      const body = await readFile(join(root, path));
      // Channel manifests change; files are named by content and never do.
      const cache = path.endsWith(".json") ? "no-cache" : "public, max-age=31536000, immutable";
      res.writeHead(200, {
        "content-type": TYPES[extname(path)] || "application/octet-stream",
        "cache-control": cache,
      });
      res.end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => resolve(server));
  });
}
