// Turns the TypeScript into plain modules a browser can load. No dependencies.
// usage: node build.ts [--serve PORT | --vercel]
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { answer } from "./src/server/api.ts";
import { Quota } from "./src/server/quota.ts";
import { findKey, MODELS } from "./src/server/reader.ts";

const root = dirname(fileURLToPath(import.meta.url)), out = join(root, "dist");

/** Copies one folder of src, turning each TypeScript file into JavaScript. */
function convert(part: string, to: string, top = to) {
  for (const f of readdirSync(join(root, "src", part), { recursive: true }) as string[]) {
    const from = join(root, "src", part, f);
    if (statSync(from).isDirectory()) continue;
    const target = f === "index.html" ? join(top, f) : join(to, f);
    mkdirSync(dirname(target), { recursive: true });
    if (!f.endsWith(".ts")) { cpSync(from, target); continue; }
    const js = stripTypeScriptTypes(readFileSync(from, "utf8")).replace(/(["'])(\.{1,2}\/[^"'\n]+)\.ts\1/g, "$1$2.js$1");
    writeFileSync(target.replace(/\.ts$/, ".js"), js);
  }
}

export function build(to = out) {
  rmSync(to, { recursive: true, force: true });
  for (const part of ["engine", "app"]) convert(part, join(to, part), to);
}

const HEADERS = {
  "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
};

/** The layout Vercel publishes as it is: the page as static files, plus one function for AI reading. */
function buildForVercel() {
  const top = join(root, ".vercel", "output"), reader = join(top, "functions", "api", "read.func");
  const write = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2));
  rmSync(top, { recursive: true, force: true });
  build(join(top, "static"));
  convert("server", reader);
  write(join(reader, "package.json"), { type: "module" });
  write(join(reader, ".vc-config.json"), { runtime: "nodejs24.x", handler: "hosted.js", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 180 });
  write(join(top, "config.json"), { version: 3, routes: [{ src: "/(.*)", headers: HEADERS, continue: true }, { handle: "filesystem" }] });
}

const at = process.argv.indexOf("--serve");
if (process.argv.includes("--vercel")) buildForVercel(); else build();
if (at > 0) {
  const port = Number(process.argv[at + 1] ?? 4173);
  const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };
  const quota = new Quota(MODELS);
  createServer((req, res) => {
    if (req.url === "/api/read") return void answer(req, res, { key: findKey(join(root, ".env")), hosted: false, quota, hosts: [`localhost:${port}`, `127.0.0.1:${port}`] });
    try {
      const path = normalize(decodeURIComponent(new URL(req.url!, "http://x").pathname)).replace(/^[\\/]+/, "") || "index.html";
      if (path === "index.html") build();
      const file = join(out, path);
      if (!file.startsWith(out + sep)) throw new Error("outside");
      const body = readFileSync(file);
      res.writeHead(200, { ...HEADERS, "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch { res.writeHead(404).end("Not found"); }
  }).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
}
